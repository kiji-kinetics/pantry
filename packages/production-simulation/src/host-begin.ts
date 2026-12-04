import { isRecord } from "@kiji-kinetics/std";
import type { ExecutionAdapter } from "./adapters.ts";
import { admitScenario } from "./admission.ts";
import { runFromStored } from "./cell-phase.ts";
import { InvalidDocument } from "./document-values.ts";
import { continueRun } from "./engine-physics.ts";
import { startRun, type OpenedCell } from "./engine.ts";
import { parseExecutionBundle } from "./execution-bundle.ts";
import { executionView } from "./execution-view.ts";
import { refused, type HostReply } from "./host-protocol.ts";
import { newRecordings } from "./host-recordings.ts";
import type { Live } from "./host-session.ts";
import { parseId, type CellId, type Sha256Hex } from "./identity.ts";
import {
  cellAdapter,
  parseNativeCell,
  type CellTransport,
  type NativeCell,
} from "./native/cell-adapter.ts";
import type { ExecutionBundle } from "./physics.ts";
import {
  REPLAY_START,
  cellConfiguration,
  reboundDefinition,
  rebindScenario,
  replayPlan,
  replayReport,
  sameCell,
  type CellBinding,
} from "./replay.ts";
import { err, ok, type Result } from "./result.ts";
import { openResumable, openSaved, type ArtifactEntry } from "./saved-run.ts";
import { readScenario } from "./scenario-document.ts";
import type { CompiledScenario } from "./scenario.ts";
import type { ExecutionIdentity, RunState } from "./state.ts";

/**
 * The `begin` request of the host protocol, in two parts. `prepareBegin`
 * reads the request and opens no cell. `openRun` opens the cells and starts,
 * continues or replays the run. If `openRun` refuses, the session closes each
 * cell that it opened.
 */

function parseIdentity(
  raw: unknown,
  bundle: Sha256Hex,
): ExecutionIdentity | null {
  if (!isRecord(raw)) return null;
  const runId = parseId("run", raw.runId);
  const executionId = parseId("execution", raw.executionId);
  const hostSession = parseId("host-session", raw.hostSession);
  if (!runId.ok || !executionId.ok || !hostSession.ok) return null;
  const head = {
    runId: runId.value,
    executionId: executionId.value,
    hostSession: hostSession.value,
    bundle,
  };
  if (raw.parent === null) return { ...head, parent: null };
  if (!isRecord(raw.parent)) return null;
  const snapshot = parseId("snapshot", raw.parent.snapshot);
  const execution = parseId("execution", raw.parent.execution);
  return snapshot.ok && execution.ok
    ? {
        ...head,
        parent: { snapshot: snapshot.value, execution: execution.value },
      }
    : null;
}

function sameBuild(cell: NativeCell, bundle: ExecutionBundle): boolean {
  return (
    cell.controllerSourceHash === bundle.controllerSourceHash &&
    cell.controllerHash === bundle.controllerHash &&
    cell.runtimeHash === bundle.runtimeHash
  );
}

/**
 * The cells as this build defines them. A definition names the build and the
 * model of the controller that made it. For a definition of another build,
 * this controller defines the same cell again from its configuration, and
 * the binding gives the scenario the model of the new definition.
 */
async function presentCells(
  transport: CellTransport,
  bundle: ExecutionBundle,
  cells: readonly NativeCell[],
): Promise<
  Result<
    Readonly<{ cells: NativeCell[]; bindings: Map<CellId, CellBinding> }>,
    HostReply
  >
> {
  const present: NativeCell[] = [];
  const bindings = new Map<CellId, CellBinding>();
  for (const cell of cells) {
    if (sameBuild(cell, bundle)) {
      present.push(cell);
      continue;
    }
    const configuration = cellConfiguration(cell.definition);
    if (!configuration.ok)
      return err(refused("cell_not_defined", configuration.error));
    let reply: unknown;
    try {
      reply = await transport.send({
        op: "define",
        definition: configuration.value,
      });
    } catch (error) {
      return err(
        refused(
          "cell_not_defined",
          error instanceof Error ? error.message : String(error),
        ),
      );
    }
    const defined =
      isRecord(reply) && reply.kind === "defined"
        ? parseNativeCell(reboundDefinition(cell.definition, reply.definition))
        : null;
    if (
      defined === null ||
      !defined.ok ||
      !sameBuild(defined.value, bundle) ||
      !sameCell(cell.definition, defined.value.definition)
    )
      return err(refused("cell_not_defined", cell.cellId));
    present.push(defined.value);
    bindings.set(cell.cellId, {
      modelHash: defined.value.modelHash,
      controllerSourceHash: defined.value.controllerSourceHash,
    });
  }
  return ok({ cells: present, bindings });
}

