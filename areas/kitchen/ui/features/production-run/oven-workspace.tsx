import type { PersistentCell } from "@kiji-kinetics/bakery-model/bakery-physics";
import type { BakeryProductionControl } from "@kiji-kinetics/bakery-model/bakery-surface";
import { notifySurfaceListeners } from "@kiji-kinetics/area-kitchen-contract/ui/features/bakery-surface-registry";
import type {
  HostIdentity,
  HostView,
  InspectionView,
  ReplayReport,
} from "@kiji-kinetics/production-simulation";
import { ovenOperation } from "@kiji-kinetics/production-simulation/runs/oven-live-physics";
import {
  OvenRecordings,
  ovenRecordingArchive,
} from "@kiji-kinetics/production-simulation/runs/oven-recordings";
import {
  exportOvenSave,
  type OvenRunSource,
} from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { assertNever, isRecord } from "@kiji-kinetics/std";
import type { StrictUnion } from "@kiji-kinetics/type-utils";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import React from "react";
import { downloadBakeryFile } from "../shared/file-download";
import { SIMULATOR_WORDS } from "../shared/simulator-words";
import type {
  SimulatorConnection,
  WorkspaceRunSaveStatus,
} from "../workflow-simulator/simulator-state";
import { preparePersistentWorkspaceRun } from "../workflow-simulator/workspace-runs-api";
import {
  WorkspaceRunsPanel,
  type PersistentSaveSource,
  type WorkspaceRunSaveChanged,
} from "../workflow-simulator/workspace-runs-panel";
import type { ExecutionWorker } from "./execution-client";
import { factoryResult, type FactoryResult } from "./factory-comparison";
import { factoryStationsForScenario } from "./factory-places";
import { FloorPlanTravelSync } from "./floor-plan-travel-sync";
import {
  createApplianceFaultRecord,
  type ApplianceFaultRecord,
  type MorningShiftApplianceCode,
} from "./morning-shift-appliances";
import { ovenText } from "./oven-messages";
import {
  OvenApplianceReportController,
  activeApplianceAtRisk,
  projectShiftTelemetry,
} from "./oven-workspace-appliance";
import { OvenHistoryController } from "./oven-workspace-history";
import { OvenInspectorPanel } from "./oven-workspace-inspector";
import {
  OvenFactoryCanvas,
  OvenHistoryPanel,
  OvenLogisticsPanel,
  OvenResultsPanel,
  OvenScenarioPanel,
  OvenWorkflowCanvas,
  OvenWorkspaceFooter,
} from "./oven-workspace-panels";
import {
  DETAIL_PANELS,
  findInspectionScene,
  finished,
  hasRobotFixture,
  initialLivePhysics,
  initialSurface,
  matchesTask,
  observeLivePhysicsState,
  openLivePhysicsState,
  panelTitle,
  sourceCells,
  sourceScenario,
  type Inspection,
  type LivePhysics,
  type Observation,
  type Panel,
} from "./oven-workspace-physics";
import "./oven-workspace.css";
import {
  PersistentProductionSurface,
  refusedControl,
  type ControlOutcome,
  type ControlRefused,
  type ControlStart,
} from "./persistent-production-surface";
import type { ReviewedRecovery } from "./production-recovery-controls";
import type { ReviewedScenarioControl } from "./production-scenario-controls";
import type { ApplianceReportState } from "./recipe-appliance-report";
import { applyApplianceFeedbackToSource } from "@kiji-kinetics/production-simulation/recipes/bakery/appliance-schedule-feedback";
import type { RecipeGraphSource } from "./recipe-graph";
import { RECIPE_MESSAGES } from "./recipe-messages";
import type { RecipeSurface } from "./recipe-workflow";
import {
  RUN_REFUSAL_FOR_AGENT,
  RunSessionHost,
  SaveRefused,
  canAdvance,
  pauseExecution,
  readCommand,
  readView,
  type RunDisplay,
  type RunEvent,
  type RunNeed,
  type RunRefusal,
  type RunSession,
  type RunStep,
  type SavedSource,
} from "./run-session";
import {
  continuationOrigin,
  definedCells,
  replayNotice,
  replayOf,
  replayView,
  reviewNotice,
} from "./saved-run-continuation";
import {
  FactoryDrawerHeading,
  FactoryToolbar,
} from "./shared/recipe-workspace";
import {
  portalStationDriveTurns,
  portalStationMinBatchMs,
  portalStationThrottlesPreview,
} from "./station-registry";

type Props = Readonly<{
  source: OvenRunSource;
  comparisons: readonly FactoryResult[];
  captureComparison(result: FactoryResult): void;
  clearComparisons(): void;
  connection: SimulatorConnection;
  saveStatus: WorkspaceRunSaveStatus;
  saveChanged: WorkspaceRunSaveChanged;
  replaceSource?(next: OvenRunSource): void;
  close(): void;
}>;

type State = Readonly<{
  panel: Panel | null;
  surface: RecipeSurface;
  timeline: boolean;
  observation: Observation;
  observationSeconds: string;
  session: RunSession;
  notice: string;
  selectedTask: string | null;
  selectedCell: string | null;
  inspection: Inspection;
  livePhysics: LivePhysics;
  inspectionSeconds: string;
  inspectionCell: string;
  inspectionNote: string;
  applianceFaults: Readonly<Record<string, ApplianceFaultRecord>>;
  applianceReport: ApplianceReportState;
  /** The person opened the replay banner after the replay ended. */
  replayReviewed: boolean;
}>;

/** A control or a save that the session started, or its refusal. */
type Begun = StrictUnion<
  | Readonly<{ kind: "begun"; worker: ExecutionWorker; view: HostView }>
  | Readonly<{ kind: "refused"; refusal: RunRefusal }>
>;

const APPLIED: ControlOutcome = { kind: "applied" };
const CLOSED = refusedControl("The page closed before the control ended.");

function engineRefused(reason: string, notice: string): ControlRefused {
  return refusedControl(`The engine refused the control: ${reason}.`, notice);
}

function controlFailed(notice: string): ControlRefused {
  return refusedControl(`The control failed: ${notice}`, notice);
}

/** The retained worker owns simulation state. React displays its protocol view. */
export class OvenWorkspace extends React.Component<Props, State> {
  state: State = {
    observation: { kind: "live" },
    observationSeconds: "0",
    session: { kind: "review" },
    notice: reviewNotice(this.props.source),
    selectedTask: null,
    selectedCell: null,
    inspection: { kind: "empty" },
    livePhysics: initialLivePhysics(this.props.source),
    panel:
      sourceScenario(this.props.source).id === "bakery-shift"
        ? "logistics"
        : null,
    surface: initialSurface(this.props.source),
    timeline: false,
    inspectionSeconds: "",
    inspectionCell: "",
    inspectionNote: "",
    applianceFaults: {},
    applianceReport: { kind: "idle" },
    replayReviewed: false,
  };

