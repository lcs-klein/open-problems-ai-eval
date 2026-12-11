import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  checkTerminology,
  type AuthProvider,
  type AuthUser,
  type CategoryCode,
  type OpenProblem,
  type ProposalModerationStatus,
  type ProposalSubmitterAccount,
  type ProposalType,
  type SpecificChallenge,
  type StoredProposal,
  type TerminologyRule,
} from '@opae/core';
import {
  CheckIcon,
  TerminologyAlertsPanel,
  XIcon,
  applyTerminologyFixes,
} from '@opae/ui';
import { ApiError, adminApi } from '../api/client';

export type ReviewDecisionChoice =
  | 'publish'
  | 'approved_manual'
  | 'needs_revision'
  | 'deferred'
  | 'rejected';

/** Temporarily hide public governance rationale & minority dissent inputs in the publish panel. */
const SHOW_PUBLIC_GOVERNANCE_FIELDS = false;

function getProposalTypeDisplay(type: ProposalType): string {
  switch (type) {
    case 'revise':
      return 'Revise existing Open Problem';
    case 'add':
      return 'Add new Open Problem';
    case 'merge':
      return 'Merge Open Problems';
    case 'split':
      return 'Split Open Problem';
    case 'retire':
      return 'Retire Open Problem';
    case 'challenge':
      return 'Add Specific Challenge';
    case 'challenge_update':
      return 'Claim / Update Specific Challenge';
    default:
      return type;
  }
}

function getAuthProviderLabel(provider: AuthProvider): string {
  switch (provider) {
    case 'github':
      return 'GitHub';
    case 'both':
      return 'Email + GitHub';
    case 'email':
    default:
      return 'Email';
  }
}

function isSafeHttpUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatUtcTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  return `${iso.slice(0, 16).replace('T', ' ')} UTC`;
}

export function formatSubmitterAccountInline(
  account: ProposalSubmitterAccount | null | undefined,
  submitterUserId?: string | null
): string {
  if (account) {
    const gh = account.github_login ? ` · @${account.github_login}` : '';
    return `${account.email}${gh}`;
  }
  if (submitterUserId) {
    return `Account ${submitterUserId}`;
  }
  return 'Unlinked account';
}

