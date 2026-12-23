import type {
  KitchenSimulationJob,
  KitchenSimulationJobState,
  KitchenSimulationQuota,
} from "@kiji-kinetics/kitchen-control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { machineTransition } from "@kiji-kinetics/std/state-machine";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  SIMULATION_JOB_LEASE_MS,
  SIMULATION_JOB_MACHINE,
} from "./simulation-job.machine";

/**
 * The server MuJoCo jobs of an Organisation (Plan 107, Phase 4): the one
 * writer of `kitchen_simulation_job` and of the monthly meter
 * `kitchen_simulation_quota_usage`. A submit reserves wall seconds, and each
 * end of a job releases the reservation and adds the seconds that the job
 * used. The two writes of a move are one D1 batch, with the placement fence.
 */

/** The lease of the job table: a job with no stored chunk for this long is lost. */
const SIMULATION_JOB_LEASE = {
  name: "kitchen_simulation_job_lease",
  leaseMs: SIMULATION_JOB_LEASE_MS,
} as const;

/** The limits of a shop that has no row in `kitchen_simulation_quota` (D6, D15). */
const DEFAULT_SIMULATION_QUOTA = {
  maxConcurrentJobs: 1,
  maxJobWallSeconds: 300,
  monthlyWallSecondsLimit: 3_600,
} as const;

/** A job needs the wall time of one chunk at least. */
const MIN_JOB_WALL_SECONDS = 20;

/** Where the run document and the artifacts of one job live in R2. */
export function simulationJobPrefix(
  organisationId: OrganisationId,
  jobId: string,
): string {
  return `bakery-sim-jobs-ephemeral/${encodeURIComponent(organisationId)}/${jobId}/`;
}

export type SimulationJobRow = Readonly<{
  job_id: string;
  target_kind: KitchenSimulationJob["target"]["kind"];
  target_id: string;
  target_title: string;
  scenario_digest: string;
  state: KitchenSimulationJobState;
  period_key: string;
  lease_expires_at: number;
  reserved_wall_seconds: number;
  used_wall_seconds: number;
  progress_steps: number;
  expected_steps: number;
  chunks: number;
  snapshot_id: string | null;
  run_status: string | null;
  stored_summaries: number;
  error_code: string | null;
  error_detail: string | null;
  failed_task: string | null;
  requested_by: string;
  created_at: number;
  started_at: number | null;
  ended_at: number | null;
}>;

const JOB_COLUMNS = `job_id, target_kind, target_id, target_title, scenario_digest, state,
  period_key, lease_expires_at, reserved_wall_seconds, used_wall_seconds,
  progress_steps, expected_steps, chunks, snapshot_id, run_status,
  stored_summaries, error_code, error_detail, failed_task, requested_by,
  created_at, started_at, ended_at`;

const ACTIVE = "('queued', 'running')";

export function simulationJobView(row: SimulationJobRow): KitchenSimulationJob {
  return {
    jobId: row.job_id,
    target: {
      kind: row.target_kind,
      id: row.target_id,
      title: row.target_title,
    },
    state: row.state,
    runStatus: row.run_status,
    errorCode: row.error_code,
    errorDetail: row.error_detail,
    failedTask: row.failed_task,
    progressSteps: row.progress_steps,
    expectedSteps: Math.max(row.expected_steps, row.progress_steps, 1),
    chunks: row.chunks,
    reservedWallSeconds: row.reserved_wall_seconds,
    usedWallSeconds: row.used_wall_seconds,
    storedSummaries: row.stored_summaries,
    leaseExpiresAt: row.lease_expires_at,
    requestedBy: row.requested_by,
    createdAt: row.created_at,
    startedAt: row.started_at,
    endedAt: row.ended_at,
  };
}

/**
 * The state of a job at `now`. A job with no stored chunk for a lease is lost,
 * also before the next submit or page read writes that end in its row.
 */
export function simulationJobStateAt(
  row: Pick<SimulationJobRow, "state" | "lease_expires_at">,
  now: number,
): KitchenSimulationJobState {
  const active = row.state === "queued" || row.state === "running";
  return active && row.lease_expires_at < now ? "expired" : row.state;
}

function periodKey(now: number): string {
  return new Date(now).toISOString().slice(0, 7);
}

function changed(result: D1Result | undefined): boolean {
  return (result?.meta.changes ?? 0) > 0;
}

/**
 * The two statements that expire each job of the Organisation whose lease
 * ended before `now`: the meter first, while the rows still name their
 * state, then the rows.
 */
