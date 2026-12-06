// The agent executor of the Simulator page (Refactor 18, step 10, F18). It
// takes an agent's surface effect or a local surface command, prepares it,
// checks the workspace access, and commits it to the page state, to the
// floor plan, or to a scheduled browser simulation. The route gives it a
// small host; the route keeps the page, the scene and the playback.

import type { Variant } from "@kiji-kinetics/type-utils";
import { sha256Hex } from "@kiji-kinetics/std";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import type {
  BakeryRecordingCameraView,
  BakerySurfaceAttachmentV1,
  BakerySurfaceCommandResultV1,
  BakerySurfaceCommandV1,
  BakerySurfaceEffectV1,
  BakeryWorkspaceViewAction,
  ExecutableBakerySurfaceEffectV1,
  RejectedBakerySurfaceCommandResultV1,
} from "@kiji-kinetics/bakery-model/bakery-surface";
import type { ProductionWorkcells } from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import { MAX_EXPERIMENT_BYTES } from "@kiji-kinetics/production-simulation/recipes/bakery/workcell-experiment";
import { downloadBakeryFile } from "../shared/file-download";
import type { EngineJobs } from "../production-run/engine-jobs";
import { bakerySurfaceEffectIsPending } from "../bakery-surface-effect-bridge";
import {
  bakerySurfaceCommandSucceeded,
  commitBakerySurfaceCommand,
  prepareBakerySurfaceCommand,
  validatePreparedBakerySurfaceRead,
  type BakerySurfaceCommandOrigin,
  type BakerySurfaceCommandTransition,
  type PreparedBakerySurfaceCommand,
} from "./bakery-surface";
import type { CommittedBakerySurfaceCommand } from "./bakery-surface-command-types.ts";
import { staleSurface } from "./bakery-surface-prepare.ts";
import { rejectedCommand } from "./bakery-surface-reads.ts";
import type {
  BrowserProductionRun,
  ProductionStepResult,
} from "./browser-production-run";
import {
  isFloorPlanSurfaceCommand,
  runFloorPlanSurfaceCommand,
} from "./floor-plan-commands";
import { withLiveTime } from "./playback-actions";
import { productionBusy } from "./production-activity";
import type { BakeryExportFile } from "./production-files";
import { reviewBlocks } from "./production-review";
import { readProductionScenario } from "./production-scenario-api";
import { readScenario } from "./scenario-api.ts";
import { pendingSimulation } from "./scheduled-rehearsal";
import { simulationResult } from "./simulation-result";
import {
  applyBakeryWorkspaceAction,
  type SimulatorConnection,
  type SimulatorState as State,
} from "./simulator-state";
import { simulatorNotices } from "./simulator-notices";

export type SurfaceInvocation =
  | Readonly<{
      kind: "local";
      command: Variant<
        BakerySurfaceCommandV1,
        "apply_reviewed_edit" | "prepare_run_open"
      >;
    }>
  | Readonly<{ kind: "agent_effect"; effect: ExecutableBakerySurfaceEffectV1 }>;

type ScheduledCommand = Extract<
  BakerySurfaceCommandV1,
  { kind: "simulate_workcell"; schemaVersion: 2 }
>;

type SurfaceSimulation = Readonly<{
  resolve(result: BakerySurfaceCommandResultV1): void;
  command: Variant<BakerySurfaceCommandV1, "simulate_workcell">;
  effect: BakerySurfaceEffectV1;
}>;

type Resolve = (result: BakerySurfaceCommandResultV1) => void;
type Reject = (reason?: unknown) => void;

