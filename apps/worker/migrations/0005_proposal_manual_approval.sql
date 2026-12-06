-- Open Problems in AI Evaluation — D1 Migration 0005
-- Extends proposals.moderation_status to support two-stage manual approval:
--   'approved_manual' (approved by admin, submitter notified, awaiting manual CMS edit)
--   'applied'         (manual CMS edit completed and closed)
-- Preserves existing 'approved' status for atomic Review & Publish Live records.

PRAGMA defer_foreign_keys = ON;
PRAGMA foreign_keys = OFF;

CREATE TABLE proposals_new (
  id TEXT PRIMARY KEY,
  moderation_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (moderation_status IN (
      'pending',
      'approved',
      'approved_manual',
      'applied',
      'rejected',
      'deferred',
      'needs_revision',
      'spam'
    )),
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
  coi_statement, proposer_name, submitter_user_id,
  challenge_milestone, challenge_owner, challenge_status,
  terminology_alerts_json, submitter_ip_hash, created_at,
  reviewed_by, reviewed_by_name, reviewed_at, review_notes, decision_id
FROM proposals;

DROP TABLE proposals;
ALTER TABLE proposals_new RENAME TO proposals;

CREATE INDEX IF NOT EXISTS idx_proposals_status_created ON proposals(moderation_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_proposals_submitter ON proposals(submitter_user_id, created_at DESC);

PRAGMA foreign_keys = ON;
PRAGMA defer_foreign_keys = OFF;