function expireStatements(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  now: number,
): D1PreparedStatement[] {
  const lost = `j.organisation_id = ?2
          AND j.period_key = kitchen_simulation_quota_usage.period_key
          AND j.state IN ${ACTIVE} AND j.lease_expires_at < ?1`;
  return [
    db
      .prepare(
        `UPDATE kitchen_simulation_quota_usage
            SET reserved_wall_seconds = MAX(0, reserved_wall_seconds - (
                  SELECT COALESCE(SUM(j.reserved_wall_seconds), 0)
                    FROM kitchen_simulation_job j WHERE ${lost})),
                used_wall_seconds = used_wall_seconds + (
                  SELECT COALESCE(SUM(MIN(j.used_wall_seconds, j.reserved_wall_seconds)), 0)
                    FROM kitchen_simulation_job j WHERE ${lost}),
                updated_at = ?1
          WHERE organisation_id = ?2
            AND EXISTS (SELECT 1 FROM kitchen_simulation_job j WHERE ${lost})`,
      )
      .bind(now, organisationId),
    db
      .prepare(
        `UPDATE kitchen_simulation_job
            SET state = 'expired', error_code = 'lease_expired', ended_at = ?1
          WHERE organisation_id = ?2 AND state IN ${ACTIVE}
            AND lease_expires_at < ?1`,
      )
      .bind(now, organisationId),
  ];
}

/**
 * Expires each lost job of the Organisation. It reads first, so an
 * Organisation with no lost job writes nothing.
 */
export async function expireLostSimulationJobs(
  scope: OrganisationExecutionScope,
  now: number,
): Promise<number> {
  const db = scope.database;
  const lost = await db
    .prepare(
      `SELECT COUNT(*) AS count FROM kitchen_simulation_job
        WHERE organisation_id = ? AND state IN ${ACTIVE}
          AND lease_expires_at < ?`,
    )
    .bind(scope.organisationId, now)
    .first<{ count: number }>();
  if ((lost?.count ?? 0) === 0) return 0;
  const guards = { lease_ended: () => true };
  if (
    !machineTransition(SIMULATION_JOB_MACHINE, "running", "expire", guards)
      .allowed
  )
    return 0;
  const results = await db.batch([
    ...expireStatements(db, scope.organisationId, now),
    scope.prepareMutationFence(),
  ]);
  return results[1]?.meta.changes ?? 0;
}

export async function readSimulationQuota(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  now: number,
): Promise<KitchenSimulationQuota> {
  const period = periodKey(now);
  const [limits, usage] = await Promise.all([
    db
      .prepare(
        `SELECT max_concurrent_jobs, max_job_wall_seconds, monthly_wall_seconds_limit
           FROM kitchen_simulation_quota WHERE organisation_id = ?`,
      )
      .bind(organisationId)
      .first<{
        max_concurrent_jobs: number;
        max_job_wall_seconds: number;
        monthly_wall_seconds_limit: number;
      }>(),
    db
      .prepare(
        `SELECT reserved_wall_seconds, used_wall_seconds
           FROM kitchen_simulation_quota_usage
          WHERE organisation_id = ? AND period_key = ?`,
      )
      .bind(organisationId, period)
      .first<{ reserved_wall_seconds: number; used_wall_seconds: number }>(),
  ]);
  return {
    maxConcurrentJobs:
      limits?.max_concurrent_jobs ?? DEFAULT_SIMULATION_QUOTA.maxConcurrentJobs,
    maxJobWallSeconds:
      limits?.max_job_wall_seconds ??
      DEFAULT_SIMULATION_QUOTA.maxJobWallSeconds,
    monthlyWallSecondsLimit:
      limits?.monthly_wall_seconds_limit ??
      DEFAULT_SIMULATION_QUOTA.monthlyWallSecondsLimit,
    periodKey: period,
    reservedWallSeconds: usage?.reserved_wall_seconds ?? 0,
    usedWallSeconds: usage?.used_wall_seconds ?? 0,
  };
}

export async function readSimulationJob(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  jobId: string,
): Promise<SimulationJobRow | null> {
  return db
    .prepare(
      `SELECT ${JOB_COLUMNS} FROM kitchen_simulation_job
        WHERE organisation_id = ? AND job_id = ?`,
    )
    .bind(organisationId, jobId)
    .first<SimulationJobRow>();
}

/** The newest jobs of the Organisation. */
export async function listSimulationJobs(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  limit = 20,
): Promise<readonly SimulationJobRow[]> {
  const rows = await db
    .prepare(
      `SELECT ${JOB_COLUMNS} FROM kitchen_simulation_job
        WHERE organisation_id = ?
        ORDER BY created_at DESC, job_id ASC LIMIT ?`,
    )
    .bind(organisationId, limit)
    .all<SimulationJobRow>();
  return rows.results;
}

export type SimulationJobRefusal =
  /** Another job of the Organisation waits or runs. */
  | "simulation_job_running"
  /** The wall seconds of this month are used or reserved. */
  | "simulation_quota_exhausted";