/** What the executor needs from the page. */
export type SurfaceExecutorHost = Readonly<{
  state(): State;
  /** Gives an update to the page state; `done` runs when the state has it. */
  update(update: (state: State) => State, done?: () => void): void;
  /** Runs `done` after the pending updates of the page state. */
  settled(done: () => void): void;
  notice(message: string): void;
  mounted(): boolean;
  connection(): SimulatorConnection;
  /** A recipe view is open: it has no agent surface yet. */
  recipeViewOpen(): boolean;
  playbackTime(): number;
  cameraAvailable(camera: BakeryRecordingCameraView["camera"]): boolean;
  doorInspectionAvailable(): boolean;
  stopFrame(): void;
  stopBrowserPhysics(): void;
  finishWorkspaceViewAction(action: BakeryWorkspaceViewAction): void;
  /** Runs a floor-plan change with the schedule recalculation held. */
  holdSpatialRecalc<Value>(run: () => Value): Value;
  /** Settles when the state has the new run, with a failure text or null. */
  recalculateLiveSpatialSchedule(): Promise<string | null>;
  captureSurface(): Promise<BakerySurfaceAttachmentV1>;
  browserPhysics: EngineJobs;
  browserProduction: BrowserProductionRun;
  commitBrowserProductionRun(
    runId: number,
    previous: ProductionWorkcells,
    next: ProductionWorkcells,
    operationId: string,
  ): Promise<boolean>;
  browserRunFinished(message: string): void;
}>;

export function simulationRejected(
  code: RejectedBakerySurfaceCommandResultV1["code"],
  message: string,
): RejectedBakerySurfaceCommandResultV1 {
  return rejectedCommand("simulate_workcell", code, message);
}

const NO_ACCESS =
  "Workspace access could not be verified. The command was not applied. Check your connection and workspace access before trying again.";

export class SurfaceExecutor {
  private simulation: SurfaceSimulation | null = null;
  private readonly cancelled = new Map<string, number>();
  private attached: Readonly<{
    digest: string;
    file: BakeryExportFile;
  }> | null = null;
  private attachments = 0;

  constructor(private readonly host: SurfaceExecutorHost) {}

  /** Keeps an agent's file for its import; a later file replaces it. */
  async attachFile(file: File) {
    if (
      !this.host.mounted() ||
      this.host.state().workspace.kind !== "production"
    )
      throw new Error(
        "Open a production or rehearsal workspace before attaching a file.",
      );
    if (
      !file.name.endsWith(".json") ||
      file.name.length > 160 ||
      file.size > MAX_EXPERIMENT_BYTES
    )
      throw new Error(
        "Choose a Kitchen JSON file within the recording size limit.",
      );
    const attachment = ++this.attachments;
    const text = await file.text();
    const digest = await sha256Hex(text);
    if (!this.host.mounted() || attachment !== this.attachments)
      throw new Error(
        "The workspace or attachment changed. Attach the file again.",
      );
    this.attached = { digest, file: { name: file.name, text } };
    return {
      name: file.name,
      digest,
      bytes: new TextEncoder().encode(text).length,
    };
  }

  /** The page closed: the attachment and a late read of it end. */
  close(): void {
    this.attached = null;
    this.attachments++;
  }

  cancel(effect: BakerySurfaceEffectV1): void {
    for (const [effectId, deadline] of this.cancelled)
      if (deadline <= Date.now()) this.cancelled.delete(effectId);
    this.cancelled.set(effect.effectId, effect.deadlineAt);
    const pending = this.simulation;
    if (
      pending !== null &&
      pending.effect.effectId === effect.effectId &&
      pending.effect.dispatchId === effect.dispatchId &&
      pending.effect.commandDigest === effect.commandDigest
    )
      this.host.stopBrowserPhysics();
  }

  executeEffect(
    effect: ExecutableBakerySurfaceEffectV1,
  ): Promise<BakerySurfaceCommandResultV1> {
    return this.execute({ kind: "agent_effect", effect });
  }

