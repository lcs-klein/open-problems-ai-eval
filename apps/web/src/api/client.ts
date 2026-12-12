import type {
  AdminChallengeUpsertInput,
  AdminProblemUpsertInput,
  AdminReferenceRecord,
  AdminReferenceUpsertInput,
  AdminSiteConfigResponse,
  AdminSiteConfigSection,
  AdminUserRecord,
  AuditLogEntry,
  AuthMeResponse,
  AuthUser,
  InternalCrosswalkResponse,
  InternalSourcesResponse,
  ModerationQueueResponse,
  MyProposalsResponse,
  NotificationsResponse,
  OpenProblem,
  PeerReview,
  ProposalDraft,
  ProposalHistoryResponse,
  PublicBootstrapResponse,
  PublishProposalRequest,
  ReleaseRecord,
  SpecificChallenge,
  StoredProposal,
  TerminologyAlert,
  UserRole,
} from '@opae/core';

export class ApiError extends Error {
  status: number;
  warnings?: string[];
  fieldErrors?: Record<string, string>;

  constructor(
    message: string,
    status: number,
    extra?: { warnings?: string[]; fieldErrors?: Record<string, string> }
  ) {
    super(message);
    this.status = status;
    this.warnings = extra?.warnings;
    this.fieldErrors = extra?.fieldErrors;
  }
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      String(data.error || `Request failed with HTTP ${res.status}`),
      res.status,
      {
        warnings: Array.isArray(data.warnings) ? (data.warnings as string[]) : undefined,
        fieldErrors:
          data.fieldErrors && typeof data.fieldErrors === 'object'
            ? (data.fieldErrors as Record<string, string>)
            : undefined,
      }
    );
  }
  return data as T;
}

