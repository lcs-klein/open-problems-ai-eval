import React, { useEffect, useMemo, useState } from 'react';
import type { AdminUserRecord, AuditLogEntry, AuthUser, UserRole } from '@opae/core';
import { CopyButton, DownloadIcon, PlusIcon, SearchIcon, ShieldIcon } from '@opae/ui';
import { ApiError, adminApi, authApi } from '../api/client';

type ExcelExportEntity = 'problems' | 'challenges' | 'sources';

const EXCEL_EXPORT_LABELS: Record<ExcelExportEntity, string> = {
  problems: 'Open Problems',
  challenges: 'Challenges',
  sources: 'Sources',
};

export const AccountsAuditTab: React.FC<{
  user: AuthUser;
  onNotify: (msg: string) => void;
}> = ({ user, onNotify }) => {
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin' | 'user'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null);
  const [exportingExcel, setExportingExcel] = useState<ExcelExportEntity | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('admin');
  const [issuedCreds, setIssuedCreds] = useState<{ email: string; password: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Own password change state
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const [logRes, userRes] = await Promise.all([
        adminApi.getAuditLogs(100, 0),
        adminApi.getUsers(),
      ]);
      setLogs(logRes.logs);
      setUsers(userRes.users);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load audit/user records.');
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        u.display_name.toLowerCase().includes(q) ||
        (u.github_login || '').toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q)
      );
    });
  }, [users, roleFilter, searchQuery]);

  const adminCount = users.filter((u) => u.role === 'admin').length;
  const standardUserCount = users.filter((u) => u.role === 'user').length;

  const handleExportExcel = async (entity: ExcelExportEntity) => {
    setError(null);
    setExportingExcel(entity);
    try {
      const { blob, filename } = await adminApi.exportExcel(entity);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify(`Exported live ${EXCEL_EXPORT_LABELS[entity]} to Excel (${filename}).`);
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : `Failed to export ${EXCEL_EXPORT_LABELS[entity]} to Excel.`
      );
    } finally {
      setExportingExcel(null);
    }
  };

  const handleExportUsers = async (format: 'csv' | 'json') => {
    setError(null);
    setExporting(format);
    try {
      const { blob, filename } = await adminApi.exportUsers(format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify(`Exported ${users.length} user records as ${format.toUpperCase()} (${filename}).`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'User export failed.');
    } finally {
      setExporting(null);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIssuedCreds(null);
    try {
      const res = await adminApi.createUser({
        email: inviteEmail.trim(),
        display_name: inviteName.trim(),
        role: inviteRole,
      });
      setIssuedCreds({ email: res.user.email, password: res.temporary_password });
      setInviteEmail('');
      setInviteName('');
      await loadData();
      onNotify(`Created ${res.user.display_name} (${res.user.role}).`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create account.');
    }
  };

  const handleToggleUser = async (target: AdminUserRecord) => {
    try {
      await adminApi.updateUser(target.id, { is_active: !target.is_active });
      await loadData();
      onNotify(`${target.email} ${target.is_active ? 'disabled' : 're-enabled'}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed.');
    }
  };

  const handleToggleRole = async (target: AdminUserRecord) => {
    const nextRole: UserRole = target.role === 'admin' ? 'user' : 'admin';
    if (
      !window.confirm(
        `Change role of ${target.email} from "${target.role}" to "${nextRole}"?`
      )
    ) {
      return;
    }
    try {
      await adminApi.updateUser(target.id, { role: nextRole });
      await loadData();
      onNotify(`Updated ${target.email} role to ${nextRole}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Role update failed.');
    }
  };

  const handleResetPassword = async (target: AdminUserRecord) => {
    if (!window.confirm(`Reset password and revoke sessions for ${target.email}?`)) return;
    try {
      const res = await adminApi.updateUser(target.id, { reset_password: true });
      if (res.temporary_password) {
        setIssuedCreds({ email: target.email, password: res.temporary_password });
      }
      await loadData();
      onNotify(`Password reset for ${target.email}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Password reset failed.');
    }
  };

  const handleDeleteUser = async (target: AdminUserRecord) => {
    const confirmed = window.confirm(
      `Permanently delete user account?\n\n` +
        `Name: ${target.display_name}\n` +
        `Email: ${target.email}\n` +
        `Role: ${target.role}\n` +
        `Activity: ${target.proposal_count} proposal(s), ${target.review_count} review(s)\n\n` +
        `WARNING: Deleting this account is permanent and cannot be undone. All active sessions will be revoked immediately and notifications will be deleted, while historical proposals, reviews, and editorial audit records will be preserved.`
    );
    if (!confirmed) return;
    setError(null);
    setDeletingId(target.id);
    try {
      await adminApi.deleteUser(target.id);
      await loadData();
      onNotify(`Permanently deleted account ${target.email}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete account.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    try {
      await authApi.changePassword(curPw, newPw);
      setCurPw('');
      setNewPw('');
      setPwMsg('Password updated successfully.');
      onNotify('Password updated.');
    } catch (err) {
      setPwMsg(err instanceof ApiError ? err.message : 'Password update failed.');
    }
  };

  return (
    <div className="ed-stack">
      {error && <div className="ed-notice is-accent">{error}</div>}

      <section className="ed-panel ed-stack" style={{ gap: '14px' }}>
        <div>
          <span className="ed-section-label">Live D1 Excel Export</span>
          <h2 className="ed-panel-title" style={{ marginTop: '2px' }}>
            Export Live Data to Excel (.xlsx)
          </h2>
          <p className="ed-small ed-muted" style={{ marginTop: '2px' }}>
            Export active Open Problems, Specific Challenges, or Literature Sources directly from
            Cloudflare D1 as formatted Excel (.xlsx) spreadsheets.
          </p>
        </div>
        <div className="ed-inline" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <button
            type="button"
            className="ed-btn is-primary"
            disabled={exportingExcel !== null}
            onClick={() => void handleExportExcel('problems')}
          >
            <DownloadIcon size={14} />
            <span>
              {exportingExcel === 'problems' ? 'Exporting…' : 'Export Open Problems (.xlsx)'}
            </span>
          </button>
          <button
            type="button"
            className="ed-btn"
            disabled={exportingExcel !== null}
            onClick={() => void handleExportExcel('challenges')}
          >
            <DownloadIcon size={14} />
            <span>
              {exportingExcel === 'challenges' ? 'Exporting…' : 'Export Challenges (.xlsx)'}
            </span>
          </button>
          <button
            type="button"
            className="ed-btn"
            disabled={exportingExcel !== null}
            onClick={() => void handleExportExcel('sources')}
          >
            <DownloadIcon size={14} />
            <span>
              {exportingExcel === 'sources' ? 'Exporting…' : 'Export Sources (.xlsx)'}
            </span>
          </button>
        </div>
      </section>

      <section className="ed-panel ed-stack" style={{ gap: '14px' }}>
        <div className="ed-between" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div className="ed-inline">
            <ShieldIcon size={16} />
            <h2 className="ed-panel-title">User Accounts &amp; Data Export ({users.length})</h2>
          </div>

          <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className="ed-btn is-primary is-sm"
              disabled={exporting !== null || users.length === 0}
              onClick={() => void handleExportUsers('csv')}
            >
              <DownloadIcon size={13} />
              <span>{exporting === 'csv' ? 'Exporting CSV…' : 'Export Users (CSV)'}</span>
            </button>
            <button
              type="button"
              className="ed-btn is-sm"
              disabled={exporting !== null || users.length === 0}
              onClick={() => void handleExportUsers('json')}
            >
              <DownloadIcon size={13} />
              <span>{exporting === 'json' ? 'Exporting JSON…' : 'Export JSON'}</span>
            </button>
          </div>
        </div>

        <form className="ed-form" onSubmit={handleInvite}>
          <div className="ed-field-row">
            <label className="ed-field" style={{ flex: '1 1 200px' }}>
              Account Email
              <input
                type="email"
                className="ed-input"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                required
              />
            </label>
            <label className="ed-field" style={{ flex: '1 1 180px' }}>
              Display Name
              <input
                type="text"
                className="ed-input"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                required
              />
            </label>
            <label className="ed-field" style={{ flex: '0 1 150px' }}>
              Role
              <select
                className="ed-select"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as UserRole)}
              >
                <option value="admin">Admin</option>
                <option value="user">User</option>
              </select>
            </label>
          </div>
          <div className="ed-actions-row">
            <button type="submit" className="ed-btn is-primary is-sm">
              <PlusIcon size={13} />
              <span>Create Account</span>
            </button>
          </div>
        </form>

        {issuedCreds && (
          <div className="ed-panel-soft ed-stack" style={{ gap: '6px', borderColor: 'var(--ed-add)' }}>
            <strong className="ed-small" style={{ color: 'var(--ed-add)' }}>
              One-Time Temporary Credentials (share securely — user will be forced to change on
              first login):
            </strong>
            <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
              <span className="ed-mono ed-code">{issuedCreds.email}</span>
              <span className="ed-mono ed-code">{issuedCreds.password}</span>
              <CopyButton
                text={`Email: ${issuedCreds.email}\nTemporary Password: ${issuedCreds.password}`}
                label="Copy Credentials"
                copiedLabel="Copied"
                className="ed-btn is-sm"
              />
            </div>
          </div>
        )}

        <div className="ed-between" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <div className="ed-chip-row">
            <button
              type="button"
              className="ed-chip"
              aria-pressed={roleFilter === 'all'}
              onClick={() => setRoleFilter('all')}
            >
              All ({users.length})
            </button>
            <button
              type="button"
              className="ed-chip"
              aria-pressed={roleFilter === 'admin'}
              onClick={() => setRoleFilter('admin')}
            >
              Admins ({adminCount})
            </button>
            <button
              type="button"
              className="ed-chip"
              aria-pressed={roleFilter === 'user'}
              onClick={() => setRoleFilter('user')}
            >
              Users ({standardUserCount})
            </button>
          </div>

          <div className="ed-search-wrap" style={{ maxWidth: '280px' }}>
            <span className="ed-search-icon">
              <SearchIcon size={14} />
            </span>
            <input
              type="search"
              className="ed-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by email, name, or GitHub…"
            />
          </div>
        </div>

        <div className="ed-table-wrap">
          <table className="ed-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>Auth</th>
                <th>Activity</th>
                <th>Status</th>
                <th>Created / Last Login</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong className="ed-small">{u.display_name}</strong>
                    <div className="ed-small ed-faint ed-mono">{u.email}</div>
                    {u.github_login && (
                      <div className="ed-small ed-faint ed-mono">GitHub: @{u.github_login}</div>
                    )}
                  </td>
                  <td>
                    <span className={`ed-tag ${u.role === 'admin' ? 'is-ink' : ''}`}>
                      {u.role}
                    </span>
                  </td>
                  <td>
                    <span className="ed-tag ed-mono">{u.auth_provider}</span>
                  </td>
                  <td className="ed-small ed-mono ed-faint" style={{ whiteSpace: 'nowrap' }}>
                    {u.proposal_count} prop · {u.review_count} rev
                  </td>
                  <td>
                    <span className={`ed-tag ${u.is_active ? 'is-add' : 'is-del'}`}>
                      {u.is_active ? 'active' : 'disabled'}
                    </span>
                  </td>
                  <td className="ed-mono ed-small ed-faint" style={{ whiteSpace: 'nowrap' }}>
                    <div>{u.created_at.slice(0, 10)}</div>
                    <div>
                      {u.last_login_at ? u.last_login_at.slice(0, 16).replace('T', ' ') : 'Never'}
                    </div>
                  </td>
                  <td>
                    <div className="ed-inline" style={{ flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="ed-btn is-sm"
                        onClick={() => void handleResetPassword(u)}
                      >
                        Reset PW
                      </button>
                      {u.id !== user.id && (
                        <>
                          <button
                            type="button"
                            className="ed-btn is-sm"
                            onClick={() => void handleToggleRole(u)}
                          >
                            {u.role === 'admin' ? 'Set User' : 'Set Admin'}
                          </button>
                          <button
                            type="button"
                            className="ed-btn is-del-outline is-sm"
                            onClick={() => void handleToggleUser(u)}
                          >
                            {u.is_active ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            className="ed-btn is-del-outline is-sm"
                            disabled={deletingId === u.id}
                            onClick={() => void handleDeleteUser(u)}
                          >
                            {deletingId === u.id ? 'Deleting…' : 'Delete'}
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={7} className="ed-small ed-faint">
                    No users match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Own Password Change */}
      <form className="ed-panel ed-form" onSubmit={handleChangeOwnPassword}>
        <h2 className="ed-panel-title">Change Your Password</h2>
        <div className="ed-field-row">
          <label className="ed-field" style={{ flex: '1 1 200px' }}>
            Current Password
            <input
              type="password"
              className="ed-input"
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              required
            />
          </label>
          <label className="ed-field" style={{ flex: '1 1 200px' }}>
            New Password (≥ 10 chars)
            <input
              type="password"
              className="ed-input"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              required
            />
          </label>
        </div>
        {pwMsg && <span className="ed-small ed-muted">{pwMsg}</span>}
        <div className="ed-actions-row">
          <button
            type="submit"
            className="ed-btn is-sm"
            disabled={!curPw || newPw.length < 10}
          >
            Update Password
          </button>
        </div>
      </form>

      {/* Immutable Audit Log */}
      <section className="ed-panel ed-stack" style={{ gap: '12px' }}>
        <h2 className="ed-panel-title">Immutable Editorial Audit Log ({logs.length})</h2>
        <div className="ed-table-wrap">
          <table className="ed-table">
            <thead>
              <tr>
                <th>Time (UTC)</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Entity</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="ed-mono ed-small ed-faint" style={{ whiteSpace: 'nowrap' }}>
                    {l.created_at.slice(0, 19).replace('T', ' ')}
                  </td>
                  <td className="ed-small">
                    <strong>{l.actor_name}</strong>{' '}
                    <span className="ed-faint">({l.actor_role})</span>
                  </td>
                  <td>
                    <span className="ed-tag ed-mono">{l.action}</span>
                  </td>
                  <td className="ed-mono ed-small">
                    {l.entity_type}:{l.entity_id}
                  </td>
                  <td className="ed-small ed-muted">{l.reason || '—'}</td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={5} className="ed-small ed-faint">
                    No editorial actions logged yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
