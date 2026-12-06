import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  CategoryCode,
  ProposalModerationStatus,
  ProposalType,
  StoredProposal,
} from '@opae/core';
import {
  ArrowUpRightIcon,
  CopyButton,
  EditIcon,
  TerminologyAlertsPanel,
  TrashIcon,
  XIcon,
  useLocale,
  type LocaleContextValue,
} from '@opae/ui';

export function getUserProposalStatusMeta(
  status: ProposalModerationStatus,
  t: LocaleContextValue['t']
): { label: string; tagClass: string } {
  switch (status) {
    case 'pending':
      return {
        label: t('inbox.proposalStatus.pending', 'Pending Review'),
        tagClass: 'is-accent',
      };
    case 'approved':
    case 'approved_manual':
      return {
        label: t('inbox.proposalStatus.approved', 'Approved'),
        tagClass: 'is-add',
      };
    case 'applied':
      return {
        label: t('inbox.proposalStatus.applied', 'Applied'),
        tagClass: 'is-add',
      };
    case 'needs_revision':
      return {
        label: t('inbox.proposalStatus.needs_revision', 'Revision Requested'),
        tagClass: 'is-accent',
      };
    case 'deferred':
      return {
        label: t('inbox.proposalStatus.deferred', 'Deferred'),
        tagClass: '',
      };
    case 'rejected':
    case 'spam':
    default:
      return {
        label: t('inbox.proposalStatus.rejected', 'Rejected'),
        tagClass: 'is-del',
      };
  }
}

export function getProposalTypeLabel(
  type: ProposalType,
  t: LocaleContextValue['t']
): string {
  switch (type) {
    case 'add':
      return t('proposal.type.add', 'Add Problem');
    case 'revise':
      return t('proposal.type.revise', 'Revise Problem');
    case 'merge':
      return t('proposal.type.merge', 'Merge Problems');
    case 'split':
      return t('proposal.type.split', 'Split Problem');
    case 'retire':
      return t('proposal.type.retire', 'Retire Problem');
    case 'challenge':
      return t('proposal.type.challenge', 'New Challenge');
    case 'challenge_update':
      return t('proposal.type.challenge_update', 'Update Challenge');
    default:
      return type;
  }
}

function formatUtcTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  return `${iso.slice(0, 16).replace('T', ' ')} UTC`;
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

