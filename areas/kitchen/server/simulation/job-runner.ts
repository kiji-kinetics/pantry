import type { Variant } from "@kiji-kinetics/type-utils";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { PRODUCTION_EXECUTION_MANIFEST } from "@kiji-kinetics/production-simulation/execution-manifest";
import { MAX_ENCODED_ARTIFACT_BYTES } from "@kiji-kinetics/production-simulation/runs/run-artifact-file";
import { MAX_REFERENCED_BYTES } from "@kiji-kinetics/production-simulation";
import {
  SIMULATION_JOB_PROTOCOL_VERSION,
  parseSimulationChunkLine,
  type ReceivedSimulationChunkLine,
  type SimulationChunkRequest,
} from "@kiji-kinetics/production-simulation/simulation-job";
import { isRecord, sha256Hex } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { storePhysicsSummaries } from "../bakery/physics-summaries";
import {
  simulationContainer,
  type BakerySimulationEnv,
  type SimulationContainer,
} from "./container";
import {
  endSimulationJob,
  expireLostSimulationJobs,
  readSimulationJob,
  recordSimulationChunk,
  simulationJobPrefix,
  startSimulationJob,
} from "./jobs";

/**
 * The step of a server MuJoCo job (Plan 107, Phase 4). The job's Actor runs
 * one step at each alarm: one chunk in the container, then the save of the
 * chunk to R2, then the progress and a new lease to D1. A step that fails
 * writes no state: the Actor tries again, and the lease ends a job that
 * makes no progress (D13).
 */

/** The wall time that one chunk drives the run, in milliseconds. */
const DEFAULT_CHUNK_MS = 20_000;
/** The start of a container and the save of a chunk, beside its budget. */
const CHUNK_ALLOWANCE_MS = 90_000;
/** The wait before the next try of a chunk that failed. */
const RETRY_MS = 5_000;
/** The physics step of the run time: 2 ms. */
const STEP_MICROSECONDS = 2_000;
const MAX_SUMMARIES_PER_WRITE = 64;
const MAX_REPLY_LINE_CHARACTERS = MAX_ENCODED_ARTIFACT_BYTES;
const MAX_REPLY_BYTES = MAX_REFERENCED_BYTES;

export type SimulationJobEnv = Pick<Env, "ARCHIVE"> &
  BakerySimulationEnv &
  Readonly<{
    /** The wall time of one chunk in milliseconds, for a test run. */
    KITCHEN_SIMULATION_CHUNK_MS?: string;
  }>;

/** What the Actor of a job keeps between two steps. */
export type SimulationJobMemory = Readonly<{
  organisationId: string;
  jobId: string;
  /** The snapshot id of the last stored save. */
  snapshot: string | null;
  /** The wall time of every container call of the job, in milliseconds. */
  usedWallMs: number;
  /** Physics summaries that the job stored. */
  storedSummaries: number;
}>;

/**
 * The input of a job, stored at its submit under the job's prefix: the
 * start of its first chunk, and the run time at which the job ends.
 */
export type SimulationJobInput = Readonly<{
  start: Variant<SimulationChunkRequest["start"], "scenario" | "workcell">;
  untilMicroseconds: number;
}>;

type JobContext = Readonly<{
  env: SimulationJobEnv;
  scope: OrganisationExecutionScope;
  memory: SimulationJobMemory;
  /** Stores the memory before the step writes the progress to D1. */
  remember(memory: SimulationJobMemory): Promise<void>;
}>;

export type SimulationJobStep =
  Readonly<{ kind: "again"; at: number }> | Readonly<{ kind: "done" }>;

const DONE: SimulationJobStep = { kind: "done" };

function chunkMs(env: SimulationJobEnv): number {
  const given = Number(env.KITCHEN_SIMULATION_CHUNK_MS);
  return Number.isInteger(given) && given >= 100 && given <= DEFAULT_CHUNK_MS
    ? given
    : DEFAULT_CHUNK_MS;
}

function usedSeconds(memory: SimulationJobMemory): number {
  return Math.ceil(memory.usedWallMs / 1_000);
}

async function destroy(container: SimulationContainer | null): Promise<void> {
  try {
    await container?.destroy();
  } catch {
    // The container is gone already, or it ends by itself after 60 s.
  }
}