  async execute(
    invocation: SurfaceInvocation,
  ): Promise<BakerySurfaceCommandResultV1> {
    const commandKind =
      invocation.kind === "agent_effect"
        ? invocation.effect.command.kind
        : invocation.command.kind;
    if (this.host.recipeViewOpen())
      return rejectedCommand(
        commandKind,
        "unsupported_command",
        "The open recipe view has no agent controls yet.",
      );
    if (invocation.kind === "agent_effect") {
      if (!(await this.effectIsPending(invocation.effect)))
        return noAccess(commandKind);
      if (invocation.effect.command.kind === "simulate_workcell")
        return this.simulate(invocation.effect.command, invocation.effect);
    }
    const command =
      invocation.kind === "agent_effect"
        ? invocation.effect.command
        : invocation.command;
    const preparationState = this.host.state();
    const connection = this.host.connection();
    const prepared = await prepareBakerySurfaceCommand(
      preparationState,
      command,
      sha256Hex,
      connection.kind === "workspace"
        ? {
            organisationId: connection.organisationId,
            read: controlRead,
            readDefinition: readProductionScenario,
            readScenario,
            readAttachment: this.readAttachment.bind(this),
          }
        : null,
    );
    if (prepared.kind === "rejected") return prepared;
    const now = this.host.connection();
    if (
      (prepared.kind === "file" ||
        prepared.kind === "run_open" ||
        prepared.kind === "saved_runs" ||
        prepared.kind === "save_inspection" ||
        prepared.kind === "scenario_inspection") &&
      (connection.kind !== "workspace" ||
        now.kind !== "workspace" ||
        connection.organisationId !== now.organisationId)
    )
      return rejectedCommand(
        command.kind,
        "stale_surface",
        "The workspace connection changed. Retry the saved-run request.",
      );
    if (
      invocation.kind === "agent_effect" &&
      !(await this.effectIsPending(invocation.effect))
    )
      return noAccess(command.kind);
    if (
      prepared.kind === "read" ||
      prepared.kind === "saved_runs" ||
      prepared.kind === "save_inspection" ||
      prepared.kind === "scenario_inspection"
    ) {
      const rejected = validatePreparedBakerySurfaceRead(
        this.host.state(),
        prepared,
      );
      return (
        rejected ?? bakerySurfaceCommandSucceeded(preparationState, prepared)
      );
    }
    const origin: BakerySurfaceCommandOrigin =
      invocation.kind === "agent_effect"
        ? { kind: "agent_effect", effectId: invocation.effect.effectId }
        : { kind: "local" };
    if (isFloorPlanSurfaceCommand(prepared))
      return this.runFloorPlan(prepared, origin);
    const unavailable = this.viewUnavailable(prepared);
    if (unavailable !== null) return unavailable;
    if (
      command.kind === "set_view" ||
      command.kind === "compare_shift" ||
      command.kind === "start_production" ||
      prepared.kind === "run_open" ||
      prepared.kind === "shift_run"
    )
      this.host.stopFrame();
    return new Promise(this.startCommit.bind(this, prepared, origin));
  }

  /** Ends the scheduled simulation that waits, with this result. */
  finishSimulation(result: BakerySurfaceCommandResultV1): void {
    const pending = this.simulation;
    this.simulation = null;
    pending?.resolve(result);
  }

  /**
   * Worker output can arrive after workspace access or the effect expires.
   * False ends the simulation that waits.
   */
  async verifySimulationAccess(): Promise<boolean> {
    const pending = this.simulation;
    if (pending === null) return true;
    const authorized = await this.effectIsPending(pending.effect);
    if (this.simulation !== pending) return false;
    if (authorized) return true;
    const message =
      "Workspace access could not be verified. The simulation result was not applied. Check your connection and workspace access before trying again.";
    this.host.browserProduction.fail(message);
    if (this.host.mounted()) this.host.notice(message);
    this.finishSimulation(simulationRejected("stale_surface", message));
    return false;
  }

  private readAttachment(digest: string): BakeryExportFile {
    if (this.attached === null || this.attached.digest !== digest)
      throw new Error(
        "Attach this exact file in the current workspace before importing it.",
      );
    return this.attached.file;
  }

