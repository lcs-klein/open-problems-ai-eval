import type {
  AuthUser,
  CategoryCode,
  CollectiveDecision,
  NotificationKind,
  OpenProblem,
  PeerReview,
  ProposalType,
  PublicBundle,
  PublicTabId,
  ReferenceItem,
  ReleaseRecord,
  SiteCopyOverrides,
  SiteSettings,
  SpecificChallenge,
  StoredPeerReview,
  StoredProposal,
  TerminologyRule,
  UserNotification,
} from '@opae/core';
import { generateId } from './crypto';

export const ALL_PUBLIC_TABS: PublicTabId[] = [
  'problems',
  'challenges',
  'sources',
  'methods',
  'governance',
  'versions',
];

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  visible_tabs: ['problems', 'challenges', 'sources'],
  guest_preview_enabled: true,
  guest_preview_limit: 5,
  external_links: {
    research_agenda_url: 'https://ai-evaluation.org/research-agenda',
    main_site_url: 'https://ai-evaluation.org/research-agenda',
  },
  announcement_banner: {
    enabled: false,
    text_en: '',
    text_zh: '',
    link_url: '',
    link_label_en: '',
    link_label_zh: '',
  },
};

export const DEFAULT_CATEGORIES: PublicBundle['categories'] = {
  F: 'Foundations',
  T: 'Testing & Elicitation',
  V: 'Validity & Robustness',
  D: 'Deployment & Drift',
  L: 'Lifecycle & Reproducibility',
  I: 'Institutions & Incentives',
  P: 'Policy & Priorities',
};

export const DEFAULT_TAXONOMY: PublicBundle['taxonomy'] = {
  tier1_label: 'Fixed Categories',
  tier2_label: 'Open Problems',
  tier3_label: 'Specific Challenges',
};

export const DEFAULT_PROJECT: PublicBundle['project'] = {
  title: 'Open Problems in AI Evaluation',
  subtitle: '',
  manuscript: '',
  manuscript_date: '',
};

export function normalizeSiteSettings(raw: unknown): SiteSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_SITE_SETTINGS,
      visible_tabs: [...DEFAULT_SITE_SETTINGS.visible_tabs],
      external_links: { ...DEFAULT_SITE_SETTINGS.external_links },
      announcement_banner: { ...DEFAULT_SITE_SETTINGS.announcement_banner },
    };
  }
  const obj = raw as Partial<SiteSettings>;
  const rawTabs = Array.isArray(obj.visible_tabs)
    ? obj.visible_tabs.filter((t): t is PublicTabId =>
        ALL_PUBLIC_TABS.includes(t as PublicTabId)
      )
    : DEFAULT_SITE_SETTINGS.visible_tabs;
  // Always keep 'problems' as a visible home tab
  const visibleTabs: PublicTabId[] = rawTabs.includes('problems')
    ? Array.from(new Set(rawTabs))
    : ['problems', ...Array.from(new Set(rawTabs))];

  const rawLimit = Number(obj.guest_preview_limit);
  const previewLimit = Number.isFinite(rawLimit)
    ? Math.max(0, Math.min(200, Math.round(rawLimit)))
    : DEFAULT_SITE_SETTINGS.guest_preview_limit;

  return {
    visible_tabs: visibleTabs,
    guest_preview_enabled:
      typeof obj.guest_preview_enabled === 'boolean'
        ? obj.guest_preview_enabled
        : DEFAULT_SITE_SETTINGS.guest_preview_enabled,
    guest_preview_limit: previewLimit,
    external_links: {
      research_agenda_url:
        typeof obj.external_links?.research_agenda_url === 'string' &&
        obj.external_links.research_agenda_url.trim()
          ? obj.external_links.research_agenda_url.trim()
          : DEFAULT_SITE_SETTINGS.external_links.research_agenda_url,
      main_site_url:
        typeof obj.external_links?.main_site_url === 'string' &&
        obj.external_links.main_site_url.trim()
          ? obj.external_links.main_site_url.trim()
          : DEFAULT_SITE_SETTINGS.external_links.main_site_url,
    },
    announcement_banner: {
      enabled: Boolean(obj.announcement_banner?.enabled),
      text_en: typeof obj.announcement_banner?.text_en === 'string' ? obj.announcement_banner.text_en : '',
      text_zh: typeof obj.announcement_banner?.text_zh === 'string' ? obj.announcement_banner.text_zh : '',
      link_url: typeof obj.announcement_banner?.link_url === 'string' ? obj.announcement_banner.link_url : '',
      link_label_en:
        typeof obj.announcement_banner?.link_label_en === 'string'
          ? obj.announcement_banner.link_label_en
          : '',
      link_label_zh:
        typeof obj.announcement_banner?.link_label_zh === 'string'
          ? obj.announcement_banner.link_label_zh
          : '',
    },
  };
}

