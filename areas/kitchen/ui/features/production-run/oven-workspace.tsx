import { History } from "lucide-react";
import { reportBakeryShift } from "@kiji-kinetics/production-simulation/recipes/bakery/shift-report";
import { Select } from "@kiji-kinetics/ui/select";
import {
  describePortalStationSource,
  initialPortalStation,
  isPortalStationCell,
  observePortalStation,
  openPortalStation,
  portalStationDriveTurns,
  portalStationMinBatchMs,
  portalStationThrottlesPreview,
  renderPortalStation,
  type LiveStationState,
} from "./station-registry";
import { FactoryPhysicsView } from "./factory-physics-view";
import {
  PersistentProductionSurface,
  productionControlDescription,
  refusedControl,
  type ControlOutcome,
  type ControlRefused,
  type ControlStart,
} from "./persistent-production-surface";
import type { BakeryProductionControl } from "@kiji-kinetics/bakery-model/bakery-surface";
import type { HostIdentity } from "@kiji-kinetics/production-simulation";
import { ProductionResults } from "./production-results";
import { ProductionControls } from "./production-controls";
import {
  ProductionRecoveryControls,
  type ReviewedRecovery,
} from "./production-recovery-controls";
import {
  ProductionScenarioControls,
  type ReviewedScenarioControl,
} from "./production-scenario-controls";
import React from "react";
import { teaStrainTiming } from "@kiji-kinetics/production-simulation/recipes/bakery/tea-process";
import {
  parseObservationView,
  type ObservationView,
  readCellPhysicsViews,
  type HostView,
  type InspectionView,
  type ReplayReport,
} from "@kiji-kinetics/production-simulation";
import { assertNever, isRecord } from "@kiji-kinetics/std";
import type { StrictUnion } from "@kiji-kinetics/type-utils";
import type { ExecutionWorker } from "./execution-client";
import {
  continuationOrigin,
  definedCells,
  replayNotice,
  replayOf,
  replayText,
  replayView,
  reviewNotice,
} from "./saved-run-continuation";
import {
  exportOvenSave,
  type OvenRunSource,
} from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { downloadBakeryFile } from "../shared/file-download";
import { FactoryOverview } from "./factory-overview";
import {
  FactoryComparison,
  factoryResult,
  type FactoryResult,
} from "./factory-comparison";
import { OvenLogistics, SelectedOvenTask, seconds } from "./oven-logistics";
import { OvenStorageHistory } from "./oven-storage-history";
import { MaterialStorageHistory } from "./material-storage-history";
import { OvenResourceHistory } from "./oven-resource-history";
import { OvenSchedulingHistory } from "./oven-scheduling-history";
import { physicsEvidenceVisible } from "@kiji-kinetics/production-simulation/runs/physics-evidence";
import { OvenTaskViews } from "./oven-task-views";
import type { RecipeGraphSource } from "./recipe-graph";
import { RecipeWorkflowGraph } from "./recipe-workflow-graph";
import {
  FactoryDrawerHeading,
  FactoryToolbar,
} from "./shared/recipe-workspace";
import { RunStatus } from "./recipe-run-footer";
import { OvenPhysicsView } from "./oven-physics-view";
import {
  OvenRecordings,
  ovenRecordingArchive,
} from "@kiji-kinetics/production-simulation/runs/oven-recordings";
import {
  readOvenScene,
  readOvenLiveFrame,
  type OvenLiveFrame,
  withOvenCommittedAt,
  ovenOperation,
} from "@kiji-kinetics/production-simulation/runs/oven-live-physics";
import type {
  PersistentPhysicsScene,
  PersistentCell,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import {
  RecipeSplitDivider,
  RunIcon,
  TimelineLabel,
  type RecipeSurface,
} from "./recipe-workflow";
import "./oven-workspace.css";
import { ProductionOverview } from "./production-overview";
import { StationDetails, WaitExplanationView } from "./wait-explanation-view";
import {
  factoryStationsForScenario,
  financierStation,
  isPieScenario,
} from "./factory-places";
import {
  createApplianceFaultRecord,
  synchronizeCobotTransfers,
  synchronizeMorningShiftAppliances,
  type ApplianceFaultRecord,
  type MorningShiftApplianceCode,
} from "./morning-shift-appliances";
import {
  WorkspaceRunsPanel,
  type WorkspaceRunSaveChanged,
  type PersistentSaveSource,
} from "../workflow-simulator/workspace-runs-panel";
import { preparePersistentWorkspaceRun } from "../workflow-simulator/workspace-runs-api";
import type {
  SimulatorConnection,
  WorkspaceRunSaveStatus,
} from "../workflow-simulator/simulator-state";
import { notifySurfaceListeners } from "@kiji-kinetics/area-kitchen-contract/ui/features/bakery-surface-registry";
import type { ApplianceTaskRisk } from "@kiji-kinetics/production-simulation/recipes/bakery/appliance-execution";
import { FloorPlanTravelSync } from "./floor-plan-travel-sync";
import {
  applianceBindingsFromLogistics,
  espressoVariantForScenario,
  runPortalApplianceReport,
  type ApplianceReportState,
} from "./recipe-appliance-report";
import {
  canAdvance,
  pauseExecution,
  readCommand,
  readView,
  RunSessionHost,
  RUN_REFUSAL_FOR_AGENT,
  SaveRefused,
  type RunDisplay,
  type RunEvent,
  type RunNeed,
  type RunRefusal,
  type RunSession,
  type RunStep,
  type SavedSource,
} from "./run-session";
import { ovenText } from "./oven-messages";
import { RECIPE_MESSAGES } from "./recipe-messages";
import { SIMULATOR_WORDS } from "../shared/simulator-words";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

type Props = Readonly<{
  source: OvenRunSource;
  comparisons: readonly FactoryResult[];
  captureComparison(result: FactoryResult): void;
  clearComparisons(): void;
  connection: SimulatorConnection;
  saveStatus: WorkspaceRunSaveStatus;
  saveChanged: WorkspaceRunSaveChanged;
  close(): void;
}>;
type Inspection = StrictUnion<
  | Readonly<{ kind: "empty" | "loading" }>
  | Readonly<{ kind: "unavailable"; message: string }>
  | Readonly<{ kind: "ready"; playback: OvenLiveFrame }>
>;
type LivePhysics = StrictUnion<
  | LiveStationState
  | Readonly<{ kind: "empty" }>
  | Readonly<{ kind: "unavailable"; message: string }>
  | Readonly<{
      kind: "observing";
      cells: readonly Readonly<{
        scene: PersistentPhysicsScene;
        frame: OvenLiveFrame | null;
      }>[];
    }>
>;
type HistoryPlayback = StrictUnion<
  | Readonly<{ kind: "paused" }>
  | Readonly<{ kind: "playing"; rate: number; from: number; startedAt: number }>
>;
type Observation = StrictUnion<
  | Readonly<{ kind: "live" | "loading" }>
  | Readonly<{ kind: "unavailable"; message: string }>
  | Readonly<{
      kind: "ready";
      view: ObservationView;
      physics: LivePhysics;
      playback: HistoryPlayback;
    }>
>;

type Panel =
  "scenario" | "logistics" | "results" | "inspector" | "save" | "history";

const DETAIL_PANELS = [
  "scenario",
  "logistics",
  "results",
  "inspector",
] as const satisfies readonly Panel[];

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
function finished(view: HostView): boolean {
  return (
    view.status.kind === "completed" ||
    view.status.kind === "blocked" ||
    view.status.kind === "stopped-at-limit"
  );
}

function initialLivePhysics(source: OvenRunSource): LivePhysics {
  return initialPortalStation(sourceCells(source)) ?? { kind: "empty" };
}

function initialSurface(source: OvenRunSource): RecipeSurface {
  return sourceCells(source).length > 0 ||
    factoryStationsForScenario(sourceScenario(source)) !== null
    ? "factory"
    : "workflow";
}

const NO_STAGES: readonly [] = [];
function ignoreSeek(): void {}

function sourceScenario(source: OvenRunSource) {
  return source.kind === "snapshot"
    ? source.save.document.state.definition.scenario
    : source.scenario;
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
  private observationRequest = 0;
  private playbackTimer: ReturnType<typeof setTimeout> | null = null;
  private applianceAbort: { aborted: boolean } | null = null;
  private applianceRunKey: string | null = null;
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
    this.cancelApplianceReport(false);
    this.floorPlanSync.dispose();
    this.agentSurface?.close();
    this.agentSurface = null;
    this.clearPlaybackTimer();
    this.run.close();
  }

  private cancelApplianceReport(resetState = true): void {
    if (this.applianceAbort !== null) {
      this.applianceAbort.aborted = true;
      this.applianceAbort = null;
    }
    this.applianceRunKey = null;
    if (
      resetState &&
      this.mounted &&
      this.state.applianceReport.kind !== "idle"
    ) {
      this.setState({ applianceReport: { kind: "idle" } });
    }
  }

  private startApplianceReport(view: HostView, force = false): void {
    if (!this.mounted || view.status.kind !== "completed") return;
    if (view.logistics.kind !== "available") {
      this.setState({ applianceReport: { kind: "not-applicable" } });
      return;
    }
    const key = `${view.time}/${view.controlRevision}/${view.events}`;
    if (!force && this.applianceRunKey === key) return;
    const scenario = sourceScenario(this.props.source);
    const { scheduledTasks, bindings } = applianceBindingsFromLogistics(
      scenario,
      view.logistics,
      espressoVariantForScenario(scenario),
    );
    if (bindings.length === 0) {
      this.applianceRunKey = key;
      this.setState({ applianceReport: { kind: "not-applicable" } });
      return;
    }
    if (this.applianceAbort !== null) {
      this.applianceAbort.aborted = true;
    }
    const signal = { aborted: false };
    this.applianceAbort = signal;
    this.applianceRunKey = key;
    const partialRisks = new Map<string, ApplianceTaskRisk>();
    this.setState({
      applianceReport: {
        kind: "running",
        completed: 0,
        total: bindings.length,
        partialRisks: new Map(),
      },
    });
    void runPortalApplianceReport({
      runId: scenario.id,
      bindings,
      scheduledTasks,
      signal,
      onProgress: (completed, total, _record, risk) => {
        if (!this.mounted || signal.aborted) return;
        if (risk !== null) partialRisks.set(risk.taskId, risk);
        if (completed === total || completed % 4 === 0 || risk !== null) {
          this.setState({
            applianceReport: {
              kind: "running",
              completed,
              total,
              partialRisks: new Map(partialRisks),
            },
          });
        }
      },
    }).then(
      (result) => {
        if (!this.mounted || signal.aborted) return;
        this.applianceAbort = null;
        this.setState({
          applianceReport: {
            kind: "ready",
            report: result.report,
            atRisk: result.atRisk,
          },
        });
      },
      (error: unknown) => {
        if (!this.mounted || signal.aborted) return;
        this.applianceAbort = null;
        this.setState({
          applianceReport: {
            kind: "failed",
            message:
              error instanceof Error
                ? error.message
                : ovenText().applianceCheckFailed,
          },
        });
      },
    );
  }

  private rerunApplianceReport(): void {
    if (this.session.kind !== "settled") return;
    this.startApplianceReport(this.session.view, true);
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
    this.cancelApplianceReport();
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
    if (this.state.selectedTask !== task)
      this.setState({
        selectedTask: task,
        selectedCell: null,
        panel: "inspector",
        inspection: { kind: "empty" },
      });
    else this.setState({ panel: "inspector" });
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
    if (this.mounted)
      this.setState({
        notice: error instanceof Error ? error.message : fallback,
      });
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
    )
      return null;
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
    if (begun.kind === "refused")
      throw new Error(this.refuseRun(begun.refusal).notice);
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
    const source = this.props.source;
    const cells = this.definedCells ?? sourceCells(source);
    if (cells.length === 0) return;
    try {
      const station = await openPortalStation(worker, cells);
      if (station !== null) {
        this.setLivePhysics(station);
        return;
      }
      const observed = [];
      for (const cell of cells) {
        const scene = readOvenScene(
          cell,
          await worker.request({ kind: "scene", cell: cell.cellId }),
        );
        // A replayed run has a new recording. The saved one shows another build.
        const frame =
          source.kind === "snapshot" && this.replay === null
            ? await this.recordings.latest(
                ovenRecordingArchive(source.save),
                scene,
                source.save.document.state.position.time,
              )
            : null;
        observed.push({ scene, frame });
      }
      this.setLivePhysics({ kind: "observing", cells: observed });
      if (this.mounted)
        this.setState({ inspectionCell: cells[0]?.cellId ?? "" });
    } catch (error) {
      this.setLivePhysics({
        kind: "unavailable",
        message:
          error instanceof Error
            ? error.message
            : ovenText().livePhysicsUnavailable,
      });
    }
  }

  private async observePhysics(reply: unknown, view: HostView): Promise<void> {
    const live = this.livePhysics;
    if (live.kind !== "observing" && live.kind !== "station") return;
    try {
      if (!isRecord(reply) || reply.physics === undefined)
        throw new Error(ovenText().noLiveObservations);
      const observations = readCellPhysicsViews(reply.physics, view.time);
      if (live.kind === "station") {
        const next = await observePortalStation(observations, live);
        if (next !== null) this.setLivePhysics(next);
        return;
      }

      const cells = [];
      for (const cell of live.cells) {
        const previous = cell.frame;
        if (previous !== null && view.time < previous.committedAt) return;
        let frame =
          previous === null ? null : withOvenCommittedAt(previous, view.time);
        for (const observation of observations) {
          if (
            observation.kind === "unavailable" ||
            observation.cell !== cell.scene.cell.cellId
          )
            continue;
          frame = await readOvenLiveFrame(cell.scene, observation, view.time);
          if (previous !== null && frame.at < previous.at)
            throw new Error(
              "The live recording moved behind its accepted cursor.",
            );
        }
        cells.push({ scene: cell.scene, frame });
      }
      this.setLivePhysics({ kind: "observing", cells });
    } catch (error) {
      this.setLivePhysics({
        kind: "unavailable",
        message:
          error instanceof Error
            ? error.message
            : ovenText().liveObservationUnavailable,
      });
    }
  }

  private chooseInspectionCell(cell: string | null): void {
    if (cell === null) return;
    this.setState({
      inspectionCell: cell,
      inspection: { kind: "empty" },
    });
  }

  private liveCell(
    cell: Readonly<{
      scene: PersistentPhysicsScene;
      frame: OvenLiveFrame | null;
    }>,
  ): React.ReactNode {
    return (
      <div key={cell.scene.cell.cellId} data-live-cell={cell.scene.cell.cellId}>
        {cell.frame === null ? (
          <p>{ovenText().waitingForSample(cell.scene.cell.cellId)}</p>
        ) : (
          <OvenPhysicsView
            kind={
              this.state.observation.kind === "ready" ? "observation" : "live"
            }
            playback={cell.frame}
            select={this.selectTask.bind(this)}
          />
        )}
      </div>
    );
  }

  /** The banner opens its panel; the person has then seen the replay. */
  private reviewAttention(panel: Panel): void {
    if (this.replay !== null && this.replay.state !== "replaying")
      this.setState({ replayReviewed: true });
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
    )
      return;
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

  private primaryControl(): React.ReactNode {
    const live = this.state.observation.kind === "live";
    const text = ovenText();
    const control = RECIPE_MESSAGES[portalLanguage()].control;
    switch (this.state.session.kind) {
      case "review":
        return (
          <button
            className="production-primary"
            onClick={this.start.bind(this)}
          >
            <RunIcon action="start" />
            {this.props.source.kind === "snapshot"
              ? text.continueSaved
              : control.start}
          </button>
        );
      case "running":
        if (this.replay?.state === "replaying")
          return <button disabled>{text.replaying}</button>;
        return (
          <button
            className="production-primary"
            onClick={this.pause.bind(this)}
          >
            <RunIcon action="pause" />
            {control.pause}
          </button>
        );
      case "settled":
        if (this.state.session.view.status.kind === "completed")
          return (
            <button
              className="production-primary"
              disabled={!live}
              onClick={this.restart.bind(this)}
            >
              <RunIcon action="again" />
              {control.again}
            </button>
          );
        return (
          <button
            className="production-primary"
            disabled={!live || this.state.session.view.status.kind !== "paused"}
            onClick={this.resume.bind(this)}
          >
            <RunIcon action="start" />
            {control.resume}
          </button>
        );
      case "opening":
        return <button disabled>{text.openingFactory}</button>;
      case "commanding":
        return <button disabled>{text.applyingChange}</button>;
      case "saving":
        return <button disabled>{text.preparingSave}</button>;
      case "failed":
        return (
          <button
            className="production-primary"
            disabled={!live}
            onClick={this.restart.bind(this)}
          >
            <RunIcon action="again" />
            {control.again}
          </button>
        );
      default:
        return assertNever(this.state.session);
    }
  }

  private restart(): void {
    if (this.state.observation.kind !== "live") return;
    if (this.run.send({ kind: "restart" }).kind === "refused") return;
    this.clearPlaybackTimer();
    this.cancelApplianceReport();
    this.observationRequest += 1;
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
    )
      return;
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
      const scene = this.inspectionScene(this.state.inspectionCell);
      const playback = await this.recordings.latest(
        ovenRecordingArchive(source.save),
        scene,
        requested,
      );
      if (playback === null)
        throw new Error("This time has no accepted physics recording.");
      if (this.mounted)
        this.setState({ inspection: { kind: "ready", playback } });
    } catch (error) {
      if (this.mounted)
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
    this.updateSession(
      { kind: "end", worker, view, next: "settled" },
      "Cell inspection reads accepted recordings only.",
    );
  }

  private inspectionScene(cellId: string): PersistentPhysicsScene {
    if (this.livePhysics.kind === "observing")
      for (const cell of this.livePhysics.cells)
        if (cell.scene.cell.cellId === cellId) return cell.scene;
    throw new Error("The selected cell has no available scene.");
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
      const scene = this.inspectionScene(operation.cell);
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
    )
      return;
    this.agentSurface?.close();
    this.agentSurface = null;
    this.replay = null;
    this.definedCells = null;
    this.setState({ replayReviewed: false });
    try {
      const source = this.props.source;
      // One engine runs each source. It defines a cell of another build
      // again, and it runs the inputs of a save of another build again.
      // The session owns the worker: a closed page or a fault ends it.
      const worker = await this.run.openWorker();
      if (worker === null) return;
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
      if (outcome.kind === "refused" && this.mounted)
        this.setState({ notice: outcome.notice });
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
      )
        return;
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
        if (this.run.send({ kind: "drove", worker, view }).kind === "refused")
          return;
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
      if (!canAdvance(view) && view.status.kind === "completed")
        this.startApplianceReport(view);
      const minBatchMs =
        station !== null ? portalStationMinBatchMs(station) : 0;
      if (minBatchMs > 0 && canAdvance(view)) {
        const remaining = minBatchMs - (performance.now() - startedAt);
        if (remaining > 4)
          await new Promise((resolve) => setTimeout(resolve, remaining));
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
    this.cancelApplianceReport();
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
    this.clearPlaybackTimer();
    this.observationRequest += 1;
    this.setState(
      {
        observation: { kind: "live" },
        inspection: { kind: "empty" },
      },
      () => {
        if (
          this.floorPlanSync.hasReadyPendingSync() &&
          this.session.kind === "settled"
        ) {
          this.flushSettledFloorPlanSync();
        }
      },
    );
  }

  private async observeHistory(): Promise<void> {
    if (this.session.kind !== "settled") return;
    const { view } = this.session;
    this.clearPlaybackTimer();
    this.observationRequest += 1;
    const at = Math.round(Number(this.state.observationSeconds) * 1e6);
    if (
      !Number.isSafeInteger(at) ||
      at < 0 ||
      at > view.time ||
      at % 2000 !== 0
    ) {
      this.setState({
        observation: {
          kind: "unavailable",
          message: ovenText().gridTime,
        },
      });
      return;
    }
    this.setState({
      observation: { kind: "loading" },
      inspection: { kind: "empty" },
      selectedTask: null,
      selectedCell: null,
    });
    await this.readObservation(at, { kind: "paused" });
  }

  private clearPlaybackTimer(): void {
    if (this.playbackTimer !== null) clearTimeout(this.playbackTimer);
    this.playbackTimer = null;
  }

  private playHistory(rate: number): void {
    const observation = this.state.observation;
    if (observation.kind !== "ready" || this.session.kind !== "settled") return;
    this.clearPlaybackTimer();
    this.observationRequest += 1;
    this.setState(
      {
        observation: {
          kind: "ready",
          view: observation.view,
          physics: observation.physics,
          playback: {
            kind: "playing",
            rate,
            from: observation.view.time,
            startedAt: performance.now(),
          },
        },
      },
      this.schedulePlayback.bind(this),
    );
  }

  private pauseHistory(): void {
    this.clearPlaybackTimer();
    this.observationRequest += 1;
    const observation = this.state.observation;
    if (observation.kind !== "ready") return;
    this.setState({
      observation: {
        kind: "ready",
        view: observation.view,
        physics: observation.physics,
        playback: { kind: "paused" },
      },
    });
  }

  private schedulePlayback(): void {
    this.clearPlaybackTimer();
    if (
      this.mounted &&
      this.state.observation.kind === "ready" &&
      this.state.observation.playback.kind === "playing"
    )
      this.playbackTimer = setTimeout(this.advancePlayback.bind(this), 200);
  }

  private async advancePlayback(): Promise<void> {
    const observation = this.state.observation;
    if (
      !this.mounted ||
      observation.kind !== "ready" ||
      observation.playback.kind !== "playing" ||
      this.session.kind !== "settled"
    )
      return;
    const playback = observation.playback;
    const elapsed =
      (performance.now() - playback.startedAt) * 1000 * playback.rate;
    const at = Math.min(
      this.session.view.time,
      Math.floor((playback.from + elapsed) / 2000) * 2000,
    );
    await this.readObservation(
      at,
      at === this.session.view.time ? { kind: "paused" } : playback,
    );
  }

  private async readObservation(
    at: number,
    playback: HistoryPlayback,
  ): Promise<void> {
    if (this.session.kind !== "settled") return;
    const { worker, view } = this.session;
    const request = ++this.observationRequest;
    try {
      const reply = await worker.request({ kind: "observe", at });
      if (!isRecord(reply) || reply.kind !== "observed")
        throw new Error(ovenText().noHistory);
      const checked = parseObservationView(reply.observation);
      if (!checked.ok || checked.value.time !== at)
        throw new Error(
          "The retained execution returned an invalid observation.",
        );
      let physics: LivePhysics =
        this.livePhysics.kind === "station"
          ? {
              kind: "unavailable",
              message: ovenText().historyOnly,
            }
          : { kind: "empty" };
      if (this.livePhysics.kind === "observing") {
        const saved = await this.run.readSave(worker, view);
        const cells = [];
        for (const cell of this.livePhysics.cells) {
          const frame = await this.recordings.latest(
            ovenRecordingArchive(saved.save),
            cell.scene,
            at,
          );
          cells.push({
            scene: cell.scene,
            frame: frame === null ? null : withOvenCommittedAt(frame, at),
          });
        }
        physics = { kind: "observing", cells };
      }
      if (this.mounted && request === this.observationRequest)
        this.setState(
          {
            observation: {
              kind: "ready",
              view: checked.value,
              physics,
              playback,
            },
            observationSeconds: String(at / 1e6),
          },
          this.schedulePlayback.bind(this),
        );
    } catch (error) {
      if (this.mounted && request === this.observationRequest)
        this.setState({
          observation: {
            kind: "unavailable",
            message:
              error instanceof Error ? error.message : ovenText().historyFailed,
          },
        });
    }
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
      if (error instanceof SaveRefused)
        this.updateSession(
          { kind: "end", worker, view, next: "settled" },
          ovenText().saveRefused(error.reason),
        );
      else this.fail(error, worker);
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
    if (item.kind !== "pending" || this.state.inspectionNote.trim() === "")
      return;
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

  private inspectionRow(item: InspectionView): React.ReactNode {
    const text = ovenText();
    return (
      <li
        key={item.task}
        data-inspection-task={item.task}
        data-inspection-state={item.kind}
      >
        <strong>{inspectionTitle(item.task)}</strong>
        {this.teaTiming(item.task)}
        {item.kind === "recorded" ? (
          <p>
            {text.outcome[item.outcome]}: {item.note}
          </p>
        ) : (
          <div>
            <p>{text.held}</p>
            <button
              disabled={
                this.session.kind !== "settled" ||
                this.state.inspectionNote.trim() === ""
              }
              onClick={this.recordInspection.bind(this, item, "accept")}
            >
              {text.accept}
            </button>
            <button
              disabled={
                this.session.kind !== "settled" ||
                this.state.inspectionNote.trim() === ""
              }
              onClick={this.recordInspection.bind(this, item, "reject")}
            >
              {text.reject}
            </button>
          </div>
        )}
      </li>
    );
  }

  private teaTiming(task: string): React.ReactNode {
    if (!task.endsWith("/inspect-strained-tea")) return null;
    if (
      this.session.kind !== "settled" &&
      this.session.kind !== "commanding" &&
      this.session.kind !== "running" &&
      this.session.kind !== "saving"
    )
      return null;
    const source = this.props.source;
    const scenario =
      source.kind === "snapshot"
        ? source.save.document.state.definition.scenario
        : source.scenario;
    if (
      scenario.id !== "ginger-black-tea" &&
      scenario.id !== "ginger-milk-tea" &&
      scenario.id !== "mixed-tea" &&
      scenario.id !== "bakery-shift"
    )
      return null;
    const timing = teaStrainTiming(
      scenario,
      this.session.view.resourceHistory,
      task,
    );
    const text = ovenText();
    const disposition = task.startsWith("milk-tea-batches#")
      ? text.milkDisposition
      : text.teaDisposition;
    switch (timing.kind) {
      case "unavailable":
        return <p>{text.strainUnavailable}</p>;
      case "on-time":
        return <p>{text.strainOnTime(disposition)}</p>;
      case "late":
        return (
          <p role="status">
            {text.strainLate(timing.lateSeconds, disposition)}
          </p>
        );
      default:
        return assertNever(timing);
    }
  }

  private inspections(view: HostView): React.ReactNode {
    if (view.inspections.length === 0) return null;
    const text = ovenText();
    return (
      <section aria-label={text.inspections}>
        <h3>{text.inspections}</h3>
        <label>
          {text.inspectionNote}
          <textarea
            aria-label={text.inspectionNote}
            value={this.state.inspectionNote}
            maxLength={1000}
            onChange={this.changeInspectionNote.bind(this)}
          />
        </label>
        <ul>{view.inspections.map(this.inspectionRow.bind(this))}</ul>
      </section>
    );
  }

  render(): React.ReactNode {
    const hasPhysics = sourceCells(this.props.source).some(hasRobotFixture);
    const { session, notice } = this.state;
    const source = this.props.source;
    const view = session.view;
    const replay = replayView(
      source,
      session.kind !== "review",
      this.replay,
      this.state.replayReviewed,
    );
    const observation = this.state.observation;
    const display = observation.kind === "ready" ? observation.view : view;
    const physics =
      observation.kind === "ready"
        ? observation.physics
        : this.state.livePhysics;
    const live = observation.kind === "live";
    const scenario =
      source.kind === "snapshot"
        ? source.save.document.state.definition.scenario
        : source.scenario;
    const worker = this.run.worker();
    const result =
      !live || view === undefined || worker === null
        ? null
        : factoryResult(scenario, worker.manifest.bundle.id, view);
    const stations = factoryStationsForScenario(scenario);
    const usesFactoryFloorSplit =
      stations !== null ||
      sourceCells(this.props.source).length > 1 ||
      this.props.source.kind === "snapshot";
    const pieRoute = scenario.id !== "bakery-shift" && isPieScenario(scenario);
    const rawAppliances =
      (scenario.id === "bakery-shift" || pieRoute) && display !== undefined
        ? synchronizeMorningShiftAppliances(
            scenario,
            display.logistics,
            display.time,
            this.state.applianceFaults,
          )
        : null;
    const appliances =
      rawAppliances !== null && pieRoute && stations !== null
        ? rawAppliances.filter((a) =>
            stations.some((s) => s.id === a.stationId),
          )
        : rawAppliances;
    const cobotTransfers =
      scenario.id === "bakery-shift" && display !== undefined
        ? synchronizeCobotTransfers(
            physics.kind === "observing" ? physics.cells : [],
            display.logistics,
            scenario,
            display.time,
            this.state.applianceFaults,
          )
        : null;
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
    const activeAtRisk =
      this.state.applianceReport.kind === "ready"
        ? this.state.applianceReport.atRisk
        : this.state.applianceReport.kind === "running" &&
            this.state.applianceReport.partialRisks.size > 0
          ? this.state.applianceReport.partialRisks
          : undefined;
    const panel = this.state.panel;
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
        <div
          className="factory-main-canvas"
          hidden={this.state.surface === "workflow"}
        >
          {stations !== null && display !== undefined ? (
            <FactoryPhysicsView
              cells={physics.kind === "observing" ? physics.cells : []}
              stations={stations}
              appliances={appliances}
              cobotTransfers={cobotTransfers}
              logistics={display.logistics}
              time={display.time}
              selected={this.state.selectedTask}
              selectedCell={this.state.selectedCell}
              select={this.selectFactoryCell.bind(this)}
            />
          ) : physics.kind === "station" ? (
            renderPortalStation(physics)
          ) : physics.kind === "observing" && display !== undefined ? (
            physics.cells.length > 1 ? (
              <FactoryPhysicsView
                cells={physics.cells}
                stations={null}
                logistics={display.logistics}
                time={display.time}
                selected={this.state.selectedTask}
                selectedCell={this.state.selectedCell}
                select={this.selectFactoryCell.bind(this)}
              />
            ) : (
              <div className="production-cell-scenes">
                {physics.cells.map(this.liveCell.bind(this))}
              </div>
            )
          ) : (
            <div className="factory-empty-scene">
              <h3>
                {session.kind === "review"
                  ? text.factoryReady
                  : text.factorySimulation}
              </h3>
              <p>
                {physics.kind === "unavailable"
                  ? physics.message
                  : hasPhysics || stations !== null
                    ? text.startForMotion
                    : text.openWorkflow}
              </p>
            </div>
          )}
        </div>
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
          <div hidden={panel !== "scenario"}>
            <p>{sourceDescription(source)}</p>
            <p role="status">{notice}</p>
            {panel !== "inspector" &&
              this.agentSurface?.review !== null &&
              this.agentSurface?.review !== undefined && (
                <section
                  aria-label={text.chatControl}
                  data-chat-proposal-kind={
                    this.agentSurface.review.control.kind
                  }
                  data-chat-proposal-digest={this.agentSurface.review.digest}
                >
                  <h3>{text.chatProposal}</h3>
                  <p>
                    {productionControlDescription(
                      this.agentSurface.review.control,
                    )}
                  </p>
                  <p>
                    {text.chatTarget(
                      this.agentSurface.review.target.runId,
                      this.agentSurface.review.target.controlRevision,
                    )}
                  </p>
                  <button
                    data-chat-proposal-action="confirm"
                    onClick={this.confirmAgentControl.bind(this)}
                  >
                    {text.confirmChat}
                  </button>
                  <button
                    data-chat-proposal-action="discard"
                    onClick={this.discardAgentControl.bind(this)}
                  >
                    {text.discardChat}
                  </button>
                </section>
              )}

            {view !== undefined && (
              <>
                {live && (
                  <ProductionControls
                    view={view}
                    enabled={
                      live &&
                      session.kind === "settled" &&
                      view.status.kind === "paused"
                    }
                    closeArrivals={this.closeArrivals.bind(this)}
                  />
                )}
                {live && (
                  <ProductionScenarioControls
                    view={view}
                    enabled={
                      live &&
                      session.kind === "settled" &&
                      (view.status.kind === "paused" ||
                        view.status.kind === "stopped-at-limit")
                    }
                    apply={this.applyScenarioControl.bind(this)}
                  />
                )}

                {live && (
                  <ProductionRecoveryControls
                    scenario={scenario}
                    view={view}
                    enabled={
                      session.kind === "settled" &&
                      view.status.kind !== "paused" &&
                      view.status.kind !== "stopped-at-limit"
                    }
                    apply={this.applyScenarioControl.bind(this)}
                  />
                )}
              </>
            )}
          </div>
          <div hidden={panel !== "results"}>
            {scenario.id === "plan-70-recurring-cold-cell" && (
              <FactoryComparison
                results={this.props.comparisons}
                current={result}
                capture={this.props.captureComparison}
                clear={this.props.clearComparisons}
              />
            )}

            {view !== undefined && display !== undefined && (
              <>
                <ProductionResults
                  time={display.time}
                  shift={reportBakeryShift(
                    scenario,
                    display.logistics,
                    display.resourceHistory,
                    report,
                    display.time,
                    live && view.status.kind === "completed"
                      ? "complete"
                      : "partial",
                  )}
                  results={
                    observation.kind === "ready"
                      ? observation.view.results
                      : view.production.kind === "available"
                        ? view.production
                        : null
                  }
                  applianceReport={this.state.applianceReport}
                  selectedTask={this.state.selectedTask}
                  selectTask={this.selectTask.bind(this)}
                  rerunApplianceReport={this.rerunApplianceReport.bind(this)}
                />
              </>
            )}
          </div>
          {display !== undefined && (
            <div hidden={panel !== "logistics"}>
              <FactoryOverview
                scenario={scenario}
                view={display}
                selected={this.state.selectedTask}
                select={this.selectTask.bind(this)}
              />
              {live && view !== undefined && (
                <ProductionOverview
                  view={view}
                  select={this.selectTask.bind(this)}
                  reviewRecovery={this.reviewRecovery.bind(this)}
                  {...(activeAtRisk !== undefined
                    ? { atRisk: activeAtRisk }
                    : {})}
                />
              )}
              {live &&
                view !== undefined &&
                panel === "logistics" &&
                this.inspections(view)}
              <OvenLogistics
                view={display.logistics}
                selected={this.state.selectedTask}
                select={this.selectTask.bind(this)}
                {...(activeAtRisk !== undefined
                  ? { atRisk: activeAtRisk }
                  : {})}
              />
            </div>
          )}
          {view !== undefined && display !== undefined && (
            <>
              <div hidden={panel !== "history"}>
                <section aria-label={text.observationCursor}>
                  <h3>{text.inspectHistory}</h3>
                  <label>
                    {text.observationSeconds}
                    <input
                      aria-label={text.observationSeconds}
                      type="number"
                      min="0"
                      max={view.time / 1e6}
                      step="0.002"
                      value={this.state.observationSeconds}
                      onChange={this.setObservationSeconds.bind(this)}
                    />
                  </label>
                  <button
                    disabled={
                      session.kind !== "settled" ||
                      observation.kind === "loading"
                    }
                    onClick={this.observeHistory.bind(this)}
                  >
                    {text.inspectFactoryHistory}
                  </button>
                  <button
                    disabled={live}
                    onClick={this.returnToLive.bind(this)}
                  >
                    {text.returnToLive}
                  </button>
                  {observation.kind === "loading" && (
                    <p role="status">{text.readingHistory}</p>
                  )}
                  {observation.kind === "unavailable" && (
                    <p role="status">{observation.message}</p>
                  )}
                  {observation.kind === "ready" && (
                    <div>
                      <p>
                        {text.historicalBefore}
                        <output aria-label={text.observationTime}>
                          {seconds(observation.view.time)}
                        </output>
                        {text.historicalAfter(seconds(view.time))}
                      </p>
                      <p>{text.exactSamples}</p>
                      <button onClick={this.playHistory.bind(this, 1)}>
                        {text.playHistory(1)}
                      </button>
                      <button onClick={this.playHistory.bind(this, 10)}>
                        {text.playHistory(10)}
                      </button>
                      <button onClick={this.playHistory.bind(this, 60)}>
                        {text.playHistory(60)}
                      </button>
                      <button
                        disabled={observation.playback.kind === "paused"}
                        onClick={this.pauseHistory.bind(this)}
                      >
                        {text.pauseHistory}
                      </button>
                    </div>
                  )}
                </section>

                {physicsEvidenceVisible() && (
                  <>
                    <OvenResourceHistory
                      view={display.resourceHistory}
                      selected={this.state.selectedTask}
                      select={this.selectTask.bind(this)}
                    />
                    <OvenSchedulingHistory
                      view={display.schedulingHistory}
                      selected={this.state.selectedTask}
                      select={this.selectTask.bind(this)}
                    />
                    <OvenStorageHistory
                      view={display.storageHistory}
                      selected={this.state.selectedTask}
                      select={this.selectTask.bind(this)}
                    />
                    <MaterialStorageHistory
                      view={display.materialStorageHistory}
                      selected={this.state.selectedTask}
                      select={this.selectTask.bind(this)}
                    />
                  </>
                )}
              </div>
              <div hidden={panel !== "inspector"}>
                {panel === "inspector" &&
                  this.agentSurface?.review !== null &&
                  this.agentSurface?.review !== undefined && (
                    <section
                      aria-label={text.chatControl}
                      data-chat-proposal-kind={
                        this.agentSurface.review.control.kind
                      }
                      data-chat-proposal-digest={
                        this.agentSurface.review.digest
                      }
                    >
                      <h3>{text.chatProposal}</h3>
                      <p>
                        {productionControlDescription(
                          this.agentSurface.review.control,
                        )}
                      </p>
                      <p>
                        {text.chatTarget(
                          this.agentSurface.review.target.runId,
                          this.agentSurface.review.target.controlRevision,
                        )}
                      </p>
                      <button
                        data-chat-proposal-action="confirm"
                        onClick={this.confirmAgentControl.bind(this)}
                      >
                        {text.confirmChat}
                      </button>
                      <button
                        data-chat-proposal-action="discard"
                        onClick={this.discardAgentControl.bind(this)}
                      >
                        {text.discardChat}
                      </button>
                    </section>
                  )}
                {this.state.selectedCell !== null &&
                  financierStation(this.state.selectedCell, scenario) ===
                    null && <h4>{this.state.selectedCell}</h4>}
                {this.state.selectedCell !== null &&
                  display.logistics.kind === "available" && (
                    <StationDetails
                      id={this.state.selectedCell}
                      scenario={scenario}
                      view={display.logistics}
                      appliances={appliances}
                      cobotTransfers={cobotTransfers}
                      select={this.selectTask.bind(this)}
                      injectFault={this.injectApplianceFault.bind(this)}
                      restoreCheckpoint={this.restoreApplianceCheckpoint.bind(
                        this,
                      )}
                      proposeChatRecovery={this.proposeChatApplianceRecovery.bind(
                        this,
                      )}
                    />
                  )}
                {selected === undefined ? (
                  <p>{text.selectWork}</p>
                ) : (
                  <SelectedOvenTask
                    task={selected}
                    risk={activeAtRisk?.get(selected.id)}
                  />
                )}
                {selected?.kind === "waiting" &&
                  display.logistics.kind === "available" && (
                    <WaitExplanationView
                      scenario={scenario}
                      view={display.logistics}
                      task={selected.id}
                      select={this.selectTask.bind(this)}
                    />
                  )}
                {live && panel === "inspector" && this.inspections(view)}
                {hasPhysics && physicsEvidenceVisible() && (
                  <details className="factory-physics-details">
                    <summary>Physics details</summary>
                    <button
                      disabled={
                        !live ||
                        session.kind !== "settled" ||
                        this.state.selectedTask === null
                      }
                      onClick={this.inspectPhysics.bind(this)}
                    >
                      Inspect selected physics
                    </button>
                    <label>
                      Cell to inspect
                      <Select.Root
                        items={sourceCells(source).map(cellChoice)}
                        value={this.state.inspectionCell}
                        onValueChange={this.chooseInspectionCell.bind(this)}
                      >
                        <Select.Trigger aria-label="Cell to inspect">
                          <Select.Value />
                        </Select.Trigger>
                        <Select.Popup>
                          {sourceCells(source).map(cellOption)}
                        </Select.Popup>
                      </Select.Root>
                    </label>
                    <label>
                      Cell recording at or before simulation seconds
                      <input
                        aria-label="Cell recording seconds"
                        type="number"
                        min={0}
                        max={view.time / 1_000_000}
                        step="0.002"
                        placeholder={seconds(view.time)}
                        value={this.state.inspectionSeconds}
                        onChange={this.setInspectionSeconds.bind(this)}
                      />
                    </label>
                    <button
                      disabled={!live || session.kind !== "settled"}
                      onClick={this.inspectCellPhysics.bind(this)}
                    >
                      Inspect cell recording
                    </button>
                    {this.state.inspection.kind === "loading" && (
                      <p role="status">Reading accepted samples…</p>
                    )}
                    {this.state.inspection.kind === "unavailable" && (
                      <p role="status">{this.state.inspection.message}</p>
                    )}
                    {this.state.inspection.kind === "ready" && (
                      <button onClick={this.closePhysicsInspection.bind(this)}>
                        Close physics inspection
                      </button>
                    )}
                    {this.state.inspection.kind === "ready" && (
                      <OvenPhysicsView
                        kind="inspection"
                        key={`${this.state.inspection.playback.purpose}/${this.state.inspection.playback.at}`}
                        playback={this.state.inspection.playback}
                        select={this.selectTask.bind(this)}
                      />
                    )}
                  </details>
                )}
              </div>
            </>
          )}
        </aside>
        <div
          className="factory-workflow-canvas"
          hidden={this.state.surface === "factory"}
        >
          {this.props.source.kind !== "snapshot" && (
            <RecipeWorkflowGraph
              source={this.recipeSource(this.props.source)}
              stages={NO_STAGES}
              seek={ignoreSeek}
            />
          )}
          {display !== undefined ? (
            <OvenTaskViews
              mode="workflow"
              view={display.logistics}
              time={display.time}
              horizon={display.horizon}
              selected={this.state.selectedTask}
              select={this.selectTask.bind(this)}
              {...(activeAtRisk !== undefined ? { atRisk: activeAtRisk } : {})}
            />
          ) : (
            <p>{text.startForWorkflow}</p>
          )}
        </div>
        <RecipeSplitDivider surface={this.state.surface} />
        <footer
          className="factory-bottom"
          data-timeline-open={this.state.timeline && display !== undefined}
        >
          {(session.kind === "failed" ||
            view?.status.kind === "blocked" ||
            view?.status.kind === "awaiting-inspection" ||
            this.agentSurface?.review != null ||
            replay !== "none") && (
            <button
              className="factory-attention"
              data-replay={replay}
              onClick={this.reviewAttention.bind(
                this,
                view?.status.kind === "awaiting-inspection"
                  ? "inspector"
                  : "scenario",
              )}
            >
              {text.review(
                // A fault of the run comes first, then the replay.
                replay !== "none" && session.kind !== "failed"
                  ? replayText(source, this.replay)
                  : notice,
              )}
            </button>
          )}
          <div
            className="factory-timeline-shell"
            data-open={this.state.timeline && display !== undefined}
          >
            <div className="factory-timeline-inner">
              {this.state.timeline && display !== undefined && (
                <section
                  className="factory-timeline-panel"
                  aria-label={text.timeline}
                >
                  <OvenTaskViews
                    mode="timeline"
                    view={display.logistics}
                    time={display.time}
                    horizon={display.horizon}
                    selected={this.state.selectedTask}
                    select={this.selectTask.bind(this)}
                    {...(activeAtRisk !== undefined
                      ? { atRisk: activeAtRisk }
                      : {})}
                  />
                </section>
              )}
            </div>
          </div>
          <div className="factory-playback">
            {this.primaryControl()}
            <RunStatus
              time={
                <output aria-label={recipe.bar.seconds}>
                  {seconds(display?.time ?? 0)}
                </output>
              }
              status={view?.status.kind ?? session.kind}
              summary={
                report !== null && (
                  <button
                    className="factory-summary"
                    data-appliance-at-risk={activeAtRisk?.size ?? 0}
                    onClick={this.togglePanel.bind(this, "results")}
                  >
                    <strong>{report.ordersCompleted}</strong>
                    {text.ordersCompleted(report.orders.length)}
                    {activeAtRisk !== undefined && activeAtRisk.size > 0 && (
                      <>
                        {" "}
                        ·{" "}
                        <span
                          className="appliance-risk-badge"
                          data-risk="at-risk"
                        >
                          {text.atRisk(activeAtRisk.size)}
                        </span>
                      </>
                    )}
                  </button>
                )
              }
            />
            {!live && (
              <button
                className="factory-history-state"
                onClick={this.returnToLive.bind(this)}
              >
                {text.viewingHistory}
              </button>
            )}
            <div className="factory-playback-actions">
              <button
                className="production-timeline-toggle"
                aria-expanded={this.state.timeline}
                onClick={this.toggleTimeline.bind(this)}
                disabled={display === undefined}
              >
                <TimelineLabel open={this.state.timeline} />
              </button>
              <button
                aria-expanded={panel === "history"}
                onClick={this.togglePanel.bind(this, "history")}
                disabled={view === undefined}
              >
                <History size={14} aria-hidden="true" />
                {text.panel.history}
              </button>
            </div>
          </div>
        </footer>
      </section>
    );
  }
}