  // The session, its worker and its save (run-session.ts). This synchronous
  // reference also guards requests before React paints a change.
  private readonly run = new RunSessionHost(
    this.props.source,
    () => this.props.connection,
    () => this.fail(new Error(ovenText().openTimedOut)),
  );
  private get session(): RunSession {
    return this.run.session;
  }
  private mounted = false;
  private readonly workspace = React.createRef<HTMLElement>();
  private agentSurface: PersistentProductionSurface | null = null;
  private livePhysics: LivePhysics = this.state.livePhysics;
  private readonly recordings = new OvenRecordings();
  private lastPreviewAt = 0;

  private readonly history = new OvenHistoryController({
    isMounted: () => this.mounted,
    getSession: () => this.session,
    getLivePhysics: () => this.livePhysics,
    getObservation: () => this.state.observation,
    getObservationSeconds: () => this.state.observationSeconds,
    readSave: (worker, view) => this.run.readSave(worker, view),
    recordings: this.recordings,
    setObservation: (observation, options) => {
      const updater = (prev: State): State => ({
        ...prev,
        observation,
        ...(options?.observationSeconds !== undefined
          ? { observationSeconds: options.observationSeconds }
          : {}),
        ...(options?.clearInspection ? { inspection: { kind: "empty" } } : {}),
        ...(options?.clearSelection
          ? { selectedTask: null, selectedCell: null }
          : {}),
      });
      if (options?.after !== undefined) {
        this.setState(updater, options.after);
      } else {
        this.setState(updater);
      }
    },
    onReturnedToLive: () => {
      if (
        this.floorPlanSync.hasReadyPendingSync() &&
        this.session.kind === "settled"
      ) {
        this.flushSettledFloorPlanSync();
      }
    },
  });

  private readonly applianceReports = new OvenApplianceReportController({
    isMounted: () => this.mounted,
    getSource: () => this.props.source,
    getReport: () => this.state.applianceReport,
    setReport: (applianceReport) => this.setState({ applianceReport }),
  });

  private readonly floorPlanSync = new FloorPlanTravelSync({
    isMounted: () => this.mounted,
    isBeforeStart: () =>
      this.session.kind === "review" || this.session.kind === "opening",
    onDirtyBeforeStart: () => this.forceUpdate(),
    canFlushSettledNow: () =>
      this.session.kind === "settled" &&
      this.state.observation.kind === "live" &&
      (this.session.view.status.kind === "paused" ||
        this.session.view.status.kind === "ready" ||
        this.session.view.status.kind === "awaiting-inspection"),
    onFlushSettled: () => this.flushSettledFloorPlanSync(),
  });

  /** Sends the walk routes of a changed floor plan while the run rests. */
  private flushSettledFloorPlanSync(): void {
    if (this.session.kind !== "settled" || this.display() !== "live") return;
    if (finished(this.session.view)) {
      this.floorPlanSync.consumePendingSync();
      return;
    }
    const begun = this.begin("command", "settled", ovenText().updatingRoutes);
    if (begun.kind === "refused") return;
    this.floorPlanSync.consumePendingSync();
    void this.syncTravel(begun.worker, begun.view);
  }

  private async syncTravel(
    worker: ExecutionWorker,
    view: HostView,
    options?: Readonly<{
      forceFirstWorker?: boolean;
      expectedControlRevision?: number;
      label?: string;
    }>,
  ): Promise<ControlOutcome> {
    try {
      const synced = await this.floorPlanSync.syncWorkerTravel(
        this.props.source,
        worker,
        view,
        {
          forceFirstWorker: options?.forceFirstWorker ?? false,
          ...(options?.expectedControlRevision !== undefined
            ? { expectedControlRevision: options.expectedControlRevision }
            : {}),
          ...(options?.label !== undefined ? { label: options.label } : {}),
        },
      );
      if (!this.mounted) return CLOSED;
      if (synced === null) {
        this.updateSession(
          { kind: "end", worker, view, next: "settled" },
          options?.label ?? ovenText().placementUpdated,
        );
        return APPLIED;
      }
      this.updateSession(
        { kind: "end", worker, view: synced.view, next: "settled" },
        synced.notice,
      );
      notifySurfaceListeners();
      return APPLIED;
    } catch (error) {
      const notice =
        error instanceof Error ? error.message : ovenText().routesFailed;
      this.updateSession(
        { kind: "end", worker, view, next: "settled" },
        notice,
      );
      return controlFailed(notice);
    }
  }

  componentDidMount(): void {
    this.mounted = true;
    this.run.reopen();
    this.floorPlanSync.connect();
    if (
      this.props.source.kind === "snapshot" &&
      this.props.connection.kind === "workspace"
    ) {
      const document = this.props.source.save.document;
      this.agentSurface = new PersistentProductionSurface({
        kind: "snapshot",
        organisationId: this.props.connection.organisationId,
        changed: this.agentChanged.bind(this),
        snapshot: {
          kind: "persistent-snapshot",
          snapshotId: document.snapshot,
          runId: document.state.identity.runId,
          bundleId: document.bundle.id,
          time: document.state.position.time,
          events: document.state.events.length,
        },
      });
    }
  }

  componentWillUnmount(): void {
    this.mounted = false;
    this.applianceReports.cancel(false);
    this.floorPlanSync.dispose();
    this.agentSurface?.close();
    this.agentSurface = null;
    this.history.clearTimer();
    this.run.close();
  }

  private rerunApplianceReport(): void {
    if (this.session.kind !== "settled") return;
    this.applianceReports.start(this.session.view, true);
  }

  private applyApplianceFeedback(): void {
    const replaceSource = this.props.replaceSource;
    if (replaceSource === undefined) return;
    const report = this.state.applianceReport;
    if (report.kind !== "ready") return;
    const applied = applyApplianceFeedbackToSource(
      this.props.source,
      report.report,
    );
    if (applied === null || !applied.feedback.changed) return;
    replaceSource(applied.source);
  }

  /** The replay of a save of another build, while and after it runs. */
  private replay: ReplayReport | null = null;
  /** The cells as the engine defined them again, when it did. */
  private definedCells: readonly PersistentCell[] | null = null;

  /** Each change of the session is an event; `notice` stays if it is absent. */
  private updateSession(event: RunEvent, notice?: string): RunStep {
    const step = this.run.send(event);
    if (step.kind === "next" && this.mounted) {
      if (notice === undefined) this.setState({ session: step.session });
      else this.setState({ session: step.session, notice });
    }
    return step;
  }

