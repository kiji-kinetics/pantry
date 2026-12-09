import { lowerWorkflowDocument } from "@kiji-kinetics/bakery-workflow";
import { KITCHEN_SCENARIO_TEXTS } from "@kiji-kinetics/control-api/texts/kitchen-scenarios";
import type {
  KitchenSimulationJob,
  KitchenSimulationJobTarget,
  KitchenSimulationQuota,
} from "@kiji-kinetics/kitchen-control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { CompiledScenario } from "@kiji-kinetics/production-simulation";
import { runRecordedSchedule } from "@kiji-kinetics/production-simulation/recorded-execution";
import {
  REACH_CHECK_HORIZON_MICROSECONDS,
  reachCheckLayout,
} from "@kiji-kinetics/production-simulation/recipes/workcell-reach-check";
import { MAX_SIMULATION_JOB_MICROSECONDS } from "@kiji-kinetics/production-simulation/simulation-job";
import { parseRunSnapshot } from "@kiji-kinetics/bakery-model/bakery-run-snapshot";
import type { RunSnapshotSummary } from "@kiji-kinetics/kitchen-control-api/saved-runs";
import { canonicalJson, isRecord, sha256Hex } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { r2PhysicsSummaryStore } from "../bakery/physics-summaries";
import {
  prepareSavedRun,
  saveRun,
  stageRunArtifact,
} from "../bakery/saved-run";
import {
  compileSchedulePreset,
  curatedCellConfigurations,
} from "../bakery/schedule-target";
import { readCurrentWorkflow } from "../bakery/workflow-revisions";
import { readFloorLayout } from "../scenarios/floor-layouts";
import {
  simulationArtifactKey,
  simulationRunKey,
  simulationScenesKey,
  storeSimulationJobInput,
  type SimulationJobEnv,
  type SimulationJobInput,
} from "./job-runner";
import {
  endSimulationJob,
  expireLostSimulationJobs,
  listSimulationJobs,
  readSimulationJob,
  readSimulationQuota,
  simulationJobView,
  submitSimulationJob,
} from "./jobs";

/**
 * The commands of the server MuJoCo jobs (Plan 107, Phase 4): what the
 * control routes and the agent tool call. A job takes the target of
 * `kitchen_schedule_run`, so its summaries have the keys that a schedule
 * run reads.
 */

/**
 * The RPC methods of the class SimulationJobActor (the Worker) that Kitchen
 * calls through the stub. The class gives the comment of each method.
 */
export interface SimulationJobRpc extends Rpc.DurableObjectBranded {
  start(
    input: Readonly<{ organisationId: string; jobId: string }>,
  ): Promise<void>;
  cancel(): Promise<boolean>;
}

type SimulationJobActorEnv = Readonly<{
  SIMULATION_JOB?: DurableObjectNamespace<SimulationJobRpc>;
}>;

type SimulationJobCommandEnv = SimulationJobEnv & SimulationJobActorEnv;

function simulationJobStub(
  env: SimulationJobActorEnv,
  scope: OrganisationExecutionScope,
  jobId: string,
): DurableObjectStub<SimulationJobRpc> | null {
  const namespace = env.SIMULATION_JOB;
  if (namespace === undefined) return null;
  const { placement } = scope;
  const placed =
    placement.kind === "residency"
      ? namespace.jurisdiction(placement.residencyJurisdiction)
      : namespace;
  return placed.get(
    placed.idFromName(`simulation_job:${scope.organisationId}:${jobId}`),
    { locationHint: placement.locationHint },
  );
}

type SimulationJobErrorCode =
  | "simulation_target_invalid"
  | "simulation_target_not_found"
  | "physics_no_native_cell"
  | "physics_cell_unknown"
  | "simulation_job_running"
  | "simulation_quota_exhausted"
  | "simulation_unavailable"
  | "simulation_job_not_found"
  | "simulation_job_ended"
  | "simulation_recording_missing";