export const ProposalReviewModal: React.FC<{
  proposal: StoredProposal | null;
  user: AuthUser;
  categories: Record<CategoryCode, string>;
  terminologyRules: TerminologyRule[];
  openProblems: OpenProblem[];
  specificChallenges: SpecificChallenge[];
  statusMeta: { label: string; tagClass: string };
  onClose: () => void;
  onCompleted: (message: string) => Promise<void>;
}> = ({
  proposal,
  user,
  categories,
  terminologyRules,
  openProblems,
  specificChallenges,
  statusMeta,
  onClose,
  onCompleted,
}) => {
  const [decision, setDecision] = useState<ReviewDecisionChoice | null>(null);
  const [feedbackNotes, setFeedbackNotes] = useState('');
  const [recordPublicDecision, setRecordPublicDecision] = useState(false);

  // Publish Live fine-tuning fields (shown only when decision === 'publish')
  const [pubNewId, setPubNewId] = useState('');
  const [pubTitle, setPubTitle] = useState('');
  const [pubDesc, setPubDesc] = useState('');
  const [pubCategory, setPubCategory] = useState<CategoryCode>('F');
  const [pubChallengeOwner, setPubChallengeOwner] = useState('');
  const [pubChallengeMilestone, setPubChallengeMilestone] = useState('');
  const [pubRationale, setPubRationale] = useState('');
  const [pubDissent, setPubDissent] = useState('');
  const [pubAllowCjk, setPubAllowCjk] = useState(false);
  const [pubNeedsCjkConfirm, setPubNeedsCjkConfirm] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problemTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of openProblems) map.set(p.id, p.title);
    return map;
  }, [openProblems]);

  const challengeTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of specificChallenges) map.set(c.id, c.title);
    return map;
  }, [specificChallenges]);

  useEffect(() => {
    if (!proposal) return;
    const existingTarget = openProblems.find((op) => op.id === proposal.target_problem_ids[0]);
    const existingChallenge = specificChallenges.find(
      (ch) => ch.id === proposal.target_problem_ids[0]
    );
    setDecision(null);
    setFeedbackNotes('');
    setRecordPublicDecision(false);
    setPubTitle(proposal.proposed_title || existingTarget?.title || existingChallenge?.title || '');
    setPubDesc(proposal.proposed_description || existingTarget?.description || '');
    setPubCategory(proposal.category);
    setPubNewId(
      proposal.proposal_type === 'add'
        ? `H.${proposal.category}${Date.now().toString(36).slice(-2).toUpperCase()}`
        : proposal.proposal_type === 'merge'
          ? proposal.target_problem_ids[0] || ''
          : ''
    );
    setPubChallengeOwner(proposal.challenge_owner || proposal.proposer_name || '');
    setPubChallengeMilestone(proposal.challenge_milestone || '');
    setPubRationale(proposal.why_changed || '');
    setPubDissent('');
    setPubAllowCjk(false);
    setPubNeedsCjkConfirm(false);
    setSubmitting(false);
    setError(null);
  }, [proposal, openProblems, specificChallenges]);

  useEffect(() => {
    if (!proposal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [proposal, submitting, onClose]);

  const liveTermAlerts = useMemo(
    () =>
      decision === 'publish'
        ? checkTerminology(`${pubTitle} ${pubDesc}`, terminologyRules)
        : [],
    [decision, pubTitle, pubDesc, terminologyRules]
  );

  if (!proposal || typeof document === 'undefined') return null;

  // Minimalist display checks: only render submitted fields that have meaningful non-default content
  const hasTargets = proposal.target_problem_ids.length > 0;
  const hasTitle = Boolean(proposal.proposed_title.trim());
  const hasDesc = Boolean(proposal.proposed_description.trim());
  const hasWhy = Boolean(proposal.why_changed.trim());
  const hasWhat = Boolean(proposal.what_changed.trim());
  const hasProposerName = Boolean(proposal.proposer_name.trim());
  const hasChallengeMilestone = Boolean(proposal.challenge_milestone?.trim());
  const hasChallengeOwner = Boolean(proposal.challenge_owner?.trim());
  const hasChallengeStatus = Boolean(proposal.challenge_status?.trim());
  const hasChallengeDetails = hasChallengeMilestone || hasChallengeOwner || hasChallengeStatus;
  const hasSourceUrl = Boolean(proposal.source_url.trim());
  const hasSourceVerif = Boolean(proposal.source_verification.trim());
  const hasSource = hasSourceUrl || hasSourceVerif;
  const hasAiDetails = Boolean(proposal.ai_disclosure_details.trim());
  const hasHumanVerify = Boolean(proposal.human_verification_steps.trim());
  const hasAiDisclosure = proposal.used_ai_assistance || hasAiDetails || hasHumanVerify;
  const hasCustomCoi = Boolean(
    proposal.coi_statement.trim() && proposal.coi_statement.trim().toLowerCase() !== 'none declared'
  );
  const hasAdditionalDetails = hasWhat || hasSource || hasAiDisclosure || hasCustomCoi;

  const hasLinkedAccount = Boolean(proposal.submitter_user_id);
  const account = proposal.submitter_account;

  const isFeedbackRequired =
    decision === 'needs_revision' || decision === 'deferred' || decision === 'rejected';
  const feedbackValid = !isFeedbackRequired || feedbackNotes.trim().length >= 5;
  const publishValid =
    decision !== 'publish' ||
    ((!SHOW_PUBLIC_GOVERNANCE_FIELDS || pubRationale.trim().length >= 5) &&
      (proposal.proposal_type === 'retire' || pubTitle.trim().length > 0) &&
      (!['add', 'merge'].includes(proposal.proposal_type) || pubNewId.trim().length > 0));

  const canSubmit = Boolean(decision) && !submitting && feedbackValid && publishValid;

  const decisionOptions: Array<{
    value: ReviewDecisionChoice;
    title: string;
    desc: string;
    toneClass?: string;
    disabled?: boolean;
  }> = [
    {
      value: 'publish',
      title: 'Publish Live',
      desc: 'Apply immediately & log decision',
      toneClass: 'is-publish',
    },
    {
      value: 'approved_manual',
      title: 'Approve (Manual)',
      desc: 'Notify approved; edit CMS later',
    },
    {
      value: 'needs_revision',
      title: 'Request Revision',
      desc: 'Return with suggestions',
      disabled: proposal.moderation_status === ('needs_revision' as ProposalModerationStatus),
    },
    {
      value: 'deferred',
      title: 'Defer',
      desc: 'Postpone for later review',
      disabled: proposal.moderation_status === ('deferred' as ProposalModerationStatus),
    },
    {
      value: 'rejected',
      title: 'Reject',
      desc: 'Decline with explanation',
      toneClass: 'is-danger',
      disabled: proposal.moderation_status === ('rejected' as ProposalModerationStatus),
    },
  ];

  const feedbackLabel = (() => {
    switch (decision) {
      case 'needs_revision':
        return 'Revision Suggestions to Submitter (required, ≥ 5 chars)';
      case 'rejected':
        return 'Rejection Reason & Suggestions to Submitter (required, ≥ 5 chars)';
      case 'deferred':
        return 'Deferral Notes to Submitter (required, ≥ 5 chars)';
      case 'approved_manual':
        return 'Approval Message / Suggestions to Submitter (optional)';
      case 'publish':
        return 'Message / Suggestions to Submitter (optional)';
      default:
        return 'Feedback / Revision Suggestions to Submitter';
    }
  })();

  const feedbackPlaceholder = (() => {
    switch (decision) {
      case 'needs_revision':
        return 'Describe concrete revisions needed before this proposal can be approved...';
      case 'rejected':
        return 'Explain why this proposal was declined and any suggestions for the submitter...';
      case 'deferred':
        return 'Explain why this proposal is deferred and what follow-up is expected...';
      case 'approved_manual':
        return 'Optional note included in the submitter’s approval inbox notification (leave blank for standard notice)...';
      case 'publish':
        return SHOW_PUBLIC_GOVERNANCE_FIELDS
          ? 'Optional note sent to the submitter’s inbox (leave blank to include the Public Governance Rationale below)...'
          : 'Optional note included in the submitter’s approval inbox notification (leave blank for standard notice)...';
      default:
        return 'Write modification suggestions or review feedback to send to the submitter after making a decision...';
    }
  })();

  const submitButtonLabel = (() => {
    if (submitting) {
      return decision === 'publish' ? 'Publishing…' : 'Submitting…';
    }
    switch (decision) {
      case 'publish':
        return 'Confirm & Publish Live';
      case 'approved_manual':
        return 'Confirm Approve & Notify';
      case 'needs_revision':
        return 'Send Revision Suggestions';
      case 'deferred':
        return 'Confirm Defer';
      case 'rejected':
        return 'Confirm Reject';
      default:
        return 'Select a Decision';
    }
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decision || !canSubmit) return;
    setError(null);
    setSubmitting(true);
    try {
      if (decision === 'publish') {
        const res = await adminApi.publishProposal(proposal.id, {
          title: pubTitle,
          description: pubDesc,
          category: pubCategory,
          new_id: pubNewId.trim() || undefined,
          challenge_owner: pubChallengeOwner.trim() || undefined,
          challenge_milestone: pubChallengeMilestone.trim() || undefined,
          ...(SHOW_PUBLIC_GOVERNANCE_FIELDS
            ? {
                rationale: pubRationale.trim(),
                minority_dissent: pubDissent.trim() || undefined,
              }
            : {}),
          review_notes: feedbackNotes.trim() || undefined,
          allow_cjk: pubAllowCjk,
        });
        await onCompleted(
          `Published ${proposal.id} live! Decision ${res.decision_id} (${res.affected_ids.join(', ')}).`
        );
      } else {
        await adminApi.decideProposal(proposal.id, {
          status: decision,
          rationale: feedbackNotes.trim() || undefined,
          record_public_decision:
            decision === 'rejected' || decision === 'deferred' ? recordPublicDecision : undefined,
        });
        const msg =
          decision === 'approved_manual'
            ? `Proposal ${proposal.id} approved and submitter notified. Ready for manual CMS update.`
            : decision === 'needs_revision'
              ? `Revision suggestions sent for ${proposal.id}.`
              : `Proposal ${proposal.id} marked ${decision}.`;
        await onCompleted(msg);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        if (err.warnings?.some((w) => w.includes('CJK'))) {
          setPubNeedsCjkConfirm(true);
        }
      } else {
        setError('Failed to submit review decision.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="ed-modal-backdrop"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <section
        className="ed-modal-card is-review-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Review proposal ${proposal.id}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="ed-drawer-head">
          <div style={{ minWidth: 0 }}>
            <div className="ed-inline" style={{ flexWrap: 'wrap', gap: '6px' }}>
              <span className={`ed-tag ${statusMeta.tagClass}`}>{statusMeta.label}</span>
              <span className="ed-tag ed-mono">{proposal.id}</span>
              <span className="ed-tag is-ink">{proposal.proposal_type}</span>
              <span className="ed-mono ed-small ed-faint">
                {formatUtcTimestamp(proposal.created_at)}
              </span>
            </div>
            <h2 className="ed-panel-title" style={{ marginTop: '6px', fontSize: '18px' }}>
              Review Community Proposal
            </h2>
          </div>
          <button
            type="button"
            className="ed-btn is-ghost is-sm"
            disabled={submitting}
            aria-label="Close review modal"
            onClick={onClose}
          >
            <XIcon size={16} />
          </button>
        </div>

        <form id="admin-review-proposal-form" className="ed-drawer-body" onSubmit={handleSubmit}>
          {/* 1. Submitter Account Info Block */}
          <div className="ed-review-account-bar">
            <div className="ed-stack" style={{ gap: '3px', minWidth: 0 }}>
              <span className="ed-section-label">Submitter Account</span>
              {account ? (
                <div className="ed-inline" style={{ flexWrap: 'wrap', gap: '6px 10px' }}>
                  <strong style={{ fontSize: '13.5px' }}>{account.display_name}</strong>
                  <span className="ed-mono ed-small">{account.email}</span>
                  {account.github_login && (
                    <span className="ed-tag ed-mono">@{account.github_login}</span>
                  )}
                </div>
              ) : proposal.submitter_user_id ? (
                <div className="ed-inline" style={{ flexWrap: 'wrap', gap: '8px' }}>
                  <span className="ed-mono ed-small">{proposal.submitter_user_id}</span>
                  <span className="ed-small ed-faint">(Account record unavailable)</span>
                </div>
              ) : (
                <div className="ed-inline" style={{ flexWrap: 'wrap', gap: '8px' }}>
                  <span className="ed-small ed-muted">Unlinked account (legacy submission)</span>
                </div>
              )}
            </div>

            <div className="ed-inline" style={{ flexWrap: 'wrap', gap: '6px' }}>
              {account ? (
                <>
                  <span className="ed-tag">{getAuthProviderLabel(account.auth_provider)}</span>
                  <span className={`ed-tag ${account.role === 'admin' ? 'is-accent' : 'is-ink'}`}>
                    {account.role}
                  </span>
                </>
              ) : (
                <span className="ed-tag">No Inbox Account</span>
              )}
            </div>
          </div>

          {/* Prior review notes if proposal was previously processed (e.g., needs_revision / deferred / rejected) */}
          {proposal.moderation_status !== 'pending' && proposal.review_notes && (
            <div className="ed-notice is-accent" style={{ alignItems: 'flex-start' }}>
              <div className="ed-stack" style={{ gap: '3px' }}>
                <span className="ed-section-label" style={{ color: 'inherit' }}>
                  Previous Review Notes
                  {proposal.reviewed_by_name ? ` · ${proposal.reviewed_by_name}` : ''}
                  {proposal.reviewed_at ? ` · ${formatUtcTimestamp(proposal.reviewed_at)}` : ''}
                </span>
                <span style={{ whiteSpace: 'pre-wrap' }}>{proposal.review_notes}</span>
              </div>
            </div>
          )}

          {/* 2. Top Zone: 1:1 Mirror of User Submission Card (Read-only, Minimalist) */}
          <section className="ed-stack" style={{ gap: '12px' }}>
            <span className="ed-section-label">Submitted Proposal Content</span>

            <div className="ed-field-row">
              <div className="ed-field" style={{ flex: '1 1 220px' }}>
                <span>Proposal Type</span>
                <div className="ed-review-readonly-box">
                  {getProposalTypeDisplay(proposal.proposal_type)}
                </div>
              </div>
              <div className="ed-field" style={{ flex: '1 1 180px' }}>
                <span>Category</span>
                <div className="ed-review-readonly-box">
                  {proposal.category} · {categories[proposal.category] || proposal.category}
                </div>
              </div>
            </div>

            {hasTargets && (
              <div className="ed-field">
                <span>
                  {proposal.proposal_type === 'challenge_update'
                    ? 'Target Specific Challenge(s)'
                    : 'Target Open Problem(s)'}
                </span>
                <div className="ed-review-target-list">
                  {proposal.target_problem_ids.map((tid) => {
                    const resolvedTitle =
                      problemTitleMap.get(tid) || challengeTitleMap.get(tid) || null;
                    return (
                      <div key={tid} className="ed-review-target-item">
                        <span className="ed-mono ed-code" style={{ flexShrink: 0 }}>
                          {tid}
                        </span>
                        <span className={resolvedTitle ? '' : 'ed-faint'}>
                          {resolvedTitle || '(Entry title not found in active catalog)'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {hasTitle && (
              <div className="ed-field">
                <span>
                  {proposal.proposal_type === 'retire' ? 'Retirement Summary' : 'Proposed Title'}
                </span>
                <div className="ed-review-readonly-box" style={{ fontWeight: 500 }}>
                  {proposal.proposed_title}
                </div>
              </div>
            )}

            {hasDesc && (
              <div className="ed-field">
                <span>Description</span>
                <div className="ed-review-readonly-box">{proposal.proposed_description}</div>
              </div>
            )}

            {hasChallengeDetails && (
              <div className="ed-field-row">
                {hasChallengeMilestone && (
                  <div className="ed-field" style={{ flex: '2 1 260px' }}>
                    <span>First Milestone</span>
                    <div className="ed-review-readonly-box">{proposal.challenge_milestone}</div>
                  </div>
                )}
                {hasChallengeOwner && (
                  <div className="ed-field" style={{ flex: '1 1 160px' }}>
                    <span>Challenge Owner / Team</span>
                    <div className="ed-review-readonly-box">{proposal.challenge_owner}</div>
                  </div>
                )}
                {hasChallengeStatus && (
                  <div className="ed-field" style={{ flex: '1 1 140px' }}>
                    <span>Challenge Status</span>
                    <div className="ed-review-readonly-box">{proposal.challenge_status}</div>
                  </div>
                )}
              </div>
            )}

            {proposal.terminology_alerts.length > 0 && (
              <TerminologyAlertsPanel alerts={proposal.terminology_alerts} />
            )}

            {hasWhy && (
              <div className="ed-field">
                <span>Reason for Change</span>
                <div className="ed-review-readonly-box">{proposal.why_changed}</div>
              </div>
            )}

            {hasProposerName && (
              <div className="ed-field">
                <span>Submitted Author / Team Attribution (Your Name / Team)</span>
                <div className="ed-review-readonly-box">{proposal.proposer_name}</div>
              </div>
            )}

            {hasAdditionalDetails && (
              <div className="ed-stack" style={{ gap: '10px' }}>
                {hasWhat && (
                  <div className="ed-field">
                    <span>Short Change Summary</span>
                    <div className="ed-review-readonly-box">{proposal.what_changed}</div>
                  </div>
                )}

                {hasSource && (
                  <div className="ed-field-row">
                    {hasSourceUrl && (
                      <div className="ed-field" style={{ flex: '1 1 220px' }}>
                        <span>Public Source URL</span>
                        <div className="ed-review-readonly-box" style={{ wordBreak: 'break-all' }}>
                          {isSafeHttpUrl(proposal.source_url) ? (
                            <a
                              href={proposal.source_url}
                              target="_blank"
                              rel="noreferrer noopener"
                            >
                              {proposal.source_url} ↗
                            </a>
                          ) : (
                            <span className="ed-mono">{proposal.source_url}</span>
                          )}
                        </div>
                      </div>
                    )}
                    {hasSourceVerif && (
                      <div className="ed-field" style={{ flex: '1 1 220px' }}>
                        <span>Source Verification Note</span>
                        <div className="ed-review-readonly-box">{proposal.source_verification}</div>
                      </div>
                    )}
                  </div>
                )}

                {hasAiDisclosure && (
                  <div className="ed-field-row">
                    <div className="ed-field" style={{ flex: '1 1 220px' }}>
                      <span>AI Assistance Disclosure</span>
                      <div className="ed-review-readonly-box">
                        {proposal.ai_disclosure_details.trim() ||
                          'AI assistance disclosed (no additional details)'}
                      </div>
                    </div>
                    {hasHumanVerify && (
                      <div className="ed-field" style={{ flex: '1 1 220px' }}>
                        <span>Human Verification Steps</span>
                        <div className="ed-review-readonly-box">
                          {proposal.human_verification_steps}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {hasCustomCoi && (
                  <div className="ed-field">
                    <span>Conflict of Interest (COI)</span>
                    <div className="ed-review-readonly-box">{proposal.coi_statement}</div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 3. Bottom Zone: Admin Review Decision, Feedback Box & Conditional Publish Fine-Tuning */}
          <section className="ed-review-section-divider">
            <div className="ed-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <span className="ed-section-label">Editorial Review &amp; Decision</span>
                <p className="ed-small ed-muted" style={{ margin: '2px 0 0' }}>
                  Choose an outcome below and write feedback to send to the submitter.
                </p>
              </div>
            </div>

            <div className="ed-decision-grid" role="group" aria-label="Review decision">
              {decisionOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`ed-decision-option ${opt.toneClass ?? ''}`}
                  aria-pressed={decision === opt.value}
                  disabled={submitting || opt.disabled}
                  onClick={() => {
                    setDecision(opt.value);
                    setError(null);
                  }}
                >
                  <span className="ed-decision-option-title">{opt.title}</span>
                  <span className="ed-decision-option-desc">{opt.desc}</span>
                </button>
              ))}
            </div>

            {/* Persistent Feedback / Modification Suggestions Box */}
            <label className="ed-field">
              <div className="ed-between" style={{ flexWrap: 'wrap', gap: '6px' }}>
                <span>{feedbackLabel}</span>
                <span className={`ed-tag ${hasLinkedAccount ? 'is-accent' : ''}`}>
                  {hasLinkedAccount
                    ? 'Sent to Submitter Inbox'
                    : 'Audit Record Only (No Linked Account)'}
                </span>
              </div>
              <textarea
                className="ed-textarea"
                style={{ minHeight: '92px' }}
                value={feedbackNotes}
                onChange={(e) => setFeedbackNotes(e.target.value)}
                placeholder={feedbackPlaceholder}
                required={isFeedbackRequired}
              />
              {isFeedbackRequired && feedbackNotes.trim().length > 0 && feedbackNotes.trim().length < 5 && (
                <span className="ed-field-error">Please enter at least 5 characters.</span>
              )}
            </label>

            {(decision === 'rejected' || decision === 'deferred') && (
              <label className="ed-check-row">
                <input
                  type="checkbox"
                  checked={recordPublicDecision}
                  onChange={(e) => setRecordPublicDecision(e.target.checked)}
                />
                <span>Also record this decision on the public Governance ledger</span>
              </label>
            )}

            {/* Expandable Publish Live Fine-Tuning Panel (no Rubric Scores) */}
            {decision === 'publish' && (
              <div className="ed-publish-finetune">
                <div className="ed-notice">
                  <span>
                    Publishing updates the live public site immediately, records a signed{' '}
                    <strong>CollectiveDecision</strong> under <strong>{user.display_name}</strong>,
                    and logs full before/after audit state.
                  </span>
                </div>

                {(proposal.proposal_type === 'add' || proposal.proposal_type === 'merge') && (
                  <label className="ed-field">
                    {proposal.proposal_type === 'add'
                      ? 'New Open Problem ID'
                      : 'Target Merged Open Problem ID'}
                    <input
                      type="text"
                      className="ed-input ed-mono"
                      value={pubNewId}
                      onChange={(e) => setPubNewId(e.target.value)}
                      required
                    />
                  </label>
                )}

                {proposal.proposal_type !== 'retire' && (
                  <>
                    <label className="ed-field">
                      Final Published Title
                      <input
                        type="text"
                        className="ed-input"
                        value={pubTitle}
                        onChange={(e) => setPubTitle(e.target.value)}
                        required
                      />
                    </label>

                    {proposal.proposal_type !== 'challenge_update' && (
                      <label className="ed-field">
                        Final Published Description
                        <textarea
                          className="ed-textarea"
                          value={pubDesc}
                          onChange={(e) => setPubDesc(e.target.value)}
                        />
                      </label>
                    )}

                    <TerminologyAlertsPanel
                      alerts={liveTermAlerts}
                      onFixTerms={() => {
                        setPubTitle((t) => applyTerminologyFixes(t, liveTermAlerts));
                        setPubDesc((d) => applyTerminologyFixes(d, liveTermAlerts));
                      }}
                      fixLabel="Auto-restore locked terms"
                    />
                  </>
                )}

                {['revise', 'add', 'merge'].includes(proposal.proposal_type) && (
                  <label className="ed-field">
                    Category
                    <select
                      className="ed-select"
                      value={pubCategory}
                      onChange={(e) => setPubCategory(e.target.value as CategoryCode)}
                    >
                      {(Object.entries(categories) as Array<[CategoryCode, string]>).map(
                        ([code, label]) => (
                          <option key={code} value={code}>
                            {code} · {label}
                          </option>
                        )
                      )}
                    </select>
                  </label>
                )}

                {['challenge', 'challenge_update'].includes(proposal.proposal_type) && (
                  <>
                    <label className="ed-field">
                      Owner / Team
                      <input
                        type="text"
                        className="ed-input"
                        value={pubChallengeOwner}
                        onChange={(e) => setPubChallengeOwner(e.target.value)}
                      />
                    </label>
                    <label className="ed-field">
                      First Milestone
                      <textarea
                        className="ed-textarea"
                        style={{ minHeight: '76px' }}
                        value={pubChallengeMilestone}
                        onChange={(e) => setPubChallengeMilestone(e.target.value)}
                      />
                    </label>
                  </>
                )}

                {SHOW_PUBLIC_GOVERNANCE_FIELDS && (
                  <>
                    <label className="ed-field">
                      <div className="ed-between" style={{ flexWrap: 'wrap', gap: '6px' }}>
                        <span>Public Governance Rationale (required, ≥ 5 chars)</span>
                        <span className="ed-tag is-ink">Published Publicly</span>
                      </div>
                      <textarea
                        className="ed-textarea"
                        value={pubRationale}
                        onChange={(e) => setPubRationale(e.target.value)}
                        placeholder="Public editorial rationale recorded on the Governance ledger..."
                        required
                      />
                    </label>

                    <label className="ed-field">
                      Minority Dissent (optional, preserved on public record)
                      <input
                        type="text"
                        className="ed-input"
                        value={pubDissent}
                        onChange={(e) => setPubDissent(e.target.value)}
                      />
                    </label>
                  </>
                )}

                {pubNeedsCjkConfirm && (
                  <label className="ed-check-row">
                    <input
                      type="checkbox"
                      checked={pubAllowCjk}
                      onChange={(e) => setPubAllowCjk(e.target.checked)}
                    />
                    <span>
                      I confirm these CJK characters are intentional public content (not internal
                      expert feedback).
                    </span>
                  </label>
                )}
              </div>
            )}

            {error && <div className="ed-notice is-accent">{error}</div>}
          </section>
        </form>

        {/* Footer */}
        <div className="ed-drawer-foot">
          <span className="ed-small ed-faint">
            {decision
              ? `Signed off by ${user.display_name}`
              : 'Select a decision above to enable submission'}
          </span>
          <div className="ed-inline">
            <button type="button" className="ed-btn" disabled={submitting} onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              form="admin-review-proposal-form"
              className={`ed-btn ${decision === 'rejected' ? 'is-del-outline' : 'is-primary'}`}
              disabled={!canSubmit}
            >
              {decision && <CheckIcon size={14} />}
              <span>{submitButtonLabel}</span>
            </button>
          </div>
        </div>
      </section>
    </div>,
    document.body
  );
};
