-- Regional database patch: allow Claude subscription sign-in (`organisation_oauth`
-- with `anthropic`) in `gmail_inference_eligibility`. SQLite cannot alter a
-- table CHECK constraint in place, so the table is rebuilt and all rows copied.
-- No other table holds a foreign key to `gmail_inference_eligibility`.
--
-- Apply to each deployed REGIONAL database before enabling Gmail on a Claude
-- subscription sign-in:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/gmail-eligibility-claude-oauth-regional-d1-patch.sql
-- A remote file runs as one unit. A second run copies the same rows again.
DROP TABLE IF EXISTS gmail_inference_eligibility_next;
CREATE TABLE gmail_inference_eligibility_next (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  key_source TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL CHECK (length(trim(model)) > 0),
  evidence_reference TEXT NOT NULL CHECK (length(trim(evidence_reference)) > 0),
  evidence_owner TEXT NOT NULL CHECK (length(trim(evidence_owner)) > 0),
  disclosed_recipients TEXT NOT NULL CHECK (length(trim(disclosed_recipients)) > 0),
  permitted_purpose TEXT NOT NULL CHECK (length(trim(permitted_purpose)) > 0),
  consent_reference TEXT NOT NULL CHECK (length(trim(consent_reference)) > 0),
  reviewed_at INTEGER NOT NULL CHECK (reviewed_at >= 0),
  review_expires_at INTEGER NOT NULL CHECK (review_expires_at > reviewed_at),
  consented_at INTEGER NOT NULL CHECK (consented_at >= 0),
  revoked_at INTEGER CHECK (revoked_at >= reviewed_at),
  consented_by_user_id TEXT CHECK (length(trim(consented_by_user_id)) > 0),
  PRIMARY KEY (organisation_id, key_source, provider, model),
  CHECK (
    (key_source = 'organisation_subscription' AND provider = 'openai') OR
    (key_source = 'organisation_oauth' AND provider = 'anthropic') OR
    (key_source = 'organisation_byo' AND provider IN ('openai', 'anthropic', 'google')) OR
    (key_source = 'platform' AND provider = 'openai-compatible')
  )
);
INSERT INTO gmail_inference_eligibility_next (
  organisation_id, key_source, provider, model, evidence_reference,
  evidence_owner, disclosed_recipients, permitted_purpose, consent_reference,
  reviewed_at, review_expires_at, consented_at, revoked_at,
  consented_by_user_id
)
SELECT organisation_id, key_source, provider, model, evidence_reference,
       evidence_owner, disclosed_recipients, permitted_purpose,
       consent_reference, reviewed_at, review_expires_at, consented_at,
       revoked_at, consented_by_user_id
  FROM gmail_inference_eligibility;
DROP TABLE gmail_inference_eligibility;
ALTER TABLE gmail_inference_eligibility_next RENAME TO gmail_inference_eligibility;
