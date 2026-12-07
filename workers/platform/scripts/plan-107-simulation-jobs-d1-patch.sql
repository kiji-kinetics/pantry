-- Regional database patch (Plan 107, Phase 4): server MuJoCo jobs.
--
-- Creates the job table of the Kitchen simulation (kitchen_simulation_job), the
-- limits of an Organisation (kitchen_simulation_quota) and its monthly meter
-- (kitchen_simulation_quota_usage). The statements add objects only; a second
-- run changes nothing.
--
-- Apply once to each bound regional database, in the same release script as
-- the Platform upload, before the upload.
-- Plan 107 phase 4: one server MuJoCo job of the Kitchen simulation. Its Actor
-- (SimulationJobActor) runs it in chunks in a container. This row is the state
-- (simulation-job.machine.ts), the lease that ends a lost job, the progress,
-- and the wall seconds that the job reserved and used. The run document and
-- its recordings live in R2 under bakery-sim-jobs-ephemeral/<orgId>/<jobId>/.
CREATE TABLE IF NOT EXISTS kitchen_simulation_job (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  job_id TEXT NOT NULL CHECK (length(job_id) BETWEEN 1 AND 64),
  target_kind TEXT NOT NULL CHECK (target_kind IN ('preset', 'workflow', 'layout')),
  target_id TEXT NOT NULL CHECK (length(target_id) BETWEEN 1 AND 128),
  target_title TEXT NOT NULL CHECK (length(target_title) BETWEEN 1 AND 120),
  scenario_digest TEXT NOT NULL CHECK (length(scenario_digest) = 64),
  state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'completed', 'failed', 'cancelled', 'expired')),
  period_key TEXT NOT NULL CHECK (length(period_key) = 7),
  lease_expires_at INTEGER NOT NULL CHECK (lease_expires_at >= 0),
  reserved_wall_seconds INTEGER NOT NULL CHECK (reserved_wall_seconds BETWEEN 1 AND 3600),
  used_wall_seconds INTEGER NOT NULL DEFAULT 0 CHECK (used_wall_seconds >= 0),
  progress_steps INTEGER NOT NULL DEFAULT 0 CHECK (progress_steps >= 0),
  expected_steps INTEGER NOT NULL CHECK (expected_steps > 0),
  chunks INTEGER NOT NULL DEFAULT 0 CHECK (chunks >= 0),
  snapshot_id TEXT CHECK (snapshot_id IS NULL OR length(snapshot_id) BETWEEN 1 AND 128),
  run_status TEXT CHECK (run_status IS NULL OR length(run_status) BETWEEN 1 AND 64),
  stored_summaries INTEGER NOT NULL DEFAULT 0 CHECK (stored_summaries >= 0),
  error_code TEXT CHECK (error_code IS NULL OR length(error_code) BETWEEN 1 AND 64),
  error_detail TEXT CHECK (error_detail IS NULL OR length(error_detail) BETWEEN 1 AND 240),
  failed_task TEXT CHECK (failed_task IS NULL OR length(failed_task) BETWEEN 1 AND 200),
  requested_by TEXT NOT NULL,
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  started_at INTEGER,
  ended_at INTEGER,
  PRIMARY KEY (organisation_id, job_id),
  CHECK ((state IN ('completed', 'failed', 'cancelled', 'expired')) = (ended_at IS NOT NULL)),
  CHECK ((state IN ('failed', 'expired')) = (error_code IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_kitchen_simulation_job_org_created
  ON kitchen_simulation_job (organisation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kitchen_simulation_job_org_active
  ON kitchen_simulation_job (organisation_id, lease_expires_at)
  WHERE state IN ('queued', 'running');

-- Plan 107 phase 4: the limits of one Organisation for server MuJoCo jobs. A
-- shop with no row has the defaults of the code. The Platform operator sets a
-- row; no page writes it.
CREATE TABLE IF NOT EXISTS kitchen_simulation_quota (
  organisation_id TEXT PRIMARY KEY REFERENCES organisation (organisation_id),
  max_concurrent_jobs INTEGER NOT NULL CHECK (max_concurrent_jobs BETWEEN 0 AND 8),
  max_job_wall_seconds INTEGER NOT NULL CHECK (max_job_wall_seconds BETWEEN 20 AND 3600),
  monthly_wall_seconds_limit INTEGER NOT NULL CHECK (monthly_wall_seconds_limit BETWEEN 0 AND 2592000),
  set_by TEXT NOT NULL,
  set_at INTEGER NOT NULL CHECK (set_at >= 0)
);

-- Plan 107 phase 4: the container wall seconds of one Organisation in one
-- calendar month (UTC, 'YYYY-MM'). A submit reserves seconds; each end of a
-- job releases its reservation and adds the seconds that it used.
CREATE TABLE IF NOT EXISTS kitchen_simulation_quota_usage (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  period_key TEXT NOT NULL CHECK (length(period_key) = 7),
  reserved_wall_seconds INTEGER NOT NULL DEFAULT 0 CHECK (reserved_wall_seconds >= 0),
  used_wall_seconds INTEGER NOT NULL DEFAULT 0 CHECK (used_wall_seconds >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0),
  PRIMARY KEY (organisation_id, period_key)
);
