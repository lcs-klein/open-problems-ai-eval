import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppBindings } from '../env';
import { verifyTurnstileToken } from './turnstile';

function makeEnv(overrides: Partial<AppBindings> = {}): AppBindings {
  return {
    DB: {} as D1Database,
    ENVIRONMENT: 'production',
    TURNSTILE_SECRET_KEY: 'test-secret-key',
    TURNSTILE_HOSTNAMES: 'eval.lcsklein.xyz,open-problems-ai-eval.lcs-klein.workers.dev',
    ...overrides,
  };
}

describe('verifyTurnstileToken', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('surfaces server secret misconfiguration when siteverify returns HTTP 400 invalid-input-secret', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          'error-codes': ['invalid-input-secret'],
          messages: [],
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const res = await verifyTurnstileToken({
      token: 'valid-looking-token',
      expectedAction: 'proposal_submit',
      clientIp: '203.0.113.5',
      requestHostname: 'eval.lcsklein.xyz',
      env: makeEnv(),
    });

    expect(res.ok).toBe(false);
    expect(res.reason).toContain('invalid Turnstile secret key');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0];
    expect(typeof init?.body).toBe('string');
    expect(String(init?.body)).toContain('remoteip=203.0.113.5');
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(String(errorSpy.mock.calls[0][0])).not.toContain('test-secret-key');
  });

  it('omits fallback 127.0.0.1 remoteip in production and accepts valid siteverify response', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          action: 'proposal_submit',
          hostname: 'eval.lcsklein.xyz',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const res = await verifyTurnstileToken({
      token: 'valid-token',
      expectedAction: 'proposal_submit',
      clientIp: '127.0.0.1',
      requestHostname: 'eval.lcsklein.xyz',
      env: makeEnv(),
    });

    expect(res).toEqual({ ok: true });
    const [, init] = fetchSpy.mock.calls[0];
    expect(String(init?.body)).not.toContain('remoteip=');
  });

  it('maps timeout-or-duplicate error code clearly', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          'error-codes': ['timeout-or-duplicate'],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const res = await verifyTurnstileToken({
      token: 'spent-token',
      expectedAction: 'proposal_submit',
      clientIp: '203.0.113.5',
      requestHostname: 'eval.lcsklein.xyz',
      env: makeEnv(),
    });

    expect(res.ok).toBe(false);
    expect(res.reason).toContain('expired or was already used');
  });

  it('rejects hostname not in TURNSTILE_HOSTNAMES allowlist', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          action: 'proposal_submit',
          hostname: 'evil.example.com',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const res = await verifyTurnstileToken({
      token: 'valid-token',
      expectedAction: 'proposal_submit',
      clientIp: '203.0.113.5',
      requestHostname: 'eval.lcsklein.xyz',
      env: makeEnv(),
    });

    expect(res).toEqual({ ok: false, reason: 'Verification hostname mismatch.' });
  });
});