function sourceCells(source: OvenRunSource): readonly PersistentCell[] {
  switch (source.kind) {
    case "recipe":
      return [];
    case "definition":
      return [source.definition.cell];
    case "native-recipe":
      return [source.cell];
    case "logistics":
    case "snapshot":
      return source.cells;
    default:
      return assertNever(source);
  }
}
function cellChoice(
  cell: PersistentCell,
): Readonly<{ value: string; label: string }> {
  return { value: cell.cellId, label: cell.cellId };
}
function cellOption(cell: PersistentCell): React.ReactNode {
  return (
    <Select.Item key={cell.cellId} value={cell.cellId}>
      {cell.cellId}
    </Select.Item>
  );
}
function sourceDescription(source: OvenRunSource): string {
  const cells = sourceCells(source);
  const text = ovenText().source;
  if (cells.length > 1) return text.cells;
  const cell = cells[0];
  if (cell === undefined) return text.none;
  if (isPortalStationCell(cell)) return describePortalStationSource(cell);
  switch (cell.fixture) {
    case "persistent-pan-staging/1":
      return text.panStaging;
    case "persistent-oven-rack/1":
      return text.ovenRack;
    case "persistent-spanner-oven-rack/1":
      return text.spannerRack;
    case "persistent-rack/1":
      return text.rack;
    default:
      return assertNever(cell);
  }
}
function inspectionTitle(task: string): string {
  const separator = task.lastIndexOf("/");
  if (separator < 0) return task;
  const instance = task.slice(0, separator);
  const step = task.slice(separator + 1);
  if (step === "inspect-strained-tea") {
    const milk = instance.startsWith("milk-tea-batches#");
    const sequence = Number(instance.slice(instance.lastIndexOf("#") + 1));
    return ovenText().teaReview(milk, sequence + 1);
  }
  const title = instance
    .replace("#0", "")
    .replace("load-", "Load ")
    .toUpperCase();
  switch (step) {
    case "inspect-bake":
      return ovenText().bakeInspection(title);
    case "release-for-packing":
      return ovenText().packingRelease(title);
    default:
      return `${title} · ${step.replaceAll("-", " ")}`;
  }
}

function matchesTask(selected: string | null, task: { id: string }): boolean {
  return task.id === selected;
}
function panelTitle(panel: Panel): string {
  const language = portalLanguage();
  const text = ovenText().panel;
  switch (panel) {
    case "scenario":
      return SIMULATOR_WORDS[language].scenario;
    case "logistics":
      return text.logistics;
    case "results":
      return SIMULATOR_WORDS[language].results;
    case "inspector":
      return text.inspector;
    case "save":
      return RECIPE_MESSAGES[language].workspace.save;
    case "history":
      return text.history;
    default:
      return assertNever(panel);
  }
}

/** Tray-cell fixtures use the robot inspection views; stations have their own. */
function hasRobotFixture(cell: PersistentCell): boolean {
  return !isPortalStationCell(cell);
}