  /** Starts a control or a save, if the session allows it now. */
  private begin(
    activity: "command" | "save",
    need: RunNeed,
    notice: string,
  ): Begun {
    const step = this.updateSession(
      { kind: "begin", activity, need, display: this.display() },
      notice,
    );
    if (step.kind === "refused") return step;
    const session = step.session;
    return session.kind === "commanding" || session.kind === "saving"
      ? { kind: "begun", worker: session.worker, view: session.view }
      : { kind: "refused", refusal: "stale" };
  }

  private display(): RunDisplay {
    if (this.replay?.state === "replaying") return "replay";
    return this.state.observation.kind === "live" ? "live" : "history";
  }

  /** The person and the agent each get the refusal. */
  private refuseRun(refusal: RunRefusal): ControlRefused {
    const notice = ovenText().runRefusal[refusal];
    if (this.mounted) this.setState({ notice });
    return refusedControl(RUN_REFUSAL_FOR_AGENT[refusal], notice);
  }

  /** The run goes on. A fault of the drive ends the session of this worker. */
  private driveOn(worker: ExecutionWorker): void {
    this.drive(worker).catch((error: unknown) => this.fail(error, worker));
  }

  /** A fault ends the session; with `worker`, only the session of that worker. */
  private fail(error: unknown, worker?: ExecutionWorker): void {
    const message =
      error instanceof Error ? error.message : ovenText().executionFailed;
    const step = this.run.send(
      worker === undefined
        ? { kind: "fail", message }
        : { kind: "fail", message, worker },
    );
    if (step.kind === "refused") return;
    this.applianceReports.cancel();
    this.agentSurface?.close();
    this.agentSurface = null;
    if (this.mounted) this.setState({ session: step.session, notice: message });
  }

  private failControl(error: unknown, worker: ExecutionWorker): ControlRefused {
    this.fail(error, worker);
    const notice =
      error instanceof Error ? error.message : ovenText().executionFailed;
    return refusedControl(`The run failed: ${notice}`, notice);
  }

  private selectTask(task: string): void {
    if (this.state.selectedTask !== task) {
      this.setState({
        selectedTask: task,
        selectedCell: null,
        panel: "inspector",
        inspection: { kind: "empty" },
      });
    } else {
      this.setState({ panel: "inspector" });
    }
  }

  private reviewRecovery(): void {
    this.setState({ panel: "scenario" });
  }

  private selectFactoryCell(cell: string, task: string | null): void {
    this.setState({
      selectedCell: cell,
      selectedTask: task,
      inspectionCell: cell,
      panel: "inspector",
      inspection: { kind: "empty" },
    });
  }

  /**
   * The time of the engine for an appliance fault record: the reply to a
   * `state` request. The engine has no fault command (Refactor 18, F23).
   */
  private async engineTime(): Promise<number | null> {
    const worker = this.run.worker();
    if (worker === null) return null;
    const view = readView(await worker.request({ kind: "state" }), "state");
    return this.mounted && this.run.worker() === worker ? view.time : null;
  }

  private async injectApplianceFault(
    appliance: MorningShiftApplianceCode,
  ): Promise<void> {
    let timeUs: number | null;
    try {
      timeUs = await this.engineTime();
    } catch (error) {
      this.showError(error, ovenText().executionFailed);
      return;
    }
    if (!this.mounted) return;
    if (timeUs === null) {
      this.setState({ notice: ovenText().faultNeedsRun });
      return;
    }
    const record = createApplianceFaultRecord(appliance, timeUs);
    this.setState((prev) => ({
      applianceFaults: {
        ...prev.applianceFaults,
        [appliance]: record,
      },
      notice: ovenText().injected(
        record.code,
        appliance,
        record.checkpointDigest.slice(0, 8),
      ),
    }));
  }

  /** A person restores a faulted appliance on the page, without the chat. */
  private async restoreApplianceCheckpoint(
    appliance: MorningShiftApplianceCode,
  ): Promise<void> {
    const fault = this.state.applianceFaults[appliance];
    if (fault === undefined || fault.restored) {
      this.setState({ notice: ovenText().noFault(appliance) });
      return;
    }
    let timeUs: number | null;
    try {
      timeUs = await this.engineTime();
    } catch (error) {
      this.showError(error, ovenText().executionFailed);
      return;
    }
    if (!this.mounted) return;
    if (timeUs === null) this.setState({ notice: ovenText().faultNeedsRun });
    else this.markRestored(appliance, timeUs);
  }

  private markRestored(appliance: MorningShiftApplianceCode, timeUs: number) {
    const restoredAtSeconds = Number((timeUs / 1_000_000).toFixed(1));
    this.setState((prev) => {
      const existing = prev.applianceFaults[appliance];
      if (existing === undefined || existing.restored) return null;
      return {
        applianceFaults: {
          ...prev.applianceFaults,
          [appliance]: { ...existing, restored: true, restoredAtSeconds },
        },
        notice: ovenText().restored(
          appliance,
          existing.checkpointDigest.slice(0, 8),
          restoredAtSeconds,
        ),
      };
    });
  }

  private showError(error: unknown, fallback: string): void {
    if (this.mounted) {
      this.setState({
        notice: error instanceof Error ? error.message : fallback,
      });
    }
  }

  /**
   * The source of a shared copy. It stays during a save of the same view:
   * the panel drops its review when the identity changes, and its own
   * preparation is such a save.
   */
  private sharedSaveSource(): PersistentSaveSource | null {
    const session = this.session;
    if (
      this.state.observation.kind !== "live" ||
      (session.kind !== "settled" && session.kind !== "saving")
    ) {
      return null;
    }
    const view = session.view;
    return {
      identity: `${view.time}/${view.controlRevision}/${view.events}/${view.status.kind}`,
      prepare: this.prepareSharedSave.bind(this),
    };
  }

  /** The session saves, so no control changes the run during the read. */
  private async prepareSharedSave(name: string) {
    const before = this.state.notice;
    const begun = this.begin("save", "settled", ovenText().collecting);
    if (begun.kind === "refused") {
      throw new Error(this.refuseRun(begun.refusal).notice);
    }
    const { worker, view } = begun;
    let saved: SavedSource;
    try {
      saved = await this.run.readSave(worker, view);
    } finally {
      this.updateSession(
        { kind: "end", worker, view, next: "settled" },
        before,
      );
    }
    return preparePersistentWorkspaceRun(name, saved.save);
  }

  private setLivePhysics(livePhysics: LivePhysics): void {
    if (!this.mounted) return;
    this.livePhysics = livePhysics;
    this.setState({ livePhysics });
  }

  private async openLivePhysics(worker: ExecutionWorker): Promise<void> {
    const opened = await openLivePhysicsState(
      worker,
      this.props.source,
      this.definedCells,
      this.replay,
      this.recordings,
    );
    if (opened === null) return;
    this.setLivePhysics(opened.livePhysics);
    if (opened.inspectionCell !== undefined && this.mounted) {
      this.setState({ inspectionCell: opened.inspectionCell });
    }
  }