type NewJob = Readonly<{
  jobId: string;
  target: KitchenSimulationJob["target"];
  scenarioDigest: string;
  expectedSteps: number;
  requestedBy: string;
}>;

/**
 * Admits a job and reserves its wall seconds in one batch. The batch first
 * expires each lost job, so a lost job never holds the place of a new one.
 * A job reserves the limit of one job, or the rest of the month when that is
 * less.
 */
export async function submitSimulationJob(
  scope: OrganisationExecutionScope,
  job: NewJob,
  now: number,
): Promise<Result<SimulationJobRow, SimulationJobRefusal>> {
  const db = scope.database;
  const organisationId = scope.organisationId;
  const period = periodKey(now);
  const defaults = DEFAULT_SIMULATION_QUOTA;
  const results = await db.batch([
    ...expireStatements(db, organisationId, now),
    db
      .prepare(
        `INSERT INTO kitchen_simulation_job (
           organisation_id, job_id, target_kind, target_id, target_title,
           scenario_digest, state, period_key, lease_expires_at,
           reserved_wall_seconds, expected_steps, requested_by, created_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, 'queued', ?7, ?8,
                MIN(q.max_job, q.monthly - u.total), ?9, ?10, ?11
           FROM (SELECT
                   COALESCE((SELECT max_concurrent_jobs FROM kitchen_simulation_quota
                              WHERE organisation_id = ?1), ?12) AS max_concurrent,
                   COALESCE((SELECT max_job_wall_seconds FROM kitchen_simulation_quota
                              WHERE organisation_id = ?1), ?13) AS max_job,
                   COALESCE((SELECT monthly_wall_seconds_limit FROM kitchen_simulation_quota
                              WHERE organisation_id = ?1), ?14) AS monthly) q,
                (SELECT COALESCE((SELECT reserved_wall_seconds + used_wall_seconds
                                    FROM kitchen_simulation_quota_usage
                                   WHERE organisation_id = ?1 AND period_key = ?7), 0)
                          AS total) u
          WHERE (SELECT COUNT(*) FROM kitchen_simulation_job
                  WHERE organisation_id = ?1 AND state IN ${ACTIVE}) < q.max_concurrent
            AND q.monthly - u.total >= ?15`,
      )
      .bind(
        organisationId,
        job.jobId,
        job.target.kind,
        job.target.id,
        job.target.title,
        job.scenarioDigest,
        period,
        now + SIMULATION_JOB_LEASE.leaseMs,
        Math.max(1, Math.round(job.expectedSteps)),
        job.requestedBy,
        now,
        defaults.maxConcurrentJobs,
        defaults.maxJobWallSeconds,
        defaults.monthlyWallSecondsLimit,
        MIN_JOB_WALL_SECONDS,
      ),
    db
      .prepare(
        `INSERT INTO kitchen_simulation_quota_usage (
           organisation_id, period_key, reserved_wall_seconds,
           used_wall_seconds, updated_at)
         SELECT j.organisation_id, j.period_key, j.reserved_wall_seconds, 0, ?3
           FROM kitchen_simulation_job j
          WHERE j.organisation_id = ?1 AND j.job_id = ?2
             ON CONFLICT (organisation_id, period_key) DO UPDATE SET
                reserved_wall_seconds =
                  reserved_wall_seconds + excluded.reserved_wall_seconds,
                updated_at = excluded.updated_at`,
      )
      .bind(organisationId, job.jobId, now),
    scope.prepareMutationFence(),
  ]);
  if (changed(results[2])) {
    const row = await readSimulationJob(db, organisationId, job.jobId);
    if (row !== null) return { ok: true, value: row };
  }
  const active = await db
    .prepare(
      `SELECT COUNT(*) AS count FROM kitchen_simulation_job
        WHERE organisation_id = ? AND state IN ${ACTIVE}`,
    )
    .bind(organisationId)
    .first<{ count: number }>();
  const quota = await readSimulationQuota(db, organisationId, now);
  return {
    ok: false,
    error:
      (active?.count ?? 0) >= quota.maxConcurrentJobs
        ? "simulation_job_running"
        : "simulation_quota_exhausted",
  };
}

/** The first chunk starts: `queued` becomes `running`, with a new lease. */
export async function startSimulationJob(
  scope: OrganisationExecutionScope,
  jobId: string,
  now: number,
): Promise<boolean> {
  if (!machineTransition(SIMULATION_JOB_MACHINE, "queued", "start").allowed)
    return false;
  const result = await scope.database
    .prepare(
      `UPDATE kitchen_simulation_job
          SET state = 'running', started_at = ?, lease_expires_at = ?
        WHERE organisation_id = ? AND job_id = ? AND state = 'queued'`,
    )
    .bind(now, now + SIMULATION_JOB_LEASE.leaseMs, scope.organisationId, jobId)
    .run();
  return changed(result);
}

