import React, { useEffect, useState } from 'react';
import type { AuthUser } from '@opae/core';
import { EditorialMark, GithubIcon, LockIcon, XIcon, useLocale } from '@opae/ui';
import { ApiError, authApi } from '../api/client';
import { TurnstileWidget } from './TurnstileWidget';

export const AuthModal: React.FC<{
  open: boolean;
  initialMode?: 'login' | 'register';
  promptMessage?: string | null;
  githubOAuthEnabled: boolean;
  onClose: () => void;
  onAuthenticated: (user: AuthUser, isNewRegistration: boolean) => void;
}> = ({
  open,
  initialMode = 'login',
  promptMessage,
  githubOAuthEnabled,
  onClose,
  onAuthenticated,
}) => {
  const { t } = useLocale();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileNonce, setTurnstileNonce] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setError(null);
    setPassword('');
    setConfirmPassword('');
    setTurnstileToken('');
    setTurnstileNonce((n) => n + 1);
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await authApi.login(email.trim(), password);
      onAuthenticated(res.user, false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError(t('auth.passwordMinHint', 'Password must be at least 8 characters.'));
      return;
    }
    if (password !== confirmPassword) {
      setError(t('auth.errPasswordMismatch', 'Passwords do not match.'));
      return;
    }
    if (!turnstileToken) {
      setError(t('auth.errTurnstile', 'Please complete the human verification challenge first.'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await authApi.register({
        email: email.trim(),
        display_name: displayName.trim(),
        password,
        turnstile_token: turnstileToken,
      });
      onAuthenticated(res.user, true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
      setTurnstileNonce((n) => n + 1);
    }
  };

  const handleGithubLogin = () => {
    if (!githubOAuthEnabled) {
      setError(
        t(
          'auth.githubUnavailable',
          'GitHub OAuth is not configured on this deployment yet. Please sign in or register with email.'
        )
      );
      return;
    }
    window.location.href = '/api/auth/github';
  };

  return (
    <div className="ed-modal-backdrop" onClick={onClose}>
      <section
        className="ed-auth-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('auth.signInRegister', 'Sign In / Register')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ed-between">
          <div className="ed-inline" style={{ gap: '8px' }}>
            <EditorialMark size={18} />
            <h2 className="ed-panel-title" style={{ fontSize: '18px' }}>
              {mode === 'login'
                ? t('auth.signIn', 'Sign In')
                : t('auth.register', 'Create Account')}
            </h2>
          </div>
          <button
            type="button"
            className="ed-btn is-ghost is-sm"
            onClick={onClose}
            aria-label={t('common.close', 'Close')}
          >
            <XIcon size={16} />
          </button>
        </div>

        {promptMessage && (
          <div className="ed-notice is-accent" style={{ fontSize: '13px' }}>
            <span className="ed-inline" style={{ alignItems: 'flex-start', gap: '8px' }}>
              <LockIcon size={14} />
              <span>{promptMessage}</span>
            </span>
          </div>
        )}

        <div className="ed-auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            className="ed-auth-tab"
            aria-selected={mode === 'login'}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
          >
            {t('auth.signIn', 'Sign In')}
          </button>
          <button
            type="button"
            role="tab"
            className="ed-auth-tab"
            aria-selected={mode === 'register'}
            onClick={() => {
              setMode('register');
              setError(null);
            }}
          >
            {t('auth.register', 'Register')}
          </button>
        </div>

        <button
          type="button"
          className="ed-btn ed-btn-github"
          onClick={handleGithubLogin}
          disabled={submitting}
        >
          <GithubIcon size={15} />
          <span>{t('auth.continueGithub', 'Continue with GitHub')}</span>
        </button>

        <div className="ed-auth-divider">
          <span>{t('auth.orEmail', 'or with email')}</span>
        </div>

        {mode === 'login' ? (
          <form className="ed-form" onSubmit={handleLogin}>
            <label className="ed-field">
              {t('auth.emailLabel', 'Email Address')}
              <input
                type="email"
                className="ed-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('auth.emailPlaceholder', 'you@example.com')}
                autoComplete="email"
                required
              />
            </label>

            <label className="ed-field">
              {t('auth.passwordLabel', 'Password')}
              <input
                type="password"
                className="ed-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </label>

            {error && <div className="ed-notice is-accent">{error}</div>}

            <button
              type="submit"
              className="ed-btn is-primary"
              disabled={submitting || !email.trim() || !password}
              style={{ width: '100%', justifyContent: 'center' }}
            >
              {submitting ? t('auth.loggingIn', 'Signing in…') : t('auth.loginBtn', 'Sign In')}
            </button>
          </form>
        ) : (
          <form className="ed-form" onSubmit={handleRegister}>
            <label className="ed-field">
              {t('auth.displayNameLabel', 'Display Name')}
              <input
                type="text"
                className="ed-input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t('auth.displayNamePlaceholder', 'Your name or handle')}
                autoComplete="name"
                minLength={2}
                maxLength={80}
                required
              />
            </label>

            <label className="ed-field">
              {t('auth.emailLabel', 'Email Address')}
              <input
                type="email"
                className="ed-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('auth.emailPlaceholder', 'you@example.com')}
                autoComplete="email"
                required
              />
            </label>

            <label className="ed-field">
              {t('auth.passwordMinHint', 'Password (≥ 8 characters)')}
              <input
                type="password"
                className="ed-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
            </label>

            <label className="ed-field">
              {t('auth.confirmPasswordLabel', 'Confirm Password')}
              <input
                type="password"
                className="ed-input"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
            </label>

            <TurnstileWidget
              action="register"
              resetNonce={turnstileNonce}
              onTokenChange={setTurnstileToken}
            />

            {error && <div className="ed-notice is-accent">{error}</div>}

            <button
              type="submit"
              className="ed-btn is-primary"
              disabled={submitting || !email.trim() || !displayName.trim() || !password}
              style={{ width: '100%', justifyContent: 'center' }}
            >
              {submitting
                ? t('auth.registering', 'Creating account…')
                : t('auth.registerBtn', 'Create Account & Sign In')}
            </button>
          </form>
        )}
      </section>
    </div>
  );
};

export const ChangePasswordModal: React.FC<{
  open: boolean;
  user: AuthUser;
  forceChange?: boolean;
  onClose: () => void;
  onSuccess: () => void;
}> = ({ open, user, forceChange = false, onClose, onSuccess }) => {
  const { t } = useLocale();
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const minLen = user.role === 'admin' ? 10 : 8;

  useEffect(() => {
    if (!open) return;
    setCurPw('');
    setNewPw('');
    setConfirmPw('');
    setError(null);
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPw.length < minLen) {
      setError(`New password must be at least ${minLen} characters.`);
      return;
    }
    if (newPw !== confirmPw) {
      setError(t('auth.errPasswordMismatch', 'Passwords do not match.'));
      return;
    }
    setSaving(true);
    try {
      await authApi.changePassword(curPw, newPw);
      onSuccess();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ed-modal-backdrop" onClick={forceChange ? undefined : onClose}>
      <section
        className="ed-auth-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('auth.changePassword', 'Change Password')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ed-between">
          <h2 className="ed-panel-title" style={{ fontSize: '18px' }}>
            {t('auth.changePassword', 'Change Password')}
          </h2>
          {!forceChange && (
            <button type="button" className="ed-btn is-ghost is-sm" onClick={onClose}>
              <XIcon size={16} />
            </button>
          )}
        </div>
        <form className="ed-form" onSubmit={handleSubmit}>
          <label className="ed-field">
            {t('auth.currentPassword', 'Current Password')}
            <input
              type="password"
              className="ed-input"
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          <label className="ed-field">
            {t('auth.newPassword', 'New Password')} (≥ {minLen})
            <input
              type="password"
              className="ed-input"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              autoComplete="new-password"
              minLength={minLen}
              required
            />
          </label>
          <label className="ed-field">
            {t('auth.confirmPasswordLabel', 'Confirm Password')}
            <input
              type="password"
              className="ed-input"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              autoComplete="new-password"
              minLength={minLen}
              required
            />
          </label>
          {error && <div className="ed-notice is-accent">{error}</div>}
          <button
            type="submit"
            className="ed-btn is-primary"
            disabled={saving || !curPw || newPw.length < minLen}
            style={{ width: '100%', justifyContent: 'center' }}
          >
            {saving ? '…' : t('auth.updatePassword', 'Update Password')}
          </button>
        </form>
      </section>
    </div>
  );
};