  private async observePhysics(reply: unknown, view: HostView): Promise<void> {
    const next = await observeLivePhysicsState(this.livePhysics, reply, view);
    if (next !== null) this.setLivePhysics(next);
  }

  private chooseInspectionCell(cell: string | null): void {
    if (cell === null) return;
    this.setState({
      inspectionCell: cell,
      inspection: { kind: "empty" },
    });
  }

  /** The banner opens its panel; the person has then seen the replay. */
  private reviewAttention(panel: Panel): void {
    if (this.replay !== null && this.replay.state !== "replaying") {
      this.setState({ replayReviewed: true });
    }
    this.togglePanel(panel);
  }

  private togglePanel(panel: Panel): void {
    this.setState({ panel: this.state.panel === panel ? null : panel });
  }

  private closePanel(): void {
    this.setState({ panel: null });
  }

  private backToRecipes(): void {
    const kind = this.state.session.kind;
    if (
      (kind === "running" || kind === "commanding" || kind === "opening") &&
      !window.confirm(ovenText().stopConfirm)
    ) {
      return;
    }
    this.props.close();
  }

  private graphSource: RecipeGraphSource | null = null;
  /** One value for one run source, because the graph compares its source. */
  private recipeSource(
    source: Exclude<OvenRunSource, Readonly<{ kind: "snapshot" }>>,
  ): RecipeGraphSource {
    this.graphSource ??= {
      kind: "compiled",
      title: source.name ?? source.scenario.id,
      scenario: source.scenario,
      cells: sourceCells(source),
    };
    return this.graphSource;
  }

  private chooseSurface(surface: RecipeSurface): void {
    // An open panel would cover the canvas tools. A person opens one when needed.
    this.setState({
      surface,
      panel:
        surface === "workflow" || surface === "split" ? null : this.state.panel,
    });
  }

  private toggleTimeline(): void {
    this.setState({ timeline: !this.state.timeline });
  }

  private restart(): void {
    if (this.state.observation.kind !== "live") return;
    if (this.run.send({ kind: "restart" }).kind === "refused") return;
    this.history.invalidate();
    this.applianceReports.cancel();
    this.setState({
      observation: { kind: "live" },
      inspection: { kind: "empty" },
      selectedTask: null,
      selectedCell: null,
    });
    void this.start();
  }

  private setInspectionSeconds(
    event: React.ChangeEvent<HTMLInputElement>,
  ): void {
    this.setState({ inspectionSeconds: event.currentTarget.value });
  }

  private closePhysicsInspection(): void {
    this.setState({ inspection: { kind: "empty" } });
  }

  private async inspectCellPhysics(): Promise<void> {
    if (
      this.session.kind !== "settled" ||
      this.livePhysics.kind !== "observing"
    ) {
      return;
    }
    const view = this.session.view;
    const requested =
      this.state.inspectionSeconds === ""
        ? view.time
        : Math.round(Number(this.state.inspectionSeconds) * 1_000_000);
    if (
      !Number.isSafeInteger(requested) ||
      requested < 0 ||
      requested > view.time
    ) {
      this.setState({
        inspection: {
          kind: "unavailable",
          message: "Choose a time within the committed run.",
        },
      });
      return;
    }
    const begun = this.begin(
      "save",
      "settled",
      "Reading accepted cell recordings…",
    );
    if (begun.kind === "refused") {
      this.refuseRun(begun.refusal);
      return;
    }
    const worker = begun.worker;
    this.setState({ inspection: { kind: "loading" } });
    try {
      const source = await this.run.readSave(worker, view);
      const scene = findInspectionScene(
        this.livePhysics,
        this.state.inspectionCell,
      );
      const playback = await this.recordings.latest(
        ovenRecordingArchive(source.save),
        scene,
        requested,
      );
      if (playback === null) {
        throw new Error("This time has no accepted physics recording.");
      }
      if (this.mounted) {
        this.setState({ inspection: { kind: "ready", playback } });
      }
    } catch (error) {
      if (this.mounted) {
        this.setState({
          inspection: {
            kind: "unavailable",
            message:
              error instanceof Error
                ? error.message
                : "Cell inspection is unavailable.",
          },
        });
      }
    }
    this.updateSession(
      { kind: "end", worker, view, next: "settled" },
      "Cell inspection reads accepted recordings only.",
    );
  }

  private async inspectPhysics(): Promise<void> {
    const task = this.state.selectedTask;
    if (task === null) return;
    const begun = this.begin(
      "save",
      "settled",
      "Reading accepted physics recordings…",
    );
    if (begun.kind === "refused") {
      this.refuseRun(begun.refusal);
      return;
    }
    const { worker, view } = begun;
    this.setState({ inspection: { kind: "loading" } });
    let inspection: Inspection;
    try {
      const source = await this.run.readSave(worker, view);
      if (!this.mounted) return;
      const operation = ovenOperation(source.save.document.state, task);
      const scene = findInspectionScene(this.livePhysics, operation.cell);
      const playback = await this.recordings.operation(
        ovenRecordingArchive(source.save),
        scene,
        task,
      );
      inspection = { kind: "ready", playback };
    } catch (error) {
      inspection = {
        kind: "unavailable",
        message:
          error instanceof Error
            ? error.message
            : "The recording is unavailable.",
      };
    }
    if (!this.mounted) return;
    this.setState({
      inspection:
        this.state.selectedTask === task ? inspection : { kind: "empty" },
    });
    this.updateSession(
      { kind: "end", worker, view, next: "settled" },
      "Run state is unchanged. Save before closing to retain progress.",
    );
  }