  private viewUnavailable(
    prepared: CommittedBakerySurfaceCommand,
  ): RejectedBakerySurfaceCommandResultV1 | null {
    if (prepared.kind !== "workspace_view") return null;
    const action = prepared.command.action;
    if (action.kind === "setCamera" || action.kind === "resetCamera") {
      const camera =
        action.kind === "setCamera" ? action.camera : "perspective";
      const ready =
        this.host.state().workspace.kind === "shift"
          ? this.host.state().scene.status === "ready"
          : this.host.cameraAvailable(camera);
      if (!ready)
        return rejectedCommand(
          prepared.command.kind,
          "unsupported_command",
          "The requested camera is unavailable. Wait for the 3D scene to load; selection focus also requires selected equipment.",
        );
    }
    if (action.kind === "setDoorPreview") {
      if (!this.host.doorInspectionAvailable())
        return rejectedCommand(
          prepared.command.kind,
          "unsupported_command",
          "Wait for the recording's verified oven hinge geometry before inspecting its door.",
        );
      if (action.degrees !== null) this.host.stopFrame();
    }
    return null;
  }

  // A floor-plan command answers after the floor plan changed and, for a
  // change of the routes, after the shift ran again on the engine: the
  // answer shows the one new epoch that the run moved. The state checks of a
  // commit still come first.
  private async runFloorPlan(
    prepared: Parameters<typeof runFloorPlanSurfaceCommand>[0],
    origin: BakerySurfaceCommandOrigin,
  ): Promise<BakerySurfaceCommandResultV1> {
    const refused =
      this.cancelledRefusal(prepared.command.kind, origin) ??
      this.recipeViewRefusal(prepared.command.kind) ??
      staleSurface(this.host.state(), prepared.command);
    if (refused !== null) return refused;
    // The interior changes no route of the shift.
    if (prepared.kind === "interior_configure")
      return runFloorPlanSurfaceCommand(prepared) ?? this.reported(prepared);
    const rejected = this.host.holdSpatialRecalc(
      runFloorPlanSurfaceCommand.bind(null, prepared),
    );
    if (rejected !== null) return rejected;
    const failure = await this.host.recalculateLiveSpatialSchedule();
    return failure === null
      ? this.reported(prepared)
      : rejectedCommand(
          prepared.command.kind,
          "simulation_failed",
          `The floor plan changed, but the shift could not run again on it: ${failure}`,
        );
  }

  private reported(
    prepared: PreparedBakerySurfaceCommand,
  ): Promise<BakerySurfaceCommandResultV1> {
    return new Promise((resolve, reject) =>
      this.host.settled(this.report.bind(this, prepared, resolve, reject)),
    );
  }

  private cancelledRefusal(
    command: BakerySurfaceCommandV1["kind"],
    origin: BakerySurfaceCommandOrigin,
  ): RejectedBakerySurfaceCommandResultV1 | null {
    return origin.kind === "agent_effect" && this.cancelled.has(origin.effectId)
      ? rejectedCommand(
          command,
          "stale_surface",
          "The command was cancelled before it could be applied.",
        )
      : null;
  }

  private recipeViewRefusal(
    command: BakerySurfaceCommandV1["kind"],
  ): RejectedBakerySurfaceCommandResultV1 | null {
    return this.host.recipeViewOpen()
      ? rejectedCommand(
          command,
          "stale_surface",
          "The operator opened a recipe view.",
        )
      : null;
  }

  private startCommit(
    prepared: CommittedBakerySurfaceCommand,
    origin: BakerySurfaceCommandOrigin,
    resolve: Resolve,
    reject: Reject,
  ): void {
    const oven = this.recipeViewRefusal(prepared.command.kind);
    if (oven !== null) {
      resolve(oven);
      return;
    }
    const commit: { transition: BakerySurfaceCommandTransition | null } = {
      transition: null,
    };
    const time = this.host.playbackTime();
    this.host.update(
      (state) => {
        const cancelled = this.cancelledRefusal(prepared.command.kind, origin);
        if (cancelled !== null) {
          commit.transition = cancelled;
          return state;
        }
        const transition = commitBakerySurfaceCommand(
          prepared.kind === "playback" ? withLiveTime(state, time) : state,
          prepared,
          origin,
        );
        commit.transition = transition;
        return transition.kind === "applied" ? transition.state : state;
      },
      this.finishCommit.bind(this, prepared, commit, resolve, reject),
    );
  }

