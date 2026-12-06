import React, { useCallback, useEffect, useState } from 'react';
import type {
  CategoryCode,
  NotificationKind,
  StoredProposal,
  UserNotification,
} from '@opae/core';
import {
  CheckIcon,
  ChevronRightIcon,
  EditIcon,
  FileTextIcon,
  MailIcon,
  RotateCcwIcon,
  XIcon,
  useLocale,
} from '@opae/ui';
import { ApiError, authApi, notificationsApi } from '../api/client';
import {
  ProposalDetailModal,
  getProposalTypeLabel,
  getUserProposalStatusMeta,
} from './ProposalDetailModal';

export type InboxTab = 'messages' | 'proposals';

export const InboxDrawer: React.FC<{
  open: boolean;
  initialTab?: InboxTab;
  categories?: Record<CategoryCode, string>;
  knownProblemIds?: ReadonlySet<string>;
  onClose: () => void;
  onUnreadCountChange: (count: number) => void;
  onResubmitProposal: (proposal: StoredProposal, feedbackNote: string) => void;
  onOpenProblem?: (problemId: string) => void;
  onNotify: (msg: string) => void;
}> = ({
  open,
  initialTab = 'messages',
  categories,
  knownProblemIds,
  onClose,
  onUnreadCountChange,
  onResubmitProposal,
  onOpenProblem,
  onNotify,
}) => {
  const { t } = useLocale();
  const [activeTab, setActiveTab] = useState<InboxTab>(initialTab);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [proposals, setProposals] = useState<StoredProposal[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [loadingProposalId, setLoadingProposalId] = useState<string | null>(null);
  const [viewingProposalId, setViewingProposalId] = useState<string | null>(null);
  const [selectedProposal, setSelectedProposal] = useState<StoredProposal | null>(null);

  const loadInbox = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [notifRes, propRes] = await Promise.allSettled([
      notificationsApi.list(),
      authApi.listMyProposals(),
    ]);

    const errors: string[] = [];
    if (notifRes.status === 'fulfilled') {
      setNotifications(notifRes.value.notifications);
      setUnreadCount(notifRes.value.unread_count);
      onUnreadCountChange(notifRes.value.unread_count);
    } else {
      const err = notifRes.reason;
      errors.push(err instanceof ApiError ? err.message : 'Failed to load messages.');
    }

    if (propRes.status === 'fulfilled') {
      setProposals(propRes.value.proposals);
    } else {
      const err = propRes.reason;
      errors.push(err instanceof ApiError ? err.message : 'Failed to load your proposals.');
    }

    if (errors.length > 0) {
      setError(errors.join(' '));
    }
    setLoading(false);
  }, [onUnreadCountChange]);

  useEffect(() => {
    if (!open) {
      setSelectedProposal(null);
      return;
    }
    setActiveTab(initialTab);
    void loadInbox();
  }, [open, initialTab, loadInbox]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !selectedProposal) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, selectedProposal, onClose]);

  if (!open) return null;

  const handleMarkRead = async (item: UserNotification) => {
    if (item.is_read) return;
    try {
      await notificationsApi.markRead(item.id);
      setNotifications((prev) =>
        prev.map((n) =>
          n.id === item.id ? { ...n, is_read: true, read_at: new Date().toISOString() } : n
        )
      );
      setUnreadCount((c) => {
        const next = Math.max(0, c - 1);
        onUnreadCountChange(next);
        return next;
      });
    } catch {
      // ignore transient error
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0) return;
    try {
      await notificationsApi.markAllRead();
      const now = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((n) => ({ ...n, is_read: true, read_at: n.read_at || now }))
      );
      setUnreadCount(0);
      onUnreadCountChange(0);
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : 'Failed to mark messages read.');
    }
  };

  const handleReviseFromNotification = async (item: UserNotification) => {
    if (!item.proposal_id) return;
    setLoadingProposalId(item.id);
    try {
      if (!item.is_read) {
        await handleMarkRead(item);
      }
      const res = await authApi.getMyProposal(item.proposal_id);
      onClose();
      onResubmitProposal(res.proposal, item.body);
    } catch (err) {
      onNotify(
        err instanceof ApiError ? err.message : 'Could not load original proposal draft.'
      );
    } finally {
      setLoadingProposalId(null);
    }
  };

  const handleViewProposalFromNotification = async (item: UserNotification) => {
    if (!item.proposal_id) return;
    if (!item.is_read) {
      void handleMarkRead(item);
    }
    const cached = proposals.find((p) => p.id === item.proposal_id);
    if (cached) {
      setSelectedProposal(cached);
      return;
    }
    setViewingProposalId(item.id);
    try {
      const res = await authApi.getMyProposal(item.proposal_id);
      setSelectedProposal(res.proposal);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        onNotify(
          t(
            'inbox.proposalUnavailable',
            'This proposal is no longer available (it may have been removed by an administrator).'
          )
        );
      } else {
        onNotify(err instanceof ApiError ? err.message : 'Could not load proposal details.');
      }
    } finally {
      setViewingProposalId(null);
    }
  };

  const handleWithdrawProposal = async (proposal: StoredProposal) => {
    try {
      await authApi.withdrawMyProposal(proposal.id);
      setProposals((prev) => prev.filter((p) => p.id !== proposal.id));
      setSelectedProposal(null);
      onNotify(
        t(
          'inbox.proposalWithdrawn',
          'Proposal {id} withdrawn and removed from the review queue.',
          { id: proposal.id }
        )
      );
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : 'Could not withdraw proposal.');
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) {
        setSelectedProposal(null);
        void loadInbox();
      }
    }
  };

  const handleResubmitFromModal = (proposal: StoredProposal, feedbackNote: string) => {
    setSelectedProposal(null);
    onClose();
    onResubmitProposal(proposal, feedbackNote);
  };

  const handleJumpToProblemFromModal = (problemId: string) => {
    setSelectedProposal(null);
    onClose();
    onOpenProblem?.(problemId);
  };

  const kindLabel = (kind: NotificationKind): { text: string; tagClass: string } => {
    switch (kind) {
      case 'proposal_approved':
        return { text: t('inbox.kind.proposal_approved', 'Approved'), tagClass: 'is-add' };
      case 'proposal_rejected':
        return { text: t('inbox.kind.proposal_rejected', 'Rejected'), tagClass: 'is-del' };
      case 'proposal_needs_revision':
        return {
          text: t('inbox.kind.proposal_needs_revision', 'Revision Requested'),
          tagClass: 'is-accent',
        };
      case 'proposal_deferred':
        return { text: t('inbox.kind.proposal_deferred', 'Deferred'), tagClass: '' };
      case 'review_approved':
        return { text: t('inbox.kind.review_approved', 'Review Approved'), tagClass: 'is-add' };
      case 'review_rejected':
        return { text: t('inbox.kind.review_rejected', 'Review Rejected'), tagClass: 'is-del' };
      default:
        return { text: t('inbox.kind.system', 'Notice'), tagClass: '' };
    }
  };

  const visibleMessages =
    filter === 'unread' ? notifications.filter((n) => !n.is_read) : notifications;

  return (
    <>
      <div className="ed-drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside
        className="ed-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={t('inbox.title', 'Message Inbox')}
        style={{ maxWidth: '520px' }}
      >
        <div className="ed-drawer-head">
          <div>
            <div className="ed-inline" style={{ gap: '7px' }}>
              <MailIcon size={16} />
              <h2 className="ed-panel-title" style={{ fontSize: '18px' }}>
                {t('inbox.title', 'Message Inbox')}
              </h2>
              {unreadCount > 0 && (
                <span className="ed-tag is-accent">
                  {t('inbox.unreadCount', '{count} unread', { count: unreadCount })}
                </span>
              )}
            </div>
            <p className="ed-small ed-muted" style={{ marginTop: '3px' }}>
              {t(
                'inbox.subtitle',
                'Track your submitted proposals, review decisions, and revision feedback.'
              )}
            </p>
          </div>
          <div className="ed-inline">
            <button
              type="button"
              className="ed-btn is-ghost is-sm"
              onClick={() => void loadInbox()}
              disabled={loading}
              title="Refresh"
            >
              <RotateCcwIcon size={13} />
            </button>
            <button
              type="button"
              className="ed-btn is-ghost is-sm"
              onClick={onClose}
              aria-label={t('common.close', 'Close')}
            >
              <XIcon size={16} />
            </button>
          </div>
        </div>

        <div className="ed-drawer-body">
          {/* Primary two-tab switch: Messages | My Proposals */}
          <div
            className="ed-inbox-tabs"
            role="tablist"
            aria-label={t('inbox.sections', 'Inbox sections')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'messages'}
              className="ed-inbox-tab"
              onClick={() => setActiveTab('messages')}
            >
              <MailIcon size={13} />
              <span>
                {t('inbox.tabMessages', 'Messages')} ({notifications.length})
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'proposals'}
              className="ed-inbox-tab"
              onClick={() => setActiveTab('proposals')}
            >
              <FileTextIcon size={13} />
              <span>
                {t('inbox.tabProposals', 'My Proposals')} ({proposals.length})
              </span>
            </button>
          </div>

          {error && <div className="ed-notice is-accent">{error}</div>}

          {activeTab === 'messages' ? (
            <>
              <div className="ed-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
                <div className="ed-chip-row">
                  <button
                    type="button"
                    className="ed-chip"
                    aria-pressed={filter === 'all'}
                    onClick={() => setFilter('all')}
                  >
                    {t('inbox.all', 'All')} ({notifications.length})
                  </button>
                  <button
                    type="button"
                    className="ed-chip"
                    aria-pressed={filter === 'unread'}
                    onClick={() => setFilter('unread')}
                  >
                    {t('inbox.unreadOnly', 'Unread')} ({unreadCount})
                  </button>
                </div>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    className="ed-btn is-ghost is-sm"
                    onClick={() => void handleMarkAllRead()}
                  >
                    <CheckIcon size={13} />
                    <span>{t('inbox.markAllRead', 'Mark all read')}</span>
                  </button>
                )}
              </div>

              {loading && notifications.length === 0 ? (
                <div className="ed-empty">Loading…</div>
              ) : visibleMessages.length === 0 ? (
                <div className="ed-empty">
                  {t(
                    'inbox.empty',
                    'No messages yet. When your proposals are reviewed, rejected, or returned with revision feedback, notifications will appear here.'
                  )}
                </div>
              ) : (
                <div className="ed-card-list">
                  {visibleMessages.map((item) => {
                    const badge = kindLabel(item.kind);
                    const canResubmit =
                      Boolean(item.proposal_id) &&
                      (item.kind === 'proposal_needs_revision' ||
                        item.kind === 'proposal_rejected' ||
                        item.kind === 'proposal_deferred');
                    return (
                      <article
                        key={item.id}
                        className={`ed-inbox-item ${item.is_read ? '' : 'is-unread'}`}
                        onClick={() => {
                          if (!item.is_read) void handleMarkRead(item);
                        }}
                      >
                        <div className="ed-between" style={{ gap: '8px', flexWrap: 'wrap' }}>
                          <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                            {!item.is_read && <span className="ed-inbox-dot" aria-label="Unread" />}
                            <span className={`ed-tag ${badge.tagClass}`}>{badge.text}</span>
                            {item.proposal_id && (
                              <span className="ed-tag ed-mono">{item.proposal_id}</span>
                            )}
                            {item.review_id && (
                              <span className="ed-tag ed-mono">{item.review_id}</span>
                            )}
                          </div>
                          <span className="ed-mono ed-small ed-faint">
                            {item.created_at.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>

                        <strong style={{ fontSize: '14px' }}>{item.title}</strong>
                        <div className="ed-inbox-body">{item.body}</div>

                        <div
                          className="ed-between"
                          style={{ flexWrap: 'wrap', gap: '8px', paddingTop: '4px' }}
                        >
                          <span className="ed-small ed-faint">
                            {item.actor_name
                              ? `${t('inbox.reviewerPrefix', 'Reviewed by: ')}${item.actor_name}`
                              : ''}
                          </span>
                          <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                            {!item.is_read && (
                              <button
                                type="button"
                                className="ed-btn is-ghost is-sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleMarkRead(item);
                                }}
                              >
                                <CheckIcon size={12} />
                                <span>{t('inbox.markRead', 'Mark read')}</span>
                              </button>
                            )}
                            {item.proposal_id && (
                              <button
                                type="button"
                                className="ed-btn is-ghost is-sm"
                                disabled={viewingProposalId === item.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleViewProposalFromNotification(item);
                                }}
                              >
                                <FileTextIcon size={12} />
                                <span>
                                  {viewingProposalId === item.id
                                    ? t('inbox.loadingProposal', 'Loading…')
                                    : t('inbox.viewProposal', 'View Proposal')}
                                </span>
                              </button>
                            )}
                            {canResubmit && (
                              <button
                                type="button"
                                className="ed-btn is-primary is-sm"
                                disabled={loadingProposalId === item.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleReviseFromNotification(item);
                                }}
                              >
                                <EditIcon size={12} />
                                <span>
                                  {loadingProposalId === item.id
                                    ? t('inbox.loadingDraft', 'Loading draft…')
                                    : t('inbox.editResubmit', 'Edit & Resubmit Proposal')}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          ) : loading && proposals.length === 0 ? (
            <div className="ed-empty">Loading…</div>
          ) : proposals.length === 0 ? (
            <div className="ed-empty">
              {t(
                'inbox.proposalsEmpty',
                'No submitted proposals yet. Proposals you submit will appear here with their live review status.'
              )}
            </div>
          ) : (
            <div className="ed-card-list">
              {proposals.map((proposal) => {
                const statusMeta = getUserProposalStatusMeta(proposal.moderation_status, t);
                const typeLabel = getProposalTypeLabel(proposal.proposal_type, t);
                const title =
                  proposal.proposed_title.trim() ||
                  (proposal.target_problem_ids.length > 0
                    ? proposal.target_problem_ids.join(', ')
                    : proposal.id);
                const snippet =
                  proposal.proposed_description.trim() ||
                  proposal.what_changed.trim() ||
                  proposal.why_changed.trim();
                const categoryName = categories?.[proposal.category];

                return (
                  <article
                    key={proposal.id}
                    role="button"
                    tabIndex={0}
                    className="ed-inbox-item is-clickable"
                    onClick={() => setSelectedProposal(proposal)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedProposal(proposal);
                      }
                    }}
                  >
                    <div className="ed-between" style={{ gap: '8px', flexWrap: 'wrap' }}>
                      <div className="ed-inline" style={{ flexWrap: 'wrap', gap: '6px' }}>
                        <span className={`ed-tag ${statusMeta.tagClass}`}>
                          {statusMeta.label}
                        </span>
                        <span className="ed-tag ed-mono">{proposal.id}</span>
                        <span className="ed-tag">{typeLabel}</span>
                      </div>
                      <span className="ed-mono ed-small ed-faint">
                        {proposal.created_at.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>

                    <strong style={{ fontSize: '14px', lineHeight: 1.4 }}>{title}</strong>

                    {snippet && <div className="ed-inbox-snippet">{snippet}</div>}

                    <div
                      className="ed-between"
                      style={{ flexWrap: 'wrap', gap: '8px', paddingTop: '2px' }}
                    >
                      <span className="ed-small ed-faint">
                        {proposal.category}
                        {categoryName ? ` · ${categoryName}` : ''}
                        {proposal.target_problem_ids.length > 0
                          ? ` · ${proposal.target_problem_ids.join(', ')}`
                          : ''}
                      </span>
                      <span className="ed-inline ed-small" style={{ gap: '2px', color: 'var(--ed-ink)' }}>
                        <span>{t('inbox.viewDetails', 'View details')}</span>
                        <ChevronRightIcon size={13} />
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      <ProposalDetailModal
        proposal={selectedProposal}
        categories={categories}
        knownProblemIds={knownProblemIds}
        onClose={() => setSelectedProposal(null)}
        onOpenProblem={onOpenProblem ? handleJumpToProblemFromModal : undefined}
        onResubmit={handleResubmitFromModal}
        onWithdraw={handleWithdrawProposal}
      />
    </>
  );
};
