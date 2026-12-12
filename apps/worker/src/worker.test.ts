import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: typeof DatabaseSyncType };
import type {
  AdminSiteConfigResponse,
  AuthMeResponse,
  ModerationQueueResponse,
  MyProposalsResponse,
  NotificationsResponse,
  ProposalHistoryResponse,
  PublicBootstrapResponse,
  StoredProposal,
} from '@opae/core';
import type { AppBindings } from './env';
import { createApp } from './index';
import { hashPassword } from './services/crypto';

/**
 * Lightweight D1Database adapter backed by Node 24's built-in node:sqlite
 * for deterministic, fast API integration testing.
 */
function createSqliteD1(sqlite: DatabaseSyncType): D1Database {
  const makeStatement = (sql: string, boundParams: unknown[] = []): D1PreparedStatement => {
    const stmtObj = {
      bind(...values: unknown[]) {
        return makeStatement(sql, values);
      },
      async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
        const prepared = sqlite.prepare(sql);
        const row = prepared.get(...(boundParams as never[])) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (colName) return (row[colName] ?? null) as T | null;
        return row as T;
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const prepared = sqlite.prepare(sql);
        const results = prepared.all(...(boundParams as never[])) as T[];
        return {
          results,
          success: true,
          meta: {
            duration: 0,
            size_after: 0,
            rows_read: results.length,
            rows_written: 0,
            last_row_id: 0,
            changed_db: false,
            changes: 0,
          },
        };
      },
      async run(): Promise<D1Result<Record<string, unknown>>> {
        const prepared = sqlite.prepare(sql);
        const info = prepared.run(...(boundParams as never[]));
        return {
          results: [],
          success: true,
          meta: {
            duration: 0,
            size_after: 0,
            rows_read: 0,
            rows_written: Number(info.changes),
            last_row_id: Number(info.lastInsertRowid),
            changed_db: Number(info.changes) > 0,
            changes: Number(info.changes),
          },
        };
      },
      async raw<T = unknown[]>(): Promise<T[]> {
        const prepared = sqlite.prepare(sql);
        const rows = prepared.all(...(boundParams as never[])) as Record<string, unknown>[];
        return rows.map((r) => Object.values(r)) as T[];
      },
      _sql: sql,
      _params: boundParams,
    };
    return stmtObj as unknown as D1PreparedStatement;
  };

  const db = {
    prepare(sql: string) {
      return makeStatement(sql, []);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      sqlite.exec('BEGIN');
      try {
        const out: D1Result<T>[] = [];
        for (const st of statements) {
          const inner = st as unknown as { _sql: string; _params: unknown[] };
          const trimmed = inner._sql.trim().toUpperCase();
          if (trimmed.startsWith('SELECT') || trimmed.startsWith('WITH')) {
            out.push((await st.all()) as unknown as D1Result<T>);
          } else {
            out.push((await st.run()) as unknown as D1Result<T>);
          }
        }
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  };

  return db as unknown as D1Database;
}

function extractCookie(res: Response, name = 'opae_session'): string {
  const setCookies =
    typeof (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === 'function'
      ? (res.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
      : [res.headers.get('set-cookie') || ''];
  for (const raw of setCookies) {
    const pair = raw.split(';')[0] || '';
    if (pair.startsWith(`${name}=`)) return pair;
  }
  return '';
}

describe('OPAE Worker API integration', () => {
  let sqlite: DatabaseSyncType;
  let env: AppBindings;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    sqlite = new DatabaseSync(':memory:');
    const migration0001 = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/worker/migrations/0001_init.sql'),
      'utf8'
    );
    const migration0003 = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/worker/migrations/0003_user_auth_and_notifications.sql'),
      'utf8'
    );
    const migration0004 = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/worker/migrations/0004_cms_extensions.sql'),
      'utf8'
    );
    const migration0005 = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/worker/migrations/0005_proposal_manual_approval.sql'),
      'utf8'
    );
    sqlite.exec(migration0001);

    const db = createSqliteD1(sqlite);
    const now = new Date().toISOString();
    const adminPw = await hashPassword('AdminPass1234!');
    const legacyModPw = await hashPassword('ModPass12345!');

    // Seed pre-0003 users (including a legacy moderator row to verify migration 0003 upgrades it to admin)
    await db.batch([
      db
        .prepare(
          `INSERT INTO users (id, email, display_name, role, password_hash, password_salt, is_active, must_change_password, created_at)
           VALUES ('USR-ADMIN', 'admin@test.org', 'Lead Admin', 'admin', ?, ?, 1, 0, ?)`
        )
        .bind(adminPw.hashHex, adminPw.saltHex, now),
      db
        .prepare(
          `INSERT INTO users (id, email, display_name, role, password_hash, password_salt, is_active, must_change_password, created_at)
           VALUES ('USR-LEGACY-MOD', 'mod@test.org', 'Legacy Co-Author', 'moderator', ?, ?, 1, 0, ?)`
        )
        .bind(legacyModPw.hashHex, legacyModPw.saltHex, now),
    ]);

    // Apply migration 0003, 0004 & 0005 on top of existing data
    sqlite.exec(migration0003);
    sqlite.exec(migration0004);
    sqlite.exec(migration0005);

    env = {
      DB: db,
      ENVIRONMENT: 'test',
      TURNSTILE_SECRET_KEY: '',
      GITHUB_CLIENT_ID: 'gh-test-client-id',
      GITHUB_CLIENT_SECRET: 'gh-test-client-secret',
    };
    app = createApp();

    const userPw = await hashPassword('UserPass1234!');
    const seedStmts: D1PreparedStatement[] = [
      db
        .prepare(
          `INSERT INTO users (
            id, email, display_name, role, password_hash, password_salt,
            auth_provider, is_active, must_change_password, created_at, created_by
          ) VALUES ('USR-REGULAR', 'user@test.org', 'Dr. Community', 'user', ?, ?, 'email', 1, 0, ?, 'self_register')`
        )
        .bind(userPw.hashHex, userPw.saltHex, now),
      db
        .prepare(
          `INSERT INTO agenda_meta (key, value_json, updated_at) VALUES ('terminology_rules', ?, ?)`
        )
        .bind(
          JSON.stringify([
            {
              id: 'TERM-1',
              locked_term: 'capabilities',
              disallowed_substitutes: ['skills'],
              severity: 'warning',
              paper_context: 'Section 1',
              rationale: 'Preserve manuscript wording',
            },
          ]),
          now
        ),
      db
        .prepare(
          `INSERT INTO agenda_meta (key, value_json, updated_at) VALUES ('current_version', '"v1"', ?)`
        )
        .bind(now),
      db
        .prepare(
          `INSERT INTO specific_challenges (
            id, title, kind, problem_ids_json, status, owners_json, evidence_json, extra_json, is_active, sort_order, updated_at
          ) VALUES ('SC.1', 'Benchmark Challenge', 'Empirical', '["C.F1a"]', 'Open for owners', '[]', '[]', '{}', 1, 0, ?)`
        )
        .bind(now),
      db
        .prepare(
          `INSERT INTO internal_experts (id, expert, wording, wording_en, payload_json, sort_order)
           VALUES ('E01', 'Expert A', '这是内部中文专家反馈', 'Internal feedback', '{"id":"E01","wording":"这是内部中文专家反馈"}', 0)`
        ),
    ];

    // Seed 7 Open Problems to test unauthenticated 5-item server-side preview truncation
    const problemIds = ['C.F1a', 'C.F2a', 'C.T1a', 'C.V1a', 'C.D1a', 'C.L1a', 'C.I1a'];
    problemIds.forEach((pid, idx) => {
      seedStmts.push(
        db
          .prepare(
            `INSERT INTO open_problems (
              id, category, title, description, scores_json, paper_section_id,
              manuscript_alignment, status, lineage_json, provenance_json,
              governance_json, terminology_alerts_json, public_extra_json,
              internal_extra_json, sort_order, updated_at
            ) VALUES (
              ?, 'F', ?, ?, '[4,3,3,2,2]', '1.1', 'aligned', 'active',
              '{"what_changed":"Initial","why_changed":"Baseline justification detail","justification_status":"documented"}',
              '{"author_type":"human","proposer_name":"Authors","known_ai_role":"None"}',
              '{"status":"screening_recommendation","moderator_signoff":{"moderator_name":null,"decision_date":null,"notes":null}}',
              '[]', '{"reference_ids":["S001"],"research_targets":["Target Alpha"]}',
              '{"expert_ids":["E01"],"notes":"内部中文批注绝不能公开"}', ?, ?
            )`
          )
          .bind(
            pid,
            idx === 0 ? 'Original Title' : `Open Problem ${pid}`,
            `Detailed scientific description for ${pid} covering capabilities and evaluation protocols in depth beyond 150 characters so that preview truncation can be verified reliably in integration tests.`,
            idx,
            now
          )
      );
    });

    await db.batch(seedStmts);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function loginAs(email: string, password: string): Promise<string> {
    const res = await app.request(
      'https://example.workers.dev/api/auth/login',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({ email, password }),
      },
      env
    );
    expect(res.status).toBe(200);
    return extractCookie(res);
  }

  it('allows unauthenticated full public browsing while blocking protected endpoints', async () => {
    // Unauthenticated API blocks
    expect(
      (await app.request('https://example.workers.dev/api/internal/crosswalk', {}, env)).status
    ).toBe(401);
    expect(
      (await app.request('https://example.workers.dev/api/admin/queue', {}, env)).status
    ).toBe(401);
    expect(
      (await app.request('https://example.workers.dev/api/notifications', {}, env)).status
    ).toBe(401);
    expect(
      (
        await app.request(
          'https://example.workers.dev/api/public/releases/v1/snapshot',
          {},
          env
        )
      ).status
    ).toBe(401);
    expect(
      (
        await app.request(
          'https://example.workers.dev/api/public/proposals',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: 'https://example.workers.dev',
            },
            body: JSON.stringify({ proposal_type: 'revise' }),
          },
          env
        )
      ).status
    ).toBe(401);
    expect(
      (
        await app.request(
          'https://example.workers.dev/api/public/reviews',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: 'https://example.workers.dev',
            },
            body: JSON.stringify({ target_id: 'C.F1a', stance: 'support', summary: 'Great problem framing' }),
          },
          env
        )
      ).status
    ).toBe(401);

    // Unauthenticated bootstrap returns the full public agenda dataset while strictly excluding internal fields
    const bootRes = await app.request('https://example.workers.dev/api/public/bootstrap', {}, env);
    expect(bootRes.status).toBe(200);
    const bootText = await bootRes.text();
    expect(bootText).not.toContain('内部中文批注');
    expect(bootText).toContain('Target Alpha');
    expect(bootText).toContain('Baseline justification detail');
    expect(bootText).toContain('C.L1a');
    expect(bootText).toContain('C.I1a');

    const boot = JSON.parse(bootText) as PublicBootstrapResponse;
    expect(boot.bundle.open_problems.length).toBe(7);
    expect(boot.counts?.open_problems).toBe(7);
    expect(boot.bundle.open_problems[0].scores).toEqual([4, 3, 3, 2, 2]);
    expect(boot.bundle.specific_challenges.length).toBe(1);
    expect(boot.counts?.specific_challenges).toBe(1);
  });

  it('supports email self-registration, unlocks full Open Problems, and blocks regular users from admin/internal APIs', async () => {
    const regRes = await app.request(
      'https://example.workers.dev/api/auth/register',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          email: 'newcomer@university.edu',
          display_name: 'Alice Researcher',
          password: 'SafePassword99',
          turnstile_token: 'dev-turnstile-bypass',
        }),
      },
      env
    );
    expect(regRes.status).toBe(201);
    const userCookie = extractCookie(regRes);
    expect(userCookie).toContain('opae_session=');

    // Duplicate email rejected with 409
    const dupRes = await app.request(
      'https://example.workers.dev/api/auth/register',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          email: 'newcomer@university.edu',
          display_name: 'Duplicate',
          password: 'SafePassword99',
          turnstile_token: 'dev-turnstile-bypass',
        }),
      },
      env
    );
    expect(dupRes.status).toBe(409);

    // Authenticated regular user gets full access to all 7 Open Problems & details
    const bootRes = await app.request(
      'https://example.workers.dev/api/public/bootstrap',
      { headers: { Cookie: userCookie } },
      env
    );
    expect(bootRes.status).toBe(200);
    const bootText = await bootRes.text();
    expect(bootText).not.toContain('内部中文批注');
    const boot = JSON.parse(bootText) as PublicBootstrapResponse;
    expect(boot.bundle.open_problems.length).toBe(7);
    expect(boot.bundle.open_problems[0].scores).toEqual([4, 3, 3, 2, 2]);
    expect(boot.bundle.specific_challenges.length).toBe(1);

    // Regular user is strictly forbidden (403) from ALL /api/admin/* and /api/internal/* routes
    expect(
      (
        await app.request(
          'https://example.workers.dev/api/admin/queue',
          { headers: { Cookie: userCookie } },
          env
        )
      ).status
    ).toBe(403);
    expect(
      (
        await app.request(
          'https://example.workers.dev/api/admin/users',
          { headers: { Cookie: userCookie } },
          env
        )
      ).status
    ).toBe(403);
    expect(
      (
        await app.request(
          'https://example.workers.dev/api/admin/users/export?format=csv',
          { headers: { Cookie: userCookie } },
          env
        )
      ).status
    ).toBe(403);
    expect(
      (
        await app.request(
          'https://example.workers.dev/api/internal/crosswalk',
          { headers: { Cookie: userCookie } },
          env
        )
      ).status
    ).toBe(403);
  });

  it('supports GitHub OAuth sign-in for regular and admin users, with next=/admin redirect', async () => {
    // Step 1: Start OAuth flow for regular user (default next='/')
    const startRes = await app.request('https://example.workers.dev/api/auth/github', {}, env);
    expect(startRes.status).toBe(302);
    const location = startRes.headers.get('location') || '';
    expect(location).toContain('https://github.com/login/oauth/authorize');
    const stateCookie = extractCookie(startRes, 'opae_gh_state');
    const stateParam = new URL(location).searchParams.get('state')!;
    expect(stateCookie).toContain(stateParam);

    // Mock GitHub API responses for a brand new GitHub user
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('github.com/login/oauth/access_token')) {
        return new Response(JSON.stringify({ access_token: 'gho_mock_token' }), { status: 200 });
      }
      if (url.includes('api.github.com/user/emails')) {
        return new Response(
          JSON.stringify([{ email: 'octo@github.dev', primary: true, verified: true }]),
          { status: 200 }
        );
      }
      if (url.includes('api.github.com/user')) {
        return new Response(
          JSON.stringify({
            id: 424242,
            login: 'octocat',
            name: 'Octo Cat',
            avatar_url: 'https://avatars.githubusercontent.com/u/424242',
          }),
          { status: 200 }
        );
      }
      return new Response('not found', { status: 404 });
    });

    const cbRes = await app.request(
      `https://example.workers.dev/api/auth/github/callback?code=mock_code&state=${encodeURIComponent(stateParam)}`,
      { headers: { Cookie: stateCookie } },
      env
    );
    expect(cbRes.status).toBe(302);
    expect(cbRes.headers.get('location')).toBe('/?auth=github_ok');
    const ghSessionCookie = extractCookie(cbRes);
    expect(ghSessionCookie).toContain('opae_session=');

    const meRes = await app.request(
      'https://example.workers.dev/api/auth/me',
      { headers: { Cookie: ghSessionCookie } },
      env
    );
    const me = (await meRes.json()) as AuthMeResponse;
    expect(me.authenticated).toBe(true);
    expect(me.user?.role).toBe('user');
    expect(me.user?.auth_provider).toBe('github');
    expect(me.user?.github_login).toBe('octocat');

    // Step 2: Admin login via GitHub OAuth with next=/admin -> succeeds, links GitHub, keeps role='admin'
    const startRes2 = await app.request(
      'https://example.workers.dev/api/auth/github?next=/admin',
      {},
      env
    );
    expect(startRes2.status).toBe(302);
    const stateCookie2 = extractCookie(startRes2, 'opae_gh_state');
    const stateParam2 = new URL(startRes2.headers.get('location')!).searchParams.get('state')!;
    expect(stateCookie2).toContain(stateParam2);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('github.com/login/oauth/access_token')) {
        return new Response(JSON.stringify({ access_token: 'gho_admin_token' }), { status: 200 });
      }
      if (url.includes('api.github.com/user/emails')) {
        return new Response(
          JSON.stringify([{ email: 'admin@test.org', primary: true, verified: true }]),
          { status: 200 }
        );
      }
      if (url.includes('api.github.com/user')) {
        return new Response(
          JSON.stringify({
            id: 999999,
            login: 'admin-gh',
            name: 'Admin GH',
            avatar_url: 'https://avatars.githubusercontent.com/u/999999',
          }),
          { status: 200 }
        );
      }
      return new Response('not found', { status: 404 });
    });

    const adminGhRes = await app.request(
      `https://example.workers.dev/api/auth/github/callback?code=mock_code&state=${encodeURIComponent(stateParam2)}`,
      { headers: { Cookie: stateCookie2 } },
      env
    );
    expect(adminGhRes.status).toBe(302);
    expect(adminGhRes.headers.get('location')).toBe('/admin?auth=github_ok');
    const adminSessionCookie = extractCookie(adminGhRes);
    expect(adminSessionCookie).toContain('opae_session=');

    const adminMeRes = await app.request(
      'https://example.workers.dev/api/auth/me',
      { headers: { Cookie: adminSessionCookie } },
      env
    );
    const adminMe = (await adminMeRes.json()) as AuthMeResponse;
    expect(adminMe.authenticated).toBe(true);
    expect(adminMe.user?.email).toBe('admin@test.org');
    expect(adminMe.user?.role).toBe('admin');
    expect(adminMe.user?.auth_provider).toBe('both');
    expect(adminMe.user?.github_login).toBe('admin-gh');

    const queueRes = await app.request(
      'https://example.workers.dev/api/admin/queue',
      { headers: { Cookie: adminSessionCookie } },
      env
    );
    expect(queueRes.status).toBe(200);

    // Step 3: Disabled admin account must still be blocked on GitHub OAuth
    await env.DB.prepare('UPDATE users SET is_active = 0 WHERE id = ?').bind('USR-ADMIN').run();
    const startRes3 = await app.request(
      'https://example.workers.dev/api/auth/github?next=/admin',
      {},
      env
    );
    const stateCookie3 = extractCookie(startRes3, 'opae_gh_state');
    const stateParam3 = new URL(startRes3.headers.get('location')!).searchParams.get('state')!;
    const disabledAdminRes = await app.request(
      `https://example.workers.dev/api/auth/github/callback?code=mock_code&state=${encodeURIComponent(stateParam3)}`,
      { headers: { Cookie: stateCookie3 } },
      env
    );
    expect(disabledAdminRes.status).toBe(302);
    expect(disabledAdminRes.headers.get('location')).toBe('/admin?auth_error=account_disabled');
    expect(extractCookie(disabledAdminRes)).toBe('');
  });

  it('rejects unsafe GitHub OAuth next redirects and unverified GitHub emails', async () => {
    // 1. Unconfigured GitHub OAuth respects safe next=/admin and sanitizes unsafe next values
    const unconfiguredEnv: AppBindings = {
      ...env,
      GITHUB_CLIENT_ID: '',
      GITHUB_CLIENT_SECRET: '',
    };
    const unconfAdmin = await app.request(
      'https://example.workers.dev/api/auth/github?next=/admin',
      {},
      unconfiguredEnv
    );
    expect(unconfAdmin.status).toBe(302);
    expect(unconfAdmin.headers.get('location')).toBe('/admin?auth_error=github_not_configured');

    const unconfEvil = await app.request(
      'https://example.workers.dev/api/auth/github?next=https://evil.com',
      {},
      unconfiguredEnv
    );
    expect(unconfEvil.status).toBe(302);
    expect(unconfEvil.headers.get('location')).toBe('/?auth_error=github_not_configured');

    // 2. Unsafe next values (external URL and protocol-relative URL) fall back safely to '/'
    for (const unsafeNext of ['https://evil.com', '//evil.com', '/\\evil.com', '/admin/evil']) {
      const startRes = await app.request(
        `https://example.workers.dev/api/auth/github?next=${encodeURIComponent(unsafeNext)}`,
        {},
        env
      );
      expect(startRes.status).toBe(302);
      const stateCookie = extractCookie(startRes, 'opae_gh_state');
      const stateParam = new URL(startRes.headers.get('location')!).searchParams.get('state')!;

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes('github.com/login/oauth/access_token')) {
          return new Response(JSON.stringify({ access_token: 'gho_safe_token' }), { status: 200 });
        }
        if (url.includes('api.github.com/user/emails')) {
          return new Response(
            JSON.stringify([{ email: 'safe@github.dev', primary: true, verified: true }]),
            { status: 200 }
          );
        }
        if (url.includes('api.github.com/user')) {
          return new Response(
            JSON.stringify({ id: 777777, login: 'safeuser', name: 'Safe User' }),
            { status: 200 }
          );
        }
        return new Response('not found', { status: 404 });
      });

      const cbRes = await app.request(
        `https://example.workers.dev/api/auth/github/callback?code=mock_code&state=${encodeURIComponent(stateParam)}`,
        { headers: { Cookie: stateCookie } },
        env
      );
      expect(cbRes.status).toBe(302);
      expect(cbRes.headers.get('location')).toBe('/?auth=github_ok');
    }

    // 3. Unverified email in /user/emails is rejected even if profile.email matches an account
    const startUnverified = await app.request(
      'https://example.workers.dev/api/auth/github?next=/admin',
      {},
      env
    );
    const stateCookieUnverified = extractCookie(startUnverified, 'opae_gh_state');
    const stateParamUnverified = new URL(
      startUnverified.headers.get('location')!
    ).searchParams.get('state')!;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('github.com/login/oauth/access_token')) {
        return new Response(JSON.stringify({ access_token: 'gho_unverified_token' }), {
          status: 200,
        });
      }
      if (url.includes('api.github.com/user/emails')) {
        return new Response(
          JSON.stringify([{ email: 'admin@test.org', primary: true, verified: false }]),
          { status: 200 }
        );
      }
      if (url.includes('api.github.com/user')) {
        return new Response(
          JSON.stringify({
            id: 888888,
            login: 'spoof-user',
            name: 'Spoof User',
            email: 'admin@test.org',
          }),
          { status: 200 }
        );
      }
      return new Response('not found', { status: 404 });
    });

    const unverifiedCb = await app.request(
      `https://example.workers.dev/api/auth/github/callback?code=mock_code&state=${encodeURIComponent(stateParamUnverified)}`,
      { headers: { Cookie: stateCookieUnverified } },
      env
    );
    expect(unverifiedCb.status).toBe(302);
    expect(unverifiedCb.headers.get('location')).toBe(
      '/admin?auth_error=github_no_verified_email'
    );
    expect(extractCookie(unverifiedCb)).toBe('');

    // 4. Failed /user/emails request also rejects without falling back to profile.email
    const startEmailsFail = await app.request(
      'https://example.workers.dev/api/auth/github',
      {},
      env
    );
    const stateCookieFail = extractCookie(startEmailsFail, 'opae_gh_state');
    const stateParamFail = new URL(startEmailsFail.headers.get('location')!).searchParams.get(
      'state'
    )!;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('github.com/login/oauth/access_token')) {
        return new Response(JSON.stringify({ access_token: 'gho_fail_emails_token' }), {
          status: 200,
        });
      }
      if (url.includes('api.github.com/user/emails')) {
        return new Response('forbidden', { status: 403 });
      }
      if (url.includes('api.github.com/user')) {
        return new Response(
          JSON.stringify({
            id: 888889,
            login: 'spoof-user-2',
            name: 'Spoof User 2',
            email: 'admin@test.org',
          }),
          { status: 200 }
        );
      }
      return new Response('not found', { status: 404 });
    });

    const emailsFailCb = await app.request(
      `https://example.workers.dev/api/auth/github/callback?code=mock_code&state=${encodeURIComponent(stateParamFail)}`,
      { headers: { Cookie: stateCookieFail } },
      env
    );
    expect(emailsFailCb.status).toBe(302);
    expect(emailsFailCb.headers.get('location')).toBe('/?auth_error=github_no_verified_email');
    expect(extractCookie(emailsFailCb)).toBe('');
  });

  it('delivers in-app inbox notifications on revision request, rejection, and approval, and supports one-click user export', async () => {
    const userCookie = await loginAs('user@test.org', 'UserPass1234!');
    const adminCookie = await loginAs('admin@test.org', 'AdminPass1234!');

    // Verify legacy moderator migrated to admin can also log in as admin
    const legacyAdminCookie = await loginAs('mod@test.org', 'ModPass12345!');
    expect(
      (
        await app.request(
          'https://example.workers.dev/api/admin/queue',
          { headers: { Cookie: legacyAdminCookie } },
          env
        )
      ).status
    ).toBe(200);

    // User submits two proposals and one peer review
    const submitProp = async (title: string) => {
      const res = await app.request(
        'https://example.workers.dev/api/public/proposals',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: userCookie,
            Origin: 'https://example.workers.dev',
          },
          body: JSON.stringify({
            turnstile_token: 'dev-turnstile-bypass',
            proposal_type: 'revise',
            target_problem_ids: ['C.F1a'],
            category: 'F',
            proposed_title: title,
            proposed_description: 'Clarifies capabilities evaluation methodology.',
            what_changed: 'Refines phrasing',
            why_changed: 'Addresses scope ambiguity identified during community review.',
            is_original_synthesis: true,
            coi_statement: 'None declared',
            proposer_name: 'Dr. Community',
          }),
        },
        env
      );
      expect(res.status).toBe(201);
      return ((await res.json()) as { id: string }).id;
    };

    const prop1 = await submitProp('Draft Requiring Revision');
    const prop2 = await submitProp('Draft To Be Rejected');

    const revRes = await app.request(
      'https://example.workers.dev/api/public/reviews',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: userCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          turnstile_token: 'dev-turnstile-bypass',
          target_id: 'C.F1a',
          reviewer_name: 'Dr. Community',
          stance: 'revise',
          summary: 'Recommend tightening operational definition of capabilities.',
        }),
      },
      env
    );
    expect(revRes.status).toBe(201);
    const { id: revId } = (await revRes.json()) as { id: string };

    // Admin requests revision on prop1
    const revReqRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${prop1}/decide`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          status: 'needs_revision',
          rationale: 'Please add a concrete benchmark example and keep locked terminology.',
        }),
      },
      env
    );
    expect(revReqRes.status).toBe(200);

    // Admin rejects prop2
    const rejRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${prop2}/decide`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          status: 'rejected',
          rationale: 'Duplicates an existing open problem in section 2.',
        }),
      },
      env
    );
    expect(rejRes.status).toBe(200);

    // Admin approves peer review
    const modRev = await app.request(
      `https://example.workers.dev/api/admin/reviews/${revId}/moderate`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({ status: 'approved', notes: 'Constructive feedback' }),
      },
      env
    );
    expect(modRev.status).toBe(200);

    // User checks inbox -> receives all 3 unread notifications!
    const inboxRes = await app.request(
      'https://example.workers.dev/api/notifications',
      { headers: { Cookie: userCookie } },
      env
    );
    expect(inboxRes.status).toBe(200);
    const inbox = (await inboxRes.json()) as NotificationsResponse;
    expect(inbox.unread_count).toBe(3);
    expect(inbox.notifications.some((n) => n.kind === 'proposal_needs_revision' && n.proposal_id === prop1)).toBe(true);
    expect(inbox.notifications.some((n) => n.kind === 'proposal_rejected' && n.proposal_id === prop2)).toBe(true);
    expect(inbox.notifications.some((n) => n.kind === 'review_approved' && n.review_id === revId)).toBe(true);

    // User can retrieve own proposal draft for editing & resubmitting
    const myPropRes = await app.request(
      `https://example.workers.dev/api/auth/my-proposals/${prop1}`,
      { headers: { Cookie: userCookie } },
      env
    );
    expect(myPropRes.status).toBe(200);

    // Mark all read
    const readAllRes = await app.request(
      'https://example.workers.dev/api/notifications/read-all',
      {
        method: 'POST',
        headers: { Cookie: userCookie, Origin: 'https://example.workers.dev' },
      },
      env
    );
    expect(readAllRes.status).toBe(200);
    const meAfter = (await (
      await app.request('https://example.workers.dev/api/auth/me', { headers: { Cookie: userCookie } }, env)
    ).json()) as AuthMeResponse;
    expect(meAfter.unread_notifications).toBe(0);

    // Admin exports user data as CSV (UTF-8 BOM) and JSON, never exposing password hashes
    const csvRes = await app.request(
      'https://example.workers.dev/api/admin/users/export?format=csv',
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get('content-type')).toContain('text/csv');
    const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
    // UTF-8 BOM bytes: EF BB BF
    expect(Array.from(csvBytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const csvText = new TextDecoder('utf-8').decode(csvBytes);
    expect(csvText).toContain('user@test.org');
    expect(csvText).toContain('admin@test.org');
    expect(csvText).toContain('2,1'); // 2 proposals, 1 review for user@test.org
    expect(csvText).not.toContain('password_hash');

    const jsonRes = await app.request(
      'https://example.workers.dev/api/admin/users/export?format=json',
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(jsonRes.status).toBe(200);
    const jsonPayload = (await jsonRes.json()) as {
      total_users: number;
      users: Array<{ email: string; proposal_count: number; review_count: number }>;
    };
    expect(jsonPayload.total_users).toBe(3);
    const regularUserRow = jsonPayload.users.find((u) => u.email === 'user@test.org');
    expect(regularUserRow?.proposal_count).toBe(2);
    expect(regularUserRow?.review_count).toBe(1);
  });

  it('supports release snapshot freezing, authenticated download, and admin rollback', async () => {
    const adminCookie = await loginAs('admin@test.org', 'AdminPass1234!');
    const userCookie = await loginAs('user@test.org', 'UserPass1234!');

    const freezeRes = await app.request(
      'https://example.workers.dev/api/admin/releases',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          id: 'consensus-v1.0',
          title: 'Initial Consensus',
          summary: 'Frozen baseline',
        }),
      },
      env
    );
    expect(freezeRes.status).toBe(201);

    // Authenticated regular user can download snapshot
    const snapRes = await app.request(
      'https://example.workers.dev/api/public/releases/consensus-v1.0/snapshot',
      { headers: { Cookie: userCookie } },
      env
    );
    expect(snapRes.status).toBe(200);

    // Edit C.F1a directly
    const editRes = await app.request(
      'https://example.workers.dev/api/admin/problems/C.F1a',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          title: 'Temporary Experimental Title',
          why_changed: 'Testing edit before rollback.',
        }),
      },
      env
    );
    expect(editRes.status).toBe(200);

    // Rollback to consensus-v1.0
    const rbRes = await app.request(
      'https://example.workers.dev/api/admin/releases/consensus-v1.0/rollback',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({ reason: 'Restore stable baseline' }),
      },
      env
    );
    expect(rbRes.status).toBe(200);

    const bootRes = await app.request(
      'https://example.workers.dev/api/public/bootstrap',
      { headers: { Cookie: userCookie } },
      env
    );
    const boot = (await bootRes.json()) as PublicBootstrapResponse;
    expect(boot.bundle.open_problems[0].title).toBe('Original Title');
  });

  it('supports full-site Admin CMS CRUD, reference citation guard, site settings/copy, bundle export, and full rollback', async () => {
    const adminCookie = await loginAs('admin@test.org', 'AdminPass1234!');
    const userCookie = await loginAs('user@test.org', 'UserPass1234!');
    const adminHeaders = {
      'Content-Type': 'application/json',
      Cookie: adminCookie,
      Origin: 'https://example.workers.dev',
    };

    // 1. Create a Literature Reference
    const createRefRes = await app.request(
      'https://example.workers.dev/api/admin/references',
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          id: 'R-CMS-1',
          title: 'Evaluation Science Foundations (2026)',
          url: 'https://example.org/paper',
          type: 'Paper',
          table2: true,
          i18n: { zh: { title: '评测科学基础（2026）' } },
        }),
      },
      env
    );
    expect(createRefRes.status).toBe(201);

    // 2. Full-field update of Open Problem C.F1a including detailed_analysis, targets, stakeholders, reference_ids, and optional zh i18n
    const editProbRes = await app.request(
      'https://example.workers.dev/api/admin/problems/C.F1a',
      {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({
          title: 'Refined Capabilities Title',
          description: 'Updated description paragraph 1.\n\nParagraph 2.',
          paper_section_id: '4.1.2',
          detailed_analysis: {
            problem_landscape: 'Landscape details',
            existing_attempts: 'Attempts details',
            outlook: 'Outlook details',
          },
          research_targets: ['Formalize validity metrics'],
          stakeholders: ['Evaluators', 'Regulators'],
          reference_ids: ['R-CMS-1'],
          i18n: { zh: { title: '细化后的能力评测问题' } },
        }),
      },
      env
    );
    expect(editProbRes.status).toBe(200);

    // 3. Reference delete guard: fails 409 while cited, succeeds with ?detach=true
    const blockedDelRes = await app.request(
      'https://example.workers.dev/api/admin/references/R-CMS-1',
      { method: 'DELETE', headers: adminHeaders },
      env
    );
    expect(blockedDelRes.status).toBe(409);

    // 4. Create Specific Challenge & Reorder
    const createChalRes = await app.request(
      'https://example.workers.dev/api/admin/challenges',
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          id: 'CH-CMS-1',
          title: 'Benchmark Contamination Stress Test',
          kind: 'Community Challenge',
          problem_ids: ['C.F1a'],
          tractability: 'Medium',
          first_milestone: 'Publish open benchmark protocol',
          owners: ['Alice'],
          evidence: [{ source_id: 'R-CMS-1', location: 'Sec 3', quote: 'Key quote' }],
          i18n: { zh: { title: '基准数据污染压力测试' } },
        }),
      },
      env
    );
    expect(createChalRes.status).toBe(201);

    // 5. Update site_settings (expose methods tab) and site_copy
    const settingsRes = await app.request(
      'https://example.workers.dev/api/admin/site-config/site_settings',
      {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({
          value: {
            visible_tabs: ['problems', 'challenges', 'sources', 'methods'],
            external_links: {
              research_agenda_url: 'https://example.org/agenda',
              main_site_url: 'https://example.org',
            },
            announcement_banner: {
              enabled: true,
              text_en: 'Open call for 2026 proposals.',
              text_zh: '2026 年度议程提案征集中。',
            },
          },
        }),
      },
      env
    );
    expect(settingsRes.status).toBe(200);

    const copyRes = await app.request(
      'https://example.workers.dev/api/admin/site-config/site_copy',
      {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({
          value: {
            'hero.title': { en: 'Custom Hero Title', zh: '自定义首页标题' },
          },
        }),
      },
      env
    );
    expect(copyRes.status).toBe(200);

    // Unauthenticated guest receives updated full dataset, tabs, and site_copy
    const guestBootRes = await app.request(
      'https://example.workers.dev/api/public/bootstrap',
      {},
      env
    );
    expect(guestBootRes.status).toBe(200);
    const guestBoot = (await guestBootRes.json()) as PublicBootstrapResponse;
    expect(guestBoot.bundle.open_problems.length).toBe(7);
    expect(guestBoot.bundle.site_settings?.visible_tabs).toContain('methods');
    expect(guestBoot.bundle.site_copy?.['hero.title']?.zh).toBe('自定义首页标题');
    const updatedProb = guestBoot.bundle.open_problems.find((p) => p.id === 'C.F1a');
    expect(updatedProb?.detailed_analysis?.problem_landscape).toBe('Landscape details');
    expect(updatedProb?.i18n?.zh?.title).toBe('细化后的能力评测问题');

    // 6. Freeze full-site snapshot, then mutate & delete reference with detach, then rollback
    const freezeRes = await app.request(
      'https://example.workers.dev/api/admin/releases',
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ id: 'full-cms-v1', title: 'Full CMS Snapshot' }),
      },
      env
    );
    expect(freezeRes.status).toBe(201);

    const detachDelRes = await app.request(
      'https://example.workers.dev/api/admin/references/R-CMS-1?detach=true',
      { method: 'DELETE', headers: adminHeaders },
      env
    );
    expect(detachDelRes.status).toBe(200);

    await app.request(
      'https://example.workers.dev/api/admin/site-config/site_copy',
      {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({ value: { 'hero.title': { en: 'Mutated Title' } } }),
      },
      env
    );

    const rbRes = await app.request(
      'https://example.workers.dev/api/admin/releases/full-cms-v1/rollback',
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ reason: 'Restore full CMS state' }),
      },
      env
    );
    expect(rbRes.status).toBe(200);

    const afterRbRes = await app.request(
      'https://example.workers.dev/api/public/bootstrap',
      { headers: { Cookie: userCookie } },
      env
    );
    const afterRb = (await afterRbRes.json()) as PublicBootstrapResponse;
    expect(afterRb.bundle.references.some((r) => r.id === 'R-CMS-1')).toBe(true);
    expect(afterRb.bundle.specific_challenges.some((c) => c.id === 'CH-CMS-1')).toBe(true);
    expect(afterRb.bundle.site_copy?.['hero.title']?.en).toBe('Custom Hero Title');

    // 7. Export live public bundle JSON
    const exportRes = await app.request(
      'https://example.workers.dev/api/admin/export-bundle',
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get('content-disposition')).toContain('opae-public-bundle-');
    const exportedBundle = (await exportRes.json()) as PublicBootstrapResponse['bundle'];
    expect(exportedBundle.open_problems.length).toBe(7);
    expect(exportedBundle.references.some((r) => r.id === 'R-CMS-1')).toBe(true);
  });

  it('returns full processing audit timeline and linked decisions via GET /api/admin/proposals/:id/history', async () => {
    const login = async (email: string, password: string) => {
      const res = await app.request(
        'https://example.workers.dev/api/auth/login',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://example.workers.dev',
          },
          body: JSON.stringify({ email, password }),
        },
        env
      );
      expect(res.status).toBe(200);
      return extractCookie(res);
    };

    const userCookie = await login('user@test.org', 'UserPass1234!');
    const adminCookie = await login('admin@test.org', 'AdminPass1234!');
    const adminHeaders = {
      'Content-Type': 'application/json',
      Cookie: adminCookie,
      Origin: 'https://example.workers.dev',
    };

    const submitProposal = async (title: string) => {
      const res = await app.request(
        'https://example.workers.dev/api/public/proposals',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: userCookie,
            Origin: 'https://example.workers.dev',
          },
          body: JSON.stringify({
            turnstile_token: 'dev-turnstile-bypass',
            proposal_type: 'revise',
            target_problem_ids: ['C.F1a'],
            category: 'F',
            proposed_title: title,
            proposed_description: 'Updated description for audit trail testing.',
            what_changed: 'Clarified scope boundaries',
            why_changed: 'Improves conceptual precision for evaluation researchers.',
            is_original_synthesis: true,
            coi_statement: 'None declared',
            proposer_name: 'Dr. History',
          }),
        },
        env
      );
      expect(res.status).toBe(201);
      return ((await res.json()) as { id: string }).id;
    };

    // 1. Multi-step lifecycle: pending -> needs_revision -> approved (published)
    const propPublishId = await submitProposal('Proposal Revised Then Published');

    const revRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${propPublishId}/decide`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          status: 'needs_revision',
          rationale: 'Please tighten the scope wording before publication.',
        }),
      },
      env
    );
    expect(revRes.status).toBe(200);

    const pubRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${propPublishId}/publish`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          title: 'Proposal Revised Then Published (Final)',
          description: 'Finalized evaluation description.',
          category: 'F',
          scores: [4, 3, 4, 3, 3],
          rationale: 'Accepted after scope refinement.',
          minority_dissent: 'One reviewer preferred keeping the original title.',
        }),
      },
      env
    );
    expect(pubRes.status).toBe(200);

    const historyRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${propPublishId}/history`,
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(historyRes.status).toBe(200);
    const history = (await historyRes.json()) as ProposalHistoryResponse;
    expect(history.proposal.id).toBe(propPublishId);
    expect(history.proposal.moderation_status).toBe('approved');
    expect(history.audit_logs.length).toBe(2);
    const actions = history.audit_logs.map((l) => l.action);
    expect(actions).toContain('proposal.needs_revision');
    expect(actions).toContain('proposal.approve_publish');
    expect(history.decisions.length).toBe(1);
    expect(history.decisions[0].outcome).toBe('moderator_approved');
    expect(history.decisions[0].minority_dissent).toContain('original title');

    // 2. Rejected proposal with public Governance ledger decision
    const propRejectId = await submitProposal('Proposal Rejected Publicly');
    const rejRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${propRejectId}/decide`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          status: 'rejected',
          rationale: 'Out of scope for the core AI evaluation taxonomy.',
          record_public_decision: true,
        }),
      },
      env
    );
    expect(rejRes.status).toBe(200);

    const rejHistRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${propRejectId}/history`,
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(rejHistRes.status).toBe(200);
    const rejHist = (await rejHistRes.json()) as ProposalHistoryResponse;
    expect(rejHist.proposal.moderation_status).toBe('rejected');
    expect(rejHist.audit_logs.length).toBe(1);
    expect(rejHist.audit_logs[0].action).toBe('proposal.rejected');
    expect(rejHist.decisions.length).toBe(1);
    expect(rejHist.decisions[0].outcome).toBe('rejected');

    // 3. Access control & missing ID
    const userHistRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${propPublishId}/history`,
      { headers: { Cookie: userCookie } },
      env
    );
    expect(userHistRes.status).toBe(403);

    const missingRes = await app.request(
      'https://example.workers.dev/api/admin/proposals/PROP-DOES-NOT-EXIST/history',
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(missingRes.status).toBe(404);
  });

  it('supports two-stage manual approval (approved_manual -> applied) without modifying live public content', async () => {
    const adminCookie = await loginAs('admin@test.org', 'AdminPass1234!');
    const userCookie = await loginAs('user@test.org', 'UserPass1234!');
    const adminHeaders = {
      'Content-Type': 'application/json',
      Origin: 'https://example.workers.dev',
      Cookie: adminCookie,
    };

    // Snapshot baseline public state before proposal approval
    const beforePublicRes = await app.request(
      'https://example.workers.dev/api/public/bootstrap',
      { headers: { Cookie: userCookie } },
      env
    );
    expect(beforePublicRes.status).toBe(200);
    const beforePublic = (await beforePublicRes.json()) as PublicBootstrapResponse;
    const baselineProblem = beforePublic.bundle.open_problems.find((p) => p.id === 'C.F1a');
    expect(baselineProblem).toBeTruthy();

    // User submits a revise proposal targeting C.F1a
    const submitRes = await app.request(
      'https://example.workers.dev/api/public/proposals',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://example.workers.dev',
          Cookie: userCookie,
        },
        body: JSON.stringify({
          proposal_type: 'revise',
          target_problem_ids: ['C.F1a'],
          category: 'F',
          proposed_title: 'Manually Curated Title Suggestion',
          proposed_description: 'Detailed suggestion to be applied manually by admin.',
          what_changed: 'Suggested rewording',
          why_changed: 'Needs editorial integration across multiple fields.',
          is_original_synthesis: true,
          coi_statement: 'None',
          proposer_name: 'Dr. Community',
          turnstile_token: 'dev-turnstile-bypass',
        }),
      },
      env
    );
    expect(submitRes.status).toBe(201);
    const { id: propId } = (await submitRes.json()) as { id: string };

    // Attempting to mark a pending proposal directly as applied is rejected (409)
    const prematureAppliedRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${propId}/decide`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ status: 'applied' }),
      },
      env
    );
    expect(prematureAppliedRes.status).toBe(409);

    // Stage 1: Admin approves for manual CMS edit with empty rationale (optional) and even passes record_public_decision: true (must be ignored)
    const approveRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${propId}/decide`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          status: 'approved_manual',
          rationale: '',
          record_public_decision: true,
        }),
      },
      env
    );
    expect(approveRes.status).toBe(200);
    const approveJson = (await approveRes.json()) as {
      ok: boolean;
      moderation_status: string;
      decision_id: string | null;
    };
    expect(approveJson.moderation_status).toBe('approved_manual');
    expect(approveJson.decision_id).toBeNull();

    // Queue reflects approved_manual_proposals count
    const queueRes = await app.request(
      'https://example.workers.dev/api/admin/queue',
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(queueRes.status).toBe(200);
    const queueData = (await queueRes.json()) as ModerationQueueResponse;
    expect(queueData.counts.pending_proposals).toBe(0);
    expect(queueData.counts.approved_manual_proposals).toBe(1);

    // Public site content & Governance tab remain completely untouched
    const midPublicRes = await app.request(
      'https://example.workers.dev/api/public/bootstrap',
      { headers: { Cookie: userCookie } },
      env
    );
    const midPublic = (await midPublicRes.json()) as PublicBootstrapResponse;
    const midProblem = midPublic.bundle.open_problems.find((p) => p.id === 'C.F1a');
    expect(midProblem?.title).toBe(baselineProblem?.title);
    expect(midProblem?.description).toBe(baselineProblem?.description);
    expect(midPublic.bundle.participation.proposals.some((p) => p.id === propId)).toBe(false);
    expect(midPublic.bundle.participation.decisions.length).toBe(
      beforePublic.bundle.participation.decisions.length
    );

    // Submitter receives an approval notification without resubmit permission
    const notif1Res = await app.request(
      'https://example.workers.dev/api/notifications',
      { headers: { Cookie: userCookie } },
      env
    );
    expect(notif1Res.status).toBe(200);
    const notif1 = (await notif1Res.json()) as NotificationsResponse;
    expect(notif1.notifications.length).toBe(1);
    expect(notif1.notifications[0].kind).toBe('proposal_approved');
    expect(notif1.notifications[0].title).toContain(`Proposal ${propId} Approved`);
    expect(notif1.notifications[0].body).toContain('manually update');
    expect(notif1.notifications[0].metadata.manual_approval).toBe(true);
    expect(notif1.notifications[0].metadata.can_resubmit).toBe(false);

    // Guards while in approved_manual: cannot auto-publish live or revert to rejected/deferred
    const blockedPublishRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${propId}/publish`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          title: 'Should Fail',
          rationale: 'Should not allow auto publish after manual approval.',
        }),
      },
      env
    );
    expect(blockedPublishRes.status).toBe(409);

    const blockedRejectRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${propId}/decide`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          status: 'rejected',
          rationale: 'Cannot reject after manual approval.',
        }),
      },
      env
    );
    expect(blockedRejectRes.status).toBe(409);

    // Stage 2: Admin marks proposal as applied WITHOUT notifying submitter (default)
    const appliedRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${propId}/decide`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          status: 'applied',
          rationale: 'Updated C.F1a wording manually in Problems CMS.',
        }),
      },
      env
    );
    expect(appliedRes.status).toBe(200);

    // Still only 1 notification (no extra message sent when notify_submitter is false/omitted)
    const notif2Res = await app.request(
      'https://example.workers.dev/api/notifications',
      { headers: { Cookie: userCookie } },
      env
    );
    const notif2 = (await notif2Res.json()) as NotificationsResponse;
    expect(notif2.notifications.length).toBe(1);

    // Audit history contains both proposal.approved_manual and proposal.applied, zero public decisions
    const histRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${propId}/history`,
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(histRes.status).toBe(200);
    const hist = (await histRes.json()) as ProposalHistoryResponse;
    expect(hist.proposal.moderation_status).toBe('applied');
    expect(hist.decisions.length).toBe(0);
    const histActions = hist.audit_logs.map((l) => l.action);
    expect(histActions).toContain('proposal.approved_manual');
    expect(histActions).toContain('proposal.applied');

    // Finalized applied proposal cannot be modified again
    const reAppliedRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${propId}/decide`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ status: 'applied' }),
      },
      env
    );
    expect(reAppliedRes.status).toBe(409);

    // Public Governance still does not include the applied proposal
    const afterPublicRes = await app.request(
      'https://example.workers.dev/api/public/bootstrap',
      { headers: { Cookie: userCookie } },
      env
    );
    const afterPublic = (await afterPublicRes.json()) as PublicBootstrapResponse;
    expect(afterPublic.bundle.participation.proposals.some((p) => p.id === propId)).toBe(false);

    // Second proposal: verify optional notify_submitter: true on applied sends the follow-up message
    const submit2Res = await app.request(
      'https://example.workers.dev/api/public/proposals',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://example.workers.dev',
          Cookie: userCookie,
        },
        body: JSON.stringify({
          proposal_type: 'add',
          target_problem_ids: [],
          category: 'F',
          proposed_title: 'Second Manual Approval Proposal',
          proposed_description: 'Will notify user on both stages.',
          what_changed: 'Add new entry',
          why_changed: 'Useful new problem.',
          is_original_synthesis: true,
          coi_statement: 'None',
          proposer_name: 'Dr. Community',
          turnstile_token: 'dev-turnstile-bypass',
        }),
      },
      env
    );
    expect(submit2Res.status).toBe(201);
    const { id: prop2Id } = (await submit2Res.json()) as { id: string };

    const app2Res = await app.request(
      `https://example.workers.dev/api/admin/proposals/${prop2Id}/decide`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          status: 'approved_manual',
          rationale: 'Great suggestion, we will add it shortly.',
        }),
      },
      env
    );
    expect(app2Res.status).toBe(200);

    const applied2Res = await app.request(
      `https://example.workers.dev/api/admin/proposals/${prop2Id}/decide`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          status: 'applied',
          rationale: 'Added as F.9 in Open Problems CMS.',
          notify_submitter: true,
        }),
      },
      env
    );
    expect(applied2Res.status).toBe(200);

    const notif3Res = await app.request(
      'https://example.workers.dev/api/notifications',
      { headers: { Cookie: userCookie } },
      env
    );
    const notif3 = (await notif3Res.json()) as NotificationsResponse;
    // 1 from propId + 2 from prop2Id (approve + applied with notify_submitter)
    expect(notif3.notifications.length).toBe(3);
    const appliedNotif = notif3.notifications.find(
      (n) => n.proposal_id === prop2Id && n.title.includes('Applied to Live Site')
    );
    expect(appliedNotif).toBeTruthy();
    expect(appliedNotif?.body).toContain('Added as F.9 in Open Problems CMS.');
  });

  it('lists own proposals, redacts spam metadata, and allows withdrawing only own pending proposals', async () => {
    // Unauthenticated access rejected
    const unauthRes = await app.request('https://example.workers.dev/api/auth/my-proposals', {}, env);
    expect(unauthRes.status).toBe(401);

    const loginAs = async (email: string, password: string) => {
      const res = await app.request(
        'https://example.workers.dev/api/auth/login',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://example.workers.dev',
          },
          body: JSON.stringify({ email, password }),
        },
        env
      );
      expect(res.status).toBe(200);
      return extractCookie(res);
    };

    const userCookie = await loginAs('user@test.org', 'UserPass1234!');
    const adminCookie = await loginAs('admin@test.org', 'AdminPass1234!');

    const submitProposal = async (cookie: string, title: string) => {
      const res = await app.request(
        'https://example.workers.dev/api/public/proposals',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://example.workers.dev',
            Cookie: cookie,
          },
          body: JSON.stringify({
            proposal_type: 'revise',
            target_problem_ids: ['C.F1a'],
            category: 'F',
            proposed_title: title,
            proposed_description: 'Detailed proposal description for testing inbox tracking.',
            what_changed: 'Clarify scope',
            why_changed: 'Improves precision for evaluation researchers.',
            is_original_synthesis: true,
            coi_statement: 'None declared',
            proposer_name: 'Dr. Community',
            turnstile_token: 'dev-turnstile-bypass',
          }),
        },
        env
      );
      expect(res.status).toBe(201);
      return (await res.json()) as { id: string };
    };

    const { id: pendingId } = await submitProposal(userCookie, 'User Pending Proposal');
    const { id: spamId } = await submitProposal(userCookie, 'User Spam Proposal');
    const { id: approvedId } = await submitProposal(userCookie, 'User Approved Proposal');
    const { id: adminOwnId } = await submitProposal(adminCookie, 'Admin Own Proposal');

    // Submitting proposals does NOT increment unread notification count
    const meRes = await app.request(
      'https://example.workers.dev/api/auth/me',
      { headers: { Cookie: userCookie } },
      env
    );
    const me = (await meRes.json()) as AuthMeResponse;
    expect(me.unread_notifications).toBe(0);

    // Admin marks one as spam (with internal note) and one as approved_manual
    const adminHeaders = {
      'Content-Type': 'application/json',
      Origin: 'https://example.workers.dev',
      Cookie: adminCookie,
    };
    const spamRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${spamId}/decide`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ status: 'spam', rationale: 'Internal anti-spam note secret' }),
      },
      env
    );
    expect(spamRes.status).toBe(200);

    const approveRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${approvedId}/decide`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ status: 'approved_manual', rationale: 'Looks great!' }),
      },
      env
    );
    expect(approveRes.status).toBe(200);

    // Regular user lists own proposals: sees 3 own proposals, never admin's proposal
    const listRes = await app.request(
      'https://example.workers.dev/api/auth/my-proposals',
      { headers: { Cookie: userCookie } },
      env
    );
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as MyProposalsResponse;
    expect(list.proposals.map((p) => p.id).sort()).toEqual([approvedId, pendingId, spamId].sort());
    expect(list.proposals.some((p) => p.id === adminOwnId)).toBe(false);

    // Verify spam proposal is redacted to rejected with no internal notes/reviewer leaked
    const spamInList = list.proposals.find((p) => p.id === spamId)!;
    expect(spamInList.moderation_status).toBe('rejected');
    expect(spamInList.review_notes).toBeNull();
    expect(spamInList.reviewed_by_name).toBeNull();
    expect(spamInList.reviewed_by).toBeNull();

    const singleSpamRes = await app.request(
      `https://example.workers.dev/api/auth/my-proposals/${spamId}`,
      { headers: { Cookie: userCookie } },
      env
    );
    expect(singleSpamRes.status).toBe(200);
    const singleSpam = (await singleSpamRes.json()) as { proposal: StoredProposal };
    expect(singleSpam.proposal.moderation_status).toBe('rejected');
    expect(singleSpam.proposal.review_notes).toBeNull();

    // User cannot withdraw another user's pending proposal
    const withdrawOtherRes = await app.request(
      `https://example.workers.dev/api/auth/my-proposals/${adminOwnId}`,
      {
        method: 'DELETE',
        headers: { Origin: 'https://example.workers.dev', Cookie: userCookie },
      },
      env
    );
    expect(withdrawOtherRes.status).toBe(404);

    // User cannot withdraw an already-reviewed proposal (409)
    const withdrawApprovedRes = await app.request(
      `https://example.workers.dev/api/auth/my-proposals/${approvedId}`,
      {
        method: 'DELETE',
        headers: { Origin: 'https://example.workers.dev', Cookie: userCookie },
      },
      env
    );
    expect(withdrawApprovedRes.status).toBe(409);

    // User CAN withdraw their own pending proposal
    const withdrawPendingRes = await app.request(
      `https://example.workers.dev/api/auth/my-proposals/${pendingId}`,
      {
        method: 'DELETE',
        headers: { Origin: 'https://example.workers.dev', Cookie: userCookie },
      },
      env
    );
    expect(withdrawPendingRes.status).toBe(200);

    // Withdrawn proposal is gone from both my-proposals and admin moderation queue
    const afterListRes = await app.request(
      'https://example.workers.dev/api/auth/my-proposals',
      { headers: { Cookie: userCookie } },
      env
    );
    const afterList = (await afterListRes.json()) as MyProposalsResponse;
    expect(afterList.proposals.some((p) => p.id === pendingId)).toBe(false);

    const queueRes = await app.request(
      'https://example.workers.dev/api/admin/queue',
      { headers: { Cookie: adminCookie } },
      env
    );
    const queue = (await queueRes.json()) as ModerationQueueResponse;
    expect(queue.proposals.some((p) => p.id === pendingId)).toBe(false);

    // Audit log recorded the withdrawal
    const auditRow = await env.DB.prepare(
      "SELECT action, actor_role FROM audit_logs WHERE entity_type = 'proposal' AND entity_id = ? AND action = 'proposal.withdraw'"
    )
      .bind(pendingId)
      .first<{ action: string; actor_role: string }>();
    expect(auditRow?.action).toBe('proposal.withdraw');
    expect(auditRow?.actor_role).toBe('user');
  });

  it('returns submitter_account on admin queue/history without leaking on public bootstrap, and preserves scores on merge publish', async () => {
    const adminCookie = await loginAs('admin@test.org', 'AdminPass1234!');
    const userCookie = await loginAs('user@test.org', 'UserPass1234!');

    // Create a second active Open Problem so we can test a merge proposal
    const createProbRes = await app.request(
      'https://example.workers.dev/api/admin/problems',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          id: 'C.F1b',
          category: 'F',
          title: 'Secondary Problem to Merge',
          description: 'Secondary description for merge test.',
        }),
      },
      env
    );
    expect(createProbRes.status).toBe(201);

    // Record C.F1a's original scores before merge
    const beforeRow = await env.DB.prepare('SELECT scores_json FROM open_problems WHERE id = ?')
      .bind('C.F1a')
      .first<{ scores_json: string }>();
    expect(beforeRow?.scores_json).toBeTruthy();

    // Regular user submits a merge proposal
    const submitRes = await app.request(
      'https://example.workers.dev/api/public/proposals',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: userCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          proposal_type: 'merge',
          target_problem_ids: ['C.F1a', 'C.F1b'],
          category: 'F',
          proposed_title: 'Merged Foundations Problem',
          proposed_description: 'Combined description covering both foundation problems.',
          what_changed: 'Merged C.F1a and C.F1b.',
          why_changed: 'These two problems share overlapping methodology and should be consolidated.',
          is_original_synthesis: true,
          source_url: '',
          source_verification: '',
          used_ai_assistance: false,
          ai_disclosure_details: '',
          human_verification_steps: '',
          coi_statement: 'None declared',
          proposer_name: 'Custom Author Label',
          turnstile_token: 'dev-turnstile-bypass',
        }),
      },
      env
    );
    expect(submitRes.status).toBe(201);
    const { id: mergePropId } = (await submitRes.json()) as { id: string };

    // Admin queue returns submitter_account joined from users
    const queueRes = await app.request(
      'https://example.workers.dev/api/admin/queue',
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(queueRes.status).toBe(200);
    const queue = (await queueRes.json()) as ModerationQueueResponse;
    const queued = queue.proposals.find((p) => p.id === mergePropId);
    expect(queued?.submitter_account?.email).toBe('user@test.org');
    expect(queued?.submitter_account?.display_name).toBe('Dr. Community');
    expect(queued?.submitter_account?.role).toBe('user');
    expect(queued?.submitter_account?.auth_provider).toBe('email');

    // Admin proposal history also returns submitter_account
    const histRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${mergePropId}/history`,
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(histRes.status).toBe(200);
    const hist = (await histRes.json()) as { proposal: StoredProposal };
    expect(hist.proposal.submitter_account?.email).toBe('user@test.org');

    // Publish merge WITHOUT sending scores, and WITH private review_notes distinct from public rationale
    const pubRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${mergePropId}/publish`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          new_id: 'C.F1a',
          title: 'Merged Foundations Problem (Final)',
          description: 'Combined description covering both foundation problems.',
          category: 'F',
          rationale: 'Public governance rationale for merging C.F1a and C.F1b.',
          review_notes: 'Thanks for the consolidation suggestion! Minor title polish applied.',
        }),
      },
      env
    );
    expect(pubRes.status).toBe(200);

    // Existing C.F1a scores are preserved when scores was omitted
    const afterRow = await env.DB.prepare('SELECT scores_json FROM open_problems WHERE id = ?')
      .bind('C.F1a')
      .first<{ scores_json: string }>();
    expect(afterRow?.scores_json).toBe(beforeRow?.scores_json);

    // Submitter inbox receives the private review_notes
    const notifRes = await app.request(
      'https://example.workers.dev/api/notifications',
      { headers: { Cookie: userCookie } },
      env
    );
    expect(notifRes.status).toBe(200);
    const notifPayload = (await notifRes.json()) as NotificationsResponse;
    const latestNotif = notifPayload.notifications.find((n) => n.proposal_id === mergePropId);
    expect(latestNotif?.body).toContain('Thanks for the consolidation suggestion!');

    // Public bootstrap does NOT leak submitter_account / email on approved proposals
    const bootRes = await app.request(
      'https://example.workers.dev/api/public/bootstrap',
      {},
      env
    );
    expect(bootRes.status).toBe(200);
    const boot = (await bootRes.json()) as PublicBootstrapResponse;
    const pubProp = boot.bundle.participation.proposals.find((p) => p.id === mergePropId) as
      | StoredProposal
      | undefined;
    expect(pubProp).toBeDefined();
    expect(pubProp?.submitter_account).toBeUndefined();
  });

  it('allows publishing an add proposal with empty why_changed and omitted rationale/dissent', async () => {
    const adminCookie = await loginAs('admin@test.org', 'AdminPass1234!');
    const userCookie = await loginAs('user@test.org', 'UserPass1234!');

    const submitRes = await app.request(
      'https://example.workers.dev/api/public/proposals',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: userCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          proposal_type: 'add',
          target_problem_ids: [],
          category: 'T',
          proposed_title: 'New Testing Open Problem Without Why',
          proposed_description: 'Concrete open problem description for evaluation testing.',
          what_changed: '',
          why_changed: '',
          is_original_synthesis: true,
          source_url: '',
          source_verification: '',
          used_ai_assistance: false,
          ai_disclosure_details: '',
          human_verification_steps: '',
          coi_statement: 'None declared',
          proposer_name: 'Dr. Community',
          turnstile_token: 'dev-turnstile-bypass',
        }),
      },
      env
    );
    expect(submitRes.status).toBe(201);
    const { id: addPropId } = (await submitRes.json()) as { id: string };

    const pubRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${addPropId}/publish`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          new_id: 'H.T99',
          title: 'New Testing Open Problem Without Why',
          description: 'Concrete open problem description for evaluation testing.',
          category: 'T',
        }),
      },
      env
    );
    expect(pubRes.status).toBe(200);

    // Decision rationale falls back cleanly without polluting review_notes or inbox notification
    const histRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${addPropId}/history`,
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(histRes.status).toBe(200);
    const hist = (await histRes.json()) as ProposalHistoryResponse;
    expect(hist.proposal.moderation_status).toBe('approved');
    expect(hist.proposal.review_notes).toBeNull();
    expect(hist.decisions[0]?.rationale).toBe('Approved and published by editorial review.');

    const notifRes = await app.request(
      'https://example.workers.dev/api/notifications',
      { headers: { Cookie: userCookie } },
      env
    );
    expect(notifRes.status).toBe(200);
    const notifPayload = (await notifRes.json()) as NotificationsResponse;
    const notif = notifPayload.notifications.find((n) => n.proposal_id === addPropId);
    expect(notif?.body).toContain('approved and published live');
    expect(notif?.body).not.toContain('Moderator notes:');
  });

  it('supports DELETE /api/admin/users/:id with self/last-admin guards, cleanup, history preservation, and audit log', async () => {
    const adminCookie = await loginAs('admin@test.org', 'AdminPass1234!');
    const secondAdminCookie = await loginAs('mod@test.org', 'ModPass12345!');
    const userCookie = await loginAs('user@test.org', 'UserPass1234!');

    // Regular user cannot call DELETE /api/admin/users/:id
    const forbiddenRes = await app.request(
      'https://example.workers.dev/api/admin/users/USR-ADMIN',
      {
        method: 'DELETE',
        headers: { Cookie: userCookie, Origin: 'https://example.workers.dev' },
      },
      env
    );
    expect(forbiddenRes.status).toBe(403);

    // 404 on unknown user
    const missingRes = await app.request(
      'https://example.workers.dev/api/admin/users/USR-UNKNOWN-999',
      {
        method: 'DELETE',
        headers: { Cookie: adminCookie, Origin: 'https://example.workers.dev' },
      },
      env
    );
    expect(missingRes.status).toBe(404);

    // Guard 1: blocking self-deletion (400)
    const selfDelRes = await app.request(
      'https://example.workers.dev/api/admin/users/USR-ADMIN',
      {
        method: 'DELETE',
        headers: { Cookie: adminCookie, Origin: 'https://example.workers.dev' },
      },
      env
    );
    expect(selfDelRes.status).toBe(400);
    expect(((await selfDelRes.json()) as { error: string }).error).toContain(
      'You cannot delete your own admin account.'
    );

    // Regular user submits a proposal and a peer review; second admin rejects proposal with public decision
    // so the user receives a notification and the second admin owns a collective_decisions row.
    const propRes = await app.request(
      'https://example.workers.dev/api/public/proposals',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: userCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          turnstile_token: 'dev-turnstile-bypass',
          proposal_type: 'revise',
          target_problem_ids: ['C.F1a'],
          category: 'F',
          proposed_title: 'Historical Proposal Before Account Deletion',
          proposed_description: 'Clarifies evaluation capabilities framing.',
          what_changed: 'Refines framing',
          why_changed: 'Improves precision for benchmark authors.',
          is_original_synthesis: true,
          coi_statement: 'None declared',
          proposer_name: 'Dr. Community',
        }),
      },
      env
    );
    expect(propRes.status).toBe(201);
    const { id: propId } = (await propRes.json()) as { id: string };

    const revRes = await app.request(
      'https://example.workers.dev/api/public/reviews',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: userCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          turnstile_token: 'dev-turnstile-bypass',
          target_id: 'C.F1a',
          reviewer_name: 'Dr. Community',
          stance: 'support',
          summary: 'Strong problem definition worth keeping in the agenda.',
        }),
      },
      env
    );
    expect(revRes.status).toBe(201);
    const { id: revId } = (await revRes.json()) as { id: string };

    const decRes = await app.request(
      `https://example.workers.dev/api/admin/proposals/${propId}/decide`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: secondAdminCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          status: 'deferred',
          rationale: 'Deferring to next consensus round for broader input.',
          record_public_decision: true,
        }),
      },
      env
    );
    expect(decRes.status).toBe(200);
    const { decision_id: decisionId } = (await decRes.json()) as { decision_id: string };
    expect(decisionId).toBeTruthy();

    // Confirm user has active session and notification prior to deletion
    const preSessions = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM sessions WHERE user_id = ?'
    )
      .bind('USR-REGULAR')
      .first<{ cnt: number }>();
    const preNotifs = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM user_notifications WHERE user_id = ?'
    )
      .bind('USR-REGULAR')
      .first<{ cnt: number }>();
    expect(Number(preSessions?.cnt ?? 0)).toBeGreaterThan(0);
    expect(Number(preNotifs?.cnt ?? 0)).toBeGreaterThan(0);

    // Delete regular user
    const delUserRes = await app.request(
      'https://example.workers.dev/api/admin/users/USR-REGULAR',
      {
        method: 'DELETE',
        headers: { Cookie: adminCookie, Origin: 'https://example.workers.dev' },
      },
      env
    );
    expect(delUserRes.status).toBe(200);
    expect(await delUserRes.json()).toEqual({ ok: true, id: 'USR-REGULAR' });

    // User, sessions, and notifications are removed; old cookie is no longer authenticated
    expect(
      await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind('USR-REGULAR').first()
    ).toBeNull();
    expect(
      Number(
        (
          await env.DB.prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE user_id = ?')
            .bind('USR-REGULAR')
            .first<{ cnt: number }>()
        )?.cnt ?? 0
      )
    ).toBe(0);
    expect(
      Number(
        (
          await env.DB.prepare('SELECT COUNT(*) AS cnt FROM user_notifications WHERE user_id = ?')
            .bind('USR-REGULAR')
            .first<{ cnt: number }>()
        )?.cnt ?? 0
      )
    ).toBe(0);
    const meAfterDel = (await (
      await app.request('https://example.workers.dev/api/auth/me', { headers: { Cookie: userCookie } }, env)
    ).json()) as AuthMeResponse;
    expect(meAfterDel.authenticated).toBe(false);

    // Historical proposal and peer review are preserved with submitter_user_id = NULL
    const preservedProp = await env.DB.prepare(
      'SELECT id, proposer_name, submitter_user_id FROM proposals WHERE id = ?'
    )
      .bind(propId)
      .first<{ id: string; proposer_name: string; submitter_user_id: string | null }>();
    expect(preservedProp?.id).toBe(propId);
    expect(preservedProp?.proposer_name).toBe('Dr. Community');
    expect(preservedProp?.submitter_user_id).toBeNull();

    const preservedRev = await env.DB.prepare(
      'SELECT id, reviewer_name, submitter_user_id FROM peer_reviews WHERE id = ?'
    )
      .bind(revId)
      .first<{ id: string; reviewer_name: string; submitter_user_id: string | null }>();
    expect(preservedRev?.id).toBe(revId);
    expect(preservedRev?.submitter_user_id).toBeNull();

    // Audit log written with user.delete and before snapshot
    const auditRow = await env.DB.prepare(
      "SELECT action, entity_type, entity_id, before_json, reason FROM audit_logs WHERE action = 'user.delete' AND entity_id = ?"
    )
      .bind('USR-REGULAR')
      .first<{
        action: string;
        entity_type: string;
        entity_id: string;
        before_json: string;
        reason: string;
      }>();
    expect(auditRow?.action).toBe('user.delete');
    expect(auditRow?.entity_type).toBe('user');
    expect(auditRow?.reason).toBe('Admin permanently deleted user account');
    const beforeParsed = JSON.parse(auditRow!.before_json) as Record<string, unknown>;
    expect(beforeParsed).toEqual({
      email: 'user@test.org',
      display_name: 'Dr. Community',
      role: 'user',
      auth_provider: 'email',
      is_active: true,
    });

    // Guard 2: blocking deletion of the last active administrator account (400)
    const origPrepare = env.DB.prepare.bind(env.DB);
    const prepareSpy = vi.spyOn(env.DB, 'prepare').mockImplementation((sql: string) => {
      if (sql.includes("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1")) {
        return {
          first: async () => ({ cnt: 1 }),
        } as unknown as D1PreparedStatement;
      }
      return origPrepare(sql);
    });
    const lastAdminBlockedRes = await app.request(
      'https://example.workers.dev/api/admin/users/USR-LEGACY-MOD',
      {
        method: 'DELETE',
        headers: { Cookie: adminCookie, Origin: 'https://example.workers.dev' },
      },
      env
    );
    prepareSpy.mockRestore();
    expect(lastAdminBlockedRes.status).toBe(400);
    expect(((await lastAdminBlockedRes.json()) as { error: string }).error).toContain(
      'Cannot delete the last remaining active administrator account.'
    );
    expect(
      await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind('USR-LEGACY-MOD').first()
    ).not.toBeNull();

    // Deleting another active admin succeeds when >= 2 active admins exist
    const delSecondAdminRes = await app.request(
      'https://example.workers.dev/api/admin/users/USR-LEGACY-MOD',
      {
        method: 'DELETE',
        headers: { Cookie: adminCookie, Origin: 'https://example.workers.dev' },
      },
      env
    );
    expect(delSecondAdminRes.status).toBe(200);
    expect(await delSecondAdminRes.json()).toEqual({ ok: true, id: 'USR-LEGACY-MOD' });

    expect(
      await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind('USR-LEGACY-MOD').first()
    ).toBeNull();
    const preservedDec = await env.DB.prepare(
      'SELECT id, moderator_user_id, moderator_name FROM collective_decisions WHERE id = ?'
    )
      .bind(decisionId)
      .first<{ id: string; moderator_user_id: string | null; moderator_name: string }>();
    expect(preservedDec?.id).toBe(decisionId);
    expect(preservedDec?.moderator_name).toBe('Legacy Co-Author');
    expect(preservedDec?.moderator_user_id).toBeNull();

    // Now only USR-ADMIN remains active; self-deletion is still blocked with 400
    const selfStillBlocked = await app.request(
      'https://example.workers.dev/api/admin/users/USR-ADMIN',
      {
        method: 'DELETE',
        headers: { Cookie: adminCookie, Origin: 'https://example.workers.dev' },
      },
      env
    );
    expect(selfStillBlocked.status).toBe(400);
  });

  it('defaults site_settings.show_admin_research_tab to false, toggles via admin site-config, and omits it from public bootstrap', async () => {
    const adminCookie = await loginAs('admin@test.org', 'AdminPass1234!');

    // 1. Default when no site_settings row exists yet
    const initCfgRes = await app.request(
      'https://example.workers.dev/api/admin/site-config',
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(initCfgRes.status).toBe(200);
    const initCfg = (await initCfgRes.json()) as AdminSiteConfigResponse;
    expect(initCfg.site_settings.show_admin_research_tab).toBe(false);

    // Existing D1 row without show_admin_research_tab also normalizes to false
    await env.DB.prepare(
      "INSERT OR REPLACE INTO agenda_meta (key, value_json, updated_at) VALUES ('site_settings', ?, ?)"
    )
      .bind(
        JSON.stringify({
          visible_tabs: ['problems', 'challenges'],
          external_links: {
            research_agenda_url: 'https://ai-evaluation.org/research-agenda',
            main_site_url: 'https://ai-evaluation.org/research-agenda',
          },
          announcement_banner: { enabled: false, text_en: '', text_zh: '' },
        }),
        new Date().toISOString()
      )
      .run();

    const legacyCfgRes = await app.request(
      'https://example.workers.dev/api/admin/site-config',
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(legacyCfgRes.status).toBe(200);
    const legacyCfg = (await legacyCfgRes.json()) as AdminSiteConfigResponse;
    expect(legacyCfg.site_settings.show_admin_research_tab).toBe(false);

    // 2. Toggle to true via PUT /api/admin/site-config/site_settings
    const enableRes = await app.request(
      'https://example.workers.dev/api/admin/site-config/site_settings',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          value: {
            ...legacyCfg.site_settings,
            show_admin_research_tab: true,
          },
          reason: 'Enable Research & Corpus tab in admin workbench',
        }),
      },
      env
    );
    expect(enableRes.status).toBe(200);
    const enableJson = (await enableRes.json()) as {
      ok: boolean;
      value: { show_admin_research_tab?: boolean };
    };
    expect(enableJson.ok).toBe(true);
    expect(enableJson.value.show_admin_research_tab).toBe(true);

    const enabledCfg = (await (
      await app.request(
        'https://example.workers.dev/api/admin/site-config',
        { headers: { Cookie: adminCookie } },
        env
      )
    ).json()) as AdminSiteConfigResponse;
    expect(enabledCfg.site_settings.show_admin_research_tab).toBe(true);

    // 3. Public bootstrap MUST omit show_admin_research_tab even when enabled in admin settings
    const bootRes = await app.request('https://example.workers.dev/api/public/bootstrap', {}, env);
    expect(bootRes.status).toBe(200);
    const bootText = await bootRes.text();
    expect(bootText).not.toContain('show_admin_research_tab');
    const boot = JSON.parse(bootText) as PublicBootstrapResponse;
    expect(boot.bundle.site_settings).toBeDefined();
    expect('show_admin_research_tab' in (boot.bundle.site_settings ?? {})).toBe(false);
    expect(boot.bundle.site_settings?.show_admin_research_tab).toBeUndefined();

    // 4. Toggle back to false
    const disableRes = await app.request(
      'https://example.workers.dev/api/admin/site-config/site_settings',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          Origin: 'https://example.workers.dev',
        },
        body: JSON.stringify({
          value: {
            ...enabledCfg.site_settings,
            show_admin_research_tab: false,
          },
          reason: 'Hide Research & Corpus tab in admin workbench',
        }),
      },
      env
    );
    expect(disableRes.status).toBe(200);
    const disableJson = (await disableRes.json()) as {
      ok: boolean;
      value: { show_admin_research_tab?: boolean };
    };
    expect(disableJson.value.show_admin_research_tab).toBe(false);

    const disabledCfg = (await (
      await app.request(
        'https://example.workers.dev/api/admin/site-config',
        { headers: { Cookie: adminCookie } },
        env
      )
    ).json()) as AdminSiteConfigResponse;
    expect(disabledCfg.site_settings.show_admin_research_tab).toBe(false);
  });
});
