import React, { useEffect, useMemo, useState } from 'react';
import {
  validateProposal,
  type CategoryCode,
  type ProposalDraft,
  type ProposalType,
  type PublicBundle,
} from '@opae/core';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  RotateCcwIcon,
  SearchIcon,
  TerminologyAlertsPanel,
  XIcon,
  applyTerminologyFixes,
  useAnimatedPresence,
  useBodyScrollLock,
  useLocale,
} from '@opae/ui';
import type { ProposalPrefill } from '../../../public/src/ProposalDrawer';
import { ApiError, publicApi } from '../api/client';
import { TurnstileWidget } from '../components/TurnstileWidget';

const DRAFT_STORAGE_KEY = 'opae_online_proposal_draft_v3';

const EMPTY_DRAFT: ProposalDraft = {
  id: '',
  created_at: '',
  proposal_type: 'revise',
  target_problem_ids: [],
  category: 'F',
  proposed_title: '',
  proposed_description: '',
  what_changed: '',
  why_changed: '',
  is_original_synthesis: true,
  source_url: '',
  source_verification: '',
  used_ai_assistance: false,
  ai_disclosure_details: '',
  human_verification_steps: '',
  coi_statement: 'None declared',
  proposer_name: '',
  challenge_milestone: '',
};

export interface OnlineProposalPrefill extends ProposalPrefill {
  is_original_synthesis?: boolean;
  source_url?: string;
  source_verification?: string;
  used_ai_assistance?: boolean;
  ai_disclosure_details?: string;
  human_verification_steps?: string;
  coi_statement?: string;
  proposer_name?: string;
  feedbackNote?: string;
}