export function normalizeSiteCopy(raw: unknown): SiteCopyOverrides {
  if (!raw || typeof raw !== 'object') return {};
  const out: SiteCopyOverrides = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!k || !v || typeof v !== 'object') continue;
    const entry = v as { en?: unknown; zh?: unknown };
    const clean: { en?: string; zh?: string } = {};
    if (typeof entry.en === 'string' && entry.en.trim() !== '') clean.en = entry.en;
    if (typeof entry.zh === 'string' && entry.zh.trim() !== '') clean.zh = entry.zh;
    if (clean.en !== undefined || clean.zh !== undefined) {
      out[k] = clean;
    }
  }
  return out;
}

export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface OpenProblemRow {
  id: string;
  category: CategoryCode;
  title: string;
  description: string;
  scores_json: string;
  paper_section_id: string;
  manuscript_alignment: OpenProblem['manuscript_alignment'];
  status: 'active' | 'retired';
  lineage_json: string;
  provenance_json: string;
  governance_json: string;
  terminology_alerts_json: string;
  public_extra_json: string;
  internal_extra_json?: string;
  sort_order: number;
  updated_at: string;
  updated_by: string | null;
}

/**
 * Maps an open_problems row strictly for PUBLIC API responses.
 * Never reads or spreads internal_extra_json.
 */
export function mapPublicOpenProblem(row: OpenProblemRow): OpenProblem {
  const pubExtra = parseJson<Record<string, unknown>>(row.public_extra_json, {});
  return {
    ...pubExtra,
    id: row.id,
    category: row.category,
    title: row.title,
    description: row.description,
    scores: parseJson<number[]>(row.scores_json, [3, 3, 3, 3, 3]),
    paper_section_id: row.paper_section_id,
    manuscript_alignment: row.manuscript_alignment,
    lineage: parseJson(row.lineage_json, {
      what_changed: '',
      why_changed: '',
      justification_status: 'documented',
    }),
    provenance: parseJson(row.provenance_json, {
      author_type: 'human',
      proposer_name: 'Editorial Board',
      known_ai_role: 'None',
    }),
    governance: parseJson(row.governance_json, {
      status: 'screening_recommendation',
      moderator_signoff: { moderator_name: null, decision_date: null, notes: null },
    }),
    terminology_alerts: parseJson(row.terminology_alerts_json, []),
  } as OpenProblem;
}

/**
 * Maps an open_problems row strictly for UNAUTHENTICATED preview responses.
 * Truncates description and omits full detail fields (scores, lineage text, provenance details, references, research targets).
 */
export function mapPreviewOpenProblem(row: OpenProblemRow): OpenProblem {
  const provenance = parseJson<{ author_type?: OpenProblem['provenance']['author_type'] }>(
    row.provenance_json,
    {}
  );
  const lineage = parseJson<{
    justification_status?: OpenProblem['lineage']['justification_status'];
  }>(row.lineage_json, {});
  const governance = parseJson<{ status?: OpenProblem['governance']['status'] }>(
    row.governance_json,
    {}
  );
  const rawDesc = (row.description || '').trim();
  const excerpt = rawDesc.length > 150 ? `${rawDesc.slice(0, 147).trimEnd()}…` : rawDesc;

  return {
    id: row.id,
    category: row.category,
    title: row.title,
    description: excerpt,
    scores: [],
    paper_section_id: row.paper_section_id,
    manuscript_alignment: row.manuscript_alignment,
    lineage: {
      what_changed: '',
      why_changed: '',
      justification_status: lineage.justification_status ?? 'documented',
    },
    provenance: {
      author_type: provenance.author_type ?? 'human',
      proposer_name: '',
      known_ai_role: '',
    },
    governance: {
      status: governance.status ?? 'screening_recommendation',
      moderator_signoff: { moderator_name: null, decision_date: null, notes: null },
    },
    terminology_alerts: [],
  };
}

/**
 * Maps an open_problems row for authenticated INTERNAL workbench APIs.
 * Merges internal_extra_json in addition to public fields.
 */
export function mapInternalOpenProblem(row: OpenProblemRow): OpenProblem {
  const base = mapPublicOpenProblem(row);
  const intlExtra = parseJson<Record<string, unknown>>(row.internal_extra_json, {});
  return {
    ...intlExtra,
    ...base,
  } as OpenProblem;
}