  private async start(): Promise<void> {
    if (
      this.updateSession({ kind: "open" }, ovenText().openingEngine).kind ===
      "refused"
    ) {
      return;
    }
    this.agentSurface?.close();
    this.agentSurface = null;
    this.replay = null;
    this.definedCells = null;
    this.setState({ replayReviewed: false });
    const opening = this.session;
    let started: ExecutionWorker | null = null;
    try {
      const source = this.props.source;
      // One engine runs each source. It defines a cell of another build
      // again, and it runs the inputs of a save of another build again.
      // The session owns the worker: a closed page or a fault ends it.
      const worker = await this.run.openWorker();
      if (worker === null) return;
      started = worker;
      const executionId = crypto.randomUUID();
      const parent =
        source.kind !== "snapshot"
          ? null
          : {
              snapshot: source.save.document.snapshot,
              execution: source.save.document.state.identity.executionId,
            };
      const identity: HostIdentity = {
        runId:
          source.kind === "snapshot"
            ? source.save.document.state.identity.runId
            : crypto.randomUUID(),
        executionId,
        hostSession: crypto.randomUUID(),
        parent,
      };
      const reply = await worker.request({
        kind: "begin",
        bundle: worker.manifest.bundle,
        cells: sourceCells(source),
        identity,
        origin:
          source.kind !== "snapshot"
            ? { kind: "scenario", scenario: source.scenario }
            : await continuationOrigin(source.save, worker.manifest.bundle.id),
      });
      if (!this.mounted) return;
      let view = readView(reply, "began");
      this.replay = replayOf(reply);
      this.definedCells = definedCells(reply);
      this.floorPlanSync.initializeBaseline(source);
      await this.openLivePhysics(worker);
      if (!this.mounted) return;
      view = await this.floorPlanSync.syncInitialIfDirty(source, worker, view);
      if (!this.mounted) return;
      const opened = this.updateSession(
        { kind: "opened", worker, view },
        this.replay === null ? ovenText().running : replayNotice(this.replay),
      );
      if (opened.kind === "refused") return;
      this.agentSurface = new PersistentProductionSurface({
        kind: "execution",
        organisationId:
          this.props.connection.kind === "workspace"
            ? this.props.connection.organisationId
            : "local-workspace",
        identity,
        bundleId: worker.manifest.bundle.id,
        observe: this.agentView.bind(this, worker),
        live: this.agentLive.bind(this),
        faultedAppliances: () => this.state.applianceFaults,
        changed: this.agentChanged.bind(this),
        apply: this.applyAgentControl.bind(this),
      });
      await this.drive(worker);
    } catch (error) {
      // A start that the session left is over: its open passed the time
      // limit, or the run started again. Its fault changes no session.
      if (
        this.session === opening ||
        (started !== null && this.run.worker() === started)
      )
        this.fail(error);
    }
  }

  private agentView(worker: ExecutionWorker): HostView | null {
    if (this.run.worker() !== worker || !this.mounted) return null;
    return this.session.view ?? null;
  }

  private agentLive(): boolean {
    return (
      this.replay?.state !== "replaying" &&
      this.state.observation.kind === "live" &&
      (this.session.kind === "running" || this.session.kind === "settled")
    );
  }

  private agentChanged(): void {
    if (!this.mounted) return;
    if (
      this.agentSurface?.review !== null &&
      this.agentSurface?.review !== undefined &&
      this.state.panel !== "scenario" &&
      this.state.panel !== "inspector"
    ) {
      this.setState({ panel: "scenario" });
      return;
    }
    this.forceUpdate();
  }

  private async proposeChatApplianceRecovery(
    appliance: MorningShiftApplianceCode,
  ): Promise<void> {
    if (this.session.kind === "running") {
      const pausing = this.pause();
      if (pausing.kind === "started") await pausing.done;
    }
    const fault = this.state.applianceFaults[appliance];
    if (fault === undefined || fault.restored) return;
    try {
      const review = await this.agentSurface?.proposeLocalControl({
        kind: "recover-appliance-fault",
        appliance,
        checkpointDigest: fault.checkpointDigest,
      });
      if (review !== undefined && this.mounted) {
        this.setState({
          notice: ovenText().chatProposed(appliance, review.digest.slice(0, 8)),
        });
      }
    } catch (error) {
      this.showError(error, ovenText().chatProposalFailed);
    }
  }

  /** A refusal keeps the proposal, and the person and the agent see it. */
  private async confirmAgentControl(): Promise<void> {
    const surface = this.agentSurface;
    if (surface === null) return;
    try {
      const outcome = await surface.confirm();
      if (outcome.kind === "refused" && this.mounted) {
        this.setState({ notice: outcome.notice });
      }
    } catch (error) {
      this.showError(error, ovenText().proposalNotApplied);
    }
  }

  private discardAgentControl(): void {
    this.agentSurface?.discard();
  }

  /** The control that a person confirmed: refused at once, or started. */
  private applyAgentControl(control: BakeryProductionControl): ControlStart {
    switch (control.kind) {
      case "pause":
        return this.pause();
      case "resume":
        return this.resume();
      case "close-arrivals":
        return this.closeArrivals(control.source);
      case "recover-appliance-fault":
        return this.recoverAppliance(
          control.appliance as MorningShiftApplianceCode,
          control.checkpointDigest,
        );
      case "extend-horizon":
        return this.scenarioControl((view) => ({
          kind: "extend-horizon",
          commandId: crypto.randomUUID(),
          expectedControlRevision: view.controlRevision,
          horizon: control.horizon,
        }));
      case "withhold-resource":
        return this.scenarioControl((view) => ({
          kind: "withhold-resource",
          commandId: crypto.randomUUID(),
          expectedControlRevision: view.controlRevision,
          resource: control.resource,
          interval: control.interval,
        }));
      case "move-equipment":
      case "rotate-equipment": {
        const begun = this.begin(
          "command",
          "settled",
          ovenText().updatingRoutes,
        );
        if (begun.kind === "refused") return this.refuseRun(begun.refusal);
        const { worker, view } = begun;
        const outcome = this.floorPlanSync.applyEquipmentPlacement(
          this.props.source,
          control,
        );
        if (outcome.kind === "blocked") {
          this.updateSession(
            { kind: "end", worker, view, next: "settled" },
            outcome.notice,
          );
          return refusedControl(outcome.notice);
        }
        return {
          kind: "started",
          done: this.syncTravel(worker, view, {
            forceFirstWorker: true,
            expectedControlRevision: view.controlRevision,
            label: outcome.label,
          }),
        };
      }
      default:
        return assertNever(control);
    }
  }

  /** A chat restore: the record changes only on the reply of the engine. */
  private recoverAppliance(
    appliance: MorningShiftApplianceCode,
    checkpointDigest: string,
  ): ControlStart {
    const fault = this.state.applianceFaults[appliance];
    if (
      fault === undefined ||
      fault.restored ||
      fault.checkpointDigest !== checkpointDigest
    ) {
      const notice = ovenText().noFault(appliance);
      this.setState({ notice });
      return refusedControl(
        `Appliance ${appliance} has no fault with this checkpoint to restore.`,
        notice,
      );
    }
    const begun = this.begin("command", "paused", ovenText().restoring);
    if (begun.kind === "refused") return this.refuseRun(begun.refusal);
    return {
      kind: "started",
      done: this.restoreFault(begun.worker, begun.view, appliance),
    };
  }

  private async restoreFault(
    worker: ExecutionWorker,
    view: HostView,
    appliance: MorningShiftApplianceCode,
  ): Promise<ControlOutcome> {
    try {
      const reply = await worker.request({ kind: "state" });
      if (!this.mounted) return CLOSED;
      const confirmed = readView(reply, "state");
      if (
        confirmed.controlRevision !== view.controlRevision ||
        confirmed.time !== view.time
      ) {
        const notice = ovenText().runRefusal.stale;
        this.updateSession(
          { kind: "end", worker, view: confirmed, next: "settled" },
          notice,
        );
        return refusedControl(RUN_REFUSAL_FOR_AGENT.stale, notice);
      }
      this.updateSession({
        kind: "end",
        worker,
        view: confirmed,
        next: "settled",
      });
      this.markRestored(appliance, confirmed.time);
      return APPLIED;
    } catch (error) {
      return this.failControl(error, worker);
    }
  }