export const OnlineProposalDrawer: React.FC<{
  open: boolean;
  bundle: PublicBundle;
  prefill: OnlineProposalPrefill | null;
  defaultAuthorName?: string;
  onClose: () => void;
  onViewInInbox?: () => void;
  onNotify: (message: string) => void;
}> = ({ open, bundle, prefill, defaultAuthorName, onClose, onNotify }) => {
  const { t, catLabel } = useLocale();
  const [draft, setDraft] = useState<ProposalDraft>(() => {
    try {
      const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
      return saved ? { ...EMPTY_DRAFT, ...JSON.parse(saved) } : EMPTY_DRAFT;
    } catch {
      return EMPTY_DRAFT;
    }
  });
  const [pickerQuery, setPickerQuery] = useState('');
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileNonce, setTurnstileNonce] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [thankYouState, setThankYouState] = useState<{
    proposerName: string;
    isChallenge: boolean;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    setThankYouState(null);
    setAttemptedSubmit(false);
    setTouched({});
    setPickerQuery('');
    const hasPrefilledAdvanced = Boolean(
      prefill?.source_url || prefill?.used_ai_assistance || prefill?.feedbackNote
    );
    setAdvancedOpen(hasPrefilledAdvanced);
    if (prefill) {
      setDraft((prev) => ({
        ...EMPTY_DRAFT,
        proposer_name: prefill.proposer_name ?? prev.proposer_name ?? defaultAuthorName ?? '',
        coi_statement: prefill.coi_statement ?? prev.coi_statement ?? 'None declared',
        proposal_type: prefill.proposal_type ?? 'revise',
        target_problem_ids: prefill.target_problem_ids ?? [],
        category: prefill.category ?? 'F',
        proposed_title: prefill.proposed_title ?? '',
        proposed_description: prefill.proposed_description ?? '',
        what_changed: prefill.what_changed ?? '',
        why_changed: prefill.why_changed ?? '',
        source_url: prefill.source_url ?? '',
        source_verification: prefill.source_verification ?? '',
        used_ai_assistance: prefill.used_ai_assistance ?? false,
        ai_disclosure_details: prefill.ai_disclosure_details ?? '',
        human_verification_steps: prefill.human_verification_steps ?? '',
        challenge_milestone: prefill.challenge_milestone ?? '',
        is_original_synthesis: prefill.is_original_synthesis ?? !prefill.source_url,
      }));
    } else {
      setDraft({
        ...EMPTY_DRAFT,
        proposer_name: defaultAuthorName ?? '',
      });
      try {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
    }
  }, [open, prefill, defaultAuthorName]);

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // ignore storage errors
    }
  }, [draft]);

  const { shouldRender, isClosing } = useAnimatedPresence(open);
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const knownIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of bundle.open_problems) ids.add(p.id);
    for (const c of bundle.specific_challenges) ids.add(c.id);
    return ids;
  }, [bundle.open_problems, bundle.specific_challenges]);

  const focusedChallenge = useMemo(() => {
    if (
      prefill?.proposal_type !== 'challenge_update' ||
      draft.proposal_type !== 'challenge_update' ||
      draft.target_problem_ids.length !== 1
    ) {
      return undefined;
    }
    return bundle.specific_challenges.find((c) => c.id === draft.target_problem_ids[0]);
  }, [bundle.specific_challenges, draft.proposal_type, draft.target_problem_ids, prefill?.proposal_type]);

  const isFocusedClaim = Boolean(focusedChallenge);

  const pickerPool = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    const isChallengeTarget = draft.proposal_type === 'challenge_update';
    const items = isChallengeTarget
      ? bundle.specific_challenges.map((c) => ({
          id: c.id,
          title: c.title,
          meta: c.problem_ids.join(', '),
        }))
      : bundle.open_problems.map((p) => ({
          id: p.id,
          title: p.title,
          meta: `${p.category} · §${p.paper_section_id}`,
        }));

    return items.filter(
      (item) =>
        !q ||
        item.id.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.meta.toLowerCase().includes(q)
    );
  }, [bundle.open_problems, bundle.specific_challenges, draft.proposal_type, pickerQuery]);

  const normalizedDraft = useMemo<ProposalDraft>(() => {
    const fallbackTitle =
      isFocusedClaim && !draft.proposed_title.trim()
        ? focusedChallenge?.title ?? ''
        : draft.proposed_title;
    const isChallengeProposal =
      draft.proposal_type === 'challenge' || draft.proposal_type === 'challenge_update';
    return {
      ...draft,
      proposed_title: fallbackTitle,
      coi_statement: draft.coi_statement.trim() || 'None declared',
      challenge_milestone: isChallengeProposal
        ? draft.challenge_milestone?.trim() || undefined
        : undefined,
      challenge_status: undefined,
      challenge_owner: isChallengeProposal ? draft.proposer_name.trim() || undefined : undefined,
    };
  }, [draft, focusedChallenge?.title, isFocusedClaim]);

  const validation = useMemo(
    () => validateProposal(normalizedDraft, bundle.terminology_rules, knownIds),
    [normalizedDraft, bundle.terminology_rules, knownIds]
  );

  if (!shouldRender) return null;

  const markTouched = (field: string) =>
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));

  const showError = (field: string) =>
    attemptedSubmit || touched[field] ? validation.fieldErrors[field] : undefined;

  const toggleTargetId = (id: string) => {
    markTouched('target_problem_ids');
    setDraft((prev) => {
      const exists = prev.target_problem_ids.includes(id);
      const nextIds = exists
        ? prev.target_problem_ids.filter((x) => x !== id)
        : [...prev.target_problem_ids, id];
      return { ...prev, target_problem_ids: nextIds };
    });
  };

  const handleRestoreLockedTerms = () => {
    setDraft((prev) => ({
      ...prev,
      proposed_title: applyTerminologyFixes(prev.proposed_title, validation.terminology_alerts),
      proposed_description: applyTerminologyFixes(
        prev.proposed_description,
        validation.terminology_alerts
      ),
    }));
    onNotify(t('drawer.termsRestoredToast', 'Restored locked manuscript terminology in draft.'));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttemptedSubmit(true);
    setSubmitError(null);
    if (!validation.valid) {
      const hasAdvErr = Boolean(
        validation.fieldErrors.source_url ||
          validation.fieldErrors.source_verification ||
          validation.fieldErrors.ai_disclosure_details ||
          validation.fieldErrors.human_verification_steps ||
          validation.fieldErrors.coi_statement ||
          (isFocusedClaim && validation.fieldErrors.proposed_title)
      );
      if (hasAdvErr) setAdvancedOpen(true);
      return;
    }
    if (!turnstileToken) {
      setSubmitError(
        t('drawer.errTurnstile', 'Please complete the human verification challenge before submitting.')
      );
      return;
    }

    setSubmitting(true);
    try {
      const submittedName = normalizedDraft.proposer_name.trim();
      const isChallengeSubmission =
        normalizedDraft.proposal_type === 'challenge' ||
        normalizedDraft.proposal_type === 'challenge_update';
      const { id: _ignoreId, created_at: _ignoreCreated, ...payload } = normalizedDraft;
      await publicApi.submitProposal({
        ...payload,
        turnstile_token: turnstileToken,
      });
      setThankYouState({
        proposerName: submittedName,
        isChallenge: isChallengeSubmission,
      });
      setDraft((prev) => ({
        ...EMPTY_DRAFT,
        proposer_name: prev.proposer_name,
        coi_statement: prev.coi_statement || 'None declared',
      }));
      setTouched({});
      setAttemptedSubmit(false);
    } catch (err) {
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : t('drawer.errSubmit', 'Submission failed. Please check your connection.')
      );
    } finally {
      setSubmitting(false);
      setTurnstileNonce((n) => n + 1);
    }
  };

  const handleResetDraft = () => {
    setDraft({
      ...EMPTY_DRAFT,
      proposer_name: defaultAuthorName ?? '',
    });
    setTouched({});
    setAttemptedSubmit(false);
    setSubmitError(null);
    setThankYouState(null);
    setAdvancedOpen(false);
    onNotify(t('drawer.draftClearedToast', 'Proposal draft cleared.'));
  };

  const needsTargets = draft.proposal_type !== 'add';
  const isRetire = draft.proposal_type === 'retire';
  const isChallengeUpdate = draft.proposal_type === 'challenge_update';

  const modalHeading = isFocusedClaim
    ? t('drawer.claimTitle', 'Claim or Update Challenge')
    : t('drawer.onlineTitle', 'Submit Community Proposal');

  const thankYouDisplayName = thankYouState?.proposerName
    ? thankYouState.proposerName.length > 42
      ? `${thankYouState.proposerName.slice(0, 41)}…`
      : thankYouState.proposerName
    : '';

  return (
    <div className={`ed-modal-backdrop ${isClosing ? 'is-closing' : ''}`} onClick={onClose}>
      <section
        className={`ed-modal-card ${thankYouState ? 'is-thankyou' : ''} ${isClosing ? 'is-closing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={thankYouState ? undefined : modalHeading}
        aria-labelledby={thankYouState ? 'proposal-thankyou-title' : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        {thankYouState ? (
          <div className="ed-thankyou-card">
            <button
              type="button"
              className="ed-btn is-ghost is-sm ed-thankyou-close"
              onClick={onClose}
              aria-label={t('common.close', 'Close proposal drawer')}
            >
              <XIcon size={16} />
            </button>

            <div className="ed-thankyou-badge" aria-hidden="true">
              <svg
                width="30"
                height="30"
                viewBox="0 0 28 28"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M6.5 15.2 11.4 20 20.8 10"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M21.5 3.5 22.3 5.7 24.5 6.5 22.3 7.3 21.5 9.5 20.7 7.3 18.5 6.5 20.7 5.7Z"
                  fill="currentColor"
                />
              </svg>
            </div>

            <h2 id="proposal-thankyou-title" className="ed-thankyou-title">
              {thankYouDisplayName
                ? t('drawer.thankyou.titleNamed', 'Thank you for your contribution, {name}! 🎉', {
                    name: thankYouDisplayName,
                  })
                : t('drawer.thankyou.title', 'Thank you for your contribution! 🎉')}
            </h2>

            <p className="ed-thankyou-body">
              {thankYouState.isChallenge
                ? t(
                    'drawer.thankyou.bodyChallenge',
                    'Your challenge update has been received and queued for human editorial review. Review updates will be delivered directly to your inbox.'
                  )
                : t(
                    'drawer.thankyou.bodyProposal',
                    'Your proposal has been received and queued for human editorial review. Review updates will be delivered directly to your inbox.'
                  )}
            </p>

            <div className="ed-thankyou-steps" role="list">
              <span className="ed-thankyou-step is-done" role="listitem">
                <span className="ed-thankyou-step-dot is-done" aria-hidden="true">
                  <CheckIcon size={10} />
                </span>
                <span>{t('drawer.thankyou.stepReceived', 'Received')}</span>
              </span>
              <ChevronRightIcon size={12} className="ed-thankyou-step-arrow" />
              <span className="ed-thankyou-step is-current" role="listitem">
                <span className="ed-thankyou-step-dot is-current" aria-hidden="true" />
                <span>{t('drawer.thankyou.stepReview', 'Editorial Review')}</span>
              </span>
              <ChevronRightIcon size={12} className="ed-thankyou-step-arrow" />
              <span className="ed-thankyou-step" role="listitem">
                <span className="ed-thankyou-step-dot" aria-hidden="true" />
                <span>{t('drawer.thankyou.stepPublish', 'Inbox & Publish')}</span>
              </span>
            </div>

            <div className="ed-thankyou-actions">
              <button
                type="button"
                className="ed-btn is-primary ed-thankyou-done-btn"
                onClick={onClose}
                autoFocus
              >
                {t('drawer.thankyou.done', 'Done')}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="ed-drawer-head">
              <div>
                <span className="ed-section-label">
                  {prefill?.contextLabel || t('drawer.eyebrow', 'Community Proposal')}
                </span>
                <h2 className="ed-panel-title" style={{ marginTop: '4px' }}>
                  {modalHeading}
                </h2>
              </div>
              <div className="ed-inline">
                <button
                  type="button"
                  className="ed-btn is-ghost is-sm"
                  onClick={handleResetDraft}
                  title={t('common.clear', 'Reset draft')}
                >
                  <RotateCcwIcon size={13} />
                  <span>{t('common.clear', 'Clear')}</span>
                </button>
                <button
                  type="button"
                  className="ed-btn is-ghost is-sm"
                  onClick={onClose}
                  aria-label={t('common.close', 'Close proposal drawer')}
                >
                  <XIcon size={16} />
                </button>
              </div>
            </div>

            <form id="online-proposal-form" className="ed-drawer-body" onSubmit={handleSubmit} noValidate>
              {prefill?.feedbackNote && (
                <div className="ed-notice is-accent" style={{ whiteSpace: 'pre-wrap', alignItems: 'flex-start' }}>
                  <span>{prefill.feedbackNote}</span>
                </div>
              )}

          <p className="ed-small ed-muted" style={{ margin: 0, lineHeight: 1.55 }}>
            {isFocusedClaim
              ? t(
                  'drawer.claimIntro',
                  'Fill in what you want to update (owner/team or status). Submissions are reviewed by human editors before publication.'
                )
              : t(
                  'drawer.generalIntro',
                  'Fill in the core details below to submit a proposal. All community proposals are reviewed by human editors before publication.'
                )}
          </p>

          {isFocusedClaim && focusedChallenge ? (
            <div className="ed-claim-target">
              <div className="ed-between" style={{ gap: '8px', flexWrap: 'wrap' }}>
                <span className="ed-section-label">
                  {t('drawer.claimTargetLabel', 'Target Challenge')}
                </span>
                <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                  <span className="ed-mono ed-code">{focusedChallenge.id}</span>
                  {focusedChallenge.problem_ids.map((pid) => (
                    <span key={pid} className="ed-tag is-ink ed-mono">
                      {pid}
                    </span>
                  ))}
                </div>
              </div>
              <div style={{ fontSize: '14px', fontWeight: 500, lineHeight: 1.45 }}>
                {focusedChallenge.title}
              </div>
            </div>
          ) : (
            <>
              <div className="ed-field-row">
                <label className="ed-field" style={{ flex: '1 1 210px' }}>
                  {t('drawer.proposalType', 'Proposal Type')}
                  <select
                    className="ed-select"
                    value={draft.proposal_type}
                    onChange={(e) => {
                      const nextType = e.target.value as ProposalType;
                      setDraft((prev) => ({
                        ...prev,
                        proposal_type: nextType,
                        target_problem_ids: nextType === 'add' ? [] : prev.target_problem_ids,
                      }));
                    }}
                  >
                    <option value="revise">{t('drawer.type.revise', 'Revise existing Open Problem')}</option>
                    <option value="add">{t('drawer.type.add', 'Add new Open Problem')}</option>
                    <option value="merge">{t('drawer.type.merge', 'Merge Open Problems (≥ 2 IDs)')}</option>
                    <option value="split">{t('drawer.type.split', 'Split Open Problem')}</option>
                    <option value="retire">{t('drawer.type.retire', 'Retire Open Problem')}</option>
                    <option value="challenge">{t('drawer.type.challenge', 'Add Specific Challenge')}</option>
                    <option value="challenge_update">
                      {t('drawer.type.challenge_update', 'Claim / Update Specific Challenge')}
                    </option>
                  </select>
                </label>

                <label className="ed-field" style={{ flex: '1 1 170px' }}>
                  {t('drawer.category', 'Category')}
                  <select
                    className="ed-select"
                    value={draft.category}
                    onChange={(e) => setDraft({ ...draft, category: e.target.value as CategoryCode })}
                  >
                    {(Object.entries(bundle.categories) as Array<[CategoryCode, string]>).map(
                      ([code, name]) => (
                        <option key={code} value={code}>
                          {code} · {catLabel(code, name)}
                        </option>
                      )
                    )}
                  </select>
                </label>
              </div>

              {needsTargets && (
                <div className="ed-field">
                  <span>
                    {isChallengeUpdate
                      ? t('drawer.selectChallenge', 'Select Target Specific Challenge(s)')
                      : draft.proposal_type === 'merge'
                        ? t('drawer.selectMerge', 'Select Open Problems to Merge (pick at least 2)')
                        : t('drawer.selectProblem', 'Select Target Open Problem(s)')}
                  </span>
                  <div className="ed-picker">
                    {draft.target_problem_ids.length > 0 && (
                      <div className="ed-chip-row">
                        {draft.target_problem_ids.map((id) => (
                          <button
                            key={id}
                            type="button"
                            className="ed-tag is-ink ed-mono"
                            onClick={() => toggleTargetId(id)}
                            title="Click to remove"
                          >
                            <span>{id}</span>
                            <XIcon size={11} />
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="ed-search-wrap" style={{ maxWidth: 'none' }}>
                      <span className="ed-search-icon">
                        <SearchIcon size={14} />
                      </span>
                      <input
                        type="search"
                        className="ed-search-input"
                        value={pickerQuery}
                        onChange={(e) => setPickerQuery(e.target.value)}
                        placeholder={
                          isChallengeUpdate
                            ? t('drawer.filterChallenges', 'Filter challenges by ID or keyword...')
                            : t('drawer.filterProblems', 'Filter open problems by ID, § section, or title...')
                        }
                      />
                    </div>
                    <div className="ed-picker-list" role="listbox" aria-label="Target items">
                      {pickerPool.slice(0, 24).map((item) => {
                        const active = draft.target_problem_ids.includes(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className="ed-picker-option"
                            aria-pressed={active}
                            onClick={() => toggleTargetId(item.id)}
                          >
                            <span className="ed-mono ed-code" style={{ flexShrink: 0 }}>
                              {item.id}
                            </span>
                            <span
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {item.title}
                            </span>
                          </button>
                        );
                      })}
                      {pickerPool.length === 0 && (
                        <span className="ed-small ed-faint" style={{ padding: '6px 8px' }}>
                          {t('drawer.noMatching', 'No matching agenda items.')}
                        </span>
                      )}
                    </div>
                  </div>
                  {showError('target_problem_ids') && (
                    <span className="ed-field-error">{showError('target_problem_ids')}</span>
                  )}
                </div>
              )}

              <label className="ed-field">
                {isRetire
                  ? t('drawer.retireSummary', 'Retirement Summary (optional)')
                  : t('drawer.proposedTitle', 'Proposed Title')}
                <input
                  type="text"
                  className="ed-input"
                  value={draft.proposed_title}
                  onBlur={() => markTouched('proposed_title')}
                  onChange={(e) => setDraft({ ...draft, proposed_title: e.target.value })}
                  placeholder={t('drawer.titlePlaceholder', 'Concise, clear title...')}
                />
                {showError('proposed_title') && (
                  <span className="ed-field-error">{showError('proposed_title')}</span>
                )}
              </label>
            </>
          )}

          {(draft.proposal_type === 'add' || draft.proposal_type === 'challenge') && (
            <label className="ed-field">
              {t('drawer.proposedDesc', 'Description (optional)')}
              <textarea
                className="ed-textarea"
                value={draft.proposed_description}
                onChange={(e) => setDraft({ ...draft, proposed_description: e.target.value })}
                placeholder={t(
                  'drawer.descPlaceholder',
                  'Briefly describe the research question, core obstacle, and practical relevance...'
                )}
              />
            </label>
          )}

          {(draft.proposal_type === 'challenge' || draft.proposal_type === 'challenge_update') && (
            <label className="ed-field">
              {t('drawer.firstMilestone', 'First Milestone (optional)')}
              <textarea
                className="ed-textarea"
                style={{ minHeight: '76px' }}
                value={draft.challenge_milestone ?? ''}
                onChange={(e) => setDraft({ ...draft, challenge_milestone: e.target.value })}
                placeholder={t(
                  'drawer.firstMilestonePlaceholder',
                  'Describe the first concrete, verifiable deliverable for this challenge...'
                )}
              />
            </label>
          )}

          <TerminologyAlertsPanel
            alerts={validation.terminology_alerts}
            onFixTerms={handleRestoreLockedTerms}
            fixLabel={t('term.autoRestore', 'Auto-restore locked terms')}
          />

          {draft.proposal_type !== 'add' && draft.proposal_type !== 'challenge' && (
            <label className="ed-field">
              {t('drawer.whyChanged', 'Reason for Change (required, ≥ 15 chars)')}
              <textarea
                className="ed-textarea"
                value={draft.why_changed}
                onBlur={() => markTouched('why_changed')}
                onChange={(e) => setDraft({ ...draft, why_changed: e.target.value })}
                placeholder={t(
                  'drawer.whyPlaceholder',
                  'Briefly explain your suggested edit, claim plan, or what should be clarified...'
                )}
              />
              {showError('why_changed') && (
                <span className="ed-field-error">{showError('why_changed')}</span>
              )}
            </label>
          )}

          <label className="ed-field">
            {t('drawer.author', 'Your Name / Team (required)')}
            <input
              type="text"
              className="ed-input"
              value={draft.proposer_name}
              onBlur={() => markTouched('proposer_name')}
              onChange={(e) => setDraft({ ...draft, proposer_name: e.target.value })}
              placeholder={t('drawer.authorPlaceholder', 'Name, affiliation, or ORCID')}
            />
            {showError('proposer_name') && (
              <span className="ed-field-error">{showError('proposer_name')}</span>
            )}
          </label>

          <div className="ed-disclosure">
            <button
              type="button"
              className="ed-disclosure-trigger"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((v) => !v)}
            >
              <span>
                {isFocusedClaim
                  ? t(
                      'drawer.advancedToggle',
                      'Optional details (wording edits, source link, COI & AI note)'
                    )
                  : t(
                      'drawer.advancedToggleGeneral',
                      'Optional details (change summary, source link, COI & AI note)'
                    )}
              </span>
              <span className="ed-inline ed-faint ed-small" style={{ gap: '6px' }}>
                {!advancedOpen && (
                  <span>
                    {t('drawer.advancedSummaryDefault', 'Defaults filled automatically')}
                  </span>
                )}
                <ChevronDownIcon
                  size={14}
                  className={`ed-disclosure-chevron ${advancedOpen ? 'is-open' : ''}`}
                />
              </span>
            </button>

            {advancedOpen && (
              <div className="ed-disclosure-body">
                {isFocusedClaim && (
                  <label className="ed-field">
                    {t('drawer.editChallengeTitle', 'Suggest Revised Challenge Title (optional)')}
                    <input
                      type="text"
                      className="ed-input"
                      value={draft.proposed_title}
                      onBlur={() => markTouched('proposed_title')}
                      onChange={(e) => setDraft({ ...draft, proposed_title: e.target.value })}
                      placeholder={t('drawer.titlePlaceholder', 'Concise, clear title...')}
                    />
                    {showError('proposed_title') && (
                      <span className="ed-field-error">{showError('proposed_title')}</span>
                    )}
                  </label>
                )}

                <label className="ed-field">
                  {t('drawer.whatChanged', 'Short Change Summary (optional)')}
                  <input
                    type="text"
                    className="ed-input"
                    value={draft.what_changed}
                    onChange={(e) => setDraft({ ...draft, what_changed: e.target.value })}
                    placeholder={t(
                      'drawer.whatPlaceholder',
                      'e.g. Refine wording or update owner / status'
                    )}
                  />
                </label>

                <label className="ed-check-row">
                  <input
                    type="checkbox"
                    checked={draft.is_original_synthesis}
                    onChange={(e) =>
                      setDraft({ ...draft, is_original_synthesis: e.target.checked })
                    }
                  />
                  <span>
                    {t(
                      'drawer.originalSynth',
                      'No new external source URL needed (e.g. claiming, wording edit, or synthesis)'
                    )}
                  </span>
                </label>

                {!draft.is_original_synthesis && (
                  <div className="ed-field-row">
                    <label className="ed-field" style={{ flex: '1 1 220px' }}>
                      {t('drawer.sourceUrl', 'Public Source URL (https://)')}
                      <input
                        type="url"
                        className="ed-input"
                        value={draft.source_url}
                        onBlur={() => markTouched('source_url')}
                        onChange={(e) => setDraft({ ...draft, source_url: e.target.value })}
                        placeholder="https://arxiv.org/abs/..."
                      />
                      {showError('source_url') && (
                        <span className="ed-field-error">{showError('source_url')}</span>
                      )}
                    </label>
                    <label className="ed-field" style={{ flex: '1 1 220px' }}>
                      {t('drawer.sourceNote', 'Source Verification Note')}
                      <input
                        type="text"
                        className="ed-input"
                        value={draft.source_verification}
                        onBlur={() => markTouched('source_verification')}
                        onChange={(e) => setDraft({ ...draft, source_verification: e.target.value })}
                        placeholder={t('drawer.sourceNotePlaceholder', 'Section / page checked')}
                      />
                      {showError('source_verification') && (
                        <span className="ed-field-error">{showError('source_verification')}</span>
                      )}
                    </label>
                  </div>
                )}

                <label className="ed-check-row">
                  <input
                    type="checkbox"
                    checked={draft.used_ai_assistance}
                    onChange={(e) => setDraft({ ...draft, used_ai_assistance: e.target.checked })}
                  />
                  <span>
                    {t('drawer.usedAi', 'AI assistance was used in drafting (check to disclose)')}
                  </span>
                </label>

                {draft.used_ai_assistance && (
                  <div className="ed-field-row">
                    <label className="ed-field" style={{ flex: '1 1 220px' }}>
                      {t('drawer.aiDetails', 'AI Assistance Disclosure')}
                      <input
                        type="text"
                        className="ed-input"
                        value={draft.ai_disclosure_details}
                        onBlur={() => markTouched('ai_disclosure_details')}
                        onChange={(e) =>
                          setDraft({ ...draft, ai_disclosure_details: e.target.value })
                        }
                        placeholder={t('drawer.aiDetailsPlaceholder', 'Model name and role...')}
                      />
                      {showError('ai_disclosure_details') && (
                        <span className="ed-field-error">{showError('ai_disclosure_details')}</span>
                      )}
                    </label>
                    <label className="ed-field" style={{ flex: '1 1 220px' }}>
                      {t('drawer.humanVerify', 'Human Verification Steps')}
                      <input
                        type="text"
                        className="ed-input"
                        value={draft.human_verification_steps}
                        onBlur={() => markTouched('human_verification_steps')}
                        onChange={(e) =>
                          setDraft({ ...draft, human_verification_steps: e.target.value })
                        }
                        placeholder={t(
                          'drawer.humanVerifyPlaceholder',
                          'How you checked terminology and citations...'
                        )}
                      />
                      {showError('human_verification_steps') && (
                        <span className="ed-field-error">
                          {showError('human_verification_steps')}
                        </span>
                      )}
                    </label>
                  </div>
                )}

                <label className="ed-field">
                  {t('drawer.coi', 'Conflict of Interest (COI)')}
                  <input
                    type="text"
                    className="ed-input"
                    value={draft.coi_statement}
                    onBlur={() => markTouched('coi_statement')}
                    onChange={(e) => setDraft({ ...draft, coi_statement: e.target.value })}
                  />
                  {showError('coi_statement') && (
                    <span className="ed-field-error">{showError('coi_statement')}</span>
                  )}
                </label>
              </div>
            )}
          </div>

          <div className="ed-field">
            <span>{t('drawer.humanCheck', 'Human Verification')}</span>
            <TurnstileWidget
              action="proposal_submit"
              resetNonce={turnstileNonce}
              onTokenChange={setTurnstileToken}
            />
          </div>

          {submitError && <div className="ed-notice is-accent">{submitError}</div>}
        </form>

            <div className="ed-drawer-foot">
              <span className="ed-small ed-faint">
                {t('drawer.footOnline', 'Reviewed by human editors before publication')}
              </span>
              <div className="ed-inline">
                <button type="button" className="ed-btn" onClick={onClose}>
                  {t('common.close', 'Close')}
                </button>
                <button
                  type="submit"
                  form="online-proposal-form"
                  className="ed-btn is-primary"
                  disabled={submitting}
                >
                  {submitting
                    ? t('drawer.submitting', 'Submitting…')
                    : t('drawer.submitOnline', 'Submit for Review')}
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
