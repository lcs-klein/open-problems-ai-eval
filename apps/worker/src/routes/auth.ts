import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type {
  AuthMeResponse,
  AuthProvider,
  AuthUser,
  MyProposalsResponse,
  StoredProposal,
  UserRole,
} from '@opae/core';
import type { AppEnv } from '../env';
import {
  requireAuth,
  resolveSessionUser,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
} from '../middleware/auth';
import { checkRateLimit, getClientIp, getClientIpHash } from '../middleware/rateLimit';
import { verifyTurnstileToken } from '../middleware/turnstile';
import {
  generateId,
  generateSessionToken,
  hashPassword,
  sha256Hex,
  timingSafeEqualBytes,
  verifyPassword,
} from '../services/crypto';
import {
  buildAuditInsert,
  mapProposal,
  type ProposalRow,
} from '../services/mappers';

export const authRoutes = new Hono<AppEnv>();

const GITHUB_STATE_COOKIE = 'opae_gh_state';
const ALLOWED_GITHUB_NEXT_RE = /^\/(admin)?$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeGithubNextPath(raw: string | undefined | null): string {
  const value = (raw || '').trim();
  return ALLOWED_GITHUB_NEXT_RE.test(value) ? value : '/';
}

function encodeGithubStateCookie(state: string, nextPath: string): string {
  return `${state}:${sanitizeGithubNextPath(nextPath)}`;
}

function parseGithubStateCookie(raw: string | undefined): { state: string; nextPath: string } {
  if (!raw) return { state: '', nextPath: '/' };
  const sep = raw.indexOf(':');
  if (sep === -1) {
    return { state: raw, nextPath: '/' };
  }
  return {
    state: raw.slice(0, sep),
    nextPath: sanitizeGithubNextPath(raw.slice(sep + 1)),
  };
}

interface UserLoginRow {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  auth_provider: AuthProvider;
  github_id: string | null;
  github_login: string | null;
  avatar_url: string | null;
  password_hash: string | null;
  password_salt: string | null;
  is_active: number;
  must_change_password: number;
  last_login_at: string | null;
}

function toAuthUser(row: UserLoginRow, lastLoginAt?: string | null): AuthUser {
  return {
    id: row.id,
    email: row.email,
    display_name: row.display_name,
    role: row.role,
    auth_provider: row.auth_provider || 'email',
    github_login: row.github_login,
    avatar_url: row.avatar_url,
    has_password: Boolean(row.password_hash && row.password_salt),
    must_change_password: row.must_change_password === 1,
    last_login_at: lastLoginAt !== undefined ? lastLoginAt : row.last_login_at,
  };
}

async function issueSession(
  c: Context<AppEnv>,
  userId: string,
  ipHash: string
): Promise<string> {
  const rawToken = generateSessionToken();
  const tokenHash = await sha256Hex(rawToken);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresIso = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000).toISOString();
  const userAgent = (c.req.header('User-Agent') || '').slice(0, 200);

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO sessions (token_hash, user_id, expires_at, ip_hint, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(tokenHash, userId, expiresIso, ipHash.slice(0, 12), userAgent, nowIso),
    c.env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(nowIso, userId),
    c.env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(nowIso),
  ]);

  const isHttps = new URL(c.req.url).protocol === 'https:';
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });

  return nowIso;
}

function isGithubOAuthConfigured(env: AppEnv['Bindings']): boolean {
  return Boolean(env.GITHUB_CLIENT_ID?.trim() && env.GITHUB_CLIENT_SECRET?.trim());
}

authRoutes.get('/me', async (c) => {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  const resolved = await resolveSessionUser(c.env.DB, token);
  const githubEnabled = isGithubOAuthConfigured(c.env);

  if (!resolved) {
    const res: AuthMeResponse = {
      authenticated: false,
      user: null,
      unread_notifications: 0,
      github_oauth_enabled: githubEnabled,
    };
    c.header('Cache-Control', 'no-store');
    return c.json(res, 200);
  }

  const unreadRow = await c.env.DB.prepare(
    'SELECT COUNT(*) AS cnt FROM user_notifications WHERE user_id = ? AND is_read = 0'
  )
    .bind(resolved.user.id)
    .first<{ cnt: number }>();

  const res: AuthMeResponse = {
    authenticated: true,
    user: resolved.user,
    unread_notifications: Number(unreadRow?.cnt ?? 0),
    github_oauth_enabled: githubEnabled,
  };
  c.header('Cache-Control', 'no-store');
  return c.json(res, 200);
});