export type SimulationJobError = Readonly<{
  code: SimulationJobErrorCode;
  message: string;
}>;

// Each refusal has its Japanese in `KITCHEN_SCENARIO_TEXTS` (Plan 101): the
// Simulator shows why a job did not start. The mark changes no text.
const kitchenScenarioText = KITCHEN_SCENARIO_TEXTS.text;

function refused<T>(
  code: SimulationJobErrorCode,
  message: string,
): Result<T, SimulationJobError> {
  return { ok: false, error: { code, message } };
}

export type SimulationJobAnswer = Readonly<{
  job: KitchenSimulationJob;
  quota: KitchenSimulationQuota;
}>;

type CommandInput = Readonly<{
  env: SimulationJobCommandEnv;
  scope: OrganisationExecutionScope;
  now: number;
}>;

type CompiledTarget = Readonly<{
  id: string;
  title: string;
  /** What the first chunk of the job starts. */
  start: SimulationJobInput["start"];
  /** The digest of the job's input. */
  digest: string;
  /** The run time at which the job ends, and its expected end. */
  untilMicroseconds: number;
  expectedMicroseconds: number;
}>;

/** A schedule as the input of a job, with the cells that the server knows. */
async function scheduleTarget(
  env: Pick<Env, "ARCHIVE">,
  scope: OrganisationExecutionScope,
  scenario: CompiledScenario,
  name: Pick<CompiledTarget, "id" | "title">,
): Promise<Result<CompiledTarget, SimulationJobError>> {
  if (scenario.cells.length === 0)
    return refused(
      "physics_no_native_cell",
      kitchenScenarioText(
        "This schedule has no robot cell, so it has no physics to verify.",
      ),
    );
  const cells = await curatedCellConfigurations(scenario);
  if (!cells.ok)
    return refused(
      "physics_cell_unknown",
      kitchenScenarioText(
        "The server does not know the model of cell {cell}. Verify this schedule in the browser.",
        { cell: cells.error },
      ),
    );
  // The recorded run gives the expected end of the job for its progress.
  const recorded = await runRecordedSchedule(scenario, {
    summaryStore: r2PhysicsSummaryStore(env, scope.organisationId),
  });
  if (!recorded.ok)
    return refused(
      "simulation_target_invalid",
      kitchenScenarioText("The schedule could not run ({kind}).", {
        kind: recorded.error.kind,
      }),
    );
  const untilMicroseconds = Math.min(
    scenario.limits.horizon,
    MAX_SIMULATION_JOB_MICROSECONDS,
  );
  return {
    ok: true,
    value: {
      ...name,
      start: {
        kind: "scenario",
        scenario,
        cells: cells.value.map((cell) => ({ ...cell })),
      },
      digest: await sha256Hex(canonicalJson(scenario)),
      untilMicroseconds,
      expectedMicroseconds: Math.min(
        recorded.value.completedAtSeconds * 1_000_000,
        untilMicroseconds,
      ),
    },
  };
}

/** The run time that one carry of a reach check takes, about. */
const REACH_CARRY_MICROSECONDS = 50_000_000;