export const ProposalDetailModal: React.FC<{
  proposal: StoredProposal | null;
  categories?: Record<CategoryCode, string>;
  knownProblemIds?: ReadonlySet<string>;
  onClose: () => void;
  onOpenProblem?: (problemId: string) => void;
  onResubmit?: (proposal: StoredProposal, feedbackNote: string) => void;
  onWithdraw?: (proposal: StoredProposal) => Promise<void>;
}> = ({
  proposal,
  categories,
  knownProblemIds,
  onClose,
  onOpenProblem,
  onResubmit,
  onWithdraw,
}) => {
  const { t } = useLocale();
  const [confirmingWithdraw, setConfirmingWithdraw] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  useEffect(() => {
    setConfirmingWithdraw(false);
    setWithdrawing(false);
  }, [proposal?.id]);

  useEffect(() => {
    if (!proposal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (confirmingWithdraw && !withdrawing) {
          setConfirmingWithdraw(false);
        } else if (!withdrawing) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [proposal, confirmingWithdraw, withdrawing, onClose]);

  if (!proposal || typeof document === 'undefined') return null;

  const statusMeta = getUserProposalStatusMeta(proposal.moderation_status, t);
  const typeLabel = getProposalTypeLabel(proposal.proposal_type, t);
  const categoryName = categories?.[proposal.category];
  const headingTitle =
    proposal.proposed_title.trim() ||
    (proposal.target_problem_ids.length > 0
      ? proposal.target_problem_ids.join(', ')
      : proposal.id);

  const isPending = proposal.moderation_status === 'pending';
  const hasReviewFeedback =
    !isPending &&
    proposal.moderation_status !== 'spam' &&
    Boolean(proposal.reviewed_by_name || proposal.review_notes || proposal.reviewed_at);

  const canResubmit =
    Boolean(onResubmit) &&
    (proposal.moderation_status === 'needs_revision' ||
      proposal.moderation_status === 'deferred' ||
      (proposal.moderation_status === 'rejected' &&
        Boolean(proposal.review_notes || proposal.reviewed_by_name)));

  const handleConfirmWithdraw = async () => {
    if (!onWithdraw || withdrawing) return;
    setWithdrawing(true);
    try {
      await onWithdraw(proposal);
    } finally {
      setWithdrawing(false);
    }
  };

  return createPortal(
    <div
      className="ed-modal-backdrop is-over-drawer"
      onClick={() => {
        if (!withdrawing) onClose();
      }}
    >
      <section
        className="ed-modal-card"
        style={{ width: 'min(700px, 100%)' }}
        role="dialog"
        aria-modal="true"
        aria-label={t('inbox.proposalModalLabel', 'Submitted Proposal Details')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ed-drawer-head">
          <div style={{ minWidth: 0 }}>
            <div className="ed-inline" style={{ flexWrap: 'wrap', gap: '6px' }}>
              <span className={`ed-tag ${statusMeta.tagClass}`}>{statusMeta.label}</span>
              <span className="ed-tag ed-mono">{proposal.id}</span>
              <span className="ed-tag">{typeLabel}</span>
              <span className="ed-tag">
                {proposal.category}
                {categoryName ? ` · ${categoryName}` : ''}
              </span>
            </div>
            <h2
              className="ed-panel-title"
              style={{ marginTop: '8px', fontSize: '18px', lineHeight: 1.35 }}
            >
              {headingTitle}
            </h2>
          </div>
          <div className="ed-inline" style={{ flexShrink: 0 }}>
            <CopyButton
              text={proposal.id}
              label={t('drawer.copyId', 'Copy ID')}
              copiedLabel={t('common.copied', 'Copied')}
              className="ed-btn is-ghost is-sm"
            />
            <button
              type="button"
              className="ed-btn is-ghost is-sm"
              onClick={onClose}
              disabled={withdrawing}
              aria-label={t('common.close', 'Close')}
            >
              <XIcon size={16} />
            </button>
          </div>
        </div>

        <div className="ed-drawer-body">
          {/* Status / Review feedback block */}
          {isPending ? (
            <div className="ed-notice is-accent">
              <span>
                {t(
                  'inbox.proposalPendingNotice',
                  'This proposal is pending editorial review. You will receive a message in your inbox once an administrator reviews it.'
                )}
              </span>
            </div>
          ) : (
            hasReviewFeedback && (
              <div className="ed-lineage-box" style={{ gap: '6px' }}>
                <div className="ed-between" style={{ gap: '8px', flexWrap: 'wrap' }}>
                  <span className="ed-section-label">
                    {t('inbox.moderatorFeedback', 'Review Outcome & Feedback')}
                  </span>
                  {proposal.reviewed_at && (
                    <span className="ed-mono ed-small ed-faint">
                      {formatUtcTimestamp(proposal.reviewed_at)}
                    </span>
                  )}
                </div>
                {proposal.reviewed_by_name && (
                  <div className="ed-small">
                    {t('inbox.reviewerPrefix', 'Reviewed by: ')}
                    <strong>{proposal.reviewed_by_name}</strong>
                  </div>
                )}
                {proposal.review_notes && (
                  <p className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
                    {proposal.review_notes}
                  </p>
                )}
              </div>
            )
          )}

          {/* Submission Metadata */}
          <section className="ed-stack" style={{ gap: '12px' }}>
            <span className="ed-section-label">
              {t('inbox.submittedContent', 'Submitted Proposal Content')}
            </span>

            <div className="ed-kv-list">
              <div className="ed-kv-row">
                <span className="ed-kv-label">{t('inbox.fieldProposalId', 'Proposal ID')}</span>
                <span className="ed-kv-val ed-mono">{proposal.id}</span>
              </div>
              <div className="ed-kv-row">
                <span className="ed-kv-label">
                  {t('inbox.fieldTypeCategory', 'Type & Category')}
                </span>
                <span className="ed-kv-val">
                  {typeLabel} · {proposal.category}
                  {categoryName ? ` (${categoryName})` : ''}
                </span>
              </div>
              <div className="ed-kv-row">
                <span className="ed-kv-label">
                  {t('inbox.fieldTargets', 'Target Entry')}
                </span>
                <span className="ed-kv-val">
                  {proposal.target_problem_ids.length > 0 ? (
                    <span className="ed-inline" style={{ flexWrap: 'wrap', gap: '6px' }}>
                      {proposal.target_problem_ids.map((targetId) => {
                        const isLinkableProblem =
                          Boolean(onOpenProblem) &&
                          (knownProblemIds
                            ? knownProblemIds.has(targetId)
                            : !targetId.startsWith('SC.'));
                        return isLinkableProblem ? (
                          <button
                            key={targetId}
                            type="button"
                            className="ed-btn is-ghost is-sm ed-mono"
                            style={{ padding: '2px 8px', height: 'auto' }}
                            onClick={() => onOpenProblem?.(targetId)}
                          >
                            <span>{targetId}</span>
                            <ArrowUpRightIcon size={12} />
                          </button>
                        ) : (
                          <span key={targetId} className="ed-tag ed-mono">
                            {targetId}
                          </span>
                        );
                      })}
                    </span>
                  ) : (
                    <span className="ed-muted">
                      {t('inbox.newEntryTarget', 'None (new entry)')}
                    </span>
                  )}
                </span>
              </div>
              <div className="ed-kv-row">
                <span className="ed-kv-label">{t('inbox.fieldProposer', 'Proposer')}</span>
                <span className="ed-kv-val">{proposal.proposer_name || '—'}</span>
              </div>
              <div className="ed-kv-row">
                <span className="ed-kv-label">{t('inbox.fieldSubmittedAt', 'Submitted At')}</span>
                <span className="ed-kv-val ed-mono">
                  {formatUtcTimestamp(proposal.created_at)}
                </span>
              </div>
              <div className="ed-kv-row">
                <span className="ed-kv-label">
                  {t('inbox.fieldOriginalSynthesis', 'Original Synthesis')}
                </span>
                <span className="ed-kv-val">
                  {proposal.is_original_synthesis
                    ? t('common.yes', 'Yes')
                    : t('common.no', 'No')}
                </span>
              </div>
              <div className="ed-kv-row">
                <span className="ed-kv-label">
                  {t('inbox.fieldCoi', 'Conflict of Interest')}
                </span>
                <span className="ed-kv-val">{proposal.coi_statement || '—'}</span>
              </div>
            </div>

            {proposal.proposed_title && (
              <div className="ed-lineage-box" style={{ gap: '4px' }}>
                <span className="ed-section-label">
                  {t('inbox.fieldTitle', 'Proposed Title')}
                </span>
                <p className="ed-small" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
                  {proposal.proposed_title}
                </p>
              </div>
            )}

            {proposal.proposed_description && (
              <div className="ed-lineage-box" style={{ gap: '4px' }}>
                <span className="ed-section-label">
                  {t('inbox.fieldDescription', 'Proposed Description')}
                </span>
                <p className="ed-small" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
                  {proposal.proposed_description}
                </p>
              </div>
            )}

            {proposal.what_changed && (
              <div className="ed-lineage-box" style={{ gap: '4px' }}>
                <span className="ed-section-label">
                  {t('inbox.fieldWhatChanged', 'What Changed')}
                </span>
                <p className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
                  {proposal.what_changed}
                </p>
              </div>
            )}

            {proposal.why_changed && (
              <div className="ed-lineage-box" style={{ gap: '4px' }}>
                <span className="ed-section-label">
                  {t('inbox.fieldWhyChanged', 'Why Changed / Justification')}
                </span>
                <p className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
                  {proposal.why_changed}
                </p>
              </div>
            )}

            {(proposal.challenge_owner ||
              proposal.challenge_milestone ||
              proposal.challenge_status) && (
              <div className="ed-lineage-box" style={{ gap: '6px' }}>
                <span className="ed-section-label">
                  {t('inbox.fieldChallengeDetails', 'Challenge Details')}
                </span>
                {proposal.challenge_owner && (
                  <div className="ed-small">
                    <strong>{t('inbox.challengeOwner', 'Owner / Team')}:</strong>{' '}
                    {proposal.challenge_owner}
                  </div>
                )}
                {proposal.challenge_status && (
                  <div className="ed-small">
                    <strong>{t('inbox.challengeStatus', 'Status')}:</strong>{' '}
                    {proposal.challenge_status}
                  </div>
                )}
                {proposal.challenge_milestone && (
                  <p className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
                    <strong>{t('inbox.challengeMilestone', 'First Milestone')}:</strong>{' '}
                    {proposal.challenge_milestone}
                  </p>
                )}
              </div>
            )}

            {(proposal.source_url || proposal.source_verification) && (
              <div className="ed-lineage-box" style={{ gap: '6px' }}>
                <span className="ed-section-label">
                  {t('inbox.fieldSource', 'Source & Verification')}
                </span>
                {proposal.source_url && (
                  <div className="ed-small" style={{ wordBreak: 'break-all' }}>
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
                )}
                {proposal.source_verification && (
                  <p className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
                    {proposal.source_verification}
                  </p>
                )}
              </div>
            )}

            {proposal.used_ai_assistance && (
              <div className="ed-lineage-box" style={{ gap: '6px' }}>
                <span className="ed-section-label">
                  {t('inbox.fieldAiDisclosure', 'AI Assistance Disclosure')}
                </span>
                <p className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
                  <strong>{t('inbox.aiDisclosure', 'Disclosure')}:</strong>{' '}
                  {proposal.ai_disclosure_details ||
                    t('inbox.aiDisclosureNone', 'Disclosed (no details provided)')}
                </p>
                {proposal.human_verification_steps && (
                  <p className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
                    <strong>{t('inbox.humanVerification', 'Human Verification')}:</strong>{' '}
                    {proposal.human_verification_steps}
                  </p>
                )}
              </div>
            )}

            {proposal.terminology_alerts.length > 0 && (
              <TerminologyAlertsPanel alerts={proposal.terminology_alerts} />
            )}
          </section>
        </div>

        <div className="ed-drawer-foot">
          {confirmingWithdraw ? (
            <div className="ed-proposal-confirm-bar">
              <span className="ed-small">
                {t(
                  'inbox.withdrawConfirmPrompt',
                  'Withdraw this pending proposal? It will be permanently removed from the review queue.'
                )}
              </span>
              <div className="ed-inline">
                <button
                  type="button"
                  className="ed-btn is-ghost is-sm"
                  disabled={withdrawing}
                  onClick={() => setConfirmingWithdraw(false)}
                >
                  {t('common.cancel', 'Cancel')}
                </button>
                <button
                  type="button"
                  className="ed-btn is-del-outline is-sm"
                  disabled={withdrawing}
                  onClick={() => void handleConfirmWithdraw()}
                >
                  <TrashIcon size={13} />
                  <span>
                    {withdrawing
                      ? t('inbox.withdrawing', 'Withdrawing…')
                      : t('inbox.confirmWithdraw', 'Confirm Withdraw')}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                {isPending && onWithdraw && (
                  <button
                    type="button"
                    className="ed-btn is-del-outline is-sm"
                    onClick={() => setConfirmingWithdraw(true)}
                  >
                    <TrashIcon size={13} />
                    <span>{t('inbox.withdrawProposal', 'Withdraw Proposal')}</span>
                  </button>
                )}
                {canResubmit && onResubmit && (
                  <button
                    type="button"
                    className="ed-btn is-primary is-sm"
                    onClick={() => onResubmit(proposal, proposal.review_notes || '')}
                  >
                    <EditIcon size={13} />
                    <span>{t('inbox.editResubmit', 'Edit & Resubmit Proposal')}</span>
                  </button>
                )}
              </div>
              <button type="button" className="ed-btn is-sm" onClick={onClose}>
                {t('common.close', 'Close')}
              </button>
            </>
          )}
        </div>
      </section>
    </div>,
    document.body
  );
};