export interface SpecificChallengeRow {
  id: string;
  title: string;
  kind: string;
  problem_ids_json: string;
  status: string | null;
  tractability: string | null;
  first_milestone: string | null;
  owners_json: string;
  evidence_json: string;
  extra_json: string;
  is_active: number;
  sort_order: number;
  updated_at: string;
}

export function mapChallenge(row: SpecificChallengeRow): SpecificChallenge {
  const extra = parseJson<Record<string, unknown>>(row.extra_json, {});
  return {
    ...extra,
    id: row.id,
    title: row.title,
    kind: row.kind,
    problem_ids: parseJson<string[]>(row.problem_ids_json, []),
    status: row.status ?? undefined,
    tractability: row.tractability ?? undefined,
    first_milestone: row.first_milestone ?? undefined,
    owners: parseJson<string[]>(row.owners_json, []),
    evidence: parseJson(row.evidence_json, []),
    is_active: row.is_active === 1,
    sort_order: row.sort_order,
    updated_at: row.updated_at,
  } as SpecificChallenge;
}

export interface ReferenceRow {
  id: string;
  title: string;
  url: string | null;
  type: string | null;
  table2: number;
  extraction_counts_json: string;
  extra_json?: string;
  sort_order?: number;
  updated_at?: string | null;
}

export function mapReference(row: ReferenceRow): ReferenceItem {
  const extra = parseJson<Record<string, unknown>>(row.extra_json, {});
  return {
    ...extra,
    id: row.id,
    title: row.title,
    url: row.url ?? undefined,
    type: row.type ?? undefined,
    table2: row.table2 === 1,
    extraction_counts: parseJson<Record<string, number>>(row.extraction_counts_json, {}),
    sort_order: row.sort_order,
    updated_at: row.updated_at ?? undefined,
  } as ReferenceItem;
}

export function mapAdminOpenProblem(row: OpenProblemRow): OpenProblem {
  const base = mapPublicOpenProblem(row);
  return {
    ...base,
    status: row.status,
    sort_order: row.sort_order,
    updated_at: row.updated_at,
  };
}

export interface ProposalRow {
  id: string;
  moderation_status: StoredProposal['moderation_status'];
  proposal_type: ProposalType;
  target_problem_ids_json: string;
  category: CategoryCode;
  proposed_title: string;
  proposed_description: string;
  what_changed: string;
  why_changed: string;
  is_original_synthesis: number;
  source_url: string;
  source_verification: string;
  used_ai_assistance: number;
  ai_disclosure_details: string;
  human_verification_steps: string;
  coi_statement: string;
  proposer_name: string;
  submitter_user_id?: string | null;
  challenge_milestone: string | null;
  challenge_owner: string | null;
  challenge_status: string | null;
  terminology_alerts_json: string;
  created_at: string;
  reviewed_by: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  decision_id: string | null;
}

export function mapProposal(row: ProposalRow): StoredProposal {
  return {
    id: row.id,
    created_at: row.created_at,
    moderation_status: row.moderation_status,
    proposal_type: row.proposal_type,
    target_problem_ids: parseJson<string[]>(row.target_problem_ids_json, []),
    category: row.category,
    proposed_title: row.proposed_title,
    proposed_description: row.proposed_description,
    what_changed: row.what_changed,
    why_changed: row.why_changed,
    is_original_synthesis: row.is_original_synthesis === 1,
    source_url: row.source_url,
    source_verification: row.source_verification,
    used_ai_assistance: row.used_ai_assistance === 1,
    ai_disclosure_details: row.ai_disclosure_details,
    human_verification_steps: row.human_verification_steps,
    coi_statement: row.coi_statement,
    proposer_name: row.proposer_name,
    submitter_user_id: row.submitter_user_id ?? null,
    challenge_milestone: row.challenge_milestone ?? undefined,
    challenge_owner: row.challenge_owner ?? undefined,
    challenge_status: row.challenge_status ?? undefined,
    terminology_alerts: parseJson(row.terminology_alerts_json, []),
    reviewed_by: row.reviewed_by,
    reviewed_by_name: row.reviewed_by_name,
    reviewed_at: row.reviewed_at,
    review_notes: row.review_notes,
    decision_id: row.decision_id,
  };
}

export interface PeerReviewRow {
  id: string;
  moderation_status: StoredPeerReview['moderation_status'];
  target_id: string;
  reviewer_name: string;
  submitter_user_id?: string | null;
  stance: PeerReview['stance'];
  summary: string;
  created_at: string;
  reviewed_by: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
}

