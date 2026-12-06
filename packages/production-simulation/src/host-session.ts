import { assertNever, isRecord } from "@kiji-kinetics/std";
import type { StrictUnion } from "@kiji-kinetics/type-utils";
import type { ExecutionAdapter, ExecutionFailure } from "./adapters.ts";
import { cellAttempt, loadedCell, storedRun } from "./cell-phase.ts";
import { unsettledCell } from "./cell-settled.ts";
import type { ControlCommand } from "./commands.ts";
import { InvalidDocument } from "./document-values.ts";
import { submitCommand } from "./engine-commands.ts";
import { executionView } from "./execution-view.ts";
import { openRun, prepareBegin } from "./host-begin.ts";
import {
  checkHostRequest,
  refused,
  type HostArtifact,
  type HostReply,
  type HostRequest,
} from "./host-protocol.ts";
import {
  closePack,
  offerArtifact,
  packDue,
  retainRecording,
  type Recordings,
} from "./host-recordings.ts";
import {
  driveReplay,
  replayProgress,
  type Replay,
  type Turned,
} from "./host-replay.ts";
import { driveRun } from "./host.ts";
import type { CellId } from "./identity.ts";
import type { CellTransport } from "./native/cell-adapter.ts";
import { observationView } from "./observation-view.ts";
import type { ExecutionBundle } from "./physics.ts";
import { cellPhysicsViews, type AcceptedRecording } from "./physics-view.ts";
import { err, ok, type Result } from "./result.ts";
import { resumableDocument, type ArtifactEntry } from "./saved-run.ts";
import { readControlCommand } from "./state-document.ts";
import type { CellState, RunState } from "./state.ts";
import { logicalTime, type LogicalTime } from "./time.ts";

/**
 * The session of one execution host (Refactor 18, step 3). A host holds one
 * session, and `sessionStep` is the one function that takes a session and a
 * request. The host calls it for one request at a time.
 *
 * - `empty`: no run, and no cell is open.
 * - `live`: one run. Its cells are open in the adapter.
 * - `faulted`: the run is lost. Its cells can still be open, so the session
 *   keeps the adapter, and `dispose` closes them.
 *
 * `dispose` is valid in each state, and so is `artifact`. A refusal changes
 * nothing, with one exception: a fault ends the run.
 */

/** The run of a live session. `sessionStep` is the only writer. */
export type Live = {
  readonly bundle: ExecutionBundle;
  readonly adapter: ExecutionAdapter;
  /** Each cell that the adapter can hold open. */
  readonly cells: readonly CellId[];
  run: RunState;
  /** Events already handed to the caller. */
  reported: number;
  readonly recordings: Recordings;
  /** One latest observation per cell, independent of durable recording retention. */
  readonly physics: Map<string, AcceptedRecording>;
  /** The inputs of a save of another build, while and after they run again. */
  readonly replay: Replay | null;
};

/** Why a session lost its run. */
export type Fault = Readonly<{
  /**
   * `physics_fault`: the controller failed, or the engine rejected its
   * evidence. `host_fault`: host code threw. `cells_not_closed`: a `dispose`
   * could not close a cell.
   */
  reason: "physics_fault" | "host_fault" | "cells_not_closed";
  detail: unknown;
}>;

export type Session = StrictUnion<
  | Readonly<{ kind: "empty" }>
  | Readonly<{ kind: "live"; live: Live }>
  | Readonly<{
      kind: "faulted";
      fault: Fault;
      adapter: ExecutionAdapter;
      cells: readonly CellId[];
    }>
>;

export type SessionStep = Readonly<{ session: Session; reply: HostReply }>;

export const EMPTY_SESSION: Session = { kind: "empty" };

/** A request before its schema checks it: the session reads its kind. */
type RawRequest = Readonly<Record<string, unknown>> &
  Readonly<{ kind: string }>;
function isRawRequest(value: unknown): value is RawRequest {
  return isRecord(value) && typeof value.kind === "string";
}
type CommandRequest = Exclude<
  HostRequest,
  Readonly<{
    kind:
      "begin" | "dispose" | "drive" | "save" | "artifact" | "observe" | "state";
  }>