/** The definitions for the caller, when this build defined a cell again. */
function presentDefinitions(
  cells: readonly NativeCell[],
  bindings: ReadonlyMap<CellId, CellBinding>,
): Readonly<{ cells?: readonly unknown[] }> {
  if (bindings.size === 0) return {};
  const definitions = [];
  for (const cell of cells) definitions.push(cell.definition);
  return { cells: definitions };
}

/** Admits a scenario, creates the world of each cell and starts the run. */
async function start(
  adapter: ExecutionAdapter,
  scenario: CompiledScenario,
  identity: ExecutionIdentity,
): Promise<Result<RunState, HostReply>> {
  const admitted = await admitScenario(scenario);
  if (!admitted.ok)
    return err(refused("scenario_not_admitted", admitted.error));
  const opened: OpenedCell[] = [];
  for (const cell of admitted.value.scenario.cells) {
    const checkpoint = await adapter.open(cell.id, {
      kind: "create",
      modelHash: cell.modelHash,
    });
    if (!checkpoint.ok)
      return err(refused("cell_not_opened", checkpoint.error));
    opened.push({ cell: cell.id, checkpoint: checkpoint.value });
  }
  const started = startRun(admitted.value, identity, opened);
  return started.ok ? started : err(refused("run_not_started", started.error));
}

/** A `begin` request that was read. No cell is open yet. */
export type PreparedBegin = Readonly<{
  bundle: ExecutionBundle;
  identity: ExecutionIdentity;
  /** The cells as this build defines them, in the order of the request. */
  cells: readonly NativeCell[];
  bindings: ReadonlyMap<CellId, CellBinding>;
  origin: Readonly<Record<string, unknown>>;
  adapter: ExecutionAdapter;
  /** Each cell that the adapter can open. */
  cellIds: readonly CellId[];
}>;

export type Begun = Readonly<{ live: Live; reply: HostReply }>;

/** Reads a `begin` request and builds the adapter. It opens no cell. */
export async function prepareBegin(
  transport: CellTransport,
  request: Readonly<Record<string, unknown>>,
): Promise<Result<PreparedBegin, HostReply>> {
  const bundle = parseExecutionBundle(request.bundle);
  if (bundle === null) return err(refused("invalid_bundle", null));
  const identity = parseIdentity(request.identity, bundle.id);
  if (identity === null) return err(refused("invalid_identity", null));
  let cells: NativeCell[] = [];
  if (!Array.isArray(request.cells)) return err(refused("invalid_cells", null));
  for (const raw of request.cells) {
    const cell = parseNativeCell(raw);
    if (!cell.ok) return err(refused("invalid_cells", cell.error));
    cells.push(cell.value);
  }
  const origin = request.origin;
  if (!isRecord(origin)) return err(refused("invalid_origin", null));
  // A new run takes the cells of any build: this controller defines them
  // again. A snapshot restores checkpoints, which only their build reads.
  let bindings: ReadonlyMap<CellId, CellBinding> = new Map();
  if (origin.kind === "scenario" || origin.kind === "replay") {
    const present = await presentCells(transport, bundle, cells);
    if (!present.ok) return present;
    cells = present.value.cells;
    bindings = present.value.bindings;
  }
  const cellIds: CellId[] = [];
  for (const cell of cells) cellIds.push(cell.cellId);
  return ok({
    bundle,
    identity,
    cells,
    bindings,
    origin,
    adapter: cellAdapter(transport, bundle, cells),
    cellIds,
  });
}

function liveSession(
  prepared: PreparedBegin,
  run: RunState,
  fields: Partial<Pick<Live, "reported" | "replay">> &
    Readonly<{ index?: readonly ArtifactEntry[] }>,
): Live {
  return {
    bundle: prepared.bundle,
    adapter: prepared.adapter,
    cells: prepared.cellIds,
    run,
    reported: fields.reported ?? 0,
    recordings: newRecordings(fields.index ?? []),
    physics: new Map(),
    replay: fields.replay ?? null,
  };
}