authRoutes.post('/register', async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    email?: string;
    display_name?: string;
    password?: string;
    turnstile_token?: string;
  } | null;

  const email = (body?.email || '').trim().toLowerCase();
  const displayName = (body?.display_name || '').trim();
  const password = body?.password || '';

  if (!email || !EMAIL_RE.test(email) || email.length > 200) {
    return c.json({ error: 'Please provide a valid email address.' }, 400);
  }
  if (displayName.length < 2 || displayName.length > 80) {
    return c.json({ error: 'Display name must be between 2 and 80 characters.' }, 400);
  }
  if (password.length < 8 || password.length > 128) {
    return c.json({ error: 'Password must be at least 8 characters.' }, 400);
  }

  const clientIp = getClientIp(c);
  const ipHash = await getClientIpHash(c);
  const reqHost = new URL(c.req.url).hostname;

  const turnstile = await verifyTurnstileToken({
    token: body?.turnstile_token,
    expectedAction: 'register',
    clientIp,
    requestHostname: reqHost,
    env: c.env,
  });
  if (!turnstile.ok) {
    return c.json({ error: turnstile.reason || 'Human verification failed.' }, 403);
  }

  const rlIp = await checkRateLimit(c.env.DB, `register:ip:${ipHash}`, 5, 3600);
  if (!rlIp.allowed) {
    c.header('Retry-After', String(rlIp.retryAfterSeconds));
    return c.json({ error: 'Too many registration attempts. Please try again later.' }, 429);
  }

  const dup = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (dup) {
    return c.json({ error: 'An account with this email already exists. Please sign in.' }, 409);
  }

  const { hashHex, saltHex } = await hashPassword(password);
  const userId = generateId('USR');
  const nowIso = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO users (
      id, email, display_name, role, password_hash, password_salt,
      auth_provider, is_active, must_change_password, created_at, created_by
    ) VALUES (?, ?, ?, 'user', ?, ?, 'email', 1, 0, ?, 'self_register')`
  )
    .bind(userId, email, displayName, hashHex, saltHex, nowIso)
    .run();

  const loginAt = await issueSession(c, userId, ipHash);

  const user: AuthUser = {
    id: userId,
    email,
    display_name: displayName,
    role: 'user',
    auth_provider: 'email',
    github_login: null,
    avatar_url: null,
    has_password: true,
    must_change_password: false,
    last_login_at: loginAt,
  };

  return c.json({ authenticated: true, user }, 201);
});

authRoutes.post('/login', async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    email?: string;
    password?: string;
  } | null;

  const email = (body?.email || '').trim().toLowerCase();
  const password = body?.password || '';

  if (!email || !password) {
    return c.json({ error: 'Email and password are required.' }, 400);
  }

  const ipHash = await getClientIpHash(c);
  const rlIp = await checkRateLimit(c.env.DB, `login:ip:${ipHash}`, 10, 900);
  const rlEmail = await checkRateLimit(c.env.DB, `login:email:${email}`, 10, 900);
  if (!rlIp.allowed || !rlEmail.allowed) {
    const retry = Math.max(rlIp.retryAfterSeconds, rlEmail.retryAfterSeconds);
    c.header('Retry-After', String(retry));
    return c.json({ error: 'Too many login attempts. Please wait and try again.' }, 429);
  }

  const user = await c.env.DB.prepare(
    `SELECT id, email, display_name, role, auth_provider, github_id, github_login, avatar_url,
            password_hash, password_salt, is_active, must_change_password, last_login_at
     FROM users WHERE email = ?`
  )
    .bind(email)
    .first<UserLoginRow>();

  if (!user || user.is_active !== 1) {
    return c.json({ error: 'Invalid email or password.' }, 401);
  }

  if (!user.password_hash || !user.password_salt) {
    return c.json(
      { error: 'This account was registered with GitHub. Please sign in with GitHub.' },
      401
    );
  }

  const valid = await verifyPassword(password, user.password_hash, user.password_salt);
  if (!valid) {
    return c.json({ error: 'Invalid email or password.' }, 401);
  }

  const loginAt = await issueSession(c, user.id, ipHash);

  return c.json({
    authenticated: true,
    user: toAuthUser(user, loginAt),
  });
});

// --- GitHub OAuth 2.0 ---
authRoutes.get('/github', async (c) => {
  const nextPath = sanitizeGithubNextPath(c.req.query('next'));
  if (!isGithubOAuthConfigured(c.env)) {
    return c.redirect(`${nextPath}?auth_error=github_not_configured`, 302);
  }

  const reqUrl = new URL(c.req.url);
  const redirectUri = `${reqUrl.origin}/api/auth/github/callback`;
  const state = generateSessionToken();
  const isHttps = reqUrl.protocol === 'https:';

  setCookie(c, GITHUB_STATE_COOKIE, encodeGithubStateCookie(state, nextPath), {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'Lax',
    path: '/',
    maxAge: 600,
  });

  const authorizeUrl = new URL('https://github.com/login/oauth/authorize');
  authorizeUrl.searchParams.set('client_id', c.env.GITHUB_CLIENT_ID!.trim());
  authorizeUrl.searchParams.set('redirect_uri', redirectUri);
  authorizeUrl.searchParams.set('scope', 'read:user user:email');
  authorizeUrl.searchParams.set('state', state);

  return c.redirect(authorizeUrl.toString(), 302);
});

interface GithubUserPayload {
  id: number;
  login: string;
  name?: string | null;
  email?: string | null;
  avatar_url?: string | null;
}

interface GithubEmailPayload {
  email: string;
  primary: boolean;
  verified: boolean;
}

authRoutes.get('/github/callback', async (c) => {
  const { state: expectedState, nextPath } = parseGithubStateCookie(
    getCookie(c, GITHUB_STATE_COOKIE)
  );
  deleteCookie(c, GITHUB_STATE_COOKIE, { path: '/' });

  const redirectError = (code: string) => c.redirect(`${nextPath}?auth_error=${code}`, 302);
  const redirectSuccess = () => c.redirect(`${nextPath}?auth=github_ok`, 302);

  if (!isGithubOAuthConfigured(c.env)) {
    return redirectError('github_not_configured');
  }

  const code = c.req.query('code');
  const state = c.req.query('state');
  const oauthError = c.req.query('error');

  if (oauthError || !code) {
    return redirectError('github_cancelled');
  }
  const encoder = new TextEncoder();
  if (
    !expectedState ||
    !state ||
    !timingSafeEqualBytes(encoder.encode(state), encoder.encode(expectedState))
  ) {
    return redirectError('github_state_mismatch');
  }

  const reqUrl = new URL(c.req.url);
  const redirectUri = `${reqUrl.origin}/api/auth/github/callback`;

  try {
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': 'Open-Problems-AI-Eval',
      },
      body: JSON.stringify({
        client_id: c.env.GITHUB_CLIENT_ID!.trim(),
        client_secret: c.env.GITHUB_CLIENT_SECRET!.trim(),
        code,
        redirect_uri: redirectUri,
      }),
    });

    if (!tokenRes.ok) {
      return redirectError('github_token_failed');
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string; error?: string };
    const accessToken = tokenJson.access_token;
    if (!accessToken) {
      return redirectError('github_token_failed');
    }

    const ghHeaders = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${accessToken}`,
      'User-Agent': 'Open-Problems-AI-Eval',
    };

    const [profileRes, emailsRes] = await Promise.all([
      fetch('https://api.github.com/user', { headers: ghHeaders }),
      fetch('https://api.github.com/user/emails', { headers: ghHeaders }),
    ]);

    if (!profileRes.ok) {
      return redirectError('github_profile_failed');
    }

    const profile = (await profileRes.json()) as GithubUserPayload;
    const githubId = String(profile.id || '').trim();
    const githubLogin = String(profile.login || '').trim();
    if (!githubId || !githubLogin) {
      return redirectError('github_profile_failed');
    }

    let verifiedEmail = '';
    if (emailsRes.ok) {
      const emails = (await emailsRes.json()) as GithubEmailPayload[];
      if (Array.isArray(emails)) {
        const primaryVerified = emails.find(
          (e) =>
            e.primary === true &&
            e.verified === true &&
            typeof e.email === 'string' &&
            e.email.trim().length > 0
        );
        const anyVerified = emails.find(
          (e) => e.verified === true && typeof e.email === 'string' && e.email.trim().length > 0
        );
        verifiedEmail = (primaryVerified?.email || anyVerified?.email || '').trim().toLowerCase();
      }
    }
    if (!verifiedEmail) {
      return redirectError('github_no_verified_email');
    }

    const displayName = (profile.name || githubLogin).trim().slice(0, 80) || githubLogin;
    const avatarUrl = profile.avatar_url ? String(profile.avatar_url).slice(0, 400) : null;

    // 1. Lookup by github_id first, then by verified email
    let existing = await c.env.DB.prepare(
      `SELECT id, email, display_name, role, auth_provider, github_id, github_login, avatar_url,
              password_hash, password_salt, is_active, must_change_password, last_login_at
       FROM users WHERE github_id = ?`
    )
      .bind(githubId)
      .first<UserLoginRow>();

    if (!existing) {
      existing = await c.env.DB.prepare(
        `SELECT id, email, display_name, role, auth_provider, github_id, github_login, avatar_url,
                password_hash, password_salt, is_active, must_change_password, last_login_at
         FROM users WHERE email = ?`
      )
        .bind(verifiedEmail)
        .first<UserLoginRow>();
    }

    let userId: string;
    if (existing) {
      if (existing.is_active !== 1) {
        return redirectError('account_disabled');
      }

      const nextProvider: AuthProvider =
        existing.password_hash && existing.password_salt ? 'both' : 'github';
      await c.env.DB.prepare(
        `UPDATE users
         SET github_id = ?, github_login = ?, avatar_url = ?, auth_provider = ?
         WHERE id = ?`
      )
        .bind(githubId, githubLogin, avatarUrl, nextProvider, existing.id)
        .run();
      userId = existing.id;
    } else {
      userId = generateId('USR');
      const nowIso = new Date().toISOString();
      await c.env.DB.prepare(
        `INSERT INTO users (
          id, email, display_name, role, password_hash, password_salt,
          auth_provider, github_id, github_login, avatar_url,
          is_active, must_change_password, created_at, created_by
        ) VALUES (?, ?, ?, 'user', NULL, NULL, 'github', ?, ?, ?, 1, 0, ?, 'github_oauth')`
      )
        .bind(userId, verifiedEmail, displayName, githubId, githubLogin, avatarUrl, nowIso)
        .run();
    }

    const ipHash = await getClientIpHash(c);
    await issueSession(c, userId, ipHash);

    return redirectSuccess();
  } catch (err) {
    console.error(
      JSON.stringify({
        level: 'error',
        msg: 'github_oauth_error',
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return redirectError('github_failed');
  }
});

authRoutes.post('/logout', async (c) => {
  const rawToken = getCookie(c, SESSION_COOKIE_NAME);
  if (rawToken) {
    const tokenHash = await sha256Hex(rawToken);
    await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
  }
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
  return c.json({ ok: true });
});

authRoutes.post('/change-password', requireAuth, async (c) => {
  const user = c.get('user')!;
  const currentSessionHash = c.get('sessionTokenHash')!;
  const body = (await c.req.json().catch(() => null)) as {
    current_password?: string;
    new_password?: string;
  } | null;

  const currentPassword = body?.current_password || '';
  const newPassword = body?.new_password || '';
  const minLen = user.role === 'admin' ? 10 : 8;

  if (!currentPassword || newPassword.length < minLen) {
    return c.json(
      { error: `Current password is required and new password must be at least ${minLen} characters.` },
      400
    );
  }

  const row = await c.env.DB.prepare(
    'SELECT password_hash, password_salt FROM users WHERE id = ?'
  )
    .bind(user.id)
    .first<{ password_hash: string | null; password_salt: string | null }>();

  if (!row?.password_hash || !row?.password_salt) {
    return c.json(
      { error: 'Password change is not available for GitHub-only accounts.' },
      400
    );
  }

  if (!(await verifyPassword(currentPassword, row.password_hash, row.password_salt))) {
    return c.json({ error: 'Current password is incorrect.' }, 401);
  }

  const next = await hashPassword(newPassword);
  await c.env.DB.batch([
    c.env.DB.prepare(
      'UPDATE users SET password_hash = ?, password_salt = ?, must_change_password = 0 WHERE id = ?'
    ).bind(next.hashHex, next.saltHex, user.id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(
      user.id,
      currentSessionHash
    ),
    buildAuditInsert(c.env.DB, {
      actor: user,
      action: 'auth.change_password',
      entityType: 'user',
      entityId: user.id,
      reason: 'User updated own password',
    }),
  ]);

  return c.json({ ok: true });
});

function sanitizeProposalForSubmitter(proposal: StoredProposal): StoredProposal {
  if (proposal.moderation_status !== 'spam') return proposal;
  return {
    ...proposal,
    moderation_status: 'rejected',
    reviewed_by: null,
    reviewed_by_name: null,
    review_notes: null,
    decision_id: null,
  };
}

// Allows logged-in users to list their own submitted proposals (newest first)
authRoutes.get('/my-proposals', requireAuth, async (c) => {
  const user = c.get('user')!;
  const res = await c.env.DB.prepare(
    `SELECT * FROM proposals
     WHERE submitter_user_id = ?
     ORDER BY created_at DESC
     LIMIT 100`
  )
    .bind(user.id)
    .all<ProposalRow>();

  const proposals = ((res.results || []) as unknown as ProposalRow[])
    .map(mapProposal)
    .map(sanitizeProposalForSubmitter);

  c.header('Cache-Control', 'no-store');
  const response: MyProposalsResponse = { proposals };
  return c.json(response);
});

// Allows logged-in users to retrieve their own proposal (e.g. for inspecting or revising from inbox)
authRoutes.get('/my-proposals/:id', requireAuth, async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(
    'SELECT * FROM proposals WHERE id = ? AND submitter_user_id = ?'
  )
    .bind(id, user.id)
    .first<ProposalRow>();

  if (!row) {
    return c.json({ error: 'Proposal not found.' }, 404);
  }

  c.header('Cache-Control', 'no-store');
  return c.json({ proposal: sanitizeProposalForSubmitter(mapProposal(row)) });
});

// Allows logged-in users to withdraw their own pending proposal before moderation
authRoutes.delete('/my-proposals/:id', requireAuth, async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(
    'SELECT * FROM proposals WHERE id = ? AND submitter_user_id = ?'
  )
    .bind(id, user.id)
    .first<ProposalRow>();

  if (!row) {
    return c.json({ error: 'Proposal not found.' }, 404);
  }

  if (row.moderation_status !== 'pending') {
    return c.json(
      { error: 'This proposal has already been reviewed and can no longer be withdrawn.' },
      409
    );
  }

  const delRes = await c.env.DB.prepare(
    `DELETE FROM proposals
     WHERE id = ? AND submitter_user_id = ? AND moderation_status = 'pending'`
  )
    .bind(id, user.id)
    .run();

  if (!delRes.meta || Number(delRes.meta.changes ?? 0) === 0) {
    return c.json(
      { error: 'This proposal has already been reviewed and can no longer be withdrawn.' },
      409
    );
  }

  await buildAuditInsert(c.env.DB, {
    actor: user,
    action: 'proposal.withdraw',
    entityType: 'proposal',
    entityId: id,
    before: mapProposal(row),
    reason: 'Withdrawn by submitter',
  }).run();

  return c.json({ ok: true, id });
});
