import type {
  CategoryCode,
  CollectiveDecision,
  GovernanceStatus,
  InternalBundle,
  OpenProblem,
  OpenProblemZhOverride,
  PeerReview,
  ProblemDetailedAnalysis,
  ProposalDraft,
  PublicBundle,
  ReferenceItem,
  ReproducePackage,
  RubricDimension,
  SiteCopyOverrides,
  SiteSettings,
  SpecificChallenge,
  SpecificChallengeZhOverride,
  TerminologyAlert,
  TerminologyRule,
} from './types';

export type UserRole = 'admin' | 'user';

export type AuthProvider = 'email' | 'github' | 'both';

export type ProposalModerationStatus =
  | 'pending'
  | 'approved'
  | 'approved_manual'
  | 'applied'
  | 'rejected'
  | 'deferred'
  | 'needs_revision'
  | 'spam';

export type ReviewModerationStatus = 'pending' | 'approved' | 'rejected' | 'spam';

export type NotificationKind =
  | 'proposal_approved'
  | 'proposal_rejected'
  | 'proposal_needs_revision'
  | 'proposal_deferred'
  | 'review_approved'
  | 'review_rejected'
  | 'system';

export interface AuthUser {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  auth_provider: AuthProvider;
  github_login?: string | null;
  avatar_url?: string | null;
  has_password: boolean;
  must_change_password: boolean;
  last_login_at?: string | null;
}

export interface AuthMeResponse {
  authenticated: boolean;
  user: AuthUser | null;
  unread_notifications: number;
  github_oauth_enabled: boolean;
}

export interface AdminUserRecord extends AuthUser {
  is_active: boolean;
  created_at: string;
  created_by: string | null;
  proposal_count: number;
  review_count: number;
}

export interface UserNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  proposal_id: string | null;
  review_id: string | null;
  actor_name: string | null;
  metadata: Record<string, unknown>;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface NotificationsResponse {
  unread_count: number;
  notifications: UserNotification[];
}

export interface MyProposalsResponse {
  proposals: StoredProposal[];
}

export interface ProposalSubmitterAccount {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  auth_provider: AuthProvider;
  github_login?: string | null;
}

export interface StoredProposal extends ProposalDraft {
  moderation_status: ProposalModerationStatus;
  terminology_alerts: TerminologyAlert[];
  submitter_user_id?: string | null;
  submitter_account?: ProposalSubmitterAccount | null;
  reviewed_by?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  review_notes?: string | null;
  decision_id?: string | null;
}

export interface StoredPeerReview extends PeerReview {
  moderation_status: ReviewModerationStatus;
  submitter_user_id?: string | null;
  reviewed_by?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  review_notes?: string | null;
}

export interface ReleaseRecord {
  id: string;
  title: string;
  date: string;
  kind: string;
  summary: string;
  problem_ids: string[];
  is_current: boolean;
  published_by_name?: string | null;
  published_at: string;
}

export interface AuditLogEntry {
  id: string;
  actor_user_id: string | null;
  actor_name: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  before_json: string | null;
  after_json: string | null;
  reason: string | null;
  created_at: string;
}

export interface PublicBootstrapResponse {
  bundle: PublicBundle;
  releases: ReleaseRecord[];
  updated_at: string;
  counts?: {
    open_problems: number;
    specific_challenges: number;
    references: number;
    governance_records: number;
    releases: number;
  };
}

export interface SplitProblemItem {
  id: string;
  category: CategoryCode;
  title: string;
  description: string;
  scores: number[];
}

export interface PublishProposalRequest {
  /** Finalized fields (optional overrides over community proposal) */
  target_id?: string;
  new_id?: string;
  category?: CategoryCode;
  title?: string;
  description?: string;
  scores?: number[];
  what_changed?: string;
  why_changed?: string;
  /** For split proposals: 2+ child problems */
  split_items?: SplitProblemItem[];
  retire_original?: boolean;
  /** For challenge / challenge_update */
  challenge_id?: string;
  challenge_kind?: string;
  challenge_problem_ids?: string[];
  challenge_milestone?: string;
  challenge_owner?: string;
  challenge_status?: string;
  /** Optional moderator decision rationale (falls back server-side when omitted) */
  rationale?: string;
  minority_dissent?: string;
  review_notes?: string;
  allow_cjk?: boolean;
}

export interface ModerationQueueResponse {
  counts: {
    pending_proposals: number;
    approved_manual_proposals: number;
    pending_reviews: number;
    total_proposals: number;
    total_reviews: number;
  };
  proposals: StoredProposal[];
  reviews: StoredPeerReview[];
  decisions: CollectiveDecision[];
}

export interface ProposalHistoryResponse {
  proposal: StoredProposal;
  audit_logs: AuditLogEntry[];
  decisions: CollectiveDecision[];
}

export interface InternalCrosswalkResponse {
  bundle: Omit<InternalBundle, 'programme' | 'literature'> & {
    programme_count: number;
    literature_count: number;
    retired_problems: OpenProblem[];
    specific_challenges: SpecificChallenge[];
  };
}

export interface InternalSourcesResponse {
  kind: 'experts' | 'originals' | 'programme' | 'literature';
  total: number;
  limit: number;
  offset: number;
  items: unknown[];
}

export interface AdminProblemUpsertInput {
  id?: string;
  title?: string;
  description?: string;
  category?: CategoryCode;
  scores?: number[];
  paper_section_id?: string;
  manuscript_alignment?: OpenProblem['manuscript_alignment'];
  status?: 'active' | 'retired';
  sort_order?: number;
  detailed_analysis?: ProblemDetailedAnalysis | null;
  research_targets?: string[];
  stakeholders?: string[];
  reference_ids?: string[];
  governance_status?: GovernanceStatus;
  moderator_name?: string | null;
  decision_date?: string | null;
  moderator_notes?: string | null;
  provenance?: Partial<OpenProblem['provenance']>;
  lineage_type?: string;
  predecessors?: string[];
  what_changed?: string;
  why_changed?: string;
  i18n?: {
    zh?: OpenProblemZhOverride;
  };
  allow_cjk?: boolean;
}

export interface AdminChallengeUpsertInput {
  id?: string;
  title?: string;
  kind?: string;
  problem_ids?: string[];
  status?: string | null;
  tractability?: string | null;
  first_milestone?: string | null;
  owners?: string[];
  evidence?: SpecificChallenge['evidence'];
  is_active?: boolean;
  sort_order?: number;
  i18n?: {
    zh?: SpecificChallengeZhOverride;
  };
  reason?: string;
  allow_cjk?: boolean;
}

export interface AdminReferenceRecord extends ReferenceItem {
  linked_problem_ids: string[];
}

export interface AdminReferenceUpsertInput {
  id?: string;
  title?: string;
  url?: string | null;
  type?: string | null;
  table2?: boolean;
  extraction_counts?: Record<string, number>;
  sort_order?: number;
  i18n?: {
    zh?: {
      title?: string;
      type?: string;
    };
  };
  reason?: string;
  allow_cjk?: boolean;
}

export interface AdminSiteConfigResponse {
  site_settings: SiteSettings;
  site_copy: SiteCopyOverrides;
  project: PublicBundle['project'];
  taxonomy: PublicBundle['taxonomy'];
  categories: PublicBundle['categories'];
  rubric: RubricDimension[];
  terminology_rules: TerminologyRule[];
  reproduce_packages: ReproducePackage[];
}

export type AdminSiteConfigSection =
  | 'site_settings'
  | 'site_copy'
  | 'project'
  | 'taxonomy'
  | 'rubric'
  | 'terminology_rules'
  | 'reproduce_packages';