async function compileTarget(
  env: Pick<Env, "ARCHIVE">,
  scope: OrganisationExecutionScope,
  target: KitchenSimulationJobTarget,
): Promise<Result<CompiledTarget, SimulationJobError>> {
  if (target.kind === "preset") {
    const compiled = await compileSchedulePreset(target.preset, {
      pieces: target.pieces,
      includeNativeCell: true,
    });
    if (!compiled.ok)
      return refused("simulation_target_invalid", compiled.error);
    return scheduleTarget(env, scope, compiled.value.scenario, {
      id: target.preset,
      title:
        target.pieces === null
          ? `Preset ${target.preset}`
          : `Preset ${target.preset}, ${String(target.pieces)} pieces`,
    });
  }
  if (target.kind === "layout") {
    // The reach check of a saved floor layout (Plan 107, Phase 5, D22).
    const stored = await readFloorLayout(
      env,
      scope.database,
      scope.organisationId,
      target.layoutId,
    );
    if (stored === null)
      return refused(
        "simulation_target_not_found",
        kitchenScenarioText("No saved floor layout has that id."),
      );
    const layout = reachCheckLayout(stored.document);
    if (!layout.ok)
      return refused(
        "simulation_target_invalid",
        kitchenScenarioText(
          "This floor layout gives no workcell for a reach check: {reason}",
          { reason: layout.error },
        ),
      );
    return {
      ok: true,
      value: {
        id: target.layoutId,
        title: `Reach check: ${stored.document.title}`.slice(0, 120),
        start: { kind: "workcell", layout: layout.value },
        digest: await sha256Hex(canonicalJson(layout.value)),
        untilMicroseconds: REACH_CHECK_HORIZON_MICROSECONDS,
        expectedMicroseconds:
          REACH_CARRY_MICROSECONDS *
          Object.keys(layout.value.skills ?? {}).length,
      },
    };
  }
  const current = await readCurrentWorkflow(
    env,
    scope.database,
    scope.organisationId,
    target.workflowId,
  );
  if (current === null)
    return refused(
      "simulation_target_not_found",
      kitchenScenarioText("That recipe has no applied workflow."),
    );
  return scheduleTarget(env, scope, lowerWorkflowDocument(current.document), {
    id: target.workflowId,
    title: current.document.title.slice(0, 120) || target.workflowId,
  });
}

/**
 * Starts a server job for a schedule target. It reserves the wall seconds,
 * stores the input of the job and starts the job's Actor.
 */
export async function submitKitchenSimulationJob(
  input: CommandInput &
    Readonly<{ actor: string; target: KitchenSimulationJobTarget }>,
): Promise<Result<SimulationJobAnswer, SimulationJobError>> {
  const { env, scope, now } = input;
  const stub = (jobId: string) => simulationJobStub(env, scope, jobId);
  if (env.SIMULATION_JOB === undefined || env.BAKERY_SIMULATION === undefined)
    return refused(
      "simulation_unavailable",
      kitchenScenarioText(
        "Server physics is not available in this environment.",
      ),
    );
  const target = await compileTarget(env, scope, input.target);
  if (!target.ok) return target;
  const jobId = `job-${crypto.randomUUID()}`;
  const submitted = await submitSimulationJob(
    scope,
    {
      jobId,
      target: {
        kind: input.target.kind,
        id: target.value.id,
        title: target.value.title,
      },
      scenarioDigest: target.value.digest,
      expectedSteps: Math.max(
        1,
        Math.ceil(target.value.expectedMicroseconds / 2_000),
      ),
      requestedBy: input.actor,
    },
    now,
  );
  if (!submitted.ok)
    return refused(
      submitted.error,
      submitted.error === "simulation_job_running"
        ? kitchenScenarioText(
            "Another server physics job of this workspace waits or runs.",
          )
        : kitchenScenarioText(
            "The server physics seconds of this month are used.",
          ),
    );
  try {
    await storeSimulationJobInput(env, scope, jobId, {
      start: target.value.start,
      untilMicroseconds: target.value.untilMicroseconds,
    });
    await stub(jobId)?.start({ organisationId: scope.organisationId, jobId });
  } catch {
    await endSimulationJob(
      scope,
      jobId,
      {
        event: "fail",
        errorCode: "start_failed",
        errorDetail: null,
        storedSummaries: 0,
        usedWallSeconds: 0,
      },
      now,
    );
    return refused(
      "simulation_unavailable",
      kitchenScenarioText("The server physics job could not start."),
    );
  }
  return {
    ok: true,
    value: {
      job: simulationJobView(submitted.value),
      quota: await readSimulationQuota(
        scope.database,
        scope.organisationId,
        now,
      ),
    },
  };
}