function inputKey(scope: OrganisationExecutionScope, jobId: string): string {
  return `${simulationJobPrefix(scope.organisationId, jobId)}input.json`;
}
/** The key of the last save of a job: its run document. */
export function simulationRunKey(
  scope: OrganisationExecutionScope,
  jobId: string,
): string {
  return `${simulationJobPrefix(scope.organisationId, jobId)}run.json`;
}
/** The key of the static scenes of a job's robot cells. */
export function simulationScenesKey(
  scope: OrganisationExecutionScope,
  jobId: string,
): string {
  return `${simulationJobPrefix(scope.organisationId, jobId)}scenes.json`;
}
export function simulationArtifactKey(
  scope: OrganisationExecutionScope,
  jobId: string,
  digest: string,
): string {
  return `${simulationJobPrefix(scope.organisationId, jobId)}artifacts/${digest}`;
}

export async function storeSimulationJobInput(
  env: Pick<Env, "ARCHIVE">,
  scope: OrganisationExecutionScope,
  jobId: string,
  input: SimulationJobInput,
): Promise<void> {
  await env.ARCHIVE.put(inputKey(scope, jobId), JSON.stringify(input), {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
  });
}

async function readJson(
  env: Pick<Env, "ARCHIVE">,
  key: string,
): Promise<Record<string, unknown> | null> {
  const object = await env.ARCHIVE.get(key);
  if (object === null) return null;
  const raw: unknown = JSON.parse(await object.text());
  return isRecord(raw) ? raw : null;
}

/** The start of the next chunk: the run that the container holds, or a new run. */
async function chunkStart(
  context: JobContext,
): Promise<SimulationChunkRequest["start"] | null> {
  const { env, scope, memory } = context;
  if (memory.snapshot !== null)
    return { kind: "continue", snapshot: memory.snapshot };
  const input = await readJson(env, inputKey(scope, memory.jobId));
  const start = input?.start;
  if (!isRecord(start)) return null;
  if (start.kind === "workcell")
    return { kind: "workcell", layout: start.layout };
  if (start.kind !== "scenario" || !Array.isArray(start.cells)) return null;
  return {
    kind: "scenario",
    scenario: start.scenario,
    cells: start.cells as Record<string, unknown>[],
  };
}

/** The words of a refusal of the job server, when it gives some. */
function refusalWords(detail: unknown): string | null {
  if (typeof detail === "string") return detail;
  return isRecord(detail) && typeof detail.message === "string"
    ? detail.message
    : null;
}

/** The first task of a saved run that failed; null when none did. */
function firstFailedTask(document: unknown): string | null {
  const events =
    isRecord(document) && isRecord(document.state)
      ? document.state.events
      : null;
  if (!Array.isArray(events)) return null;
  for (const event of events as unknown[])
    if (
      isRecord(event) &&
      event.kind === "task-failed" &&
      typeof event.task === "string"
    )
      return event.task;
  return null;
}

/** The last save of the job, for a container that does not hold the run. */
async function snapshotStart(
  context: JobContext,
): Promise<SimulationChunkRequest["start"] | null> {
  const { env, scope, memory } = context;
  const document = await readJson(env, simulationRunKey(scope, memory.jobId));
  if (document === null || !Array.isArray(document.artifacts)) return null;
  const checkpoints = [];
  for (const entry of document.artifacts as unknown[]) {
    if (!isRecord(entry) || entry.role !== "cell-checkpoint") continue;
    if (typeof entry.digest !== "string") return null;
    const object = await env.ARCHIVE.get(
      simulationArtifactKey(scope, memory.jobId, entry.digest),
    );
    if (object === null) return null;
    checkpoints.push({ digest: entry.digest, content: await object.text() });
  }
  return { kind: "snapshot", document, checkpoints };
}

type ChunkOutcome =
  | Readonly<{ kind: "unreachable" }>
  | Readonly<{ kind: "line"; line: ReceivedSimulationChunkLine }>;

const REPLY_TOO_LARGE: ChunkOutcome = {
  kind: "line",
  line: {
    kind: "refused",
    refusal: {
      reason: "reply_too_large",
      detail: "The reply of the job server is too large.",
    },
  },
};

/**
 * One chunk request. It stores each artifact as its line arrives, and it
 * gives the last line. A reply that ends with no result is `unreachable`. A
 * reply over a size limit is a refusal that ends the job.
 */
