import React, { useCallback, useEffect, useState } from 'react';
import type { NotificationKind, StoredProposal, UserNotification } from '@opae/core';
import { CheckIcon, EditIcon, MailIcon, RotateCcwIcon, XIcon, useLocale } from '@opae/ui';
import { ApiError, authApi, notificationsApi } from '../api/client';

export const InboxDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  onUnreadCountChange: (count: number) => void;
  onResubmitProposal: (proposal: StoredProposal, feedbackNote: string) => void;
  onNotify: (msg: string) => void;
}> = ({ open, onClose, onUnreadCountChange, onResubmitProposal, onNotify }) => {
  const { t } = useLocale();
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [loadingProposalId, setLoadingProposalId] = useState<string | null>(null);

  const loadInbox = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await notificationsApi.list();
      setNotifications(res.notifications);
      setUnreadCount(res.unread_count);
      onUnreadCountChange(res.unread_count);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load messages.');
    } finally {
      setLoading(false);
    }
  }, [onUnreadCountChange]);

  useEffect(() => {
    if (!open) return;
    void loadInbox();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, loadInbox, onClose]);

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
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true, read_at: n.read_at || now })));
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
      onNotify(err instanceof ApiError ? err.message : 'Could not load original proposal draft.');
    } finally {
      setLoadingProposalId(null);
    }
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

  const visible =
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
                'Receive review decisions, rejection reasons, and revision feedback on your submissions.'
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

          {error && <div className="ed-notice is-accent">{error}</div>}

          {loading && notifications.length === 0 ? (
            <div className="ed-empty">Loading…</div>
          ) : visible.length === 0 ? (
            <div className="ed-empty">
              {t(
                'inbox.empty',
                'No messages yet. When your proposals are reviewed, rejected, or returned with revision feedback, notifications will appear here.'
              )}
            </div>
          ) : (
            <div className="ed-card-list">
              {visible.map((item) => {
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
                        {item.review_id && <span className="ed-tag ed-mono">{item.review_id}</span>}
                      </div>
                      <span className="ed-mono ed-small ed-faint">
                        {item.created_at.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>

                    <strong style={{ fontSize: '14px' }}>{item.title}</strong>
                    <div className="ed-inbox-body">{item.body}</div>

                    <div className="ed-between" style={{ flexWrap: 'wrap', gap: '8px', paddingTop: '4px' }}>
                      <span className="ed-small ed-faint">
                        {item.actor_name
                          ? `${t('inbox.reviewerPrefix', 'Reviewed by: ')}${item.actor_name}`
                          : ''}
                      </span>
                      <div className="ed-inline">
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
        </div>
      </aside>
    </>
  );
};
