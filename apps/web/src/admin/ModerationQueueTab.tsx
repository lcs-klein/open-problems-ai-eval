import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  checkTerminology,
  type AuthUser,
  type CategoryCode,
  type ModerationQueueResponse,
  type OpenProblem,
  type ProposalHistoryResponse,
  type ProposalModerationStatus,
  type StoredProposal,
  type TerminologyRule,
} from '@opae/core';
import {
  ArrowUpRightIcon,
  CheckIcon,
  ChevronRightIcon,
  RUBRIC_SHORT,
  SearchIcon,
  TerminologyAlertsPanel,
  TrashIcon,
  XIcon,
  applyTerminologyFixes,
  useBodyScrollLock,
} from '@opae/ui';
import { ApiError, adminApi } from '../api/client';

type ProcessedStatusFilter =
  | 'all'
  | 'approved'
  | 'approved_manual'
  | 'applied'
  | 'rejected'
  | 'deferred'
  | 'needs_revision'
  | 'spam';

function getProposalStatusMeta(status: ProposalModerationStatus): { label: string; tagClass: string } {
  switch (status) {
    case 'approved':
      return { label: 'Published', tagClass: 'is-add' };
    case 'approved_manual':
      return { label: 'Approved', tagClass: 'is-add' };
    case 'applied':
      return { label: 'Applied', tagClass: 'is-add' };
    case 'rejected':
      return { label: 'Rejected', tagClass: 'is-del' };
    case 'deferred':
      return { label: 'Deferred', tagClass: 'is-ink' };
    case 'needs_revision':
      return { label: 'Needs Revision', tagClass: 'is-accent' };
    case 'spam':
      return { label: 'Spam', tagClass: 'is-del' };
    case 'pending':
    default:
      return { label: 'Pending', tagClass: 'is-accent' };
  }
}

function getAuditActionMeta(action: string): { label: string; tone: string } {
  switch (action) {
    case 'proposal.approve_publish':
      return { label: 'Published Live', tone: 'is-add' };
    case 'proposal.approved_manual':
      return { label: 'Approved (Manual Edit)', tone: 'is-add' };
    case 'proposal.applied':
      return { label: 'Applied to CMS', tone: 'is-add' };
    case 'proposal.rejected':
      return { label: 'Rejected', tone: 'is-del' };
    case 'proposal.deferred':
      return { label: 'Deferred', tone: 'is-ink' };
    case 'proposal.needs_revision':
      return { label: 'Revision Requested', tone: 'is-accent' };
    case 'proposal.spam':
      return { label: 'Marked Spam', tone: 'is-del' };
    case 'proposal.delete':
      return { label: 'Deleted', tone: 'is-del' };
    default:
      return { label: action, tone: '' };
  }
}

function safeParseJsonObj(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function formatUtcTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  return iso.slice(0, 16).replace('T', ' ');
}

function formatUtcTimestampSeconds(iso?: string | null): string {
  if (!iso) return '—';
  return iso.slice(0, 19).replace('T', ' ');
}

