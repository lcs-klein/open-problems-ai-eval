-- Open Problems in AI Evaluation — D1 Migration 0003
-- 1. Simplify roles to ('admin', 'user') and migrate existing 'moderator' accounts to 'admin'
-- 2. Add GitHub OAuth & nullable password columns to users
-- 3. Add submitter_user_id and 'needs_revision' status to proposals; add submitter_user_id to peer_reviews
-- 4. Add user_notifications table for in-app inbox messages

PRAGMA foreign_keys = OFF;

-- Rebuild users table with ('admin', 'user') role check, OAuth fields, and nullable password columns
CREATE TABLE users_new (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
  password_hash TEXT,
  password_salt TEXT,
  auth_provider TEXT NOT NULL DEFAULT 'email' CHECK (auth_provider IN ('email', 'github', 'both')),
  github_id TEXT,
  github_login TEXT,
  avatar_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT,
  last_login_at TEXT
);

INSERT INTO users_new (
  id, email, display_name, role, password_hash, password_salt,
  auth_provider, github_id, github_login, avatar_url,
  is_active, must_change_password, created_at, created_by, last_login_at
)
SELECT
  id,
  email,
  display_name,
  CASE WHEN role = 'admin' OR role = 'moderator' THEN 'admin' ELSE 'user' END,
  password_hash,
  password_salt,
  'email',
  NULL,
  NULL,
  NULL,
  is_active,
  must_change_password,
  created_at,
  created_by,
  last_login_at
FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_github_id ON users(github_id) WHERE github_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

-- Rebuild proposals table to add submitter_user_id and 'needs_revision' moderation status
CREATE TABLE proposals_new (
  id TEXT PRIMARY KEY,
  moderation_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (moderation_status IN ('pending', 'approved', 'rejected', 'deferred', 'needs_revision', 'spam')),
  proposal_type TEXT NOT NULL
    CHECK (proposal_type IN ('add', 'revise', 'merge', 'split', 'retire', 'challenge', 'challenge_update')),
  target_problem_ids_json TEXT NOT NULL DEFAULT '[]',
  category TEXT NOT NULL CHECK (category IN ('F', 'T', 'V', 'D', 'L', 'I', 'P')),
  proposed_title TEXT NOT NULL DEFAULT '',
  proposed_description TEXT NOT NULL DEFAULT '',
  what_changed TEXT NOT NULL DEFAULT '',
  why_changed TEXT NOT NULL,
  is_original_synthesis INTEGER NOT NULL DEFAULT 0,
  source_url TEXT NOT NULL DEFAULT '',
  source_verification TEXT NOT NULL DEFAULT '',
  used_ai_assistance INTEGER NOT NULL DEFAULT 0,
  ai_disclosure_details TEXT NOT NULL DEFAULT '',
  human_verification_steps TEXT NOT NULL DEFAULT '',
  coi_statement TEXT NOT NULL,
  proposer_name TEXT NOT NULL,
  submitter_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  challenge_milestone TEXT,
  challenge_owner TEXT,
  challenge_status TEXT,
  terminology_alerts_json TEXT NOT NULL DEFAULT '[]',
  submitter_ip_hash TEXT,
  created_at TEXT NOT NULL,
  reviewed_by TEXT,
  reviewed_by_name TEXT,
  reviewed_at TEXT,
  review_notes TEXT,
  decision_id TEXT
);

INSERT INTO proposals_new (
  id, moderation_status, proposal_type, target_problem_ids_json, category,
  proposed_title, proposed_description, what_changed, why_changed,
  is_original_synthesis, source_url, source_verification,
  used_ai_assistance, ai_disclosure_details, human_verification_steps,
  coi_statement, proposer_name, submitter_user_id,
  challenge_milestone, challenge_owner, challenge_status,
  terminology_alerts_json, submitter_ip_hash, created_at,
  reviewed_by, reviewed_by_name, reviewed_at, review_notes, decision_id
)
SELECT
  id, moderation_status, proposal_type, target_problem_ids_json, category,
  proposed_title, proposed_description, what_changed, why_changed,
  is_original_synthesis, source_url, source_verification,
  used_ai_assistance, ai_disclosure_details, human_verification_steps,
  coi_statement, proposer_name, NULL,
  challenge_milestone, challenge_owner, challenge_status,
  terminology_alerts_json, submitter_ip_hash, created_at,
  reviewed_by, reviewed_by_name, reviewed_at, review_notes, decision_id
FROM proposals;

DROP TABLE proposals;
ALTER TABLE proposals_new RENAME TO proposals;

CREATE INDEX IF NOT EXISTS idx_proposals_status_created ON proposals(moderation_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_proposals_submitter ON proposals(submitter_user_id, created_at DESC);

-- Add submitter_user_id to peer_reviews
ALTER TABLE peer_reviews ADD COLUMN submitter_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_reviews_submitter ON peer_reviews(submitter_user_id, created_at DESC);

-- In-app user notifications (inbox messages)
CREATE TABLE IF NOT EXISTS user_notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN (
    'proposal_approved',
    'proposal_rejected',
    'proposal_needs_revision',
    'proposal_deferred',
    'review_approved',
    'review_rejected',
    'system'
  )),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  proposal_id TEXT REFERENCES proposals(id) ON DELETE SET NULL,
  review_id TEXT REFERENCES peer_reviews(id) ON DELETE SET NULL,
  actor_name TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  is_read INTEGER NOT NULL DEFAULT 0,
  read_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON user_notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON user_notifications(user_id, is_read);

PRAGMA foreign_keys = ON;