>;

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The session after `request`, and the reply to it. It does not throw. */
export async function sessionStep(
  transport: CellTransport,
  session: Session,
  request: unknown,
): Promise<SessionStep> {
  try {
    return await step(transport, session, request);
  } catch (error) {
    // Code throws only for a programmer error. A live run can be half
    // changed, so the session does not use it again.
    const fault: Fault = { reason: "host_fault", detail: message(error) };
    return {
      session:
        session.kind === "live"
          ? {
              kind: "faulted",
              fault,
              adapter: session.live.adapter,
              cells: session.live.cells,
            }
          : session,
      reply: refused(fault.reason, fault.detail),
    };
  }
}

async function step(
  transport: CellTransport,
  session: Session,
  raw: unknown,
): Promise<SessionStep> {
  // The state of the session answers first. The schema of its kind checks a
  // request before the session acts on it.
  if (!isRawRequest(raw))
    return { session, reply: refused("invalid_request", null) };
  switch (session.kind) {
    case "empty":
      switch (raw.kind) {
        case "begin":
          return begin(transport, raw);
        case "dispose":
          return { session, reply: { kind: "disposed" } };
        case "artifact":
          return { session, reply: { kind: "artifact", artifact: null } };
        default:
          return { session, reply: refused("not_begun", null) };
      }
    case "live": {
      const live = session.live;
      if (raw.kind === "begin")
        return { session, reply: refused("already_begun", null) };
      if (raw.kind === "dispose")
        return closeCells(live.adapter, live.cells, null);
      const answered = await answer(live, raw);
      if (answered.ok) return { session, reply: answered.value };
      return {
        session: {
          kind: "faulted",
          fault: answered.error,
          adapter: live.adapter,
          cells: live.cells,
        },
        reply: refused(answered.error.reason, answered.error.detail),
      };
    }
    case "faulted":
      switch (raw.kind) {
        case "dispose":
          return closeCells(session.adapter, session.cells, session.fault);
        // The recordings of a lost run are in no save.
        case "artifact":
          return { session, reply: { kind: "artifact", artifact: null } };
        default:
          return { session, reply: refused("host_faulted", session.fault) };
      }
    default:
      return assertNever(session);
  }
}

type OpenCell = Readonly<{ cell: CellId; failure: ExecutionFailure }>;

/** Closes each cell that the adapter holds; names each one that stays open. */
async function closeAll(
  adapter: ExecutionAdapter,
  cells: readonly CellId[],
): Promise<readonly OpenCell[]> {
  const open: OpenCell[] = [];
  for (const cell of cells) {
    const closed = await adapter.dispose(cell);
    if (!closed.ok) open.push({ cell, failure: closed.error });
  }
  return open;
}

/** `dispose`: an empty session, or a faulted one that keeps the open cells. */
async function closeCells(
  adapter: ExecutionAdapter,
  cells: readonly CellId[],
  fault: Fault | null,
): Promise<SessionStep> {
  const open = await closeAll(adapter, cells);
  if (open.length === 0)
    return { session: EMPTY_SESSION, reply: { kind: "disposed" } };
  const unclosed: Fault = { reason: "cells_not_closed", detail: open };
  return {
    session: { kind: "faulted", fault: fault ?? unclosed, adapter, cells },
    reply: refused(unclosed.reason, unclosed.detail),
  };
}

/** `begin` from an empty session. A refused `begin` leaves no cell open. */
async function begin(
  transport: CellTransport,
  raw: RawRequest,
): Promise<SessionStep> {
  const checked = checkHostRequest(raw);
  if (!checked.ok) return { session: EMPTY_SESSION, reply: checked.error };
  const request = checked.value;
  if (request.kind !== "begin")
    throw new Error(`begin received a ${request.kind} request`);
  const prepared = await prepareBegin(transport, request);
  if (!prepared.ok) return { session: EMPTY_SESSION, reply: prepared.error };
  const { adapter, cellIds } = prepared.value;
  let reply: HostReply;
  try {
    const begun = await openRun(prepared.value);
    if (begun.ok)
      return {
        session: { kind: "live", live: begun.value.live },
        reply: begun.value.reply,
      };
    reply = begun.error;
  } catch (error) {
    reply = refused("host_fault", message(error));
  }
  // The refused run is gone. Only a cell that does not close keeps a session.
  const open = await closeAll(adapter, cellIds);
  if (open.length === 0) return { session: EMPTY_SESSION, reply };
  return {
    session: {
      kind: "faulted",
      fault: { reason: "cells_not_closed", detail: open },
      adapter,
      cells: cellIds,
    },
    reply,
  };
}