export function mapPeerReview(row: PeerReviewRow): StoredPeerReview {
  return {
    id: row.id,
    moderation_status: row.moderation_status,
    target_id: row.target_id,
    reviewer_name: row.reviewer_name,
    submitter_user_id: row.submitter_user_id ?? null,
    stance: row.stance,
    summary: row.summary,
    created_at: row.created_at,
    reviewed_by: row.reviewed_by,
    reviewed_by_name: row.reviewed_by_name,
    reviewed_at: row.reviewed_at,
    review_notes: row.review_notes,
  };
}

export interface CollectiveDecisionRow {
  id: string;
  proposal_id: string | null;
  target_id: string;
  outcome: CollectiveDecision['outcome'];
  moderator_name: string;
  rationale: string;
  minority_dissent: string | null;
  decided_at: string;
}

export function mapDecision(row: CollectiveDecisionRow): CollectiveDecision {
  return {
    id: row.id,
    target_id: row.target_id,
    outcome: row.outcome,
    moderator_name: row.moderator_name,
    rationale: row.rationale,
    minority_dissent: row.minority_dissent ?? undefined,
    decided_at: row.decided_at,
  };
}

export interface ReleaseRow {
  id: string;
  title: string;
  kind: string;
  summary: string;
  problem_ids_json: string;
  is_current: number;
  published_by_name: string | null;
  published_at: string;
}

export function mapRelease(row: ReleaseRow): ReleaseRecord {
  return {
    id: row.id,
    title: row.title,
    date: row.published_at.slice(0, 10),
    kind: row.kind,
    summary: row.summary,
    problem_ids: parseJson<string[]>(row.problem_ids_json, []),
    is_current: row.is_current === 1,
    published_by_name: row.published_by_name,
    published_at: row.published_at,
  };
}

export async function loadTerminologyRules(db: D1Database): Promise<TerminologyRule[]> {
  const row = await db
    .prepare("SELECT value_json FROM agenda_meta WHERE key = 'terminology_rules'")
    .first<{ value_json: string }>();
  return parseJson<TerminologyRule[]>(row?.value_json, []);
}

export function buildAuditInsert(
  db: D1Database,
  params: {
    actor: Pick<AuthUser, 'id' | 'display_name' | 'role'>;
    action: string;
    entityType: string;
    entityId: string;
    before?: unknown;
    after?: unknown;
    reason?: string | null;
  }
): D1PreparedStatement {
  const id = generateId('AUD');
  const now = new Date().toISOString();
  return db
    .prepare(
      `INSERT INTO audit_logs (id, actor_user_id, actor_name, actor_role, action, entity_type, entity_id, before_json, after_json, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      params.actor.id,
      params.actor.display_name,
      params.actor.role,
      params.action,
      params.entityType,
      params.entityId,
      params.before !== undefined ? JSON.stringify(params.before) : null,
      params.after !== undefined ? JSON.stringify(params.after) : null,
      params.reason ?? null,
      now
    );
}

export interface NotificationRow {
  id: string;
  user_id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  proposal_id: string | null;
  review_id: string | null;
  actor_name: string | null;
  metadata_json: string;
  is_read: number;
  read_at: string | null;
  created_at: string;
}

export function mapNotification(row: NotificationRow): UserNotification {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    proposal_id: row.proposal_id,
    review_id: row.review_id,
    actor_name: row.actor_name,
    metadata: parseJson<Record<string, unknown>>(row.metadata_json, {}),
    is_read: row.is_read === 1,
    read_at: row.read_at,
    created_at: row.created_at,
  };
}

export function buildNotificationInsert(
  db: D1Database,
  params: {
    userId: string;
    kind: NotificationKind;
    title: string;
    body: string;
    proposalId?: string | null;
    reviewId?: string | null;
    actorName?: string | null;
    metadata?: Record<string, unknown>;
  }
): D1PreparedStatement {
  const id = generateId('NTF');
  const now = new Date().toISOString();
  return db
    .prepare(
      `INSERT INTO user_notifications (
        id, user_id, kind, title, body, proposal_id, review_id,
        actor_name, metadata_json, is_read, read_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`
    )
    .bind(
      id,
      params.userId,
      params.kind,
      params.title,
      params.body,
      params.proposalId ?? null,
      params.reviewId ?? null,
      params.actorName ?? null,
      JSON.stringify(params.metadata ?? {}),
      now
    );
}