type ChunkProgress = Readonly<{
  progressSteps: number;
  usedWallSeconds: number;
  snapshotId: string;
  runStatus: string;
}>;

/**
 * One stored chunk: the progress, the seconds and a new lease. False when
 * the job does not run any more (cancelled or expired): the Actor stops.
 */
export async function recordSimulationChunk(
  scope: OrganisationExecutionScope,
  jobId: string,
  chunk: ChunkProgress,
  now: number,
): Promise<boolean> {
  const result = await scope.database
    .prepare(
      `UPDATE kitchen_simulation_job
          SET progress_steps = MAX(progress_steps, ?),
              used_wall_seconds = MIN(?, reserved_wall_seconds),
              chunks = chunks + 1, snapshot_id = ?, run_status = ?,
              lease_expires_at = ?
        WHERE organisation_id = ? AND job_id = ? AND state = 'running'`,
    )
    .bind(
      chunk.progressSteps,
      chunk.usedWallSeconds,
      chunk.snapshotId,
      chunk.runStatus,
      now + SIMULATION_JOB_LEASE.leaseMs,
      scope.organisationId,
      jobId,
    )
    .run();
  return changed(result);
}

type JobEnd = Readonly<
  | {
      event: "complete";
      storedSummaries: number;
      /** The first task of the run that failed; null when none did. */
      failedTask: string | null;
    }
  | {
      event: "fail";
      errorCode: string;
      /** The words of the refusal, when the fault has some. */
      errorDetail: string | null;
      storedSummaries: number;
    }
  | { event: "cancel" }
> &
  Readonly<{ usedWallSeconds: number }>;

/** A text of the job row within the length that its column takes. */
function clip(text: string | null, length: number): string | null {
  return text === null || text.length === 0 ? null : text.slice(0, length);
}

const END_STATE = {
  complete: "completed",
  fail: "failed",
  cancel: "cancelled",
} as const;

/**
 * Ends a job that waits or runs and settles its seconds: the reservation
 * leaves the meter and the used seconds enter it. False when the job already
 * ended: nothing changes, and the meter keeps one settlement for each job.
 */
export async function endSimulationJob(
  scope: OrganisationExecutionScope,
  jobId: string,
  end: JobEnd,
  now: number,
): Promise<boolean> {
  const db = scope.database;
  const organisationId = scope.organisationId;
  const job = await readSimulationJob(db, organisationId, jobId);
  if (job === null) return false;
  if (job.state !== "queued" && job.state !== "running") return false;
  const move =
    end.event === "cancel"
      ? machineTransition(SIMULATION_JOB_MACHINE, job.state, "cancel", {
          actor_may_operate: () => true,
        })
      : end.event === "fail"
        ? machineTransition(SIMULATION_JOB_MACHINE, job.state, "fail")
        : job.state === "running"
          ? machineTransition(SIMULATION_JOB_MACHINE, job.state, "complete")
          : null;
  if (move === null || !move.allowed) return false;
  const active = `j.organisation_id = ?1 AND j.job_id = ?2 AND j.state = ?3`;
  const results = await db.batch([
    db
      .prepare(
        `UPDATE kitchen_simulation_quota_usage
            SET reserved_wall_seconds = MAX(0, reserved_wall_seconds - (
                  SELECT j.reserved_wall_seconds FROM kitchen_simulation_job j
                   WHERE ${active})),
                used_wall_seconds = used_wall_seconds + MIN(?4, (
                  SELECT j.reserved_wall_seconds FROM kitchen_simulation_job j
                   WHERE ${active})),
                updated_at = ?5
          WHERE organisation_id = ?1
            AND period_key = (SELECT j.period_key FROM kitchen_simulation_job j
                               WHERE ${active})`,
      )
      .bind(organisationId, jobId, job.state, end.usedWallSeconds, now),
    db
      .prepare(
        `UPDATE kitchen_simulation_job
            SET state = ?4, ended_at = ?5, error_code = ?6,
                used_wall_seconds = MIN(?7, reserved_wall_seconds),
                stored_summaries = ?8, error_detail = ?9, failed_task = ?10
          WHERE organisation_id = ?1 AND job_id = ?2 AND state = ?3`,
      )
      .bind(
        organisationId,
        jobId,
        job.state,
        END_STATE[end.event],
        now,
        end.event === "fail" ? end.errorCode : null,
        end.usedWallSeconds,
        end.event === "cancel" ? job.stored_summaries : end.storedSummaries,
        end.event === "fail" ? clip(end.errorDetail, 240) : null,
        end.event === "complete" ? clip(end.failedTask, 200) : null,
      ),
    scope.prepareMutationFence(),
  ]);
  return changed(results[1]);
}