  private async drive(worker: ExecutionWorker): Promise<void> {
    while (
      this.mounted &&
      this.session.kind === "running" &&
      this.session.worker === worker
    ) {
      // The engine takes no command while the saved inputs run again.
      const replaying = this.replay?.state === "replaying";
      if (!replaying && this.floorPlanSync.hasReadyPendingSync()) {
        const synced = await this.floorPlanSync.syncPendingBeforeDrive(
          this.props.source,
          worker,
          this.session.view,
        );
        if (synced !== null) {
          const step = this.updateSession(
            { kind: "drove", worker, view: synced.view },
            synced.notice,
          );
          if (step.kind === "refused") return;
          notifySurfaceListeners();
        }
        continue;
      }
      const startedAt = performance.now();
      const station =
        this.livePhysics.kind === "station" ? this.livePhysics : null;
      const reply = await worker.request({
        kind: "drive",
        // Bound the wait for the next control or visible update. Each native
        // operation can now advance 32 steps while other cells hold still.
        turns: station !== null ? portalStationDriveTurns(station) : 32,
        until: this.session.view.horizon,
      });
      if (
        !this.mounted ||
        this.session.kind !== "running" ||
        this.session.worker !== worker
      ) {
        return;
      }
      const view = readView(reply, "drove");
      this.replay = replayOf(reply);
      const notice =
        this.replay !== null && (replaying || this.replay.state === "replaying")
          ? replayNotice(this.replay)
          : null;
      // Execution and artifact delivery continue between disposable previews.
      const now = performance.now();
      if (
        (station === null || portalStationThrottlesPreview(station)) &&
        canAdvance(view) &&
        now - this.lastPreviewAt < 100
      ) {
        if (this.run.send({ kind: "drove", worker, view }).kind === "refused") {
          return;
        }
        continue;
      }
      this.lastPreviewAt = now;
      await this.observePhysics(reply, view);
      const step = this.updateSession(
        { kind: "drove", worker, view },
        notice ??
          (canAdvance(view)
            ? ovenText().running
            : ovenText().runStatus(view.status.kind)),
      );
      if (step.kind === "refused") return;
      if (!canAdvance(view) && view.status.kind === "completed") {
        this.applianceReports.start(view);
      }
      const minBatchMs =
        station !== null ? portalStationMinBatchMs(station) : 0;
      if (minBatchMs > 0 && canAdvance(view)) {
        const remaining = minBatchMs - (performance.now() - startedAt);
        if (remaining > 4) {
          await new Promise((resolve) => setTimeout(resolve, remaining));
        }
      }
    }
  }

  private pause(): ControlStart {
    const begun = this.begin("command", "running", ovenText().pausing);
    if (begun.kind === "refused") return this.refuseRun(begun.refusal);
    return { kind: "started", done: this.pauseRun(begun.worker) };
  }

  private async pauseRun(worker: ExecutionWorker): Promise<ControlOutcome> {
    try {
      const reply = await pauseExecution(worker);
      if (!this.mounted) return CLOSED;
      const paused = readView(
        reply,
        isRecord(reply) && reply.kind === "drove" ? "drove" : "commanded",
      );
      await this.observePhysics(reply, paused);
      if (!this.mounted) return CLOSED;
      if (canAdvance(paused)) {
        const notice = ovenText().notAtBoundary;
        this.updateSession(
          { kind: "end", worker, view: paused, next: "running" },
          notice,
        );
        this.driveOn(worker);
        return refusedControl(
          "The run did not reach a committed boundary and runs on. Pause it again.",
          notice,
        );
      }
      this.updateSession(
        { kind: "end", worker, view: paused, next: "settled" },
        ovenText().atBoundary,
      );
      return APPLIED;
    } catch (error) {
      return this.failControl(error, worker);
    }
  }

  private resume(): ControlStart {
    const begun = this.begin("command", "paused", ovenText().resuming);
    if (begun.kind === "refused") return this.refuseRun(begun.refusal);
    this.applianceReports.cancel();
    this.setState({ inspection: { kind: "empty" } });
    return { kind: "started", done: this.resumeRun(begun.worker) };
  }

  private async resumeRun(worker: ExecutionWorker): Promise<ControlOutcome> {
    try {
      const reply = await worker.request({
        kind: "resume",
        commandId: crypto.randomUUID(),
      });
      if (!this.mounted) return CLOSED;
      const resumed = readView(reply, "commanded");
      await this.observePhysics(reply, resumed);
      if (!this.mounted) return CLOSED;
      this.updateSession(
        { kind: "end", worker, view: resumed, next: "running" },
        ovenText().running,
      );
      this.driveOn(worker);
      return APPLIED;
    } catch (error) {
      return this.failControl(error, worker);
    }
  }

  private closeArrivals(source: string): ControlStart {
    const begun = this.begin("command", "paused", ovenText().closingArrivals);
    if (begun.kind === "refused") return this.refuseRun(begun.refusal);
    return {
      kind: "started",
      done: this.closeArrivalsRun(begun.worker, begun.view, source),
    };
  }

  private async closeArrivalsRun(
    worker: ExecutionWorker,
    view: HostView,
    source: string,
  ): Promise<ControlOutcome> {
    try {
      const reply = await worker.request({
        kind: "close-arrivals",
        commandId: crypto.randomUUID(),
        expectedControlRevision: view.controlRevision,
        source,
      });
      if (!this.mounted) return CLOSED;
      const { view: updated, refusal } = readCommand(reply);
      const notice =
        refusal === null
          ? ovenText().arrivalsClosed
          : ovenText().arrivalsRefused(refusal);
      this.updateSession(
        { kind: "end", worker, view: updated, next: "settled" },
        notice,
      );
      return refusal === null ? APPLIED : engineRefused(refusal, notice);
    } catch (error) {
      const notice =
        error instanceof Error ? error.message : ovenText().arrivalsFailed;
      this.updateSession(
        { kind: "end", worker, view, next: "settled" },
        notice,
      );
      return controlFailed(notice);
    }
  }

  private setObservationSeconds(
    event: React.ChangeEvent<HTMLInputElement>,
  ): void {
    this.setState({ observationSeconds: event.currentTarget.value });
  }

  private applyScenarioControl(
    command: ReviewedScenarioControl | ReviewedRecovery,
  ): ControlStart {
    return this.scenarioControl(() => command);
  }

