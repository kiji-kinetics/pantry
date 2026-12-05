import type { PhysicsRequest } from "@kiji-kinetics/bakery-model/bakery-physics";
import type {
  BrowserPhysicsOutcome,
  EngineJobs,
  JobProgress,
} from "../production-run/engine-jobs";
import {
  IDLE_RUN_JOB,
  runJobActive,
  stepRunJob,
  type RunJob,
  type RunJobEvent,
} from "../production-run/run-job";
import {
  canRerunProductionInBrowser,
  nextProductionExecution,
  type ExecutableProductionOperation,
} from "@kiji-kinetics/production-simulation/simulator/production-execution";
import {
  acceptProductionRecording,
  bindProductionSuccessor,
  replaceProductionRequest,
  resetProductionWorkcells,
  type ProductionWorkcells,
  type ProductionWorkcellsResult,
} from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import { simulateProduction } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule";
import { type ScheduleSpatialLayout } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-layout";
import {
  compileNativeCycleInput,
  compileWorkcellInput,
} from "@kiji-kinetics/production-simulation/recipes/bakery/workcell-input";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

const BROWSER_TEXT = defineMessages({
  en: {
    changedBeforeStart:
      "The production run changed. Browser execution stopped before starting.",
    complete: (message: string) => `Browser run complete. ${message}`,
    stopped: (message: string) => `Browser run stopped. ${message}`,
    differentStep:
      "The rehearsal awaits a different step. The result was not run.",
    failed: "The browser run failed.",
    changedBeforeApply:
      "The production run changed. Browser execution stopped before applying its result.",
  },
  ja: {
    changedBeforeStart:
      "製造の実行が変わりました。ブラウザーでの実行は始まる前に止まりました。",
    complete: (message) => `ブラウザーでの実行が完了しました。${message}`,
    stopped: (message) => `ブラウザーでの実行が止まりました。${message}`,
    differentStep:
      "リハーサルは別のステップを待っています。結果は実行していません。",
    failed: "ブラウザーでの実行に失敗しました。",
    changedBeforeApply:
      "製造の実行が変わりました。ブラウザーでの実行は結果を適用する前に止まりました。",
  },
});

function browserText(): (typeof BROWSER_TEXT)["en"] {
  return BROWSER_TEXT[portalLanguage()];
}

type Physics = Pick<EngineJobs, "execute" | "stop" | "running">;
type Handlers = Readonly<{
  commit(
    runId: number,
    previous: ProductionWorkcells,
    next: ProductionWorkcells,
    operationId: string,
  ): Promise<boolean>;
  reset?(
    runId: number,
    previous: ProductionWorkcells,
    next: ProductionWorkcells,
  ): Promise<boolean>;
  finished(message: string): void;
  failed(message: string): void;
  // Review mode hands one step's checked result back unaccepted. The page
  // then calls `endReview` or `fail` with the run id of the step.
  reviewed?(step: ProductionStepResult): void;
}>;
export type ProductionStepResult = Readonly<{
  runId: number;
  plan: ProductionWorkcells;
  operationId: string;
  outcome: BrowserPhysicsOutcome;
  handoff: BrowserPhysicsOutcome["handoff"];
}>;
type Execution = {
  readonly runId: number;
  plan: ProductionWorkcells;
  layout: ScheduleSpatialLayout | null;
  handlers: Handlers;
  review: string | null;
};

// The route owns this runner. The runner owns its physics jobs, and its Stop
// ends only them. The production scheduler chooses each native operation;
// only committed results survive Stop. The runner keeps the one `RunJob` of
// the page (Refactor 18, step 5B): Run makes it "starting" at once, and the
// run's own loop ends it.
export class BrowserProductionRun {
  /** The loop that may still change the run; null after Stop or the end. */
  private active: Execution | null = null;
  private current: RunJob = IDLE_RUN_JOB;
  private runs = 0;
  private readonly listeners = new Set<(job: RunJob) => void>();
  private readonly physics: Physics;
  constructor(physics: Physics) {
    this.physics = physics;
  }

  get job(): RunJob {
    return this.current;
  }

  /** A run holds the page, from Run until its loop has ended. */
  get running(): boolean {
    return runJobActive(this.current);
  }

  /** True while the job of this run holds the page. */
  holds(runId: number): boolean {
    return this.running && this.current.runId === runId;
  }

  /** Hears each change of the job; returns the function that stops it. */
  subscribe(listener: (job: RunJob) => void): () => void {
    this.listeners.add(listener);
    return this.listeners.delete.bind(this.listeners, listener);
  }

  // Review mode runs only the named awaited step and does not accept it.
  // Returns the run id, or null when a job already holds the page.
  start(
    plan: ProductionWorkcells,
    layout: ScheduleSpatialLayout | null,
    handlers: Handlers,
    review: string | null = null,
  ): number | null {
    if (this.running || this.physics.running) return null;
    const runId = ++this.runs;
    const execution: Execution = { runId, plan, layout, handlers, review };
    this.active = execution;
    this.apply({ kind: "start", runId });
    void this.advance(execution);
    return runId;
  }

  /** Stops the run. A loop that waits on a step ends the job when it leaves. */
  stop(): void {
    if (!this.running) return;
    const runId = this.current.runId!;
    const loop = this.active;
    this.active = null;
    this.apply({ kind: "stop", runId });
    if (loop === null) this.apply({ kind: "end", runId });
    else this.physics.stop(this);
  }