/**
 * Opens the cells of a prepared `begin` and makes the run. A refusal can
 * leave cells open in the adapter: the caller closes them.
 */
export async function openRun(
  prepared: PreparedBegin,
): Promise<Result<Begun, HostReply>> {
  const { bundle, identity, cells, bindings, origin, adapter } = prepared;

  if (origin.kind === "scenario") {
    // The scenario is admitted here, by the engine that will run it.
    let scenario;
    try {
      scenario = readScenario(origin.scenario);
    } catch (error) {
      if (error instanceof InvalidDocument)
        return err(refused("invalid_scenario", null));
      throw error;
    }
    const started = await start(
      adapter,
      rebindScenario(scenario, bindings),
      identity,
    );
    if (!started.ok) return started;
    return ok({
      live: liveSession(prepared, started.value, {}),
      reply: {
        kind: "began",
        view: executionView(started.value),
        ...presentDefinitions(cells, bindings),
      },
    });
  }

  if (origin.kind === "replay") {
    const saved = await openSaved(origin.document);
    if (!saved.ok) return err(refused("save_not_opened", saved.error));
    const read = runFromStored(saved.value.state);
    if (!read.ok) return err(refused("save_not_opened", read.error));
    const inputs = read.value;
    if (identity.runId !== inputs.identity.runId)
      return err(refused("run_not_continued", "run_differs"));
    if (
      identity.parent === null ||
      identity.parent.snapshot !== saved.value.snapshot ||
      identity.parent.execution !== inputs.identity.executionId
    )
      return err(refused("run_not_continued", "parent_differs"));
    const started = await start(
      adapter,
      rebindScenario(inputs.definition.scenario, bindings),
      identity,
    );
    if (!started.ok) return started;
    const plan = replayPlan(inputs, saved.value.snapshot);
    return ok({
      live: liveSession(prepared, started.value, {
        replay: { plan, cursor: REPLAY_START, report: null },
      }),
      reply: {
        kind: "began",
        view: executionView(started.value),
        replay: replayReport(plan, REPLAY_START, started.value, false),
        ...presentDefinitions(cells, bindings),
      },
    });
  }

  if (origin.kind !== "snapshot" || !Array.isArray(origin.checkpoints))
    return err(refused("invalid_origin", null));
  const document = await openResumable(origin.document, bundle.backend, [
    bundle,
  ]);
  if (!document.ok) return err(refused("save_not_opened", document.error));
  const contents = new Map<string, string>();
  for (const checkpoint of origin.checkpoints)
    if (
      isRecord(checkpoint) &&
      typeof checkpoint.digest === "string" &&
      typeof checkpoint.content === "string"
    )
      contents.set(checkpoint.digest, checkpoint.content);
  const read = runFromStored(document.value.state);
  if (!read.ok) return err(refused("save_not_opened", read.error));
  const saved = read.value;
  for (const cell of saved.cells) {
    const content = contents.get(cell.committed.checkpoint.digest);
    if (content === undefined)
      return err(
        refused("checkpoint_missing", cell.committed.checkpoint.digest),
      );
    const restored = await adapter.open(cell.id, {
      kind: "restore",
      checkpoint: cell.committed.checkpoint,
      content,
      operation:
        cell.phase.kind !== "running"
          ? null
          : {
              attempt: cell.phase.attempt.id,
              sequence: cell.phase.attempt.segments.length,
            },
    });
    if (!restored.ok) return err(refused("cell_not_restored", restored.error));
  }
  const continued = continueRun(saved, identity);
  if (!continued.ok) return err(refused("run_not_continued", continued.error));
  const index: ArtifactEntry[] = [];
  // Earlier recordings stay indexed; this host holds none of their bytes.
  for (const entry of document.value.artifacts)
    if (entry.role === "recording-segment") index.push(entry);
  return ok({
    live: liveSession(prepared, continued.value, {
      index,
      reported: continued.value.events.length,
    }),
    reply: { kind: "began", view: executionView(continued.value) },
  });
}