/** One request to a live session. An error is a fault: it ends the run. */
async function answer(
  live: Live,
  raw: RawRequest,
): Promise<Result<HostReply, Fault>> {
  // The inputs of the save run first. A command of the caller would
  // change them, and a save would hold a part of them.
  if (
    live.replay !== null &&
    live.replay.report === null &&
    raw.kind !== "artifact" &&
    raw.kind !== "drive" &&
    raw.kind !== "observe" &&
    raw.kind !== "state"
  )
    return ok(refused("replaying", null));
  const checked = checkHostRequest(raw);
  if (!checked.ok) return ok(checked.error);
  const request = checked.value;
  switch (request.kind) {
    case "artifact":
      return ok(offerArtifact(live.recordings, request.acknowledged));
    case "drive":
      return drive(live, request);
    case "inspect":
    case "close-arrivals":
    case "extend-horizon":
    case "withhold-resource":
    case "update-worker-travel":
    case "pause":
    case "resume":
    case "recover":
    case "recover-with-worker":
      return ok(command(live, request));
    case "save":
      return ok(await save(live));
    case "observe": {
      const at = logicalTime(request.at);
      if (!at.ok || at.value > live.run.position.time)
        return ok(refused("invalid_observation_time", null));
      return ok({
        kind: "observed",
        observation: observationView(live.run, at.value),
      });
    }
    case "state":
      return ok({
        kind: "state",
        view: executionView(live.run),
        run: storedRun(live.run),
      });
    // The session answers these before it asks the run.
    case "begin":
    case "dispose":
      throw new Error(`answer received a ${request.kind} request`);
    default:
      return assertNever(request);
  }
}

// Every accepted event reaches the caller once, in order.
function unreported(state: Live): RunState["events"] {
  const events = state.run.events.slice(state.reported);
  state.reported = state.run.events.length;
  return events;
}

async function drive(
  state: Live,
  request: Readonly<{ turns: number; until: number }>,
): Promise<Result<HostReply, Fault>> {
  const recordings = state.recordings;
  if (recordings.pending.length > 0)
    return ok(refused("artifact_pending", null));
  const until = logicalTime(request.until);
  if (!until.ok) return ok(refused("invalid_drive", null));
  // A pack that the queue did not take goes first. Its refusal leaves the
  // run where it is.
  if (packDue(recordings)) {
    const problem = await closePack(recordings);
    if (problem !== null) return ok(problem);
  }
  // The inputs of the save go first. The caller's time applies after them.
  let remaining = request.turns;
  const replay = state.replay;
  const replaying = replay !== null && replay.report === null;
  if (replay !== null) {
    const replayed = await driveReplay(
      state,
      replay,
      remaining,
      artifactsWait.bind(null, recordings),
      turn.bind(null, state),
    );
    if (!replayed.ok) return replayed;
    remaining = replayed.value;
  }
  // The reply that ends a replay shows the run where the save stopped.
  if (!replaying) {
    const turned = await turn(state, until.value, remaining);
    if (!turned.ok) return turned;
  }
  return ok({
    kind: "drove",
    view: executionView(state.run),
    events: unreported(state),
    physics: cellPhysicsViews(state.run, state.physics),
    ...(replay === null ? {} : { replay: replayProgress(replay, state.run) }),
  });
}

function artifactsWait(recordings: Recordings): boolean {
  return recordings.pending.length > 0;
}

/** Drives the run to `until`, for at most `turns` needs of physics. */
async function turn(
  state: Live,
  until: LogicalTime,
  turns: number,
): Promise<Result<Turned, Fault>> {
  const recordings = state.recordings;
  let offered = 0;
  let stopped;
  try {
    stopped = await driveRun(state.run, state.adapter, until, {
      async segment(segment, recording) {
        state.physics.set(segment.cellId, {
          kind: "operation",
          segment,
          content: recording,
        });
        await retainRecording(recordings, {
          digest: segment.recording.digest,
          content: recording,
        });
      },
      async cellRecording(recording) {
        await retainRecording(recordings, recording);
        state.physics.set(recording.document.cellId, {
          kind: "cell",
          recording,
        });
      },
      // The caller stores what waits before the run makes more of it.
      yield() {
        offered += 1;
        return (
          recordings.pending.length > 0 ||
          packDue(recordings) ||
          offered > turns
        );
      },
    });
  } catch (error) {
    return err({ reason: "physics_fault", detail: message(error) });
  }
  if (!stopped.ok)
    return err({ reason: "physics_fault", detail: stopped.error });
  state.run = stopped.value.run;
  // The need at which the host took the run back was not performed.
  return ok({
    yielded: stopped.value.yielded,
    performed: stopped.value.yielded ? offered - 1 : offered,
  });
}