export const publicApi = {
  getBootstrap: () => requestJson<PublicBootstrapResponse>('/api/public/bootstrap'),
  submitProposal: (payload: Omit<ProposalDraft, 'id' | 'created_at'> & { turnstile_token: string }) =>
    requestJson<{
      id: string;
      moderation_status: 'pending';
      created_at: string;
      terminology_alerts: TerminologyAlert[];
      message: string;
    }>('/api/public/proposals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  submitReview: (payload: Omit<PeerReview, 'id' | 'created_at'> & { turnstile_token: string }) =>
    requestJson<{
      id: string;
      moderation_status: 'pending';
      created_at: string;
      message: string;
    }>('/api/public/reviews', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export const authApi = {
  me: () => requestJson<AuthMeResponse>('/api/auth/me'),
  register: (payload: {
    email: string;
    display_name: string;
    password: string;
    turnstile_token: string;
  }) =>
    requestJson<{ authenticated: boolean; user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (email: string, password: string) =>
    requestJson<{ authenticated: boolean; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  changePassword: (current_password: string, new_password: string) =>
    requestJson<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ current_password, new_password }),
    }),
  listMyProposals: () => requestJson<MyProposalsResponse>('/api/auth/my-proposals'),
  getMyProposal: (id: string) =>
    requestJson<{ proposal: StoredProposal }>(`/api/auth/my-proposals/${encodeURIComponent(id)}`),
  withdrawMyProposal: (id: string) =>
    requestJson<{ ok: boolean; id: string }>(
      `/api/auth/my-proposals/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),
};

export const notificationsApi = {
  list: () => requestJson<NotificationsResponse>('/api/notifications'),
  markRead: (id: string) =>
    requestJson<{ ok: boolean; id: string }>(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: 'POST',
    }),
  markAllRead: () =>
    requestJson<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST' }),
};

export const adminApi = {
  getQueue: () => requestJson<ModerationQueueResponse>('/api/admin/queue'),
  getProposalHistory: (id: string) =>
    requestJson<ProposalHistoryResponse>(
      `/api/admin/proposals/${encodeURIComponent(id)}/history`
    ),
  publishProposal: (id: string, body: PublishProposalRequest) =>
    requestJson<{
      ok: boolean;
      decision_id: string;
      affected_ids: string[];
      sanitization_warnings: string[];
    }>(`/api/admin/proposals/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  decideProposal: (
    id: string,
    body: {
      status: 'approved_manual' | 'applied' | 'rejected' | 'deferred' | 'needs_revision' | 'spam';
      rationale?: string;
      minority_dissent?: string;
      record_public_decision?: boolean;
      notify_submitter?: boolean;
    }
  ) =>
    requestJson<{ ok: boolean; id: string; moderation_status: string }>(
      `/api/admin/proposals/${encodeURIComponent(id)}/decide`,
      { method: 'POST', body: JSON.stringify(body) }
    ),
  moderateReview: (id: string, status: 'approved' | 'rejected' | 'spam', notes?: string) =>
    requestJson<{ ok: boolean; id: string; moderation_status: string }>(
      `/api/admin/reviews/${encodeURIComponent(id)}/moderate`,
      { method: 'POST', body: JSON.stringify({ status, notes }) }
    ),
  deleteProposal: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/admin/proposals/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  deleteReview: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/admin/reviews/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getProblems: () => requestJson<{ problems: OpenProblem[] }>('/api/admin/problems'),
  updateProblem: (id: string, body: AdminProblemUpsertInput) =>
    requestJson<{ ok: boolean; id: string; terminology_alerts: TerminologyAlert[] }>(
      `/api/admin/problems/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(body) }
    ),
  createProblem: (body: AdminProblemUpsertInput) =>
    requestJson<{ ok: boolean; id: string; terminology_alerts: TerminologyAlert[] }>(
      '/api/admin/problems',
      { method: 'POST', body: JSON.stringify(body) }
    ),
  deleteProblem: (id: string) =>
    requestJson<{ ok: boolean; id: string }>(`/api/admin/problems/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  reorderProblems: (ordered_ids: string[]) =>
    requestJson<{ ok: boolean; count: number }>('/api/admin/problems/reorder', {
      method: 'PUT',
      body: JSON.stringify({ ordered_ids }),
    }),
  getChallenges: () => requestJson<{ challenges: SpecificChallenge[] }>('/api/admin/challenges'),
  createChallenge: (body: AdminChallengeUpsertInput) =>
    requestJson<{ ok: boolean; id: string }>('/api/admin/challenges', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateChallenge: (id: string, body: AdminChallengeUpsertInput) =>
    requestJson<{ ok: boolean; id: string }>(`/api/admin/challenges/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  deleteChallenge: (id: string) =>
    requestJson<{ ok: boolean; id: string }>(`/api/admin/challenges/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  reorderChallenges: (ordered_ids: string[]) =>
    requestJson<{ ok: boolean; count: number }>('/api/admin/challenges/reorder', {
      method: 'PUT',
      body: JSON.stringify({ ordered_ids }),
    }),
  getReferences: () => requestJson<{ references: AdminReferenceRecord[] }>('/api/admin/references'),
  createReference: (body: AdminReferenceUpsertInput) =>
    requestJson<{ ok: boolean; id: string }>('/api/admin/references', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateReference: (id: string, body: AdminReferenceUpsertInput) =>
    requestJson<{ ok: boolean; id: string }>(`/api/admin/references/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  deleteReference: (id: string, detach = false) =>
    requestJson<{ ok: boolean; id: string; detached_problem_ids?: string[] }>(
      `/api/admin/references/${encodeURIComponent(id)}${detach ? '?detach=true' : ''}`,
      { method: 'DELETE' }
    ),
  reorderReferences: (ordered_ids: string[]) =>
    requestJson<{ ok: boolean; count: number }>('/api/admin/references/reorder', {
      method: 'PUT',
      body: JSON.stringify({ ordered_ids }),
    }),
  getSiteConfig: () => requestJson<AdminSiteConfigResponse>('/api/admin/site-config'),
  updateSiteConfig: (
    section: AdminSiteConfigSection,
    value: unknown,
    options?: { reason?: string; recompute_alerts?: boolean }
  ) =>
    requestJson<{
      ok: boolean;
      section: AdminSiteConfigSection;
      value: unknown;
      recomputed_problems?: number;
    }>(`/api/admin/site-config/${encodeURIComponent(section)}`, {
      method: 'PUT',
      body: JSON.stringify({ value, ...options }),
    }),
  exportPublicBundle: async (): Promise<{ blob: Blob; filename: string }> => {
    const res = await fetch('/api/admin/export-bundle', { credentials: 'include' });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      throw new ApiError(String(data.error || `Export failed with HTTP ${res.status}`), res.status);
    }
    const cd = res.headers.get('Content-Disposition') || '';
    const match = cd.match(/filename="([^"]+)"/);
    const filename =
      match?.[1] || `opae-public-bundle-${new Date().toISOString().slice(0, 10)}.json`;
    return { blob: await res.blob(), filename };
  },
  exportExcel: async (
    entity: 'problems' | 'challenges' | 'sources'
  ): Promise<{ blob: Blob; filename: string }> => {
    const res = await fetch(`/api/admin/export-excel?entity=${encodeURIComponent(entity)}`, {
      credentials: 'include',
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      throw new ApiError(String(data.error || `Export failed with HTTP ${res.status}`), res.status);
    }
    const cd = res.headers.get('Content-Disposition') || '';
    const match = cd.match(/filename="?([^";]+)"?/i);
    const filename =
      match?.[1] || `opae-${entity}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    return { blob: await res.blob(), filename };
  },
  getReleases: () => requestJson<{ releases: ReleaseRecord[] }>('/api/admin/releases'),
  createRelease: (body: { id: string; title: string; kind?: string; summary?: string }) =>
    requestJson<{ ok: boolean; id: string; problem_count: number }>('/api/admin/releases', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  rollbackRelease: (id: string, reason: string) =>
    requestJson<{
      ok: boolean;
      restored_release: string;
      problem_count: number;
      challenge_count?: number;
      reference_count?: number;
    }>(`/api/admin/releases/${encodeURIComponent(id)}/rollback`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  getAuditLogs: (limit = 100, offset = 0) =>
    requestJson<{ total: number; logs: AuditLogEntry[] }>(
      `/api/admin/audit-logs?limit=${limit}&offset=${offset}`
    ),
  getUsers: () => requestJson<{ users: AdminUserRecord[] }>('/api/admin/users'),
  exportUsers: async (format: 'csv' | 'json'): Promise<{ blob: Blob; filename: string }> => {
    const res = await fetch(`/api/admin/users/export?format=${format}`, {
      credentials: 'include',
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      throw new ApiError(String(data.error || `Export failed with HTTP ${res.status}`), res.status);
    }
    const cd = res.headers.get('Content-Disposition') || '';
    const match = cd.match(/filename="([^"]+)"/);
    const filename =
      match?.[1] || `opae-users-${new Date().toISOString().slice(0, 10)}.${format}`;
    return { blob: await res.blob(), filename };
  },
  createUser: (body: { email: string; display_name: string; role: UserRole; password?: string }) =>
    requestJson<{ ok: boolean; user: AdminUserRecord; temporary_password: string }>(
      '/api/admin/users',
      { method: 'POST', body: JSON.stringify(body) }
    ),
  updateUser: (
    id: string,
    body: { display_name?: string; role?: UserRole; is_active?: boolean; reset_password?: boolean }
  ) =>
    requestJson<{ ok: boolean; id: string; temporary_password?: string }>(
      `/api/admin/users/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(body) }
    ),
  deleteUser: (id: string) =>
    requestJson<{ ok: boolean; id: string }>(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};

export const internalApi = {
  getCrosswalk: () => requestJson<InternalCrosswalkResponse>('/api/internal/crosswalk'),
  getSources: (
    kind: 'experts' | 'originals' | 'programme' | 'literature',
    q = '',
    limit = 80,
    offset = 0
  ) =>
    requestJson<InternalSourcesResponse>(
      `/api/internal/sources?kind=${encodeURIComponent(kind)}&q=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}`
    ),
};