export const ModerationQueueTab: React.FC<{
  user: AuthUser;
  queue: ModerationQueueResponse;
  categories: Record<CategoryCode, string>;
  terminologyRules: TerminologyRule[];
  openProblems: OpenProblem[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
  onJumpToCms?: (proposal: StoredProposal, targetId?: string) => void;
}> = ({
  user,
  queue,
  categories,
  terminologyRules,
  openProblems,
  onRefresh,
  onNotify,
  onJumpToCms,
}) => {
  const [queueFilter, setQueueFilter] = useState<'pending' | 'approved_manual' | 'needs_revision'>(
    'pending'
  );
  const [reviewScope, setReviewScope] = useState<'pending' | 'all'>('pending');
  const [processedStatusFilter, setProcessedStatusFilter] = useState<ProcessedStatusFilter>('all');
  const [processedSearch, setProcessedSearch] = useState('');

  const [activePublish, setActivePublish] = useState<StoredProposal | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Processed proposal detail drawer state
  const [activeDetail, setActiveDetail] = useState<StoredProposal | null>(null);
  const [detailHistory, setDetailHistory] = useState<ProposalHistoryResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailReqSeq = useRef(0);

  // Publish modal state
  const [pubTitle, setPubTitle] = useState('');
  const [pubDesc, setPubDesc] = useState('');
  const [pubCategory, setPubCategory] = useState<CategoryCode>('F');
  const [pubNewId, setPubNewId] = useState('');
  const [pubScores, setPubScores] = useState<number[]>([3, 3, 3, 3, 3]);
  const [pubChallengeOwner, setPubChallengeOwner] = useState('');
  const [pubChallengeMilestone, setPubChallengeMilestone] = useState('');
  const [pubRationale, setPubRationale] = useState('');
  const [pubDissent, setPubDissent] = useState('');
  const [pubAllowCjk, setPubAllowCjk] = useState(false);
  const [pubError, setPubError] = useState<string | null>(null);
  const [pubNeedsCjkConfirm, setPubNeedsCjkConfirm] = useState(false);

  // Approve (manual edit) / mark applied / reject / request revision / defer inline state
  const [decidingProposal, setDecidingProposal] = useState<{
    proposal: StoredProposal;
    status: 'approved_manual' | 'applied' | 'needs_revision' | 'deferred' | 'rejected' | 'spam';
  } | null>(null);
  const [decideReason, setDecideReason] = useState('');
  const [decidePublic, setDecidePublic] = useState(false);
  const [decideNotifySubmitter, setDecideNotifySubmitter] = useState(false);

  useBodyScrollLock(Boolean(activePublish || decidingProposal || activeDetail));

  const closeDetailDrawer = () => {
    detailReqSeq.current += 1;
    setActiveDetail(null);
    setDetailHistory(null);
    setDetailError(null);
    setDetailLoading(false);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (activePublish) {
        setActivePublish(null);
      } else if (decidingProposal) {
        setDecidingProposal(null);
      } else if (activeDetail) {
        closeDetailDrawer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePublish, decidingProposal, activeDetail]);

  const loadProposalHistory = async (proposal: StoredProposal) => {
    const reqId = ++detailReqSeq.current;
    setDetailLoading(true);
    setDetailError(null);
    setDetailHistory(null);
    try {
      const res = await adminApi.getProposalHistory(proposal.id);
      if (detailReqSeq.current !== reqId) return;
      setDetailHistory(res);
      setActiveDetail(res.proposal);
    } catch (err) {
      if (detailReqSeq.current !== reqId) return;
      setDetailError(err instanceof ApiError ? err.message : 'Failed to load processing history.');
    } finally {
      if (detailReqSeq.current === reqId) {
        setDetailLoading(false);
      }
    }
  };

  const openDetailDrawer = (p: StoredProposal) => {
    setActiveDetail(p);
    void loadProposalHistory(p);
  };

  const openPublishModal = (p: StoredProposal) => {
    const existingTarget = openProblems.find((op) => op.id === p.target_problem_ids[0]);
    closeDetailDrawer();
    setActivePublish(p);
    setPubTitle(p.proposed_title || existingTarget?.title || '');
    setPubDesc(p.proposed_description || existingTarget?.description || '');
    setPubCategory(p.category);
    setPubNewId(
      p.proposal_type === 'add'
        ? `H.${p.category}${Date.now().toString(36).slice(-2).toUpperCase()}`
        : p.proposal_type === 'merge'
          ? p.target_problem_ids[0] || ''
          : ''
    );
    setPubScores(existingTarget?.scores ? [...existingTarget.scores] : [3, 3, 3, 3, 3]);
    setPubChallengeOwner(p.challenge_owner || '');
    setPubChallengeMilestone(p.challenge_milestone || '');
    setPubRationale(p.why_changed || '');
    setPubDissent('');
    setPubAllowCjk(false);
    setPubNeedsCjkConfirm(false);
    setPubError(null);
  };

  const openDecideModal = (
    p: StoredProposal,
    status: 'approved_manual' | 'applied' | 'needs_revision' | 'deferred' | 'rejected' | 'spam'
  ) => {
    closeDetailDrawer();
    setDecidingProposal({ proposal: p, status });
    setDecideReason('');
    setDecidePublic(false);
    setDecideNotifySubmitter(false);
  };

  const liveTermAlerts = useMemo(
    () => checkTerminology(`${pubTitle} ${pubDesc}`, terminologyRules),
    [pubTitle, pubDesc, terminologyRules]
  );

  const handleConfirmPublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePublish) return;
    setPubError(null);
    setBusyId(activePublish.id);
    try {
      const res = await adminApi.publishProposal(activePublish.id, {
        title: pubTitle,
        description: pubDesc,
        category: pubCategory,
        new_id: pubNewId.trim() || undefined,
        scores: pubScores,
        challenge_owner: pubChallengeOwner || undefined,
        challenge_milestone: pubChallengeMilestone || undefined,
        rationale: pubRationale,
        minority_dissent: pubDissent.trim() || undefined,
        allow_cjk: pubAllowCjk,
      });
      setActivePublish(null);
      await onRefresh();
      onNotify(
        `Published ${activePublish.id} live! Decision ${res.decision_id} (${res.affected_ids.join(', ')}).`
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setPubError(err.message);
        if (err.warnings?.some((w) => w.includes('CJK'))) {
          setPubNeedsCjkConfirm(true);
        }
      } else {
        setPubError('Failed to publish proposal.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDecide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decidingProposal) return;
    const { proposal, status } = decidingProposal;
    const notifySubmitter = status === 'applied' ? decideNotifySubmitter : undefined;
    setBusyId(proposal.id);
    try {
      await adminApi.decideProposal(proposal.id, {
        status,
        rationale: decideReason.trim() || undefined,
        record_public_decision:
          status === 'rejected' || status === 'deferred' ? decidePublic : undefined,
        notify_submitter: notifySubmitter,
      });
      setDecidingProposal(null);
      setDecideReason('');
      setDecidePublic(false);
      setDecideNotifySubmitter(false);
      await onRefresh();
      if (status === 'approved_manual') {
        onNotify(
          `Proposal ${proposal.id} approved and submitter notified. Ready for manual CMS update.`
        );
      } else if (status === 'applied') {
        onNotify(
          `Proposal ${proposal.id} marked as applied${notifySubmitter ? ' and submitter notified' : ''}.`
        );
      } else {
        onNotify(`Proposal marked ${status}.`);
      }
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : 'Action failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleModerateReview = async (id: string, status: 'approved' | 'rejected' | 'spam') => {
    let notes: string | undefined;
    if (status === 'rejected') {
      const input = window.prompt('Optional rejection reason / feedback (sent to reviewer inbox):');
      if (input === null) return;
      notes = input.trim() || undefined;
    }
    setBusyId(id);
    try {
      await adminApi.moderateReview(id, status, notes);
      await onRefresh();
      onNotify(
        status === 'approved'
          ? `Peer review ${id} approved and published live.`
          : `Peer review ${id} marked ${status}.`
      );
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : 'Failed to moderate review.');
    } finally {
      setBusyId(null);
    }
  };

  const handleHardDelete = async (kind: 'proposal' | 'review', id: string) => {
    if (!window.confirm(`Permanently delete ${kind} ${id}? This is logged in the audit trail.`)) {
      return;
    }
    setBusyId(id);
    try {
      if (kind === 'proposal') {
        await adminApi.deleteProposal(id);
        if (activeDetail?.id === id) {
          closeDetailDrawer();
        }
      } else {
        await adminApi.deleteReview(id);
      }
      await onRefresh();
      onNotify(`Deleted ${kind} ${id}.`);
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : 'Delete failed.');
    } finally {
      setBusyId(null);
    }
  };

  const activeQueueProposals = useMemo(
    () => queue.proposals.filter((p) => p.moderation_status === queueFilter),
    [queue.proposals, queueFilter]
  );

  const visibleReviews = useMemo(
    () =>
      reviewScope === 'all'
        ? queue.reviews
        : queue.reviews.filter((r) => r.moderation_status === 'pending'),
    [queue.reviews, reviewScope]
  );

  const approvedManualCount = useMemo(
    () => queue.proposals.filter((p) => p.moderation_status === 'approved_manual').length,
    [queue.proposals]
  );

  const needsRevisionCount = useMemo(
    () => queue.proposals.filter((p) => p.moderation_status === 'needs_revision').length,
    [queue.proposals]
  );

  const processedProposals = useMemo(() => {
    return queue.proposals
      .filter((p) => p.moderation_status !== 'pending')
      .sort((a, b) => {
        const ta = a.reviewed_at || a.created_at;
        const tb = b.reviewed_at || b.created_at;
        return tb.localeCompare(ta);
      });
  }, [queue.proposals]);

  const processedCounts = useMemo(() => {
    const counts = {
      all: processedProposals.length,
      approved: 0,
      approved_manual: 0,
      applied: 0,
      rejected: 0,
      deferred: 0,
      needs_revision: 0,
      spam: 0,
    };
    for (const p of processedProposals) {
      if (p.moderation_status === 'approved') counts.approved++;
      else if (p.moderation_status === 'approved_manual') counts.approved_manual++;
      else if (p.moderation_status === 'applied') counts.applied++;
      else if (p.moderation_status === 'rejected') counts.rejected++;
      else if (p.moderation_status === 'deferred') counts.deferred++;
      else if (p.moderation_status === 'needs_revision') counts.needs_revision++;
      else if (p.moderation_status === 'spam') counts.spam++;
    }
    return counts;
  }, [processedProposals]);

  const filteredProcessedProposals = useMemo(() => {
    const q = processedSearch.trim().toLowerCase();
    return processedProposals.filter((p) => {
      if (processedStatusFilter !== 'all' && p.moderation_status !== processedStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.id.toLowerCase().includes(q) ||
        (p.proposed_title || '').toLowerCase().includes(q) ||
        p.proposer_name.toLowerCase().includes(q) ||
        (p.reviewed_by_name || '').toLowerCase().includes(q) ||
        (p.review_notes || '').toLowerCase().includes(q) ||
        p.target_problem_ids.some((tid) => tid.toLowerCase().includes(q))
      );
    });
  }, [processedProposals, processedStatusFilter, processedSearch]);

  const detailProposal = activeDetail ? (detailHistory?.proposal ?? activeDetail) : null;

  return (
    <div className="ed-stack">
      <div className="ed-between" style={{ flexWrap: 'wrap', gap: '10px' }}>
        <div className="ed-chip-row">
          <button
            type="button"
            className="ed-chip"
            aria-pressed={queueFilter === 'pending'}
            onClick={() => setQueueFilter('pending')}
          >
            Pending Review ({queue.counts.pending_proposals + queue.counts.pending_reviews})
          </button>
          <button
            type="button"
            className="ed-chip"
            aria-pressed={queueFilter === 'approved_manual'}
            onClick={() => setQueueFilter('approved_manual')}
          >
            Approved · Pending Edit ({approvedManualCount})
          </button>
          <button
            type="button"
            className="ed-chip"
            aria-pressed={queueFilter === 'needs_revision'}
            onClick={() => setQueueFilter('needs_revision')}
          >
            Needs Revision ({needsRevisionCount})
          </button>
        </div>
        <span className="ed-small ed-faint">
          Signed in as <strong>{user.display_name}</strong> ({user.role})
        </span>
      </div>

      {/* 1. Community Proposals (Active Queue) */}
      <div key={queueFilter} className="ed-stack ed-substage-enter">
        <section className="ed-panel ed-stack" style={{ gap: '12px' }}>
          <h2 className="ed-panel-title">
            Community Proposals ({activeQueueProposals.length})
          </h2>

          {activeQueueProposals.length === 0 ? (
            <div className="ed-empty">
              No proposals in the &ldquo;
              {queueFilter === 'pending'
                ? 'pending'
                : queueFilter === 'approved_manual'
                  ? 'approved · pending edit'
                  : 'needs revision'}
              &rdquo; queue.
            </div>
          ) : (
            <div className="ed-card-list">
              {activeQueueProposals.map((p) => {
                const statusMeta = getProposalStatusMeta(p.moderation_status);
                return (
                  <div key={p.id} className="ed-lineage-box" style={{ gap: '8px' }}>
                    <div className="ed-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
                      <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                        <span className="ed-mono ed-code">{p.id}</span>
                        <span className={`ed-tag ${statusMeta.tagClass}`}>{statusMeta.label}</span>
                        <span className="ed-tag is-ink">{p.proposal_type}</span>
                        <span className="ed-tag">{p.category}</span>
                        {p.target_problem_ids.map((tid) => (
                          <span key={tid} className="ed-tag ed-mono">
                            {tid}
                          </span>
                        ))}
                        <span className="ed-small ed-faint">
                          by <strong>{p.proposer_name}</strong> · {formatUtcTimestamp(p.created_at)}
                        </span>
                      </div>

                      <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                        {p.moderation_status === 'approved_manual' ? (
                          <>
                            {onJumpToCms && (
                              <button
                                type="button"
                                className="ed-btn is-sm"
                                onClick={() => onJumpToCms(p)}
                              >
                                <ArrowUpRightIcon size={13} />
                                <span>
                                  {p.proposal_type === 'add'
                                    ? 'New Problem in CMS'
                                    : p.proposal_type === 'challenge'
                                      ? 'New Challenge in CMS'
                                      : p.target_problem_ids[0]
                                        ? `Open ${p.target_problem_ids[0]} in CMS`
                                        : 'Open in CMS'}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              className="ed-btn is-primary is-sm"
                              disabled={busyId === p.id}
                              onClick={() => openDecideModal(p, 'applied')}
                            >
                              <CheckIcon size={13} />
                              <span>Mark as Applied</span>
                            </button>
                            <button
                              type="button"
                              className="ed-btn is-sm"
                              onClick={() => openDetailDrawer(p)}
                            >
                              View History
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="ed-btn is-primary is-sm"
                              disabled={busyId === p.id}
                              onClick={() => openPublishModal(p)}
                            >
                              <CheckIcon size={13} />
                              <span>Review &amp; Publish Live</span>
                            </button>
                            <button
                              type="button"
                              className="ed-btn is-sm"
                              disabled={busyId === p.id}
                              onClick={() => openDecideModal(p, 'approved_manual')}
                            >
                              <CheckIcon size={13} />
                              <span>Approve</span>
                            </button>
                            {p.moderation_status === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  className="ed-btn is-sm"
                                  disabled={busyId === p.id}
                                  onClick={() => openDecideModal(p, 'needs_revision')}
                                >
                                  Request Revision
                                </button>
                                <button
                                  type="button"
                                  className="ed-btn is-sm"
                                  disabled={busyId === p.id}
                                  onClick={() => openDecideModal(p, 'deferred')}
                                >
                                  Defer
                                </button>
                                <button
                                  type="button"
                                  className="ed-btn is-del-outline is-sm"
                                  disabled={busyId === p.id}
                                  onClick={() => openDecideModal(p, 'rejected')}
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            {p.moderation_status === 'needs_revision' && (
                              <button
                                type="button"
                                className="ed-btn is-sm"
                                onClick={() => openDetailDrawer(p)}
                              >
                                View History
                              </button>
                            )}
                          </>
                        )}
                        {user.role === 'admin' && (
                          <button
                            type="button"
                            className="ed-btn is-ghost is-sm"
                            title="Admin delete"
                            disabled={busyId === p.id}
                            onClick={() => void handleHardDelete('proposal', p.id)}
                          >
                            <TrashIcon size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    {p.proposed_title && <strong style={{ fontSize: '14.5px' }}>{p.proposed_title}</strong>}
                    {p.proposed_description && <p className="ed-small">{p.proposed_description}</p>}
                    <p className="ed-small ed-muted">
                      <strong>Why:</strong> {p.why_changed}
                    </p>
                    {p.review_notes && p.moderation_status === 'needs_revision' && (
                      <p className="ed-small ed-muted">
                        <strong>Revision notes:</strong> {p.review_notes}
                      </p>
                    )}
                    {p.review_notes && p.moderation_status === 'approved_manual' && (
                      <p className="ed-small ed-muted">
                        <strong>Approval notes:</strong> {p.review_notes}
                      </p>
                    )}
                    <div className="ed-inline ed-small ed-faint" style={{ flexWrap: 'wrap', gap: '12px' }}>
                      <span>COI: {p.coi_statement}</span>
                      {p.source_url && (
                        <a href={p.source_url} target="_blank" rel="noreferrer noopener">
                          Source Link ↗
                        </a>
                      )}
                      {p.used_ai_assistance && (
                        <span className="ed-tag is-accent">AI Assisted: {p.ai_disclosure_details}</span>
                      )}
                      {p.terminology_alerts.length > 0 && (
                        <span className="ed-tag is-accent">
                          {p.terminology_alerts.length} Terminology Alert(s)
                        </span>
                      )}
                      {p.reviewed_by_name && (
                        <span>
                          Reviewed by {p.reviewed_by_name} ({p.reviewed_at?.slice(0, 10)})
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 2. Community Peer Reviews */}
      <section className="ed-panel ed-stack" style={{ gap: '12px' }}>
        <div className="ed-between" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <h2 className="ed-panel-title">
            Community Peer Reviews ({visibleReviews.length})
          </h2>
          <div className="ed-chip-row">
            <button
              type="button"
              className="ed-chip"
              aria-pressed={reviewScope === 'pending'}
              onClick={() => setReviewScope('pending')}
            >
              Pending ({queue.counts.pending_reviews})
            </button>
            <button
              type="button"
              className="ed-chip"
              aria-pressed={reviewScope === 'all'}
              onClick={() => setReviewScope('all')}
            >
              All History ({queue.counts.total_reviews})
            </button>
          </div>
        </div>

        {visibleReviews.length === 0 ? (
          <div className="ed-empty">
            {reviewScope === 'pending'
              ? 'No peer reviews in the "pending" queue.'
              : 'No peer reviews recorded yet.'}
          </div>
        ) : (
          <div className="ed-card-list">
            {visibleReviews.map((r) => (
              <div key={r.id} className="ed-lineage-box" style={{ gap: '8px' }}>
                <div className="ed-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
                  <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                    <span className="ed-mono ed-code">{r.id}</span>
                    <span
                      className={`ed-tag ${
                        r.moderation_status === 'approved'
                          ? 'is-add'
                          : r.moderation_status === 'pending'
                            ? 'is-accent'
                            : 'is-del'
                      }`}
                    >
                      {r.moderation_status}
                    </span>
                    <span className="ed-tag is-ink ed-mono">{r.target_id}</span>
                    <span className="ed-tag">{r.stance}</span>
                    <strong className="ed-small">{r.reviewer_name}</strong>
                    <span className="ed-small ed-faint ed-mono">{r.created_at.slice(0, 10)}</span>
                  </div>

                  <div className="ed-inline">
                    {r.moderation_status !== 'approved' && (
                      <button
                        type="button"
                        className="ed-btn is-primary is-sm"
                        disabled={busyId === r.id}
                        onClick={() => void handleModerateReview(r.id, 'approved')}
                      >
                        <CheckIcon size={13} />
                        <span>Approve &amp; Publish</span>
                      </button>
                    )}
                    {r.moderation_status === 'pending' && (
                      <button
                        type="button"
                        className="ed-btn is-del-outline is-sm"
                        disabled={busyId === r.id}
                        onClick={() => void handleModerateReview(r.id, 'rejected')}
                      >
                        Reject
                      </button>
                    )}
                    {user.role === 'admin' && (
                      <button
                        type="button"
                        className="ed-btn is-ghost is-sm"
                        disabled={busyId === r.id}
                        onClick={() => void handleHardDelete('review', r.id)}
                      >
                        <TrashIcon size={13} />
                      </button>
                    )}
                  </div>
                </div>
                <p className="ed-small ed-muted">{r.summary}</p>
                {r.reviewed_by_name && (
                  <div className="ed-small ed-faint">
                    Reviewed by <strong>{r.reviewed_by_name}</strong> ({formatUtcTimestamp(r.reviewed_at)})
                    {r.review_notes ? ` · ${r.review_notes}` : ''}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Processed Proposals (Always Visible Archive & Audit History) */}
      <section className="ed-panel ed-stack" style={{ gap: '12px' }}>
        <div className="ed-between" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <h2 className="ed-panel-title">
              Processed Proposals ({processedProposals.length})
            </h2>
            <p className="ed-small ed-faint" style={{ marginTop: '2px' }}>
              Click any row to inspect full submission details and complete moderation history.
            </p>
          </div>

          <div className="ed-search-wrap" style={{ maxWidth: '280px' }}>
            <span className="ed-search-icon">
              <SearchIcon size={14} />
            </span>
            <input
              type="search"
              className="ed-search-input"
              value={processedSearch}
              onChange={(e) => setProcessedSearch(e.target.value)}
              placeholder="Filter by ID, title, proposer, reviewer…"
            />
          </div>
        </div>

        <div className="ed-chip-row">
          <button
            type="button"
            className="ed-chip"
            aria-pressed={processedStatusFilter === 'all'}
            onClick={() => setProcessedStatusFilter('all')}
          >
            All ({processedCounts.all})
          </button>
          <button
            type="button"
            className="ed-chip"
            aria-pressed={processedStatusFilter === 'approved'}
            onClick={() => setProcessedStatusFilter('approved')}
          >
            Published ({processedCounts.approved})
          </button>
          <button
            type="button"
            className="ed-chip"
            aria-pressed={processedStatusFilter === 'approved_manual'}
            onClick={() => setProcessedStatusFilter('approved_manual')}
          >
            Approved ({processedCounts.approved_manual})
          </button>
          <button
            type="button"
            className="ed-chip"
            aria-pressed={processedStatusFilter === 'applied'}
            onClick={() => setProcessedStatusFilter('applied')}
          >
            Applied ({processedCounts.applied})
          </button>
          <button
            type="button"
            className="ed-chip"
            aria-pressed={processedStatusFilter === 'rejected'}
            onClick={() => setProcessedStatusFilter('rejected')}
          >
            Rejected ({processedCounts.rejected})
          </button>
          <button
            type="button"
            className="ed-chip"
            aria-pressed={processedStatusFilter === 'deferred'}
            onClick={() => setProcessedStatusFilter('deferred')}
          >
            Deferred ({processedCounts.deferred})
          </button>
          <button
            type="button"
            className="ed-chip"
            aria-pressed={processedStatusFilter === 'needs_revision'}
            onClick={() => setProcessedStatusFilter('needs_revision')}
          >
            Needs Revision ({processedCounts.needs_revision})
          </button>
          {(processedCounts.spam > 0 || processedStatusFilter === 'spam') && (
            <button
              type="button"
              className="ed-chip"
              aria-pressed={processedStatusFilter === 'spam'}
              onClick={() => setProcessedStatusFilter('spam')}
            >
              Spam ({processedCounts.spam})
            </button>
          )}
        </div>

        {processedProposals.length === 0 ? (
          <div className="ed-empty">No processed proposals yet.</div>
        ) : filteredProcessedProposals.length === 0 ? (
          <div className="ed-empty">No processed proposals match the current filter.</div>
        ) : (
          <div className="ed-table-wrap">
            <table className="ed-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Outcome</th>
                  <th>Type</th>
                  <th>Proposal</th>
                  <th>Proposer</th>
                  <th>Reviewed By</th>
                  <th>Processed (UTC)</th>
                  <th aria-label="Inspect" style={{ width: '36px' }} />
                </tr>
              </thead>
              <tbody>
                {filteredProcessedProposals.map((p) => {
                  const statusMeta = getProposalStatusMeta(p.moderation_status);
                  const isSelected = activeDetail?.id === p.id;
                  const titleText =
                    p.proposed_title ||
                    (p.target_problem_ids.length > 0
                      ? `Target: ${p.target_problem_ids.join(', ')}`
                      : '(Untitled proposal)');
                  return (
                    <tr
                      key={p.id}
                      className={`is-clickable${isSelected ? ' is-selected' : ''}`}
                      tabIndex={0}
                      role="button"
                      aria-label={`Inspect processed proposal ${p.id}`}
                      onClick={() => openDetailDrawer(p)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openDetailDrawer(p);
                        }
                      }}
                    >
                      <td className="ed-mono ed-small" style={{ whiteSpace: 'nowrap' }}>
                        <span className="ed-code">{p.id}</span>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <span className={`ed-tag ${statusMeta.tagClass}`}>{statusMeta.label}</span>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <span className="ed-tag is-ink">{p.proposal_type}</span>
                      </td>
                      <td>
                        <div style={{ fontWeight: 500, color: 'var(--ed-ink)' }}>{titleText}</div>
                        <div
                          className="ed-inline ed-small ed-faint"
                          style={{ flexWrap: 'wrap', marginTop: '3px' }}
                        >
                          <span className="ed-tag">{p.category}</span>
                          {p.target_problem_ids.map((tid) => (
                            <span key={tid} className="ed-tag ed-mono">
                              {tid}
                            </span>
                          ))}
                          {p.decision_id && (
                            <span className="ed-mono">Decision {p.decision_id}</span>
                          )}
                        </div>
                      </td>
                      <td className="ed-small" style={{ whiteSpace: 'nowrap' }}>
                        {p.proposer_name}
                      </td>
                      <td className="ed-small" style={{ whiteSpace: 'nowrap' }}>
                        {p.reviewed_by_name || <span className="ed-faint">—</span>}
                      </td>
                      <td className="ed-mono ed-small ed-faint" style={{ whiteSpace: 'nowrap' }}>
                        {formatUtcTimestamp(p.reviewed_at || p.created_at)}
                      </td>
                      <td style={{ textAlign: 'right', color: 'var(--ed-ink-faint)' }}>
                        <ChevronRightIcon size={15} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Processed Proposal Detail & Processing History Drawer */}
      {detailProposal &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              className="ed-drawer-backdrop"
              onClick={closeDetailDrawer}
              aria-hidden="true"
            />
            <aside
              className="ed-drawer"
              role="dialog"
              aria-modal="true"
              aria-label={`Proposal ${detailProposal.id} details and processing history`}
              style={{ width: 'min(680px, 100vw)' }}
            >
              <div className="ed-drawer-head">
                <div style={{ minWidth: 0 }}>
                  <div className="ed-inline" style={{ flexWrap: 'wrap', gap: '8px' }}>
                    <span className="ed-section-label">
                      Proposal Record · {detailProposal.id} · {detailProposal.proposal_type}
                    </span>
                    <span
                      className={`ed-tag ${getProposalStatusMeta(detailProposal.moderation_status).tagClass}`}
                    >
                      {getProposalStatusMeta(detailProposal.moderation_status).label}
                    </span>
                  </div>
                  <h2 className="ed-panel-title" style={{ marginTop: '6px' }}>
                    {detailProposal.proposed_title ||
                      detailProposal.target_problem_ids.join(', ') ||
                      detailProposal.id}
                  </h2>
                </div>
                <button
                  type="button"
                  className="ed-btn is-ghost is-sm"
                  aria-label="Close detail drawer"
                  onClick={closeDetailDrawer}
                >
                  <XIcon size={16} />
                </button>
              </div>

              <div className="ed-drawer-body">
                {/* Section A: Processing Records & Audit Timeline */}
                <section className="ed-stack" style={{ gap: '10px' }}>
                  <div className="ed-between">
                    <span className="ed-section-label">Processing History &amp; Audit Trail</span>
                    {detailHistory && (
                      <span className="ed-small ed-faint ed-mono">
                        {detailHistory.audit_logs.length} event(s)
                      </span>
                    )}
                  </div>

                  {detailLoading ? (
                    <div className="ed-panel-soft ed-small ed-muted">
                      Loading processing timeline from D1 audit log…
                    </div>
                  ) : detailError ? (
                    <div className="ed-notice is-accent ed-between">
                      <span>{detailError}</span>
                      <button
                        type="button"
                        className="ed-btn is-sm"
                        onClick={() => void loadProposalHistory(detailProposal)}
                      >
                        Retry
                      </button>
                    </div>
                  ) : detailHistory && detailHistory.audit_logs.length > 0 ? (
                    <div className="ed-timeline">
                      {detailHistory.audit_logs.map((log) => {
                        const meta = getAuditActionMeta(log.action);
                        const beforeObj = safeParseJsonObj(log.before_json);
                        const afterObj = safeParseJsonObj(log.after_json);
                        const beforeStatus =
                          typeof beforeObj?.moderation_status === 'string'
                            ? beforeObj.moderation_status
                            : null;
                        const afterStatus =
                          typeof afterObj?.moderation_status === 'string'
                            ? afterObj.moderation_status
                            : null;
                        const decisionId =
                          typeof afterObj?.decision_id === 'string' ? afterObj.decision_id : null;
                        const affectedIds = Array.isArray(afterObj?.affected_ids)
                          ? afterObj.affected_ids.filter((x): x is string => typeof x === 'string')
                          : [];

                        return (
                          <div key={log.id} className={`ed-timeline-item ${meta.tone}`}>
                            <div className="ed-between" style={{ gap: '8px' }}>
                              <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                                <span className={`ed-tag ${meta.tone}`}>{meta.label}</span>
                                {beforeStatus && afterStatus && (
                                  <span className="ed-small ed-mono ed-faint">
                                    {beforeStatus} → {afterStatus}
                                  </span>
                                )}
                              </div>
                              <span className="ed-mono ed-small ed-faint">
                                {formatUtcTimestampSeconds(log.created_at)} UTC
                              </span>
                            </div>

                            <div className="ed-small">
                              <strong>{log.actor_name}</strong>{' '}
                              <span className="ed-faint">({log.actor_role})</span>
                            </div>

                            {log.reason && (
                              <p
                                className="ed-small ed-muted"
                                style={{ whiteSpace: 'pre-wrap' }}
                              >
                                {log.reason}
                              </p>
                            )}

                            {(decisionId || affectedIds.length > 0) && (
                              <div
                                className="ed-inline ed-small"
                                style={{ flexWrap: 'wrap', gap: '6px' }}
                              >
                                {decisionId && (
                                  <span className="ed-tag ed-mono">Decision: {decisionId}</span>
                                )}
                                {affectedIds.map((aid) => (
                                  <span key={aid} className="ed-tag is-add ed-mono">
                                    Live: {aid}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : detailProposal.reviewed_by_name || detailProposal.review_notes ? (
                    <div className="ed-lineage-box" style={{ gap: '6px' }}>
                      <div className="ed-between">
                        <span
                          className={`ed-tag ${getProposalStatusMeta(detailProposal.moderation_status).tagClass}`}
                        >
                          {getProposalStatusMeta(detailProposal.moderation_status).label}
                        </span>
                        <span className="ed-mono ed-small ed-faint">
                          {formatUtcTimestampSeconds(detailProposal.reviewed_at)} UTC
                        </span>
                      </div>
                      {detailProposal.reviewed_by_name && (
                        <div className="ed-small">
                          Reviewed by <strong>{detailProposal.reviewed_by_name}</strong>
                        </div>
                      )}
                      {detailProposal.review_notes && (
                        <p className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap' }}>
                          {detailProposal.review_notes}
                        </p>
                      )}
                      {detailProposal.decision_id && (
                        <span className="ed-tag ed-mono" style={{ justifySelf: 'start' }}>
                          Decision: {detailProposal.decision_id}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="ed-panel-soft ed-small ed-faint">
                      No processing history events recorded for this proposal.
                    </div>
                  )}

                  {/* Linked Public Collective Decisions */}
                  {detailHistory && detailHistory.decisions.length > 0 && (
                    <div className="ed-stack" style={{ gap: '8px', marginTop: '4px' }}>
                      <span className="ed-section-label">Public Governance Decision Record</span>
                      {detailHistory.decisions.map((dec) => (
                        <div key={dec.id} className="ed-lineage-box" style={{ gap: '6px' }}>
                          <div className="ed-between" style={{ gap: '8px' }}>
                            <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                              <span className="ed-mono ed-code">{dec.id}</span>
                              <span
                                className={`ed-tag ${
                                  dec.outcome === 'moderator_approved'
                                    ? 'is-add'
                                    : dec.outcome === 'rejected'
                                      ? 'is-del'
                                      : 'is-ink'
                                }`}
                              >
                                {dec.outcome}
                              </span>
                              <span className="ed-tag ed-mono">{dec.target_id}</span>
                            </div>
                            <span className="ed-mono ed-small ed-faint">
                              {formatUtcTimestampSeconds(dec.decided_at)} UTC
                            </span>
                          </div>
                          <div className="ed-small">
                            Signed by <strong>{dec.moderator_name}</strong> · Recorded on public
                            Governance ledger
                          </div>
                          <p className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap' }}>
                            <strong>Rationale:</strong> {dec.rationale}
                          </p>
                          {dec.minority_dissent && (
                            <p className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap' }}>
                              <strong>Minority dissent:</strong> {dec.minority_dissent}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Section B: Full Proposal Submission Content */}
                <section className="ed-stack" style={{ gap: '12px' }}>
                  <span className="ed-section-label">Submitted Proposal Content</span>

                  <div className="ed-kv-list">
                    <div className="ed-kv-row">
                      <span className="ed-kv-label">Proposal ID</span>
                      <span className="ed-kv-val ed-mono">{detailProposal.id}</span>
                    </div>
                    <div className="ed-kv-row">
                      <span className="ed-kv-label">Type &amp; Category</span>
                      <span className="ed-kv-val">
                        {detailProposal.proposal_type} · {detailProposal.category} (
                        {categories[detailProposal.category] || detailProposal.category})
                      </span>
                    </div>
                    <div className="ed-kv-row">
                      <span className="ed-kv-label">Target Problem(s)</span>
                      <span className="ed-kv-val ed-mono">
                        {detailProposal.target_problem_ids.length > 0
                          ? detailProposal.target_problem_ids.join(', ')
                          : 'None (new entry)'}
                      </span>
                    </div>
                    <div className="ed-kv-row">
                      <span className="ed-kv-label">Proposer</span>
                      <span className="ed-kv-val">{detailProposal.proposer_name}</span>
                    </div>
                    <div className="ed-kv-row">
                      <span className="ed-kv-label">Submitted At</span>
                      <span className="ed-kv-val ed-mono">
                        {formatUtcTimestampSeconds(detailProposal.created_at)} UTC
                      </span>
                    </div>
                    <div className="ed-kv-row">
                      <span className="ed-kv-label">Original Synthesis</span>
                      <span className="ed-kv-val">
                        {detailProposal.is_original_synthesis ? 'Yes' : 'No'}
                      </span>
                    </div>
                    <div className="ed-kv-row">
                      <span className="ed-kv-label">Conflict of Interest</span>
                      <span className="ed-kv-val">{detailProposal.coi_statement || '—'}</span>
                    </div>
                  </div>

                  {detailProposal.proposed_description && (
                    <div className="ed-lineage-box" style={{ gap: '4px' }}>
                      <span className="ed-section-label">Proposed Description</span>
                      <p className="ed-small" style={{ whiteSpace: 'pre-wrap' }}>
                        {detailProposal.proposed_description}
                      </p>
                    </div>
                  )}

                  {detailProposal.what_changed && (
                    <div className="ed-lineage-box" style={{ gap: '4px' }}>
                      <span className="ed-section-label">What Changed</span>
                      <p className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap' }}>
                        {detailProposal.what_changed}
                      </p>
                    </div>
                  )}

                  <div className="ed-lineage-box" style={{ gap: '4px' }}>
                    <span className="ed-section-label">Why Changed / Justification</span>
                    <p className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap' }}>
                      {detailProposal.why_changed || '—'}
                    </p>
                  </div>

                  {(detailProposal.challenge_owner ||
                    detailProposal.challenge_milestone ||
                    detailProposal.challenge_status) && (
                    <div className="ed-lineage-box" style={{ gap: '6px' }}>
                      <span className="ed-section-label">Challenge Details</span>
                      {detailProposal.challenge_owner && (
                        <div className="ed-small">
                          <strong>Owner / Team:</strong> {detailProposal.challenge_owner}
                        </div>
                      )}
                      {detailProposal.challenge_status && (
                        <div className="ed-small">
                          <strong>Status:</strong> {detailProposal.challenge_status}
                        </div>
                      )}
                      {detailProposal.challenge_milestone && (
                        <div className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap' }}>
                          <strong>First Milestone:</strong> {detailProposal.challenge_milestone}
                        </div>
                      )}
                    </div>
                  )}

                  {(detailProposal.source_url || detailProposal.source_verification) && (
                    <div className="ed-lineage-box" style={{ gap: '6px' }}>
                      <span className="ed-section-label">Source &amp; Verification</span>
                      {detailProposal.source_url && (
                        <div className="ed-small" style={{ wordBreak: 'break-all' }}>
                          <a
                            href={detailProposal.source_url}
                            target="_blank"
                            rel="noreferrer noopener"
                          >
                            {detailProposal.source_url} ↗
                          </a>
                        </div>
                      )}
                      {detailProposal.source_verification && (
                        <p className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap' }}>
                          {detailProposal.source_verification}
                        </p>
                      )}
                    </div>
                  )}

                  {detailProposal.used_ai_assistance && (
                    <div className="ed-lineage-box" style={{ gap: '6px' }}>
                      <span className="ed-section-label">AI Assistance Disclosure</span>
                      <p className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap' }}>
                        <strong>Disclosure:</strong>{' '}
                        {detailProposal.ai_disclosure_details || 'Disclosed (no details provided)'}
                      </p>
                      {detailProposal.human_verification_steps && (
                        <p className="ed-small ed-muted" style={{ whiteSpace: 'pre-wrap' }}>
                          <strong>Human Verification:</strong>{' '}
                          {detailProposal.human_verification_steps}
                        </p>
                      )}
                    </div>
                  )}

                  {detailProposal.terminology_alerts.length > 0 && (
                    <TerminologyAlertsPanel alerts={detailProposal.terminology_alerts} />
                  )}
                </section>
              </div>

              <div className="ed-drawer-foot">
                {detailProposal.moderation_status === 'approved' ? (
                  <span className="ed-small ed-faint">Read-only archive · Published live</span>
                ) : detailProposal.moderation_status === 'applied' ? (
                  <span className="ed-small ed-faint">Read-only archive · Manually applied</span>
                ) : detailProposal.moderation_status === 'approved_manual' ? (
                  <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                    {onJumpToCms && (
                      <button
                        type="button"
                        className="ed-btn is-sm"
                        onClick={() => {
                          closeDetailDrawer();
                          onJumpToCms(detailProposal);
                        }}
                      >
                        <ArrowUpRightIcon size={13} />
                        <span>
                          {detailProposal.proposal_type === 'add'
                            ? 'New Problem in CMS'
                            : detailProposal.proposal_type === 'challenge'
                              ? 'New Challenge in CMS'
                              : detailProposal.target_problem_ids[0]
                                ? `Open ${detailProposal.target_problem_ids[0]} in CMS`
                                : 'Open in CMS'}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="ed-btn is-primary is-sm"
                      disabled={busyId === detailProposal.id}
                      onClick={() => openDecideModal(detailProposal, 'applied')}
                    >
                      <CheckIcon size={13} />
                      <span>Mark as Applied</span>
                    </button>
                  </div>
                ) : (
                  <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="ed-btn is-primary is-sm"
                      disabled={busyId === detailProposal.id}
                      onClick={() => openPublishModal(detailProposal)}
                    >
                      <CheckIcon size={13} />
                      <span>Review &amp; Publish Live</span>
                    </button>
                    <button
                      type="button"
                      className="ed-btn is-sm"
                      disabled={busyId === detailProposal.id}
                      onClick={() => openDecideModal(detailProposal, 'approved_manual')}
                    >
                      <CheckIcon size={13} />
                      <span>Approve</span>
                    </button>
                    {detailProposal.moderation_status !== 'needs_revision' && (
                      <button
                        type="button"
                        className="ed-btn is-sm"
                        disabled={busyId === detailProposal.id}
                        onClick={() => openDecideModal(detailProposal, 'needs_revision')}
                      >
                        Request Revision
                      </button>
                    )}
                    {detailProposal.moderation_status !== 'deferred' && (
                      <button
                        type="button"
                        className="ed-btn is-sm"
                        disabled={busyId === detailProposal.id}
                        onClick={() => openDecideModal(detailProposal, 'deferred')}
                      >
                        Defer
                      </button>
                    )}
                    {detailProposal.moderation_status !== 'rejected' && (
                      <button
                        type="button"
                        className="ed-btn is-del-outline is-sm"
                        disabled={busyId === detailProposal.id}
                        onClick={() => openDecideModal(detailProposal, 'rejected')}
                      >
                        Reject
                      </button>
                    )}
                  </div>
                )}

                <div className="ed-inline">
                  {user.role === 'admin' && (
                    <button
                      type="button"
                      className="ed-btn is-del-outline is-sm"
                      disabled={busyId === detailProposal.id}
                      onClick={() => void handleHardDelete('proposal', detailProposal.id)}
                    >
                      <TrashIcon size={13} />
                      <span>Delete</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="ed-btn is-sm"
                    onClick={closeDetailDrawer}
                  >
                    Close
                  </button>
                </div>
              </div>
            </aside>
          </>,
          document.body
        )}

      {/* One-Click Publish Drawer (portaled to document.body so viewport fixed positioning is never trapped) */}
      {activePublish &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              className="ed-drawer-backdrop"
              onClick={() => setActivePublish(null)}
              aria-hidden="true"
            />
            <aside className="ed-drawer" role="dialog" aria-modal="true" aria-label="Approve and Publish Proposal">
              <div className="ed-drawer-head">
                <div>
                  <span className="ed-section-label">
                    Atomic Publish · {activePublish.id} ({activePublish.proposal_type})
                  </span>
                  <h2 className="ed-panel-title" style={{ marginTop: '4px' }}>
                    Review, Fine-Tune &amp; Publish Live
                  </h2>
                </div>
                <button
                  type="button"
                  className="ed-btn is-ghost is-sm"
                  onClick={() => setActivePublish(null)}
                >
                  <XIcon size={16} />
                </button>
              </div>

              <form
                id="publish-proposal-form"
                className="ed-drawer-body"
                onSubmit={handleConfirmPublish}
              >
                <div className="ed-notice">
                  <span>
                    Publishing updates the live public site immediately, records a signed{' '}
                    <strong>CollectiveDecision</strong> under <strong>{user.display_name}</strong>, and
                    logs full before/after audit state.
                  </span>
                </div>

                {(activePublish.proposal_type === 'add' ||
                  activePublish.proposal_type === 'merge') && (
                  <label className="ed-field">
                    {activePublish.proposal_type === 'add'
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

                {activePublish.proposal_type !== 'retire' && (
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

                    {activePublish.proposal_type !== 'challenge_update' && (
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

                {['revise', 'add', 'merge'].includes(activePublish.proposal_type) && (
                  <>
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

                    <div className="ed-field">
                      <span>Rubric Scores (Q1–Q5)</span>
                      <div className="ed-field-row">
                        {pubScores.map((s, idx) => (
                          <div key={idx} className="ed-panel-soft" style={{ padding: '8px 10px' }}>
                            <span className="ed-small ed-mono">
                              Q{idx + 1} {RUBRIC_SHORT[idx]}
                            </span>
                            <div className="ed-seg-group" style={{ marginTop: '4px' }}>
                              {[0, 1, 2, 3, 4].map((val) => (
                                <button
                                  key={val}
                                  type="button"
                                  className="ed-seg-btn"
                                  aria-pressed={s === val}
                                  onClick={() => {
                                    const next = [...pubScores];
                                    next[idx] = val;
                                    setPubScores(next);
                                  }}
                                >
                                  {val}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                {['challenge', 'challenge_update'].includes(activePublish.proposal_type) && (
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

                <label className="ed-field">
                  Moderator Decision Rationale (published publicly)
                  <textarea
                    className="ed-textarea"
                    value={pubRationale}
                    onChange={(e) => setPubRationale(e.target.value)}
                    required
                  />
                </label>

                <label className="ed-field">
                  Minority Dissent (optional, preserved on record)
                  <input
                    type="text"
                    className="ed-input"
                    value={pubDissent}
                    onChange={(e) => setPubDissent(e.target.value)}
                  />
                </label>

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

                {pubError && <div className="ed-notice is-accent">{pubError}</div>}
              </form>

              <div className="ed-drawer-foot">
                <span className="ed-small ed-faint">Signed off by {user.display_name}</span>
                <div className="ed-inline">
                  <button
                    type="button"
                    className="ed-btn"
                    onClick={() => setActivePublish(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    form="publish-proposal-form"
                    className="ed-btn is-primary"
                    disabled={busyId === activePublish.id}
                  >
                    {busyId === activePublish.id ? 'Publishing…' : 'Confirm & Publish Live'}
                  </button>
                </div>
              </div>
            </aside>
          </>,
          document.body
        )}

      {/* Approve (Manual Edit) / Mark Applied / Defer / Reject Modal (portaled to document.body) */}
      {decidingProposal &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              className="ed-drawer-backdrop"
              onClick={() => setDecidingProposal(null)}
              aria-hidden="true"
            />
            <aside className="ed-drawer" role="dialog" aria-modal="true" style={{ maxWidth: '480px' }}>
              <div className="ed-drawer-head">
                <h2 className="ed-panel-title">
                  {decidingProposal.status === 'approved_manual'
                    ? `Approve ${decidingProposal.proposal.id} (Manual Edit)`
                    : decidingProposal.status === 'applied'
                      ? `Mark ${decidingProposal.proposal.id} as Applied`
                      : decidingProposal.status === 'needs_revision'
                        ? `Request Revision on ${decidingProposal.proposal.id}`
                        : `Mark ${decidingProposal.proposal.id} as ${decidingProposal.status}`}
                </h2>
                <button
                  type="button"
                  className="ed-btn is-ghost is-sm"
                  onClick={() => setDecidingProposal(null)}
                >
                  <XIcon size={16} />
                </button>
              </div>
              <form className="ed-drawer-body" onSubmit={handleConfirmDecide}>
                <div className="ed-notice">
                  <span>
                    {decidingProposal.status === 'approved_manual'
                      ? 'Approving sends an approval notice to the submitter\u2019s in-app inbox without modifying any live public entries. The proposal moves to Approved \u00b7 Pending Edit until you manually update the CMS entry and mark it Applied.'
                      : decidingProposal.status === 'applied'
                        ? 'Marks this proposal as manually applied and closes it in the archive. No additional inbox notification is sent unless you check the option below.'
                        : 'This feedback will be delivered directly to the submitter\u2019s in-app inbox (mail icon).'}
                  </span>
                </div>
                <label className="ed-field">
                  {decidingProposal.status === 'approved_manual'
                    ? 'Approval Message / Notes (optional)'
                    : decidingProposal.status === 'applied'
                      ? 'Internal Completion Notes (optional)'
                      : decidingProposal.status === 'needs_revision'
                        ? 'Revision Feedback / Requested Changes (≥ 5 chars)'
                        : 'Decision Rationale / Reason (≥ 5 chars)'}
                  <textarea
                    className="ed-textarea"
                    value={decideReason}
                    onChange={(e) => setDecideReason(e.target.value)}
                    placeholder={
                      decidingProposal.status === 'approved_manual'
                        ? 'Optional message to include in the submitter\u2019s approval notification (leave blank to send standard approval notice)...'
                        : decidingProposal.status === 'applied'
                          ? 'Optional notes on the manual CMS changes made...'
                          : decidingProposal.status === 'needs_revision'
                            ? 'Describe concrete revisions needed before this proposal can be approved...'
                            : 'Explain the reason for this decision...'
                    }
                    required={
                      decidingProposal.status === 'needs_revision' ||
                      decidingProposal.status === 'deferred' ||
                      decidingProposal.status === 'rejected'
                    }
                  />
                </label>
                {decidingProposal.status === 'applied' && (
                  <label className="ed-check-row">
                    <input
                      type="checkbox"
                      checked={decideNotifySubmitter}
                      onChange={(e) => setDecideNotifySubmitter(e.target.checked)}
                    />
                    <span>
                      Also notify the submitter in their inbox that the live content has been updated
                    </span>
                  </label>
                )}
                {(decidingProposal.status === 'rejected' ||
                  decidingProposal.status === 'deferred') && (
                  <label className="ed-check-row">
                    <input
                      type="checkbox"
                      checked={decidePublic}
                      onChange={(e) => setDecidePublic(e.target.checked)}
                    />
                    <span>Also record this decision on the public Governance ledger</span>
                  </label>
                )}
                <div className="ed-actions-row">
                  <button
                    type="submit"
                    className="ed-btn is-primary"
                    disabled={
                      busyId === decidingProposal.proposal.id ||
                      ((decidingProposal.status === 'needs_revision' ||
                        decidingProposal.status === 'deferred' ||
                        decidingProposal.status === 'rejected') &&
                        decideReason.trim().length < 5)
                    }
                  >
                    {decidingProposal.status === 'approved_manual'
                      ? 'Confirm Approve & Notify'
                      : decidingProposal.status === 'applied'
                        ? 'Confirm Mark as Applied'
                        : decidingProposal.status === 'needs_revision'
                          ? 'Send Revision Feedback'
                          : `Confirm ${decidingProposal.status}`}
                  </button>
                </div>
              </form>
            </aside>
          </>,
          document.body
        )}
    </div>
  );
};