/**
 * One job with the meter of the month. A read expires the job when its lease
 * ended, so a lost job shows its end and frees its place.
 */
export async function readKitchenSimulationJob(
  input: Pick<CommandInput, "scope" | "now"> & Readonly<{ jobId: string }>,
): Promise<Result<SimulationJobAnswer, SimulationJobError>> {
  const { scope, now, jobId } = input;
  let job = await readSimulationJob(
    scope.database,
    scope.organisationId,
    jobId,
  );
  if (job === null)
    return refused(
      "simulation_job_not_found",
      kitchenScenarioText("No such server physics job."),
    );
  if (
    (job.state === "queued" || job.state === "running") &&
    job.lease_expires_at < now &&
    (await expireLostSimulationJobs(scope, now)) > 0
  )
    job =
      (await readSimulationJob(scope.database, scope.organisationId, jobId)) ??
      job;
  return {
    ok: true,
    value: {
      job: simulationJobView(job),
      quota: await readSimulationQuota(
        scope.database,
        scope.organisationId,
        now,
      ),
    },
  };
}

export async function listKitchenSimulationJobs(
  input: Pick<CommandInput, "scope" | "now">,
): Promise<
  Readonly<{
    jobs: readonly KitchenSimulationJob[];
    quota: KitchenSimulationQuota;
  }>
> {
  const { scope, now } = input;
  await expireLostSimulationJobs(scope, now);
  const rows = await listSimulationJobs(scope.database, scope.organisationId);
  return {
    jobs: rows.map(simulationJobView),
    quota: await readSimulationQuota(scope.database, scope.organisationId, now),
  };
}

/** Cancels a job that waits or runs; its Actor destroys the container. */
export async function cancelKitchenSimulationJob(
  input: CommandInput & Readonly<{ jobId: string }>,
): Promise<Result<SimulationJobAnswer, SimulationJobError>> {
  const { env, scope, now, jobId } = input;
  const job = await readSimulationJob(
    scope.database,
    scope.organisationId,
    jobId,
  );
  if (job === null)
    return refused(
      "simulation_job_not_found",
      kitchenScenarioText("No such server physics job."),
    );
  const stub = simulationJobStub(env, scope, jobId);
  const cancelled =
    stub === null
      ? await endSimulationJob(
          scope,
          jobId,
          { event: "cancel", usedWallSeconds: job.used_wall_seconds },
          now,
        )
      : await stub.cancel();
  if (!cancelled)
    return refused(
      "simulation_job_ended",
      kitchenScenarioText("The server physics job already ended."),
    );
  return readKitchenSimulationJob({ scope, now, jobId });
}

type StoredRecording = Readonly<{
  document: Record<string, unknown>;
  /** The static scene of each robot cell: definition, setup, robot visual. */
  scenes: readonly unknown[];
  artifacts: readonly Readonly<{
    digest: string;
    role: "recording-segment" | "cell-checkpoint" | "native-request";
    byteLength: number;
  }>[];
}>;

function artifactRole(
  value: unknown,
): StoredRecording["artifacts"][number]["role"] | null {
  return value === "recording-segment" ||
    value === "cell-checkpoint" ||
    value === "native-request"
    ? value
    : null;
}