// A save is taken where every cell has real state at the run's time.
async function save(state: Live): Promise<HostReply> {
  const recordings = state.recordings;
  if (recordings.pending.length > 0) return refused("artifact_pending", null);
  const status = state.run.status.kind;
  if (
    status !== "paused" &&
    status !== "completed" &&
    status !== "blocked" &&
    status !== "awaiting-inspection" &&
    status !== "stopped-at-limit"
  )
    return refused("not_settled", status);
  const unsettled = unsettledCell(state.run);
  if (unsettled !== null) return refused("boundary_unsettled", unsettled);
  const cells: CellState[] = [];
  // A refused save queues nothing: the checkpoints wait here until each
  // cell has one.
  const checkpoints: HostArtifact[] = [];
  for (const cell of state.run.cells) {
    const exported = await state.adapter.exportCheckpoint(cell.id);
    if (!exported.ok) return refused("checkpoint_not_exported", exported.error);
    let saved = cell;
    if (exported.value.checkpoint.digest !== cell.committed.checkpoint.digest) {
      // A started cell differs only by the operation it loaded at start.
      const loaded = loadedCell(cell, exported.value.checkpoint);
      if (!loaded.ok) return refused("checkpoint_differs", cell.id);
      saved = loaded.value;
    }
    cells.push(saved);
    checkpoints.push({
      role: "cell-checkpoint",
      digest: exported.value.checkpoint.digest,
      byteLength: exported.value.checkpoint.byteLength,
      schemaVersion: state.bundle.checkpointSchemaVersion,
      binding: { cell: cell.id, attempt: cellAttempt(saved)?.id ?? null },
      content: exported.value.content,
    });
  }
  const closed = await closePack(recordings);
  if (closed !== null) return closed;
  const index: ArtifactEntry[] = [...recordings.index];
  for (const { content: _content, ...entry } of checkpoints) index.push(entry);
  recordings.pending.push(...checkpoints);
  // The live run keeps its cells: the first segment of a started
  // operation still names the state before the start.
  const document = await resumableDocument(
    { ...state.run, cells },
    state.bundle,
    index,
  );
  return { kind: "saved", document, artifacts: [] };
}

function command(state: Live, raw: CommandRequest): HostReply {
  let expectedControlRevision =
    raw.expectedControlRevision !== undefined
      ? raw.expectedControlRevision
      : state.run.position.controlRevision;
  for (const entry of state.run.commands)
    if (
      raw.expectedControlRevision === undefined &&
      entry.command.commandId === raw.commandId
    )
      expectedControlRevision = entry.command.expectedControlRevision;
  let control: ControlCommand;
  try {
    control = readControlCommand({
      ...recoveryHostCommand(raw),
      runId: state.run.identity.runId,
      executionId: state.run.identity.executionId,
      hostSession: state.run.identity.hostSession,
      expectedControlRevision,
    });
  } catch (error) {
    if (error instanceof InvalidDocument)
      return refused("invalid_command", null);
    throw error;
  }
  const result = submitCommand(state.run, control);
  state.run = result.run;
  return {
    kind: "commanded",
    view: executionView(state.run),
    receipt: result.receipt,
    events: unreported(state),
    physics: cellPhysicsViews(state.run, state.physics),
  };
}

/** Protocol 1 keeps its stationary command and adds a worker recovery command. */
function recoveryHostCommand(raw: CommandRequest) {
  if (raw.kind === "recover")
    return { ...raw, attendance: { kind: "in-place" } };
  if (raw.kind === "recover-with-worker") {
    const { location, ...fields } = raw;
    return {
      ...fields,
      kind: "recover",
      attendance: { kind: "worker", location },
    };
  }
  return raw;
}
