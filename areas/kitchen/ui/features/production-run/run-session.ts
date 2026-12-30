import { assertNever, isRecord } from "@kiji-kinetics/std";
import type { StrictUnion, Variant } from "@kiji-kinetics/type-utils";
import {
  parseHostView,
  TICK_MICROSECONDS,
  type HostView,
} from "@kiji-kinetics/production-simulation";
import {
  readOvenSave,
  type ArtifactContent,
  type OvenRunSource,
} from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import {
  ENGINE_LIMIT_MS,
  openExecutionWorker,
  type ExecutionWorker,
} from "./execution-client";
import { uploadRunPhysicsSummaries } from "./physics-summary-upload";
import type { SimulatorConnection } from "../workflow-simulator/simulator-state";

export type RunSession = StrictUnion<
  | Readonly<{ kind: "review" | "opening" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{
      kind: "running" | "commanding" | "settled" | "saving";
      worker: ExecutionWorker;
      view: HostView;
    }>
>;

export type RunNeed = "running" | "settled" | "paused";

export type RunDisplay = "live" | "history" | "replay";

export type RunEvent = StrictUnion<
  | Readonly<{ kind: "open" }>
  | Readonly<{ kind: "opened"; worker: ExecutionWorker; view: HostView }>
  | Readonly<{ kind: "drove"; worker: ExecutionWorker; view: HostView }>
  | Readonly<{
      kind: "begin";
      activity: "command" | "save";
      need: RunNeed;
      display: RunDisplay;
    }>
  | Readonly<{
      kind: "end";
      worker: ExecutionWorker;
      view: HostView;
      next: "running" | "settled";
    }>
  | Readonly<{ kind: "fail"; message: string; worker?: ExecutionWorker }>
  | Readonly<{ kind: "restart" }>
>;

export type RunRefusal =
  | "not-started"
  | "failed"
  | "running"
  | "not-running"
  | "not-paused"
  | "commanding"
  | "saving"
  | "history"
  | "replay"
  | "stale";

export type RunStep = StrictUnion<
  | Readonly<{ kind: "next"; session: RunSession }>
  | Readonly<{ kind: "refused"; refusal: RunRefusal }>
>;

export const RUN_REFUSAL_FOR_AGENT: Readonly<Record<RunRefusal, string>> = {
  "not-started": "The run has not started.",
  failed: "The run failed. Start it again.",
  running: "Pause the run before this control.",
  "not-running": "The run is not running.",
  "not-paused": "The run is not paused.",
  commanding:
    "The page is applying another change. Confirm again when it ends.",
  saving: "The page is saving the run. Confirm again when the save ends.",
  history:
    "The page shows the history of the run. Return to the live run first.",
  replay:
    "The page runs the saved inputs again. Confirm again when the replay ends.",
  stale: "The run changed. Prepare a new proposal.",
};

export function canAdvance(view: HostView): boolean {
  switch (view.status.kind) {
    case "ready":
    case "advancing":
    case "awaiting-execution":
      return true;
    case "awaiting-inspection":
    case "paused":
    case "blocked":
    case "completed":
    case "stopped-at-limit":
      return false;
    default:
      return assertNever(view.status.kind);
  }
}

function stepRunSession(session: RunSession, event: RunEvent): RunStep {
  switch (event.kind) {
    case "open":
      return session.kind === "review"
        ? next({ kind: "opening" })
        : refuse("stale");
    case "opened":
      return session.kind === "opening"
        ? next({ kind: "running", worker: event.worker, view: event.view })
        : refuse("stale");
    case "drove":
      return session.kind === "running" && session.worker === event.worker
        ? next({
            kind: canAdvance(event.view) ? "running" : "settled",
            worker: event.worker,
            view: event.view,
          })
        : refuse("stale");
    case "begin":
      return begin(session, event);
    case "end":
      return (session.kind === "commanding" || session.kind === "saving") &&
        session.worker === event.worker
        ? next({ kind: event.next, worker: event.worker, view: event.view })
        : refuse("stale");
    case "fail":
      return event.worker === undefined || session.worker === event.worker
        ? next({ kind: "failed", message: event.message })
        : refuse("stale");
    case "restart":
      return session.kind === "failed" ||
        (session.kind === "settled" && session.view.status.kind === "completed")
        ? next({ kind: "review" })
        : refuse("stale");
    default:
      return assertNever(event);
  }
}

function begin(
  session: RunSession,
  event: Variant<RunEvent, "begin">,
): RunStep {
  switch (session.kind) {
    case "review":
    case "opening":
      return refuse("not-started");
    case "failed":
      return refuse("failed");
    case "commanding":
      return refuse("commanding");
    case "saving":
      return refuse("saving");
    case "running":
    case "settled":
      break;
    default:
      return assertNever(session);
  }
  if (event.display === "replay") return refuse("replay");
  if (event.display === "history" && event.activity === "command")
    return refuse("history");
  if (event.need === "running") {
    if (session.kind !== "running") return refuse("not-running");
  } else if (session.kind === "running") return refuse("running");
  else if (event.need === "paused" && session.view.status.kind !== "paused")
    return refuse("not-paused");
  return next({
    kind: event.activity === "save" ? "saving" : "commanding",
    worker: session.worker,
    view: session.view,
  });
}

function next(session: RunSession): RunStep {
  return { kind: "next", session };
}
function refuse(refusal: RunRefusal): RunStep {
  return { kind: "refused", refusal };
}

export class SaveRefused extends Error {
  constructor(readonly reason: string) {
    super(`The execution refused the save: ${reason}.`);
  }
}

export function readView(reply: unknown, kind: string): HostView {
  if (!isRecord(reply) || reply.kind !== kind)
    throw new Error(
      isRecord(reply) && typeof reply.reason === "string"
        ? `The execution refused this action: ${reply.reason}.`
        : "The execution returned an invalid reply.",
    );
  const parsed = parseHostView(reply.view);
  if (!parsed.ok) throw new Error("The execution returned an invalid view.");
  return parsed.value;
}

export function readCommand(
  reply: unknown,
): Readonly<{ view: HostView; refusal: string | null }> {
  const view = readView(reply, "commanded");
  if (!isRecord(reply) || !isRecord(reply.receipt))
    throw new Error("The command returned no receipt.");
  return {
    view,
    refusal:
      reply.receipt.status === "accepted" ? null : String(reply.receipt.reason),
  };
}

export async function pauseExecution(
  worker: ExecutionWorker,
): Promise<unknown> {
  let last: unknown = null;
  for (let attempt = 0; attempt < 64; attempt++) {
    const reply = await worker.request({
      kind: "pause",
      commandId: crypto.randomUUID(),
    });
    const view = readView(reply, "commanded");
    if (!isRecord(reply) || !isRecord(reply.receipt))
      throw new Error("The pause returned no receipt.");
    if (
      reply.receipt.status === "accepted" ||
      reply.receipt.reason !== "boundary_unsettled"
    )
      return reply;
    let until = view.time + TICK_MICROSECONDS;
    for (const cell of view.cells)
      if (cell.boundary > until) until = cell.boundary;
    last = await worker.request({
      kind: "drive",
      turns: 1,
      until: Math.min(until, view.horizon),
    });
    const advanced = readView(last, "drove");
    if (!canAdvance(advanced)) return last;
  }
  return last;
}

export type SavedSource = Variant<OvenRunSource, "snapshot">;
type SavedBoundary = StrictUnion<
  | Readonly<{ kind: "empty" }>
  | Readonly<{ kind: "saved"; worker: ExecutionWorker; source: SavedSource }>
>;

type OpenWatch = Readonly<{
  abort: AbortController;
  timer: ReturnType<typeof setTimeout>;
}>;

export class RunSessionHost {
  private current: RunSession = { kind: "review" };
  private opening: ExecutionWorker | null = null;
  private openWatch: OpenWatch | null = null;
  private saved: SavedBoundary = { kind: "empty" };
  private readonly artifacts = new Map<string, ArtifactContent>();
  private closed = false;

  constructor(
    source: OvenRunSource,
    private readonly connection: () => SimulatorConnection,
    private readonly openExpired: () => void,
  ) {
    if (source.kind === "snapshot")
      for (const artifact of source.save.artifacts)
        this.artifacts.set(artifact.digest, artifact);
  }

  get session(): RunSession {
    return this.current;
  }

  worker(): ExecutionWorker | null {
    return this.current.worker ?? null;
  }

  send(event: RunEvent): RunStep {
    if (this.closed) return refuse("stale");
    const step = stepRunSession(this.current, event);
    if (step.kind === "refused") return step;
    const before = this.worker();
    this.current = step.session;
    this.watchOpen(step.session.kind === "opening");
    const after = this.worker();
    if (after !== null && after === this.opening) this.opening = null;
    if (after === null && this.opening !== null) {
      this.opening.terminate();
      this.opening = null;
    }
    if (before !== null && before !== after) {
      before.terminate();
      this.saved = { kind: "empty" };
    }
    const session = step.session;
    if (session.kind === "settled" && session.view.status.kind === "completed")
      void uploadRunPhysicsSummaries(session.worker, this.connection());
    return step;
  }

  private watchOpen(opening: boolean): void {
    const watch = this.openWatch;
    if (opening) {
      if (watch === null)
        this.openWatch = {
          abort: new AbortController(),
          timer: setTimeout(this.openExpired, ENGINE_LIMIT_MS),
        };
      return;
    }
    if (watch === null) return;
    clearTimeout(watch.timer);
    watch.abort.abort();
    this.openWatch = null;
  }

  async openWorker(): Promise<ExecutionWorker | null> {
    const connection = this.connection();
    const signal = this.openWatch?.abort.signal;
    let opened;
    try {
      opened = await openExecutionWorker(
        signal,
        connection.kind === "workspace" ? connection.organisationId : undefined,
      );
    } catch (error) {
      if (signal?.aborted === true) return null;
      throw error;
    }
    if (!opened.ok)
      throw new Error(`Cannot start this run: ${opened.error.code}.`);
    if (this.closed || this.current.kind !== "opening") {
      opened.value.terminate();
      return null;
    }
    this.opening = opened.value;
    return opened.value;
  }

  reopen(): void {
    this.closed = false;
  }

  close(): void {
    this.watchOpen(false);
    this.worker()?.terminate();
    this.opening?.terminate();
    this.opening = null;
    this.current = { kind: "review" };
    this.closed = true;
  }

  async readSave(
    worker: ExecutionWorker,
    view: HostView,
  ): Promise<SavedSource> {
    const cached = this.saved;
    if (cached.kind === "saved" && cached.worker === worker) {
      const position = cached.source.save.document.state.position;
      if (
        position.time === view.time &&
        position.controlRevision === view.controlRevision &&
        position.eventSequence === view.events &&
        position.horizon === view.horizon &&
        cached.source.save.document.state.status.kind === view.status.kind
      )
        return cached.source;
    }
    const reply = await worker.request({ kind: "save" });
    if (isRecord(reply) && reply.kind === "refused")
      throw new SaveRefused(
        typeof reply.reason === "string" ? reply.reason : "unknown",
      );
    for (const [digest, artifact] of worker.artifacts.files)
      this.artifacts.set(digest, artifact);
    const checked = await readOvenSave(reply, this.artifacts);
    if (!checked.ok) throw new Error(checked.error);
    this.artifacts.clear();
    for (const artifact of checked.value.save.artifacts)
      this.artifacts.set(artifact.digest, artifact);
    this.saved = { kind: "saved", worker, source: checked.value };
    return checked.value;
  }
}