/** The stored run of a job: its last save and the artifacts that it names. */
export async function readKitchenSimulationRecording(
  input: Pick<CommandInput, "env" | "scope"> & Readonly<{ jobId: string }>,
): Promise<Result<StoredRecording, SimulationJobError>> {
  const { env, scope, jobId } = input;
  const job = await readSimulationJob(
    scope.database,
    scope.organisationId,
    jobId,
  );
  if (job === null)
    return refused(
      "simulation_job_not_found",
      kitchenScenarioText("No such server physics job."),
    );
  const object = await env.ARCHIVE.get(simulationRunKey(scope, jobId));
  const document: unknown =
    object === null ? null : JSON.parse(await object.text());
  if (!isRecord(document) || !Array.isArray(document.artifacts))
    return refused(
      "simulation_recording_missing",
      kitchenScenarioText("This job stored no run yet."),
    );
  const artifacts = [];
  for (const entry of document.artifacts as unknown[]) {
    const role = isRecord(entry) ? artifactRole(entry.role) : null;
    if (
      !isRecord(entry) ||
      role === null ||
      typeof entry.digest !== "string" ||
      typeof entry.byteLength !== "number"
    )
      return refused(
        "simulation_recording_missing",
        kitchenScenarioText("The stored run of this job is not readable."),
      );
    artifacts.push({
      digest: entry.digest,
      role,
      byteLength: entry.byteLength,
    });
  }
  const stored = await env.ARCHIVE.get(simulationScenesKey(scope, jobId));
  const scenes: unknown =
    stored === null ? [] : JSON.parse(await stored.text());
  return {
    ok: true,
    value: { document, scenes: Array.isArray(scenes) ? scenes : [], artifacts },
  };
}

/** One artifact of a job's stored run, or null. */
export async function readKitchenSimulationArtifact(
  input: Pick<CommandInput, "env" | "scope"> &
    Readonly<{ jobId: string; digest: string }>,
): Promise<R2ObjectBody | null> {
  const { env, scope, jobId, digest } = input;
  if (
    !/^[0-9a-f]{64}$/u.test(digest) ||
    !/^[a-z0-9][a-z0-9-]{0,63}$/u.test(jobId)
  )
    return null;
  return env.ARCHIVE.get(simulationArtifactKey(scope, jobId, digest));
}

/**
 * Saves the stored run of a finished job as a saved run of the Organisation
 * (`bakery-runs/<orgId>/`), through the publish path of the saved runs: the
 * run is prepared, each artifact is staged by its digest, and the run is
 * published. A second save of the same run and name finds the saved run.
 */
export async function saveKitchenSimulationRun(
  input: Pick<CommandInput, "env" | "scope"> &
    Readonly<{ actor: string; jobId: string; name: unknown }>,
): Promise<
  Result<
    Readonly<{ snapshot: RunSnapshotSummary; created: boolean }>,
    SimulationJobError
  >
> {
  const { env, scope, jobId } = input;
  const stored = await readKitchenSimulationRecording({ env, scope, jobId });
  if (!stored.ok) return stored;
  const document = {
    kind: "saved",
    document: stored.value.document,
    artifacts: [],
  };
  const snapshot = parseRunSnapshot({ name: input.name, document });
  if (snapshot === null)
    return refused(
      "simulation_recording_missing",
      kitchenScenarioText("The stored run or its name cannot be saved."),
    );
  const person = {
    archive: env.ARCHIVE,
    organisationId: scope.organisationId,
    userId: input.actor,
    id: await sha256Hex(snapshot.content),
    recheck: () => Promise.resolve(null),
  };
  const unavailable = refused<never>(
    "simulation_recording_missing",
    "The stored run of this job is not complete.",
  );
  const prepared = await prepareSavedRun({
    ...person,
    name: input.name,
    document,
  });
  if (!prepared.ok) return unavailable;
  for (const digest of prepared.value.missing) {
    const artifact = await env.ARCHIVE.get(
      simulationArtifactKey(scope, jobId, digest),
    );
    if (artifact === null) return unavailable;
    const staged = await stageRunArtifact({
      ...person,
      digest,
      content: await artifact.text(),
    });
    if (!staged.ok) return unavailable;
  }
  const saved = await saveRun({
    ...person,
    db: scope.database,
    expectedId: person.id,
    name: input.name,
    document,
    origin: { kind: "manual" },
  });
  return saved.ok ? { ok: true, value: saved.value } : unavailable;
}
