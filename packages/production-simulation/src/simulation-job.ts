import { isRecord } from "@kiji-kinetics/std";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { parseExecutionBundle } from "./execution-bundle.ts";
import type { HostView } from "./execution-view.ts";
import type { ExecutionBundle } from "./physics.ts";
import type {
  ExecutionHost,
  HostArtifact,
  HostReply,
} from "./host-protocol.ts";
import { isHostView } from "./host-protocol.ts";
import {
  extractNativeOperationSummaries,
  type NativeOperationSummary,
} from "./recorded-execution.ts";
import { err, ok, type Result } from "./result.ts";
import type { RunState } from "./state.ts";

/**
 * A simulation job (Plan 107, Phase 4): one run of the production engine with
 * real MuJoCo cells and no person at a page. A job runs in chunks. One chunk
 * drives the run for a bounded wall time, then takes a save. The caller stores
 * the save and its artifacts, so that a new process continues the job from
 * them. This module is the same on each controller transport.
 */

export const SIMULATION_JOB_PROTOCOL_VERSION = 1;

/** The longest simulated time of one job: 12 hours. */
export const MAX_SIMULATION_JOB_MICROSECONDS = 12 * 3_600 * 1_000_000;

const Text = Type.String({ minLength: 1 });

const ChunkStartSchema = Type.Union([
  /** A new run. Each cell is a cell configuration for the `define` command. */
  Type.Object(
    {
      kind: Type.Literal("scenario"),
      scenario: Type.Unknown(),
      cells: Type.Array(Type.Record(Type.String(), Type.Unknown()), {
        maxItems: 16,
      }),
    },
    { additionalProperties: false },
  ),
  /**
   * A new run of the reach check of a workcell layout (Plan 107, Phase 5):
   * the controller composes the cell, and the run is the check's schedule
   * (recipes/workcell-reach-check.ts).
   */
  Type.Object(
    { kind: Type.Literal("workcell"), layout: Type.Unknown() },
    { additionalProperties: false },
  ),
  /** The last save of this job, for a process that does not hold the run. */
  Type.Object(
    {
      kind: Type.Literal("snapshot"),
      document: Type.Unknown(),
      checkpoints: Type.Array(
        Type.Object(
          { digest: Text, content: Type.String() },
          { additionalProperties: false },
        ),
        { maxItems: 16 },
      ),
    },
    { additionalProperties: false },
  ),
  /** The process holds the run of the save with this snapshot id. */
  Type.Object(
    { kind: Type.Literal("continue"), snapshot: Text },
    { additionalProperties: false },
  ),
]);

const SimulationChunkRequestSchema = Type.Object(
  {
    protocolVersion: Type.Literal(SIMULATION_JOB_PROTOCOL_VERSION),
    jobId: Text,
    /** The wall time that the chunk may drive, before its save. */
    budgetMs: Type.Integer({ minimum: 100, maximum: 60_000 }),
    /** The run time at which the job ends, on the 2 ms grid. */
    untilMicroseconds: Type.Integer({
      minimum: 0,
      maximum: MAX_SIMULATION_JOB_MICROSECONDS,
    }),
    start: ChunkStartSchema,
  },
  { additionalProperties: false },
);
export type SimulationChunkRequest = Static<
  typeof SimulationChunkRequestSchema
>;

export function parseSimulationChunkRequest(
  raw: unknown,
): SimulationChunkRequest | null {
  return Value.Check(SimulationChunkRequestSchema, raw) ? raw : null;
}

/** What one chunk reports after its save. */
type SimulationChunkResult = Readonly<{
  /** The run reached its end, a block, its limit or the job's end time. */
  finished: boolean;
  /** The status of the run at the save. */
  status: HostView["status"]["kind"];
  timeMicroseconds: number;
  /** The snapshot id of the save: the next chunk continues from it. */
  snapshot: string;
  /** The saved run document (`kind: "resumable"`). */
  document: unknown;
  /** The summary of each finished native operation of the run so far. */
  summaries: readonly NativeOperationSummary[];
  /** The reviews that this chunk accepted for the person. */
  acceptedInspections: number;
  driveCalls: number;
  wallMs: number;
}>;

type SimulationChunkRefusal = Readonly<{
  reason: string;
  detail: unknown;
}>;