async function requestChunk(
  context: JobContext,
  container: SimulationContainer,
  request: SimulationChunkRequest,
): Promise<ChunkOutcome> {
  const { env, scope, memory } = context;
  let response: Response;
  try {
    response = await container.chunk(
      JSON.stringify(request),
      AbortSignal.timeout(request.budgetMs + CHUNK_ALLOWANCE_MS),
    );
  } catch {
    return { kind: "unreachable" };
  }
  const reader = response.body?.getReader();
  if (reader === undefined) return { kind: "unreachable" };
  const decoder = new TextDecoder();
  let received = 0;
  let pending = "";
  let last: ReceivedSimulationChunkLine | null = null;
  try {
    for (;;) {
      const part = await reader.read();
      received += part.value?.byteLength ?? 0;
      if (received > MAX_REPLY_BYTES) return REPLY_TOO_LARGE;
      pending += part.done
        ? decoder.decode()
        : decoder.decode(part.value, { stream: true });
      for (;;) {
        const end = pending.indexOf("\n");
        if (end === -1) break;
        const text = pending.slice(0, end);
        pending = pending.slice(end + 1);
        if (text.length === 0) continue;
        const line = parseSimulationChunkLine(JSON.parse(text));
        if (line === null) return { kind: "unreachable" };
        if (line.kind !== "artifact") {
          last = line;
          continue;
        }
        const { digest, content } = line.artifact;
        // The digest is the name of the object: a changed artifact is refused.
        if ((await sha256Hex(content)) !== digest)
          return { kind: "unreachable" };
        await env.ARCHIVE.put(
          simulationArtifactKey(scope, memory.jobId, digest),
          content,
          { customMetadata: { role: line.artifact.role } },
        );
      }
      if (part.done) break;
      if (pending.length > MAX_REPLY_LINE_CHARACTERS) return REPLY_TOO_LARGE;
    }
  } catch {
    return { kind: "unreachable" };
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return last === null ? { kind: "unreachable" } : { kind: "line", line: last };
}

async function storeSummaries(
  context: JobContext,
  summaries: readonly unknown[],
): Promise<number> {
  let stored = 0;
  for (let from = 0; from < summaries.length; from += MAX_SUMMARIES_PER_WRITE) {
    const result = await storePhysicsSummaries(
      context.env,
      context.scope.organisationId,
      summaries.slice(from, from + MAX_SUMMARIES_PER_WRITE),
      "container_verified",
    );
    if (!result.ok) throw new Error(result.message);
    stored += result.stored + result.upgraded + result.existing;
  }
  return stored;
}

/** The refusals of a job server that a new try cannot change. */
const FINAL_REFUSALS = new Set([
  "cell_refused",
  "save_refused",
  "checkpoint_missing",
  "checkpoint_invalid",
  "invalid_request",
  "invalid_origin",
  "invalid_cells",
  "invalid_bundle",
  "reply_too_large",
]);

/**
 * One step of the job. It never throws for a fault of the container: the
 * caller arms the alarm again from the answer.
 */
export async function runSimulationJobStep(
  context: JobContext,
  now: () => number,
): Promise<SimulationJobStep> {
  const { env, scope } = context;
  let memory = context.memory;
  const jobId = memory.jobId;
  const container = simulationContainer(env, scope, jobId);
  const job = await readSimulationJob(
    scope.database,
    scope.organisationId,
    jobId,
  );
  if (job === null || (job.state !== "queued" && job.state !== "running")) {
    await destroy(container);
    return DONE;
  }
  if (job.lease_expires_at < now()) {
    await expireLostSimulationJobs(scope, now());
    await destroy(container);
    return DONE;
  }
  /** Ends the job: with a fault and its words, or with its saved run. */
  const end = async (
    errorCode: string | null,
    detail: Readonly<{ words?: string | null; document?: unknown }> = {},
  ): Promise<SimulationJobStep> => {
    await endSimulationJob(
      scope,
      jobId,
      errorCode === null
        ? {
            event: "complete",
            storedSummaries: memory.storedSummaries,
            failedTask: firstFailedTask(detail.document),
            usedWallSeconds: usedSeconds(memory),
          }
        : {
            event: "fail",
            errorCode,
            errorDetail: detail.words ?? null,
            storedSummaries: memory.storedSummaries,
            usedWallSeconds: usedSeconds(memory),
          },
      now(),
    );
    await destroy(container);
    return DONE;
  };
  if (container === null) return end("container_unbound");
  if (
    job.state === "queued" &&
    !(await startSimulationJob(scope, jobId, now()))
  )
    return { kind: "again", at: now() };

  const remainingMs = job.reserved_wall_seconds * 1_000 - memory.usedWallMs;
  if (remainingMs <= 0) return end("wall_limit");
  const input = await readJson(env, inputKey(scope, jobId));
  const until = input?.untilMicroseconds;
  let start = await chunkStart(context);
  if (start === null || typeof until !== "number") return end("input_missing");

  const called = now();
  let outcome: ChunkOutcome = { kind: "unreachable" };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    outcome = await requestChunk(context, container, {
      protocolVersion: SIMULATION_JOB_PROTOCOL_VERSION,
      jobId,
      budgetMs: Math.max(100, Math.min(chunkMs(env), remainingMs)),
      untilMicroseconds: until,
      start,
    });
    // A new container does not hold the run: it continues from the last save.
    if (
      outcome.kind !== "line" ||
      outcome.line.kind !== "refused" ||
      outcome.line.refusal.reason !== "session_lost"
    )
      break;
    start = await snapshotStart(context);
    if (start === null) break;
  }
  memory = { ...memory, usedWallMs: memory.usedWallMs + (now() - called) };

  if (outcome.kind === "unreachable" || outcome.line.kind !== "chunk") {
    await context.remember(memory);
    const reason =
      outcome.kind === "line" && outcome.line.kind === "refused"
        ? outcome.line.refusal.reason
        : "unreachable";
    traceWarn("kitchen.simulation_job_chunk_failed", {
      requestId: newRequestId(),
      organisationId: scope.organisationId,
      jobId,
      reason,
    });
    if (FINAL_REFUSALS.has(reason))
      return end("container_refused", {
        words:
          outcome.kind === "line" && outcome.line.kind === "refused"
            ? (refusalWords(outcome.line.refusal.detail) ?? reason)
            : reason,
      });
    // No stored chunk, so no new lease: the lease ends a job that stays here.
    return { kind: "again", at: now() + RETRY_MS };
  }

  const { result, bundle, scenes } = outcome.line;
  // A summary of another controller source has a key that no schedule reads.
  if (
    bundle.controllerSourceHash !==
    PRODUCTION_EXECUTION_MANIFEST.bundle.controllerSourceHash
  )
    return end("engine_build_differs");
  const json = { contentType: "application/json; charset=utf-8" };
  // The scenes do not change during a job: the first stored chunk has them.
  if (memory.snapshot === null)
    await env.ARCHIVE.put(
      simulationScenesKey(scope, jobId),
      JSON.stringify(scenes),
      { httpMetadata: json },
    );
  await env.ARCHIVE.put(
    simulationRunKey(scope, jobId),
    JSON.stringify(result.document),
    { httpMetadata: json },
  );
  const storedSummaries =
    result.summaries.length === 0
      ? memory.storedSummaries
      : await storeSummaries(context, result.summaries);
  memory = { ...memory, snapshot: result.snapshot, storedSummaries };
  await context.remember(memory);
  const recorded = await recordSimulationChunk(
    scope,
    jobId,
    {
      progressSteps: Math.floor(result.timeMicroseconds / STEP_MICROSECONDS),
      usedWallSeconds: usedSeconds(memory),
      snapshotId: result.snapshot,
      runStatus: result.status,
    },
    now(),
  );
  if (!recorded) {
    // A person cancelled the job, or its lease ended, during the chunk.
    await destroy(container);
    return DONE;
  }
  if (result.finished) return end(null, { document: result.document });
  if (memory.usedWallMs >= job.reserved_wall_seconds * 1_000)
    return end("wall_limit");
  return { kind: "again", at: now() };
}

/**
 * Cancels a job that waits or runs, with the seconds that its Actor
 * counted, and destroys its container. False when the job already ended.
 */
export async function cancelSimulationJob(
  context: Pick<JobContext, "env" | "scope" | "memory">,
  now: number,
): Promise<boolean> {
  const { env, scope, memory } = context;
  const cancelled = await endSimulationJob(
    scope,
    memory.jobId,
    { event: "cancel", usedWallSeconds: usedSeconds(memory) },
    now,
  );
  await destroy(simulationContainer(env, scope, memory.jobId));
  return cancelled;
}