  /** `build` makes the command from the view at the start of the control. */
  private scenarioControl(
    build: (view: HostView) => ReviewedScenarioControl | ReviewedRecovery,
  ): ControlStart {
    const begun = this.begin("command", "settled", ovenText().applyingScenario);
    if (begun.kind === "refused") return this.refuseRun(begun.refusal);
    return {
      kind: "started",
      done: this.runScenarioControl(
        begun.worker,
        begun.view,
        build(begun.view),
      ),
    };
  }

  private async runScenarioControl(
    worker: ExecutionWorker,
    view: HostView,
    command: ReviewedScenarioControl | ReviewedRecovery,
  ): Promise<ControlOutcome> {
    try {
      const reply = await worker.request(command);
      if (!this.mounted) return CLOSED;
      const { view: updated, refusal } = readCommand(reply);
      const notice =
        refusal === null
          ? ovenText().scenarioAccepted
          : ovenText().scenarioRefused(refusal);
      const moves = canAdvance(updated);
      this.updateSession(
        {
          kind: "end",
          worker,
          view: updated,
          next: moves ? "running" : "settled",
        },
        notice,
      );
      if (moves) this.driveOn(worker);
      return refusal === null ? APPLIED : engineRefused(refusal, notice);
    } catch (error) {
      const notice =
        error instanceof Error ? error.message : ovenText().scenarioFailed;
      this.updateSession(
        { kind: "end", worker, view, next: "settled" },
        notice,
      );
      return controlFailed(notice);
    }
  }

  private returnToLive(): void {
    this.history.returnToLive();
  }

  private observeHistory(): void {
    void this.history.observeHistory();
  }

  private playHistory(rate: number): void {
    this.history.play(rate);
  }

  private pauseHistory(): void {
    this.history.pause();
  }

  private async save(): Promise<void> {
    const begun = this.begin("save", "settled", ovenText().collecting);
    if (begun.kind === "refused") {
      this.refuseRun(begun.refusal);
      return;
    }
    const { worker, view } = begun;
    try {
      const checked = await this.run.readSave(worker, view);
      if (!this.mounted) return;
      const saved = checked.save;
      downloadBakeryFile(
        `production-run-${saved.document.snapshot.slice(0, 12)}.json`,
        exportOvenSave(saved),
      );
      this.updateSession(
        { kind: "end", worker, view, next: "settled" },
        ovenText().downloaded,
      );
    } catch (error) {
      // The other readers of a save also return to the settled run.
      if (error instanceof SaveRefused) {
        this.updateSession(
          { kind: "end", worker, view, next: "settled" },
          ovenText().saveRefused(error.reason),
        );
      } else {
        this.fail(error, worker);
      }
    }
  }

  private changeInspectionNote(
    event: React.ChangeEvent<HTMLTextAreaElement>,
  ): void {
    this.setState({ inspectionNote: event.currentTarget.value });
  }

  private async recordInspection(
    item: InspectionView,
    outcome: "accept" | "reject",
  ): Promise<void> {
    if (item.kind !== "pending" || this.state.inspectionNote.trim() === "") {
      return;
    }
    const begun = this.begin(
      "command",
      "settled",
      ovenText().recordingInspection,
    );
    if (begun.kind === "refused") {
      this.refuseRun(begun.refusal);
      return;
    }
    const { worker, view } = begun;
    try {
      const reply = await worker.request({
        kind: "inspect",
        commandId: crypto.randomUUID(),
        expectedControlRevision: view.controlRevision,
        task: item.task,
        definition: item.definition,
        lots: item.lots,
        outcome,
        note: this.state.inspectionNote,
      });
      const { view: observed, refusal } = readCommand(reply);
      if (refusal !== null) {
        this.updateSession(
          { kind: "end", worker, view: observed, next: "settled" },
          ovenText().inspectionRefused,
        );
        return;
      }
      this.setState({ inspectionNote: "" });
      this.updateSession(
        { kind: "end", worker, view: observed, next: "running" },
        ovenText().inspectionRecorded,
      );
      await this.drive(worker);
    } catch (error) {
      this.fail(error, worker);
    }
  }