const ArtifactLineSchema = Type.Object({
  kind: Type.Literal("artifact"),
  artifact: Type.Object({
    role: Type.Union([
      Type.Literal("recording-segment"),
      Type.Literal("cell-checkpoint"),
      Type.Literal("native-request"),
    ]),
    digest: Type.String({ pattern: "^[0-9a-f]{64}$" }),
    byteLength: Type.Integer({ minimum: 0 }),
    content: Type.String(),
  }),
});
const ChunkLineSchema = Type.Object({
  kind: Type.Literal("chunk"),
  result: Type.Object({
    finished: Type.Boolean(),
    status: Text,
    timeMicroseconds: Type.Integer({ minimum: 0 }),
    snapshot: Text,
    document: Type.Record(Type.String(), Type.Unknown()),
    summaries: Type.Array(Type.Unknown(), { maxItems: 4096 }),
    acceptedInspections: Type.Integer({ minimum: 0 }),
    driveCalls: Type.Integer({ minimum: 0 }),
    wallMs: Type.Integer({ minimum: 0 }),
  }),
  bundle: Type.Unknown(),
  scenes: Type.Array(
    Type.Object({
      cell: Type.Record(Type.String(), Type.Unknown()),
      setup: Type.Unknown(),
      robotGlbSha256: Type.Unknown(),
    }),
    { maxItems: 16 },
  ),
});
const RefusedLineSchema = Type.Object({
  kind: Type.Literal("refused"),
  refusal: Type.Object({ reason: Text, detail: Type.Unknown() }),
});

/**
 * One line of the reply to a chunk request, as the caller of a job server
 * reads it: each artifact of the save, then the result of the chunk with the
 * identity of the build and the static scene of each robot cell
 * (`{ cell, setup, robotGlbSha256 }`, for `parsePersistentPhysicsScene` of
 * bakery-model), or a refusal.
 */
export type ReceivedSimulationChunkLine =
  | Static<typeof ArtifactLineSchema>
  | (Omit<Static<typeof ChunkLineSchema>, "bundle"> &
      Readonly<{ bundle: ExecutionBundle }>)
  | Static<typeof RefusedLineSchema>;

/** A reply line of a job server, or null for a line of another shape. */
export function parseSimulationChunkLine(
  raw: unknown,
): ReceivedSimulationChunkLine | null {
  if (Value.Check(ArtifactLineSchema, raw)) return raw;
  if (Value.Check(RefusedLineSchema, raw)) return raw;
  if (!Value.Check(ChunkLineSchema, raw)) return null;
  const bundle = parseExecutionBundle(raw.bundle);
  return bundle === null ? null : { ...raw, bundle };
}

type ChunkInput = Readonly<{
  host: ExecutionHost;
  /** The `begin` request of a new or restored run; null continues the run. */
  begin: unknown;
  untilMicroseconds: number;
  budgetMs: number;
  /** Wall time in milliseconds. */
  now: () => number;
  /** Stores one artifact. The host hears of it only after this resolves. */
  store: (artifact: HostArtifact) => Promise<void>;
  recordedAt: number;
}>;

/** The needs of physics in one `drive` call: the clock is read between. */
const DRIVE_TURNS = 32;
/** A pause waits for a boundary where each cell is settled. */
const PAUSE_ATTEMPTS = 64;

function refusal(reply: HostReply): SimulationChunkRefusal {
  return reply.kind === "refused"
    ? { reason: reply.reason, detail: reply.detail }
    : { reason: "unexpected_reply", detail: reply.kind };
}

function canAdvance(view: HostView): boolean {
  const kind = view.status.kind;
  return (
    kind === "ready" || kind === "awaiting-execution" || kind === "advancing"
  );
}

/** A save is taken only in these states (`host-session.ts`). */
function canSave(view: HostView): boolean {
  const kind = view.status.kind;
  return (
    kind === "paused" ||
    kind === "completed" ||
    kind === "blocked" ||
    kind === "awaiting-inspection" ||
    kind === "stopped-at-limit"
  );
}

function snapshotOf(document: unknown): string | null {
  return isRecord(document) && typeof document.snapshot === "string"
    ? document.snapshot
    : null;
}