  private finishCommit(
    prepared: CommittedBakerySurfaceCommand,
    commit: { transition: BakerySurfaceCommandTransition | null },
    resolve: Resolve,
    reject: Reject,
  ): void {
    const transition = commit.transition;
    if (transition === null) throw new Error("bakery_surface_commit_missing");
    if (transition.kind === "rejected") {
      resolve(transition);
      return;
    }
    if (
      prepared.kind === "workspace_view" &&
      this.host.state().workspace.kind === "shift"
    )
      this.host.finishWorkspaceViewAction(prepared.command.action);
    if (prepared.kind === "simulation_stop") this.host.stopBrowserPhysics();
    if (prepared.kind === "file" && prepared.prepared.kind === "export") {
      try {
        downloadBakeryFile(
          prepared.prepared.file.name,
          prepared.prepared.file.text,
        );
      } catch (error) {
        reject(error);
        return;
      }
    }
    void bakerySurfaceCommandSucceeded(transition.state, prepared).then(
      resolve,
      reject,
    );
  }

  private report(
    prepared: PreparedBakerySurfaceCommand,
    resolve: Resolve,
    reject: Reject,
  ): void {
    void bakerySurfaceCommandSucceeded(this.host.state(), prepared).then(
      resolve,
      reject,
    );
  }

  private async effectIsPending(
    effect: BakerySurfaceEffectV1,
  ): Promise<boolean> {
    const connection = this.host.connection();
    if (
      !this.host.mounted() ||
      connection.kind !== "workspace" ||
      this.cancelled.has(effect.effectId)
    )
      return false;
    const organisationId = connection.organisationId;
    const pending = await bakerySurfaceEffectIsPending(organisationId, effect);
    const now = this.host.connection();
    return (
      pending &&
      !this.cancelled.has(effect.effectId) &&
      this.host.mounted() &&
      now.kind === "workspace" &&
      now.organisationId === organisationId
    );
  }

  private simulate(
    command: Variant<BakerySurfaceCommandV1, "simulate_workcell">,
    effect: BakerySurfaceEffectV1,
  ): Promise<BakerySurfaceCommandResultV1> {
    // Browser simulations run steps of a scheduled rehearsal.
    if (command.schemaVersion !== 2)
      return Promise.resolve(
        simulationRejected(
          "unsupported_command",
          "Prepare a rehearsal, then simulate its awaited step.",
        ),
      );
    return this.simulateScheduled(command, effect);
  }

  // A scheduled rehearsal runs its awaited step in review mode. The result
  // waits as a production candidate until accept_candidate or the operator
  // accepts it.
  private simulateScheduled(
    command: ScheduledCommand,
    effect: BakerySurfaceEffectV1,
  ): Promise<BakerySurfaceCommandResultV1> {
    const workspace = this.host.state().workspace;
    const session =
      workspace.kind === "production" ? workspace.production : null;
    if (
      command.target.surfaceSessionId !== workspace.surfaceSessionId ||
      command.target.surfaceEpoch !== workspace.surfaceEpoch ||
      session === null ||
      session.data.kind !== "ready" ||
      session.readOnly.length > 0 ||
      reviewBlocks(session) ||
      productionBusy(session) ||
      session.data.plan.fingerprint !== command.planFingerprint
    )
      return Promise.resolve(
        simulationRejected(
          "stale_surface",
          "The run changed before execution.",
        ),
      );
    const plan = session.data.plan;
    const pending = pendingSimulation(plan, session.data.run);
    if (pending === null || pending.operation.id !== command.operationId)
      return Promise.resolve(
        simulationRejected("stale_surface", "The run awaits a different step."),
      );
    if (pending.mode !== command.mode)
      return Promise.resolve(
        simulationRejected(
          "unsupported_command",
          `${pending.label} runs in ${pending.mode} mode.`,
        ),
      );
    if (
      this.simulation !== null ||
      this.host.browserPhysics.running ||
      this.host.browserProduction.running
    )
      return Promise.resolve(
        simulationRejected(
          "unsupported_command",
          "A browser simulation is already running.",
        ),
      );
    return new Promise(this.startScheduled.bind(this, command, effect, plan));
  }

