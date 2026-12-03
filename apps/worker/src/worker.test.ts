import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: typeof DatabaseSyncType };
import type {
  AuthMeResponse,
  NotificationsResponse,
  PublicBootstrapResponse,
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

    // Apply migration 0003 on top of existing data
    sqlite.exec(migration0003);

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

  it('enforces server-side preview gating when unauthenticated and blocks protected endpoints', async () => {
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

    // Unauthenticated bootstrap returns ONLY 5 preview entries without detail fields
    const bootRes = await app.request('https://example.workers.dev/api/public/bootstrap', {}, env);
    expect(bootRes.status).toBe(200);
    const bootText = await bootRes.text();
    expect(bootText).not.toContain('内部中文批注');
    expect(bootText).not.toContain('Target Alpha');
    expect(bootText).not.toContain('Baseline justification detail');
    expect(bootText).not.toContain('C.L1a');
    expect(bootText).not.toContain('C.I1a');

    const boot = JSON.parse(bootText) as PublicBootstrapResponse;
    expect(boot.access_level).toBe('preview');
    expect(boot.preview_limit).toBe(5);
    expect(boot.bundle.open_problems.length).toBe(5);
    expect(boot.counts?.open_problems).toBe(7);
    expect(boot.bundle.open_problems[0].scores).toEqual([]);
    expect(boot.bundle.specific_challenges.length).toBe(0);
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
    expect(boot.access_level).toBe('full');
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

  it('supports GitHub OAuth sign-in, auto-links regular users by email, and blocks admin GitHub login', async () => {
    // Step 1: Start OAuth flow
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

    // Now test GitHub login matching an ADMIN email -> must be blocked!
    const startRes2 = await app.request('https://example.workers.dev/api/auth/github', {}, env);
    const stateCookie2 = extractCookie(startRes2, 'opae_gh_state');
    const stateParam2 = new URL(startRes2.headers.get('location')!).searchParams.get('state')!;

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
          JSON.stringify({ id: 999999, login: 'admin-gh', name: 'Admin GH' }),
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
    expect(adminGhRes.headers.get('location')).toBe('/?auth_error=admin_password_only');
    expect(extractCookie(adminGhRes)).toBe('');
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
});
