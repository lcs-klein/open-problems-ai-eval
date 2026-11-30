import type { AppBindings } from '../env';

const TURNSTILE_TEST_SECRET = '1x0000000000000000000000000000000AA';
const LOCAL_DEV_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export interface TurnstileCheckResult {
  ok: boolean;
  reason?: string;
}

interface SiteverifyResponse {
  success?: boolean;
  action?: string;
  hostname?: string;
  'error-codes'?: string[];
  messages?: string[];
}

function mapTurnstileErrorCodes(codes: string[]): string | null {
  if (codes.includes('invalid-input-secret') || codes.includes('missing-input-secret')) {
    return 'Human verification is misconfigured on the server (invalid Turnstile secret key). Please contact the site maintainer.';
  }
  if (codes.includes('timeout-or-duplicate')) {
    return 'Human verification expired or was already used. Please complete the challenge again.';
  }
  if (codes.includes('invalid-input-response') || codes.includes('missing-input-response')) {
    return 'Human verification failed. Please complete the challenge again.';
  }
  if (codes.includes('bad-request')) {
    return 'Human verification request was rejected. Please refresh and try again.';
  }
  return null;
}

/**
 * Canonical Cloudflare Turnstile server-side verification.
 * Validates success === true, action === expectedAction, and hostname allowlist.
 * Fails closed on network/upstream error in production.
 */
export async function verifyTurnstileToken(params: {
  token: unknown;
  expectedAction: string;
  clientIp: string;
  requestHostname: string;
  env: AppBindings;
}): Promise<TurnstileCheckResult> {
  const { token, expectedAction, clientIp, requestHostname, env } = params;
  const environment = (env.ENVIRONMENT || 'production').toLowerCase();
  const isProd = environment === 'production';
  const secret = env.TURNSTILE_SECRET_KEY?.trim() || '';

  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) {
    return { ok: false, reason: 'Missing or invalid human verification token.' };
  }

  // Explicit local dev / automated unit test bypass when no live secret is configured
  if (!isProd && !secret && token === 'dev-turnstile-bypass') {
    return { ok: true };
  }

  if (!secret) {
    return { ok: false, reason: 'Turnstile server secret is not configured.' };
  }

  const configuredHosts = (env.TURNSTILE_HOSTNAMES || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);

  const expectedHostnames = new Set<string>(
    configuredHosts.length > 0 ? configuredHosts : [requestHostname.toLowerCase()]
  );

  // Never allow localhost / 127.0.0.1 in production hostname allowlist
  if (isProd) {
    for (const h of LOCAL_DEV_HOSTS) {
      expectedHostnames.delete(h);
    }
    if (expectedHostnames.size === 0) {
      return { ok: false, reason: 'No production Turnstile hostname configured.' };
    }
  }

  const formBody = new URLSearchParams({
    secret,
    response: token,
  });
  const trimmedIp = clientIp.trim();
  if (trimmedIp && (!isProd || !LOCAL_DEV_HOSTS.has(trimmedIp))) {
    formBody.set('remoteip', trimmedIp);
  }

  let result: SiteverifyResponse | null = null;
  let httpStatus = 0;
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(10_000),
      body: formBody.toString(),
    });
    httpStatus = response.status;
    try {
      result = (await response.json()) as SiteverifyResponse;
    } catch {
      result = null;
    }
    if (!response.ok) {
      const errorCodes = Array.isArray(result?.['error-codes']) ? result['error-codes'] : [];
      console.error(
        JSON.stringify({
          level: 'error',
          msg: 'turnstile_siteverify_http_error',
          status: httpStatus,
          error_codes: errorCodes,
          expected_action: expectedAction,
          request_hostname: requestHostname,
        })
      );
      const mapped = mapTurnstileErrorCodes(errorCodes);
      return {
        ok: false,
        reason: mapped || `Verification service returned HTTP ${httpStatus}.`,
      };
    }
  } catch {
    return { ok: false, reason: 'Human verification service unreachable. Please retry.' };
  }

  if (!result || !result.success) {
    const errorCodes = Array.isArray(result?.['error-codes']) ? result['error-codes'] : [];
    console.error(
      JSON.stringify({
        level: 'warn',
        msg: 'turnstile_siteverify_rejected',
        status: httpStatus,
        error_codes: errorCodes,
        expected_action: expectedAction,
        request_hostname: requestHostname,
      })
    );
    const mapped = mapTurnstileErrorCodes(errorCodes);
    return {
      ok: false,
      reason: mapped || 'Human verification failed. Please complete the challenge again.',
    };
  }

  // Cloudflare official dummy test secret returns hostname="example.com" and empty action
  const usingDummyTestSecret = !isProd && secret === TURNSTILE_TEST_SECRET;
  if (!usingDummyTestSecret) {
    if (result.action && result.action !== expectedAction) {
      return { ok: false, reason: 'Verification action mismatch.' };
    }
    if (result.action === undefined || result.action === '') {
      return { ok: false, reason: 'Verification action missing.' };
    }
    const returnedHost = (result.hostname || '').toLowerCase();
    if (!expectedHostnames.has(returnedHost)) {
      return { ok: false, reason: 'Verification hostname mismatch.' };
    }
  }

  return { ok: true };
}