  render(): React.ReactNode {
    const source = this.props.source;
    const hasPhysics = sourceCells(source).some(hasRobotFixture);
    const { session, notice, observation, panel } = this.state;
    const view = session.view;
    const replay = replayView(
      source,
      session.kind !== "review",
      this.replay,
      this.state.replayReviewed,
    );
    const display = observation.kind === "ready" ? observation.view : view;
    const physics =
      observation.kind === "ready"
        ? observation.physics
        : this.state.livePhysics;
    const live = observation.kind === "live";
    const scenario = sourceScenario(source);
    const worker = this.run.worker();
    const result =
      !live || view === undefined || worker === null
        ? null
        : factoryResult(scenario, worker.manifest.bundle.id, view);
    const stations = factoryStationsForScenario(scenario);
    const usesFactoryFloorSplit =
      stations !== null ||
      sourceCells(source).length > 1 ||
      source.kind === "snapshot";
    const { appliances, cobotTransfers } = projectShiftTelemetry(
      scenario,
      display,
      physics,
      this.state.applianceFaults,
      stations,
    );
    const report =
      observation.kind === "ready"
        ? observation.view.results
        : view?.production.kind === "available"
          ? view.production
          : null;
    const selected =
      display?.logistics.kind === "available"
        ? display.logistics.tasks.find(
            matchesTask.bind(null, this.state.selectedTask),
          )
        : undefined;
    const activeAtRisk = activeApplianceAtRisk(this.state.applianceReport);
    const review = this.agentSurface?.review ?? null;
    const text = ovenText();
    const recipe = RECIPE_MESSAGES[portalLanguage()];

    return (
      <section
        ref={this.workspace}
        className="production-workspace persistent-production"
        aria-label={recipe.workspace.label}
        data-lifecycle={session.kind}
        data-surface={this.state.surface}
      >
        <OvenFactoryCanvas
          surface={this.state.surface}
          sessionKind={session.kind}
          hasPhysics={hasPhysics}
          stations={stations}
          display={display}
          physics={physics}
          observationKind={observation.kind}
          appliances={appliances}
          cobotTransfers={cobotTransfers}
          selectedTask={this.state.selectedTask}
          selectedCell={this.state.selectedCell}
          onSelectFactoryCell={this.selectFactoryCell.bind(this)}
          onSelectTask={this.selectTask.bind(this)}
        />
        <FactoryToolbar<Panel>
          close={this.backToRecipes.bind(this)}
          title={
            source.kind === "definition" ? source.definition.name : source.name
          }
          surface={this.state.surface}
          allowSplit={!usesFactoryFloorSplit}
          select={this.chooseSurface.bind(this)}
          panels={DETAIL_PANELS.map((id) => ({ id, label: panelTitle(id) }))}
          open={panel}
          toggle={this.togglePanel.bind(this)}
          save={{
            id: "save",
            verified: this.props.saveStatus.kind === "verified",
          }}
        />
        <aside
          className="production-panel factory-drawer"
          aria-label={recipe.workspace.detailsLabel}
          hidden={panel === null}
        >
          <FactoryDrawerHeading
            title={
              panel === null
                ? SIMULATOR_WORDS[portalLanguage()].details
                : panelTitle(panel)
            }
            close={this.closePanel.bind(this)}
          />
          <div hidden={panel !== "save"}>
            <p>{text.saveHint}</p>
            <p role="status">{notice}</p>
            {this.props.connection.kind === "workspace" && (
              <section aria-label={text.sharedRuns}>
                <h4>{text.saveToWorkspace}</h4>
                <WorkspaceRunsPanel
                  connection={this.props.connection}
                  kind="persistent-production"
                  source={this.sharedSaveSource()}
                  proposal={null}
                  saveStatus={this.props.saveStatus}
                  saveChanged={this.props.saveChanged}
                  open={null}
                />
              </section>
            )}
            <button
              disabled={!live || session.kind !== "settled"}
              onClick={this.save.bind(this)}
            >
              {text.downloadSave}
            </button>
            <p>{text.downloadNote}</p>
          </div>
          <OvenScenarioPanel
            panel={panel}
            source={source}
            scenario={scenario}
            notice={notice}
            live={live}
            session={session}
            view={view}
            review={review}
            onConfirmAgent={this.confirmAgentControl.bind(this)}
            onDiscardAgent={this.discardAgentControl.bind(this)}
            onCloseArrivals={this.closeArrivals.bind(this)}
            onApplyScenarioControl={this.applyScenarioControl.bind(this)}
          />
          <OvenResultsPanel
            panel={panel}
            scenario={scenario}
            comparisons={this.props.comparisons}
            result={result}
            view={view}
            display={display}
            observation={observation}
            live={live}
            report={report}
            applianceReport={this.state.applianceReport}
            applianceFeedback={
              this.state.applianceReport.kind === "ready"
                ? (applyApplianceFeedbackToSource(
                    source,
                    this.state.applianceReport.report,
                  )?.feedback ?? null)
                : null
            }
            selectedTask={this.state.selectedTask}
            onCaptureComparison={this.props.captureComparison}
            onClearComparisons={this.props.clearComparisons}
            onSelectTask={this.selectTask.bind(this)}
            onRerunApplianceReport={this.rerunApplianceReport.bind(this)}
            onApplyApplianceFeedback={
              this.props.replaceSource === undefined
                ? undefined
                : this.applyApplianceFeedback.bind(this)
            }
          />
          {display !== undefined && (
            <OvenLogisticsPanel
              panel={panel}
              scenario={scenario}
              source={source}
              session={session}
              view={view}
              display={display}
              live={live}
              selectedTask={this.state.selectedTask}
              activeAtRisk={activeAtRisk}
              inspectionNote={this.state.inspectionNote}
              onSelectTask={this.selectTask.bind(this)}
              onReviewRecovery={this.reviewRecovery.bind(this)}
              onChangeInspectionNote={this.changeInspectionNote.bind(this)}
              onRecordInspection={this.recordInspection.bind(this)}
            />
          )}
          {view !== undefined && display !== undefined && (
            <>
              <OvenHistoryPanel
                panel={panel}
                live={live}
                session={session}
                view={view}
                display={display}
                observation={observation}
                observationSeconds={this.state.observationSeconds}
                selectedTask={this.state.selectedTask}
                onSetObservationSeconds={this.setObservationSeconds.bind(this)}
                onObserveHistory={this.observeHistory.bind(this)}
                onReturnToLive={this.returnToLive.bind(this)}
                onPlayHistory={this.playHistory.bind(this)}
                onPauseHistory={this.pauseHistory.bind(this)}
                onSelectTask={this.selectTask.bind(this)}
              />
              <OvenInspectorPanel
                panel={panel}
                live={live}
                hasPhysics={hasPhysics}
                source={source}
                scenario={scenario}
                session={session}
                view={view}
                display={display}
                review={review}
                selectedCell={this.state.selectedCell}
                selectedTask={this.state.selectedTask}
                selected={selected}
                activeAtRisk={activeAtRisk}
                appliances={appliances}
                cobotTransfers={cobotTransfers}
                inspection={this.state.inspection}
                inspectionCell={this.state.inspectionCell}
                inspectionSeconds={this.state.inspectionSeconds}
                inspectionNote={this.state.inspectionNote}
                onConfirmAgent={this.confirmAgentControl.bind(this)}
                onDiscardAgent={this.discardAgentControl.bind(this)}
                onSelectTask={this.selectTask.bind(this)}
                onInjectFault={this.injectApplianceFault.bind(this)}
                onRestoreCheckpoint={this.restoreApplianceCheckpoint.bind(this)}
                onProposeChatRecovery={this.proposeChatApplianceRecovery.bind(
                  this,
                )}
                onChangeInspectionNote={this.changeInspectionNote.bind(this)}
                onRecordInspection={this.recordInspection.bind(this)}
                onInspectPhysics={this.inspectPhysics.bind(this)}
                onChooseInspectionCell={this.chooseInspectionCell.bind(this)}
                onSetInspectionSeconds={this.setInspectionSeconds.bind(this)}
                onInspectCellPhysics={this.inspectCellPhysics.bind(this)}
                onClosePhysicsInspection={this.closePhysicsInspection.bind(
                  this,
                )}
              />
            </>
          )}
        </aside>
        <OvenWorkflowCanvas
          surface={this.state.surface}
          graphSource={
            source.kind !== "snapshot" ? this.recipeSource(source) : null
          }
          display={display}
          selectedTask={this.state.selectedTask}
          activeAtRisk={activeAtRisk}
          onSelectTask={this.selectTask.bind(this)}
        />
        <OvenWorkspaceFooter
          source={source}
          session={session}
          view={view}
          display={display}
          live={live}
          panel={panel}
          timeline={this.state.timeline}
          notice={notice}
          replay={replay}
          replayReport={this.replay}
          hasReview={review !== null}
          report={report}
          selectedTask={this.state.selectedTask}
          activeAtRisk={activeAtRisk}
          onStart={this.start.bind(this)}
          onPause={this.pause.bind(this)}
          onResume={this.resume.bind(this)}
          onRestart={this.restart.bind(this)}
          onReviewAttention={this.reviewAttention.bind(this)}
          onSelectTask={this.selectTask.bind(this)}
          onTogglePanel={this.togglePanel.bind(this)}
          onReturnToLive={this.returnToLive.bind(this)}
          onToggleTimeline={this.toggleTimeline.bind(this)}
        />
      </section>
    );
  }
}
