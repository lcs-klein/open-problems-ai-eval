-- Open Problems in AI Evaluation — D1 Migration 0004
-- Adds extension columns to public_references to support optional bilingual overrides and update tracking.

ALTER TABLE public_references ADD COLUMN extra_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE public_references ADD COLUMN updated_at TEXT;