  /** The page fails the run, for example when workspace access ends. */
  fail(message: string): void {
    if (!this.running) return;
    const runId = this.current.runId!;
    const loop = this.active;
    this.active = null;
    this.apply({ kind: "fail", runId, message });
    if (loop !== null) this.physics.stop(this);
  }

  /** The page showed the reviewed result of this run. */
  endReview(runId: number): void {
    if (this.current.kind === "reviewing") this.apply({ kind: "end", runId });
  }

  /** The page replaced the run: a failed job goes away. */
  clear(): void {
    this.apply({ kind: "clear" });
  }

  private apply(event: RunJobEvent): void {
    const next = stepRunJob(this.current, event);
    if (next === this.current) return;
    this.current = next;
    for (const listener of [...this.listeners]) listener(next);
  }

  private progress(
    runId: number,
    operationId: string,
    progress: JobProgress,
  ): void {
    this.apply({ kind: "progress", runId, operationId, progress });
  }

  private async advance(execution: Execution): Promise<void> {
    try {
      let ran = false;
      while (this.active === execution) {
        const next = nextProductionExecution(
          execution.plan,
          simulateProduction(execution.plan, execution.layout),
        );
        if (
          execution.review === null &&
          !ran &&
          next.kind === "complete" &&
          execution.handlers.reset !== undefined &&
          canRerunProductionInBrowser(execution.plan)
        ) {
          const cleared = await resetProductionWorkcells(execution.plan);
          if (this.active !== execution) return;
          if (cleared.kind === "rejected") throw new Error(cleared.message);
          const accepted = await execution.handlers.reset(
            execution.runId,
            execution.plan,
            cleared.plan,
          );
          if (this.active !== execution) return;
          if (!accepted) throw new Error(browserText().changedBeforeStart);
          execution.plan = cleared.plan;
          ran = true;
          continue;
        }
        if (next.kind !== "execute") {
          if (execution.review !== null) throw new Error(next.message);
          this.active = null;
          this.apply({ kind: "end", runId: execution.runId });
          execution.handlers.finished(
            next.kind === "complete"
              ? browserText().complete(next.message)
              : browserText().stopped(next.message),
          );
          return;
        }
        ran = true;
        const operation = next.operation;
        if (execution.review !== null && execution.review !== operation.id)
          throw new Error(browserText().differentStep);
        const outcome = await this.physics.execute(
          this,
          next.task,
          this.prepared.bind(this, execution, operation),
          this.progress.bind(this, execution.runId, operation.id),
        );
        if (this.active !== execution) return;
        // Keep continuation state only where a planned successor consumes it.
        const successor = execution.plan.planned.some(
          followsOperation.bind(null, operation.id),
        );
        const accepted = acceptProductionRecording(
          execution.plan,
          execution.plan.fingerprint,
          operation.id,
          outcome.recording,
          successor ? outcome.handoff : null,
        );
        if (execution.review !== null) {
          if (accepted.kind === "rejected") throw new Error(accepted.message);
          this.active = null;
          this.apply({
            kind: "review",
            runId: execution.runId,
            operationId: operation.id,
          });
          execution.handlers.reviewed?.({
            runId: execution.runId,
            plan: execution.plan,
            operationId: operation.id,
            outcome,
            handoff: successor ? outcome.handoff : null,
          });
          return;
        }
        const bound =
          accepted.kind === "ready" && successor
            ? await bindProductionSuccessor(accepted.plan, operation.id)
            : accepted;
        if (!(await this.commit(execution, bound, operation.id))) return;
      }
    } catch (error) {
      if (this.active !== execution) return;
      this.active = null;
      const message =
        error instanceof Error ? error.message : browserText().failed;
      this.apply({ kind: "fail", runId: execution.runId, message });
      execution.handlers.failed(message);
    } finally {
      // A stopped run ends its job only when its loop has left the run.
      if (this.current.kind === "stopping")
        this.apply({ kind: "end", runId: execution.runId });
    }
  }

  // A first skill adopts the worker's browser-built request. A continuation's
  // request derives from its handoff, so the worker must prepare it exactly.
  private async prepared(
    execution: Execution,
    operation: ExecutableProductionOperation,
    request: PhysicsRequest,
  ): Promise<boolean> {
    if (this.active !== execution) return false;
    if (
      operation.start.kind === "continuation" ||
      operation.start.kind === "restaged"
    )
      return (
        JSON.stringify(operation.attempt.input.request) ===
        JSON.stringify(request)
      );
    const input =
      operation.attempt.input.kind === "native-cycle"
        ? compileNativeCycleInput(
            request,
            "0",
            operation.attempt.input.bindings.cell,
          )
        : compileWorkcellInput(
            request,
            "0",
            operation.attempt.input.bindings.cell,
          );
    if (input.kind === "invalid") throw new Error(input.message);
    return this.commit(
      execution,
      await replaceProductionRequest(
        execution.plan,
        execution.plan.fingerprint,
        operation.id,
        input.input,
      ),
      operation.id,
    );
  }

  private async commit(
    execution: Execution,
    result: ProductionWorkcellsResult,
    operationId: string,
  ): Promise<boolean> {
    if (this.active !== execution) return false;
    if (result.kind === "rejected") throw new Error(result.message);
    const committed = await execution.handlers.commit(
      execution.runId,
      execution.plan,
      result.plan,
      operationId,
    );
    if (this.active !== execution) return false;
    if (!committed) throw new Error(browserText().changedBeforeApply);
    execution.plan = result.plan;
    return true;
  }
}

function followsOperation(
  predecessorId: string,
  operation: ProductionWorkcells["planned"][number],
): boolean {
  return operation.predecessorId === predecessorId;
}