  private startScheduled(
    command: ScheduledCommand,
    effect: BakerySurfaceEffectV1,
    plan: ProductionWorkcells,
    resolve: Resolve,
  ): void {
    this.simulation = { command, effect, resolve };
    const runId = this.host.browserProduction.start(
      plan,
      this.host.state().run.layout,
      {
        commit: this.host.commitBrowserProductionRun,
        finished: this.host.browserRunFinished,
        failed: this.scheduledFailed.bind(this),
        reviewed: this.scheduledReviewed.bind(this),
      },
      command.operationId,
    );
    if (runId === null)
      this.finishSimulation(
        simulationRejected(
          "unsupported_command",
          "A browser simulation is already running.",
        ),
      );
  }

  private scheduledFailed(message: string): void {
    if (this.host.mounted()) this.host.notice(message);
    this.finishSimulation(simulationRejected("simulation_failed", message));
  }

  // The job stays "reviewing" until the page shows the result; each way out
  // ends the review or fails the job.
  private async scheduledReviewed(step: ProductionStepResult): Promise<void> {
    const production = this.host.browserProduction;
    const pending = this.simulation;
    if (
      pending === null ||
      pending.command.schemaVersion !== 2 ||
      !production.holds(step.runId)
    ) {
      production.endReview(step.runId);
      return;
    }
    if (!(await this.verifySimulationAccess())) return;
    const workspace = this.host.state().workspace;
    if (
      !this.host.mounted() ||
      workspace.kind !== "production" ||
      workspace.production.data.kind !== "ready" ||
      workspace.production.data.plan !== step.plan ||
      reviewBlocks(workspace.production)
    ) {
      production.endReview(step.runId);
      this.finishSimulation(
        simulationRejected(
          "stale_surface",
          "The run changed during execution.",
        ),
      );
      return;
    }
    this.host.update(
      applyBakeryWorkspaceAction.bind(null, {
        kind: "productionReviewOpened",
        review: {
          kind: "recording",
          operationId: step.operationId,
          fingerprint: step.plan.fingerprint,
          recording: step.outcome.recording,
          handoff: step.handoff,
        },
        notice: simulatorNotices().browserResultReady,
      }),
      this.candidateShown.bind(this, step),
    );
  }

  private async candidateShown(step: ProductionStepResult): Promise<void> {
    try {
      await this.showCandidate(step);
    } finally {
      this.host.browserProduction.endReview(step.runId);
    }
  }

  private async showCandidate(step: ProductionStepResult): Promise<void> {
    const pending = this.simulation;
    if (pending === null || pending.command.schemaVersion !== 2) return;
    try {
      const surface = await this.host.captureSurface();
      const active = surface.context.active;
      if (
        !(
          (active.kind === "production" && active.readiness === "ready") ||
          (active.kind === "rehearsal" && active.rehearsalKind === "scheduled")
        ) ||
        active.candidate?.kind !== "production" ||
        active.candidate.operationId !== step.operationId
      ) {
        this.finishSimulation(
          simulationRejected(
            "stale_surface",
            "The browser result was not available for review.",
          ),
        );
        return;
      }
      this.host.notice(
        `Browser simulation complete in ${(step.outcome.elapsedMs / 1000).toFixed(1)} s. Review the result before accepting it.`,
      );
      this.finishSimulation({
        kind: "succeeded",
        command: "simulate_workcell",
        surface,
        output: {
          kind: "simulation",
          mode: pending.command.mode,
          recordingDigest: active.candidate.recordingDigest,
          bytes: step.outcome.bytes,
          elapsedMs: step.outcome.elapsedMs,
          ...simulationResult(step.outcome.recording),
        },
      });
    } catch (error) {
      this.finishSimulation(
        simulationRejected(
          "simulation_failed",
          error instanceof Error
            ? error.message
            : "The browser result could not be verified.",
        ),
      );
    }
  }
}

function noAccess(
  command: BakerySurfaceCommandV1["kind"],
): RejectedBakerySurfaceCommandResultV1 {
  return rejectedCommand(command, "stale_surface", NO_ACCESS);
}