/**
 * Drives the run of `host` for one chunk and takes a save. The chunk accepts
 * each review that the run waits for: a job has no person, and the recorded
 * schedule assumes the same answer. A refusal leaves the run to the caller,
 * who disposes the host.
 */
export async function runSimulationChunk(
  input: ChunkInput,
): Promise<Result<SimulationChunkResult, SimulationChunkRefusal>> {
  const { host, untilMicroseconds, store } = input;
  const started = input.now();
  let commands = 0;

  /** One request, then each artifact that the host offers. */
  async function request(body: unknown): Promise<HostReply> {
    const reply = await host.handle(body);
    if (reply.kind === "refused" || reply.kind === "disposed") return reply;
    let acknowledged: string | null = null;
    for (;;) {
      const next = await host.handle({ kind: "artifact", acknowledged });
      if (next.kind !== "artifact") return next;
      if (next.artifact === null) return reply;
      await store(next.artifact);
      acknowledged = next.artifact.digest;
    }
  }
  function viewOf(reply: HostReply): HostView | null {
    return (reply.kind === "began" ||
      reply.kind === "drove" ||
      reply.kind === "commanded" ||
      reply.kind === "state") &&
      isHostView(reply.view)
      ? reply.view
      : null;
  }
  function commandId(kind: string): string {
    commands += 1;
    return `job-${kind}-${String(started)}-${String(commands)}`;
  }

  const opened = await request(input.begin ?? { kind: "state" });
  let view = viewOf(opened);
  if (view === null) return err(refusal(opened));
  if (view.status.kind === "paused") {
    const resumed = await request({
      kind: "resume",
      commandId: commandId("resume"),
    });
    view = viewOf(resumed);
    if (view === null) return err(refusal(resumed));
  }

  let driveCalls = 0;
  let acceptedInspections = 0;
  let finished = false;
  for (;;) {
    if (view.status.kind === "awaiting-inspection") {
      const pending = view.inspections.find((item) => item.kind === "pending");
      if (pending === undefined) {
        finished = true;
        break;
      }
      const reviewed = await request({
        kind: "inspect",
        commandId: commandId("inspect"),
        expectedControlRevision: view.controlRevision,
        task: pending.task,
        definition: pending.definition,
        lots: pending.lots,
        outcome: "accept",
        note: "Accepted by the server job",
      });
      view = viewOf(reviewed);
      if (view === null) return err(refusal(reviewed));
      acceptedInspections += 1;
      continue;
    }
    if (!canAdvance(view) || view.time >= untilMicroseconds) {
      finished = true;
      break;
    }
    if (input.now() - started >= input.budgetMs) break;
    const drove = await request({
      kind: "drive",
      turns: DRIVE_TURNS,
      until: untilMicroseconds,
    });
    view = viewOf(drove);
    if (view === null) return err(refusal(drove));
    driveCalls += 1;
  }

  // A run that still moves pauses where each cell is settled.
  for (let attempt = 0; !canSave(view); attempt += 1) {
    if (attempt === PAUSE_ATTEMPTS)
      return err({ reason: "boundary_unsettled", detail: view.status.kind });
    const paused = await request({
      kind: "pause",
      commandId: commandId("pause"),
    });
    view = viewOf(paused);
    if (view === null) return err(refusal(paused));
    if (canSave(view)) break;
    const stepped = await request({
      kind: "drive",
      turns: 1,
      until: view.time + 2_000,
    });
    view = viewOf(stepped);
    if (view === null) return err(refusal(stepped));
  }

  const saved = await request({ kind: "save" });
  if (saved.kind !== "saved") return err(refusal(saved));
  const snapshot = snapshotOf(saved.document);
  if (snapshot === null)
    return err({ reason: "invalid_save", detail: "snapshot" });
  const state = await request({ kind: "state" });
  if (state.kind !== "state" || !isRecord(state.run))
    return err(refusal(state));
  // The stored run has the fields of the run that the reader names.
  const summaries = await extractNativeOperationSummaries(
    state.run as unknown as RunState,
    input.recordedAt,
  );
  return ok({
    finished,
    status: view.status.kind,
    timeMicroseconds: view.time,
    snapshot,
    document: saved.document,
    summaries,
    acceptedInspections,
    driveCalls,
    wallMs: Math.max(0, Math.round(input.now() - started)),
  });
}
