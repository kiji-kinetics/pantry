import { productionBusy } from "./production-activity";
import {
  SurfaceExecutor,
  simulationRejected,
  type SurfaceExecutorHost,
} from "./surface-executor";
import { reviewBlocks } from "./production-review";
import { floorPlanWorkspace } from "./floor-plan-workspace";
import { UserPreferencesContext } from "@kiji-kinetics/ui/preferences/context";
import type { BakeryWorkspaceViewAction } from "@kiji-kinetics/bakery-model/bakery-surface";
import { assertNever } from "@kiji-kinetics/std";
import { BrowserProductionRun } from "./browser-production-run";
import type { ProductionWorkcells } from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import {
  applyWorkcellPreparation,
  canPrepareWorkcell,
  type PreparedWorkcell,
} from "./workcell-preparation";
import {
  rehearsalFromRecording,
  rehearsalSettings,
} from "@kiji-kinetics/production-simulation/simulator/rehearsal-presets";
import { applyPlaybackAction, withLiveTime } from "./playback-actions";
import type { BakeryPlaybackAction } from "@kiji-kinetics/bakery-model/bakery-surface";
import type { CompiledProcedure } from "@kiji-kinetics/bakery-model/bakery-procedure";
import {
  sampleSettings,
  type Settings,
  type SettingsField,
  type Operation,
  type StationId,
} from "@kiji-kinetics/bakery-model/bakery";
import {
  demoPreset,
  type DemoPreset,
} from "@kiji-kinetics/production-simulation/simulator/demo";
import { shiftFloorPlanLayout } from "./shift-layout";
import { shiftRunRequest } from "./shift-run";
import {
  FloorJobs,
  floorInputs,
  procedureShift,
  rerunShift,
  rerunShiftInputs,
  runFloorInputs,
  sampleShift,
  shiftInputs,
  rushScaledSettings,
  type FloorRunError,
} from "./floor-shift";
import { useFirstShift, type FirstShift } from "./first-shift";
import { ok, type Result } from "@kiji-kinetics/production-simulation";
import { simulatorNotices } from "./simulator-notices";
import React from "react";
import type { PhysicsReplay } from "@kiji-kinetics/bakery-model/bakery-physics";
import { EngineJobs } from "../production-run/engine-jobs";
import { runJobActive, type RunJob } from "../production-run/run-job";
import {
  recordingReplayView,
  workflowReplay,
  type RecordingNavigation,
} from "@kiji-kinetics/production-simulation/simulator/playback-state";
import {
  VITRINE_RUSH_PRESETS,
  recommendedCapacityForRushPreset,
} from "@kiji-kinetics/production-simulation/recipes/bakery/vitrine-demand";
import {
  type Interval,
  type ScheduleVariant,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import {
  buildLiveScheduleSpatialLayout,
  getLiveStationWalkLegs,
} from "./bakery-appliance-layout";
import { subscribeStoreInteriorDesign } from "./store-interior-design";

import type { SceneFrame, SceneViewChange } from "./scene";
import type { SceneLabelMode } from "./simulator-state";
import { nextLabelMode, overviewToggleId } from "./docks/scene-view";
import {
  operationTask,
  selectionForInterval,
  type Selection,
} from "@kiji-kinetics/production-simulation/simulator/selection";
import { PlaybackTimeContext, SimulatorPlayback } from "./simulator-playback";
import {
  focusChromeRestore,
  focusElement,
  focusRevealedChrome,
  readDock,
  rememberDock,
  shortcutTarget,
  undoRedoTarget,
} from "./simulator-chrome";
import type { PlaybackUpdate } from "@kiji-kinetics/production-simulation/simulator/playback-state";
import type { Run } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import { SceneController } from "./scene-controller";
import {
  activeRun,
  applyBakeryWorkspaceAction,
  simulatorPlaybackSnapshot,
  type BakeryWorkspaceAction,
  type PreparedRecordingAcceptance,
  applySimulatorExperimentAction,
  applySimulatorReplayAction,
  applySimulatorSceneStatus,
  applySimulatorViewAction,
  applySimulatorBrowserStop,
  applySimulatorWorkspaceAction,
  defaultViewPreferences,
  initialSimulatorState,
  normalRun,
  overviewShown,
  simulatorShellView,
  type SimulatorConnection,
  type SimulatorDock as Dock,
  type SimulatorExperimentAction,
  type SimulatorState as State,
} from "./simulator-state";
import {
  createWorkspaceSample,
  loadScenarioCopy,
  loadWorkspaceProcedure,
  saveScenarioCopy,
  savePreparedScenarioCopy,
} from "./workspace-commands";
import { savePreparedProductionScenario } from "./production-scenario-api";
import { WorkflowSimulatorShell } from "./simulator-shell";
import { measuredSettingFields } from "@kiji-kinetics/production-simulation/simulator/measured-shift";
import type { WorkflowSimulatorActionGroups } from "./simulator-actions";
import { captureBakerySurface, provideShiftFloorPlan } from "./bakery-surface";
import {
  recordingAcceptanceReference,
  resolveRecordingAcceptanceReference,
} from "./recording-acceptance";
import {
  registerBakerySurface,
  notifySurfaceListeners,
  type MountedBakerySurface,
} from "@kiji-kinetics/area-kitchen-contract/ui/features/bakery-surface-registry";
import { AgentScenarioSave } from "./agent-scenario-save";
import { useLanguage } from "@kiji-kinetics/ui/language";
import type { Language } from "@kiji-kinetics/std/language";

import "./styles.css";
import "./floor-frame.css";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  getActiveVitrineRushPreset,
  shouldApplyVitrineCapacity,
  subscribeVitrineRushPreset,
  vitrineDemand,
} from "./vitrine-demand-store";

type Props = {
  readonly connection: SimulatorConnection;
};

type ViewProps = Props &
  Readonly<{ language: Language; first: Variant<FirstShift, "ready"> }>;

/**
 * The Simulator is a tree of classes that read the Portal's language as they
 * render. A new language renders the tree again; its scene labels follow.
 */
export default function WorkflowSimulatorRoute(props: Props): React.ReactNode {
  const language = useLanguage();
  const first = useFirstShift(
    buildLiveScheduleSpatialLayout(floorPlanWorkspace.getActivePlan()),
  );
  if (first.kind === "running") return null;
  if (first.kind === "failed") return <p role="alert">{first.message}</p>;
  return <WorkflowSimulator {...props} language={language} first={first} />;
}

function commitPlaybackAction(
  action: BakeryPlaybackAction,
  time: number,
  state: State,
): State | null {
  const result = applyPlaybackAction(action, withLiveTime(state, time));
  return result.kind === "applied" ? result.state : null;
}

// The rehearsal opens only while the same recording is still open.
function rehearsedRecording(
  recording: PhysicsReplay,
  prepared: PreparedWorkcell,
  state: State,
): State {
  const document = recordingReplayView(state.replay).document;
  return document.kind === "ready" && document.recording === recording
    ? applyWorkcellPreparation(state, prepared)
    : state;
}

/** Asks the browser to confirm a reload or a close while a run holds the page. */
function warnBeforeUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
  event.returnValue = "";
}

class WorkflowSimulator extends React.Component<ViewProps, State> {
  static contextType = UserPreferencesContext;
  declare context: React.ContextType<typeof UserPreferencesContext>;
  private unsubscribePreferences: (() => void) | null = null;
  private unsubscribeAppliances: (() => void) | null = null;
  private unsubscribeFloorPlan: (() => void) | null = null;
  private unsubscribeOpenings: (() => void) | null = null;
  private unsubscribeVitrineRush: (() => void) | null = null;
  private unsubscribeInterior: (() => void) | null = null;
  private unsubscribeHistory: (() => void) | null = null;
  private deferSpatialRecalc = false;
  private lastWalkLegKey = "";
  state: State;
  private readonly host = React.createRef<HTMLDivElement>();
  private readonly shell = React.createRef<WorkflowSimulatorShell>();
  /** The Inspector's place for the floor plan's selection and fit details. */
  private readonly layoutDetails = React.createRef<HTMLDivElement>();
  private readonly form = React.createRef<HTMLFormElement>();
  private readonly sceneController = new SceneController();
  private readonly browserPhysics = new EngineJobs();
  private readonly browserProduction = new BrowserProductionRun(
    this.browserPhysics,
  );
  private unsubscribeRunJob: (() => void) | null = null;
  private scenarioSaveInFlight: string | null = null;
  private readonly playback: SimulatorPlayback;
  private unsubscribeTime: (() => void) | null = null;
  private readonly actions: WorkflowSimulatorActionGroups;
  private mounted = false;
  private readonly floorJobs = new FloorJobs();
  private generation = 0;
  private unregisterSurface: (() => void) | null = null;
  private releaseFloorPlan: (() => void) | null = null;
  private ovenVisible = false;
  private readonly surface: MountedBakerySurface;
  private readonly executor: SurfaceExecutor;
  constructor(props: ViewProps) {
    super(props);
    this.state = initialSimulatorState(
      readDock(),
      props.first.shift,
      defaultViewPreferences,
      props.first.layout,
    );
    this.executor = new SurfaceExecutor(this.executorHost());
    this.surface = {
      organisationId:
        props.connection.kind === "workspace"
          ? props.connection.organisationId
          : "preview",
      capture: this.captureSurface.bind(this),
      attachFile: this.executor.attachFile.bind(this.executor),
      execute: this.executor.executeEffect.bind(this.executor),
      cancel: this.executor.cancel.bind(this.executor),
      surfaceSessionId: this.surfaceSessionId.bind(this),
      surfaceEpoch: this.surfaceEpoch.bind(this),
    };
    this.playback = new SimulatorPlayback({
      snapshot: () => simulatorPlaybackSnapshot(this.state),
      run: this.playingRun.bind(this),
      commit: this.applyPlaybackUpdate.bind(this),
    });
    this.runShift = this.runShift.bind(this);
    this.discardAssumptions = this.discardAssumptions.bind(this);
    this.beforeUnload = this.beforeUnload.bind(this);
    this.select = this.select.bind(this);
    this.togglePlay = this.togglePlay.bind(this);
    this.nextEvent = this.nextEvent.bind(this);
    this.restart = this.restart.bind(this);
    this.seek = this.seek.bind(this);
    this.toggleCamera = this.toggleCamera.bind(this);
    this.toggleMinimap = this.toggleMinimap.bind(this);
    this.shortcut = this.shortcut.bind(this);
    this.persistViewPreferences = this.persistViewPreferences.bind(this);
    this.visibility = this.visibility.bind(this);
    this.loadProcedureId = this.loadProcedureId.bind(this);
    this.useSample = this.useSample.bind(this);
    this.createSample = this.createSample.bind(this);
    this.observeOperation = this.observeOperation.bind(this);
    this.saveScenario = this.saveScenario.bind(this);
    this.confirmAgentScenarioSave = this.confirmAgentScenarioSave.bind(this);
    this.dismissAgentScenarioSave = this.dismissAgentScenarioSave.bind(this);
    this.changeCopyName = this.changeCopyName.bind(this);
    this.changeCopyNote = this.changeCopyNote.bind(this);
    this.loadScenarioId = this.loadScenarioId.bind(this);
    this.pinBaseline = this.pinBaseline.bind(this);
    this.inspectInterval = this.inspectInterval.bind(this);
    this.seekInterval = this.seekInterval.bind(this);
    this.recalculateLiveSpatialSchedule =
      this.recalculateLiveSpatialSchedule.bind(this);
    this.syncCustomerRushBatchScaling =
      this.syncCustomerRushBatchScaling.bind(this);
    this.actions = this.createViewActions();
  }
  componentDidMount(): void {
    this.unsubscribePreferences =
      this.context?.subscribe(this.syncViewPreferences.bind(this)) ?? null;
    this.syncViewPreferences();
    void this.context?.load("kitchen");
    this.mounted = true;
    this.unsubscribeRunJob = this.browserProduction.subscribe(
      this.runJobChanged.bind(this),
    );
    this.floorJobs.reopen();
    this.playback.synced();
    this.unsubscribeTime = this.playback.time.subscribe(
      this.followTime.bind(this),
    );
    this.generation++;
    this.unsubscribeAppliances = floorPlanWorkspace.subscribePlacements(
      this.recalculateLiveSpatialSchedule,
    );
    this.unsubscribeFloorPlan = floorPlanWorkspace.subscribePlan(
      this.recalculateLiveSpatialSchedule,
    );
    this.lastWalkLegKey = JSON.stringify(
      getLiveStationWalkLegs(floorPlanWorkspace.getActivePlan()),
    );
    this.unsubscribeOpenings = floorPlanWorkspace.subscribeOpenings(
      (planId) => {
        if (
          planId !== floorPlanWorkspace.getActivePlan() ||
          floorPlanWorkspace.isAnimating()
        ) {
          return;
        }
        const nextWalkLegKey = JSON.stringify(getLiveStationWalkLegs(planId));
        if (nextWalkLegKey !== this.lastWalkLegKey) {
          this.lastWalkLegKey = nextWalkLegKey;
          void this.recalculateLiveSpatialSchedule();
        } else
          this.setState(
            applySimulatorExperimentAction.bind(null, {
              kind: "spatialLayoutChanged",
              layout: buildLiveScheduleSpatialLayout(planId),
            }),
          );
      },
    );
    this.unsubscribeVitrineRush = subscribeVitrineRushPreset(
      this.syncCustomerRushBatchScaling,
    );
    this.unsubscribeInterior = subscribeStoreInteriorDesign(() => {
      if (this.mounted) notifySurfaceListeners();
    });
    this.unsubscribeHistory = floorPlanWorkspace.subscribeHistory(() => {
      if (this.mounted && !this.deferSpatialRecalc) notifySurfaceListeners();
    });
    this.syncCustomerRushBatchScaling();
    if (this.props.connection.kind === "workspace")
      this.unregisterSurface = registerBakerySurface(this.surface);
    this.releaseFloorPlan = provideShiftFloorPlan(shiftFloorPlanLayout);
    document.addEventListener("visibilitychange", this.visibility);
    document.addEventListener("keydown", this.shortcut);
    window.addEventListener("beforeunload", this.beforeUnload);
    if (this.host.current !== null) {
      this.sceneController.mount(
        this.host.current,
        this.sceneFrame(),
        this.selectScene.bind(this),
        this.sceneStatus.bind(this),
        this.sceneView.bind(this),
        this.layoutDetails.current ?? undefined,
      );
    }
  }
  componentDidUpdate(_previous: ViewProps, previousState: State): void {
    this.playback.synced();
    if (this.state.replay.kind === "workflow") {
      this.sceneController.update(this.sceneFrame());
    }
    if (
      previousState.workspace.surfaceEpoch !== this.state.workspace.surfaceEpoch
    )
      notifySurfaceListeners();
  }
  componentWillUnmount(): void {
    this.unsubscribeTime?.();
    this.unsubscribePreferences?.();
    this.unsubscribeAppliances?.();
    this.unsubscribeAppliances = null;
    this.unsubscribeFloorPlan?.();
    this.unsubscribeFloorPlan = null;
    this.unsubscribeOpenings?.();
    this.unsubscribeOpenings = null;
    this.unsubscribeVitrineRush?.();
    this.unsubscribeVitrineRush = null;
    this.unsubscribeInterior?.();
    this.unsubscribeInterior = null;
    this.unsubscribeHistory?.();
    this.unsubscribeHistory = null;
    this.mounted = false;
    this.floorJobs.close();
    this.executor.close();
    this.stopBrowserPhysics();
    this.unsubscribeRunJob?.();
    this.unsubscribeRunJob = null;
    window.removeEventListener("beforeunload", warnBeforeUnload);
    this.browserPhysics.dispose();
    this.generation++;
    this.stopFrame();
    this.sceneController.dispose();
    this.unregisterSurface?.();
    this.unregisterSurface = null;
    this.releaseFloorPlan?.();
    this.releaseFloorPlan = null;
    document.removeEventListener("visibilitychange", this.visibility);
    document.removeEventListener("keydown", this.shortcut);
    window.removeEventListener("beforeunload", this.beforeUnload);
  }
  /**
   * Runs the shift again on the open floor plan. Settles when the state has
   * the new run, with the engine's failure text or null.
   */
  private recalculateLiveSpatialSchedule(): Promise<string | null> {
    if (!this.mounted || this.deferSpatialRecalc) return Promise.resolve(null);
    const activePlan = floorPlanWorkspace.getActivePlan();
    this.lastWalkLegKey = JSON.stringify(getLiveStationWalkLegs(activePlan));
    const layout = buildLiveScheduleSpatialLayout(activePlan);
    let failure: string | null = null;
    return this.floorJobs
      .run(
        () => rerunShift(this.state.run.shift, layout),
        (shift) =>
          this.applied(
            applySimulatorExperimentAction.bind(null, {
              kind: "spatialLayoutRecalculated",
              shift,
              layout,
              notice: simulatorNotices().walkTimes,
            }),
          ),
        (message) => {
          failure = message;
          this.floorJobFailed(message);
        },
      )
      .then(() => failure);
  }
  /**
   * Asks the engine for floor runs. The jobs of the page run one after the
   * other; `start` reads the state that the job before it left.
   */
  private floorJob<Value>(
    start: () => Promise<Result<Value, FloorRunError>>,
    receive: (value: Value) => void | Promise<void>,
  ): void {
    void this.floorJobs.run(start, receive, this.floorJobFailed.bind(this));
  }
  private floorJobFailed(message: string): void {
    this.setState(
      applySimulatorWorkspaceAction.bind(null, {
        kind: "operationFailed",
        message,
      }),
    );
  }
  /** Gives an update to the state; settles when the state has it. */
  private applied(update: (state: State) => State): Promise<void> {
    return new Promise((resolve) => {
      this.setState(update, resolve);
    });
  }
  private syncCustomerRushBatchScaling(): void {
    if (!this.mounted || !shouldApplyVitrineCapacity()) return;
    this.floorJob(this.rushScaledShift.bind(this), (scaled) =>
      scaled === null ? undefined : this.applied(scaled),
    );
  }
  /** The shift at the capacity of the customer rush; null if it has it. */
  private async rushScaledShift(): Promise<
    Result<((state: State) => State) | null, FloorRunError>
  > {
    const rec = recommendedCapacityForRushPreset(vitrineDemand());
    const currentShift = this.state.run.shift;
    const nextSettings = rushScaledSettings(currentShift, rec);
    if (nextSettings === null) return ok(null);
    const nextOvenTrays = nextSettings.ovenTrays;
    const layout = this.state.run.layout;
    const rerun = await rerunShift(currentShift, layout, nextSettings);
    if (!rerun.ok) return rerun;
    const shift = rerun.value;
    const presetSpec = VITRINE_RUSH_PRESETS.find(
      (p) => p.id === getActiveVitrineRushPreset(),
    );
    const notice = simulatorNotices().scaledShift(
      rec.batchCount,
      rec.workerCount,
      nextOvenTrays,
      presetSpec?.shortLabel ?? null,
      presetSpec?.orderCount ?? 8,
    );
    return ok((prev) => {
      let next = prev;
      if (
        prev.scenario.assumptionDraft.has("batchCount") ||
        prev.scenario.assumptionDraft.has("workerCount") ||
        prev.scenario.assumptionDraft.has("ovenTrays") ||
        prev.scenario.assumptionDraft.has("horizonMinutes")
      ) {
        const draft = new Map(prev.scenario.assumptionDraft);
        draft.delete("batchCount");
        draft.delete("workerCount");
        draft.delete("ovenTrays");
        draft.delete("horizonMinutes");
        next = applySimulatorExperimentAction(
          { kind: "assumptionDraftChanged", draft },
          next,
        );
      }
      return applySimulatorExperimentAction(
        {
          kind: "spatialLayoutRecalculated",
          shift,
          layout,
          notice,
        },
        next,
      );
    });
  }
  private captureSurface() {
    if (this.ovenVisible)
      return Promise.reject(
        new Error("The persistent oven workspace has no agent surface yet."),
      );
    return captureBakerySurface(
      withLiveTime(this.state, this.playback.time.get()),
    );
  }
  private persistentOvenVisible(visible: boolean): void {
    if (!this.mounted || visible === this.ovenVisible) return;
    this.ovenVisible = visible;
    this.workspace({ kind: "activeRunChanged" });
    this.unregisterSurface?.();
    this.unregisterSurface = null;
    if (!visible && this.props.connection.kind === "workspace")
      this.unregisterSurface = registerBakerySurface(this.surface);
  }
  private async prepareRunOpen(id: string): Promise<void> {
    if (this.state.workspace.kind !== "production") return;
    const result = await this.executor.execute({
      kind: "local",
      command: {
        schemaVersion: 1,
        kind: "prepare_run_open",
        id,
        runKind:
          this.state.workspace.production.procedure === "rehearsal"
            ? "rehearsal"
            : "production",
        target: {
          surfaceSessionId: this.state.workspace.surfaceSessionId,
          surfaceEpoch: this.state.workspace.surfaceEpoch,
        },
      },
    });
    if (result.kind === "rejected") throw new Error(result.message);
  }
  private surfaceEpoch(): number {
    return this.state.workspace.surfaceEpoch;
  }
  private surfaceSessionId(): string {
    return this.state.workspace.surfaceSessionId;
  }
  /** The page parts that the agent executor reads and changes. */
  private executorHost(): SurfaceExecutorHost {
    return {
      state: () => this.state,
      update: (update, done) => this.setState(update, done),
      settled: (done) => this.setState(null, done),
      notice: (message) => this.setState({ workcellNotice: message }),
      mounted: () => this.mounted,
      connection: () => this.props.connection,
      ovenVisible: () => this.ovenVisible,
      playbackTime: () => this.playback.time.get(),
      cameraAvailable: (camera) =>
        this.shell.current?.cameraAvailable(camera) === true,
      doorInspectionAvailable: () =>
        this.shell.current?.doorInspectionAvailable === true,
      stopFrame: this.stopFrame.bind(this),
      stopBrowserPhysics: this.stopBrowserPhysics.bind(this),
      finishWorkspaceViewAction: this.finishWorkspaceViewAction.bind(this),
      holdSpatialRecalc: (run) => {
        this.deferSpatialRecalc = true;
        try {
          return run();
        } finally {
          this.deferSpatialRecalc = false;
        }
      },
      recalculateLiveSpatialSchedule:
        this.recalculateLiveSpatialSchedule.bind(this),
      captureSurface: this.captureSurface.bind(this),
      browserPhysics: this.browserPhysics,
      browserProduction: this.browserProduction,
      commitBrowserProductionRun: this.commitBrowserProductionRun.bind(this),
      browserRunFinished: this.browserRunFinished.bind(this),
    };
  }
  private sceneStatus(scene: State["scene"]["status"]): void {
    if (this.mounted) {
      this.setState(applySimulatorSceneStatus.bind(null, scene));
    }
  }
  private sceneFrame(): SceneFrame {
    const view = this.state.view;
    const shown = view.chrome === "shown";
    return {
      run: activeRun(this.state),
      time: this.playback.time.get(),
      selection: view.selection,
      top: view.camera === "overhead",
      labels: view.labels,
      floorPlan: {
        open: shown && view.dock === "floorPlan",
        minimap: overviewShown(view),
      },
      language: this.props.language,
    };
  }
  private sceneView(change: SceneViewChange): void {
    if (!this.mounted) return;
    switch (change.kind) {
      case "floorPlan":
        if (change.open) this.openDock("floorPlan");
        else if (this.state.view.dock === "floorPlan") this.closeDock();
        return;
      case "minimap":
        this.setState(
          applySimulatorViewAction.bind(null, {
            kind: "setMinimap",
            visible: change.visible,
          }),
          change.visible
            ? this.persistViewPreferences
            : this.minimapHidden.bind(this),
        );
        return;
      case "overviewRoom":
        this.setState(
          applySimulatorViewAction.bind(null, {
            kind: "overviewFits",
            fits: change.fits,
          }),
        );
        return;
      case "camera":
        this.setState(
          applySimulatorViewAction.bind(null, {
            kind: "cameraMoved",
            moved: change.moved,
          }),
        );
        return;
      default:
        return assertNever(change, "Unexpected simulation state");
    }
  }
  /** The overview's own hide button vanishes with it; focus its toggle. */
  private minimapHidden(): void {
    this.persistViewPreferences();
    const active = document.activeElement;
    if (
      active === null ||
      active === document.body ||
      active.closest(".spatial-minimap") !== null
    )
      document.getElementById(overviewToggleId)?.focus();
  }
  private observeOperation(operation: Operation): void {
    const task = operationTask(
      activeRun(this.state),
      this.state.view.selection,
      workflowReplay(this.state.replay).time,
      operation,
    );
    if (task !== null) {
      this.inspectInterval(task);
      return;
    }
    this.setState(
      applySimulatorWorkspaceAction.bind(null, {
        kind: "noticeChanged",
        notice: simulatorNotices().stepOutsideShift,
      }),
    );
  }
  private pinBaseline(): void {
    this.setState(
      applySimulatorReplayAction.bind(null, { kind: "pinBaseline" }),
    );
  }
  private applyWorkspaceViewAction(action: BakeryWorkspaceViewAction): void {
    if (action.kind === "setDoorPreview" && action.degrees !== null)
      this.stopFrame();
    this.setState(
      applySimulatorViewAction.bind(null, action),
      this.finishWorkspaceViewAction.bind(this, action),
    );
  }
  private finishWorkspaceViewAction(action: BakeryWorkspaceViewAction): void {
    switch (action.kind) {
      case "resetView":
        rememberDock("closed");
        this.sceneController.resetView();
        break;
      case "resetCamera":
        this.sceneController.resetView();
        break;
      case "openDock":
        rememberDock(action.dock);
        break;
      case "setLabels":
      case "setMinimap":
        this.persistViewPreferences();
        break;
      case "setChrome":
        if (action.chrome === "hidden") focusChromeRestore();
        else focusRevealedChrome();
        break;
      case "setCamera":
      case "setDoorPreview":
        break;
      default:
        assertNever(action);
    }
  }
  private openDock(dock: Dock): void {
    this.applyWorkspaceViewAction({ kind: "openDock", dock });
  }
  private toggleDock(dock: Exclude<Dock, "closed">): void {
    this.openDock(this.state.view.dock === dock ? "closed" : dock);
  }
  private closeDock(): void {
    const dock = this.state.view.dock;
    this.openDock("closed");
    const trigger =
      document.getElementById(`workflow-toggle-${dock}`) ??
      document.getElementById("workflow-more");
    trigger?.focus();
  }
  private dockKeyDown(event: React.KeyboardEvent): void {
    // Escape in a drawer of the panel closes the drawer, not the panel.
    if (
      event.key === "Escape" &&
      !event.defaultPrevented &&
      this.state.view.dock !== "closed" &&
      !(event.target instanceof Element && event.target.closest("dialog"))
    ) {
      event.preventDefault();
      this.closeDock();
    }
  }
  private resetView(): void {
    this.applyWorkspaceViewAction({ kind: "resetView" });
  }
  private compareOutage(): void {
    const prevVariant = this.state.run.variant;
    const prevDock = this.state.view.dock;
    this.stopFrame();
    this.setState(
      applySimulatorReplayAction.bind(null, { kind: "compareOutage" }),
    );
    floorPlanWorkspace.recordHistory({
      label: simulatorNotices().history.compareOutage,
      undo: () => {
        if (!this.mounted) return;
        this.stopFrame();
        this.setState((prev) => ({
          ...applySimulatorReplayAction(
            { kind: "chooseVariant", variant: prevVariant },
            prev,
          ),
          view: { ...prev.view, dock: prevDock },
        }));
      },
      redo: () => {
        if (!this.mounted) return;
        this.stopFrame();
        this.setState(
          applySimulatorReplayAction.bind(null, { kind: "compareOutage" }),
        );
      },
    });
  }
  private changeCopyName(event: React.ChangeEvent<HTMLInputElement>): void {
    this.setState(
      applySimulatorWorkspaceAction.bind(null, {
        kind: "copyNameChanged",
        name: event.currentTarget.value,
        copyId: `scenario-${crypto.randomUUID()}`,
      }),
    );
  }
  private changeCopyNote(event: React.ChangeEvent<HTMLTextAreaElement>): void {
    this.setState(
      applySimulatorWorkspaceAction.bind(null, {
        kind: "copyNoteChanged",
        note: event.currentTarget.value,
        copyId: `scenario-${crypto.randomUUID()}`,
      }),
    );
  }
  private startWorkspaceOperation(): void {
    this.setState(
      applySimulatorWorkspaceAction.bind(null, { kind: "operationStarted" }),
    );
  }
  private failWorkspaceOperation(message: string): void {
    this.setState(
      applySimulatorWorkspaceAction.bind(null, {
        kind: "operationFailed",
        message,
      }),
    );
  }
  private workspaceProcedureLoaded(
    procedure: CompiledProcedure,
    notice: string,
  ): void {
    this.floorJob(
      () => procedureShift(procedure, this.state.run.layout),
      (shift) => {
        this.stopFrame();
        return this.applied(
          applySimulatorExperimentAction.bind(null, {
            kind: "workspaceProcedureLoaded",
            shift,
            copyId: `scenario-${crypto.randomUUID()}`,
            notice,
          }),
        );
      },
    );
  }
  private async saveScenario(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    const connection = this.props.connection;
    const shift = this.state.run.shift;
    if (
      connection.kind !== "workspace" ||
      !connection.canManage ||
      shift.kind !== "procedure" ||
      this.state.procedureLoad.kind === "loading"
    ) {
      return;
    }
    if (this.state.scenario.assumptionDraft.size > 0) {
      this.failWorkspaceOperation(simulatorNotices().runOrDiscardDraft);
      return;
    }
    const name = this.state.scenario.copyName.trim();
    const note = this.state.scenario.copyNote.trim();
    const id = this.state.scenario.copyId;
    if (!name || !note) {
      this.failWorkspaceOperation(simulatorNotices().nameAndNote);
      const input = event.currentTarget.elements.namedItem(
        !name ? "copyName" : "copyNote",
      );
      if (input instanceof HTMLElement) {
        input.focus();
      }
      return;
    }
    const generation = this.generation;
    this.startWorkspaceOperation();
    const result = await saveScenarioCopy(connection, {
      id,
      name,
      note,
      procedureRun: shift.normal,
    });
    if (!this.mounted || generation !== this.generation) {
      return;
    }
    if (result.kind !== "verified") {
      this.failWorkspaceOperation(result.message);
      return;
    }
    this.workspaceProcedureLoaded(result.scenario.procedure, result.notice);
  }
  private async loadScenarioId(id: string): Promise<void> {
    const connection = this.props.connection;
    if (
      connection.kind !== "workspace" ||
      this.state.procedureLoad.kind === "loading"
    ) {
      return;
    }
    if (
      this.state.scenario.assumptionDraft.size > 0 &&
      !window.confirm(simulatorNotices().confirmScenario)
    ) {
      return;
    }
    const generation = this.generation;
    this.startWorkspaceOperation();
    const result = await loadScenarioCopy(connection.organisationId, id);
    if (!this.mounted || generation !== this.generation) {
      return;
    }
    if (result.kind !== "ready") {
      this.failWorkspaceOperation(result.message);
      return;
    }
    this.workspaceProcedureLoaded(
      result.procedure,
      `Loaded “${result.copy.name}”. Scenario entity ID: ${result.copy.id}. Timing note: ${result.copy.note}`,
    );
  }
  private async createSample(): Promise<void> {
    const connection = this.props.connection;
    if (
      connection.kind !== "workspace" ||
      !connection.canManage ||
      this.state.procedureLoad.kind === "loading"
    ) {
      return;
    }
    if (
      this.state.scenario.assumptionDraft.size > 0 &&
      !window.confirm(simulatorNotices().confirmSample)
    ) {
      return;
    }
    const generation = this.generation;
    this.startWorkspaceOperation();
    const result = await createWorkspaceSample(connection);
    if (!this.mounted || generation !== this.generation) {
      return;
    }
    if (result.kind === "failed") {
      this.failWorkspaceOperation(result.message);
      return;
    }
    this.workspaceProcedureLoaded(
      result.procedure,
      simulatorNotices().sampleLoaded,
    );
  }
  private async loadProcedureId(value: string): Promise<void> {
    if (
      this.props.connection.kind !== "workspace" ||
      this.state.procedureLoad.kind === "loading"
    ) {
      return;
    }
    if (
      this.state.scenario.assumptionDraft.size > 0 &&
      !window.confirm(simulatorNotices().confirmProcedure)
    ) {
      return;
    }
    const generation = this.generation;
    this.startWorkspaceOperation();
    const result = await loadWorkspaceProcedure(
      this.props.connection.organisationId,
      value,
      normalRun(this.state).settings,
    );
    if (!this.mounted || generation !== this.generation) {
      return;
    }
    if (result.kind === "failed") {
      this.failWorkspaceOperation(result.message);
      return;
    }
    this.workspaceProcedureLoaded(
      result.procedure,
      simulatorNotices().procedureLoaded,
    );
  }
  private useSample(): void {
    if (this.state.procedureLoad.kind === "loading") {
      return;
    }
    if (
      this.state.scenario.assumptionDraft.size > 0 &&
      !window.confirm(simulatorNotices().confirmLocalSample)
    ) {
      return;
    }
    this.floorJob(
      () => sampleShift(sampleSettings(), this.state.run.layout),
      (shift) => {
        this.stopFrame();
        return this.applied(
          applySimulatorExperimentAction.bind(null, {
            kind: "localSampleSelected",
            shift,
            copyId: `scenario-${crypto.randomUUID()}`,
            notice: simulatorNotices().shiftReady,
          }),
        );
      },
    );
  }
  /**
   * Shows a new shift and records the step. The undo entry keeps the inputs
   * of the runs, not the runs: an undo or a redo asks the engine again.
   */
  private async showShift(
    label: string,
    action: Variant<
      SimulatorExperimentAction,
      "demoSelected" | "experimentApplied"
    >,
  ): Promise<void> {
    const before = floorInputs(this.state.run);
    const scenario = this.state.scenario;
    const after = shiftInputs(action.shift);
    this.stopFrame();
    await this.applied(applySimulatorExperimentAction.bind(null, action));
    floorPlanWorkspace.recordHistory({
      label,
      undo: () => {
        if (!this.mounted) return;
        this.floorJob(runFloorInputs.bind(null, before), (run) => {
          this.stopFrame();
          return this.applied((prev) => ({ ...prev, run, scenario }));
        });
      },
      redo: () => {
        if (!this.mounted) return;
        this.floorJob(rerunShiftInputs.bind(null, after), (shift) => {
          // A demo is a sample shift, and its inputs give a sample shift.
          const again =
            action.kind === "experimentApplied"
              ? { ...action, shift }
              : shift.kind === "sample"
                ? { ...action, shift }
                : null;
          if (again === null) return;
          this.stopFrame();
          return this.applied(applySimulatorExperimentAction.bind(null, again));
        });
      },
    });
  }
  private selectScene(
    selection: Selection,
    focus: "inspector" | "unchanged",
  ): void {
    if (focus === "inspector") {
      this.select(selection);
      return;
    }
    this.setState(
      applySimulatorViewAction.bind(null, {
        kind: "selectTimeline",
        selection,
      }),
    );
  }
  private select(selection: Selection): void {
    const opening =
      this.state.view.dock !== "inspector" ||
      this.state.view.selection.kind !== selection.kind;
    this.setState(
      applySimulatorViewAction.bind(null, { kind: "select", selection }),
      opening ? this.focusInspector : undefined,
    );
    rememberDock("inspector");
  }
  private focusInspector(): void {
    document.getElementById("workflow-heading-Inspector")?.focus();
  }
  private chooseDemo(preset: DemoPreset): void {
    if (this.state.procedureLoad.kind === "loading") {
      return;
    }
    if (
      this.state.scenario.assumptionDraft.size > 0 &&
      !window.confirm(simulatorNotices().confirmDemo)
    ) {
      return;
    }
    const demo = demoPreset(preset);
    this.floorJob(
      () => sampleShift(demo.settings, this.state.run.layout),
      (shift) =>
        this.showShift(`Load ${preset} demo`, {
          kind: "demoSelected",
          shift,
          variant: demo.variant,
          notice: simulatorNotices().demoReady,
        }),
    );
  }
  private changeAssumption(
    field: SettingsField,
    event: React.ChangeEvent<HTMLInputElement>,
  ): void {
    const prevDraft = new Map(this.state.scenario.assumptionDraft);
    const draft = new Map(this.state.scenario.assumptionDraft);
    const value = event.currentTarget.value;
    if (value === String(normalRun(this.state).settings[field])) {
      draft.delete(field);
    } else {
      draft.set(field, value);
    }
    this.setState(
      applySimulatorExperimentAction.bind(null, {
        kind: "assumptionDraftChanged",
        draft,
      }),
    );
    if (prevDraft.get(field) !== draft.get(field)) {
      const nextDraft = new Map(draft);
      floorPlanWorkspace.recordHistory({
        label: `Edit ${field} assumption`,
        coalesceKey: `assumption-draft:${field}`,
        coalesceWindowMs: 800,
        undo: () => {
          if (!this.mounted) return;
          this.setState(
            applySimulatorExperimentAction.bind(null, {
              kind: "assumptionDraftChanged",
              draft: new Map(prevDraft),
            }),
          );
        },
        redo: () => {
          if (!this.mounted) return;
          this.setState(
            applySimulatorExperimentAction.bind(null, {
              kind: "assumptionDraftChanged",
              draft: new Map(nextDraft),
            }),
          );
        },
      });
    }
  }
  private stageMeasuredSettings(settings: Settings): void {
    if (this.state.run.shift.kind !== "sample") return;
    const prevDraft = new Map(this.state.scenario.assumptionDraft);
    const current = normalRun(this.state).settings;
    const draft = new Map(this.state.scenario.assumptionDraft);
    for (const field of measuredSettingFields) {
      if (settings[field] === current[field]) draft.delete(field);
      else draft.set(field, String(settings[field]));
    }
    this.setState(
      applySimulatorExperimentAction.bind(null, {
        kind: "assumptionDraftChanged",
        draft,
      }),
    );
    const nextDraft = new Map(draft);
    floorPlanWorkspace.recordHistory({
      label: simulatorNotices().history.stageMeasured,
      undo: () => {
        if (!this.mounted) return;
        this.setState(
          applySimulatorExperimentAction.bind(null, {
            kind: "assumptionDraftChanged",
            draft: new Map(prevDraft),
          }),
        );
      },
      redo: () => {
        if (!this.mounted) return;
        this.setState(
          applySimulatorExperimentAction.bind(null, {
            kind: "assumptionDraftChanged",
            draft: new Map(nextDraft),
          }),
        );
      },
    });
  }
  private discardAssumptions(): void {
    const prevDraft = new Map(this.state.scenario.assumptionDraft);
    this.setState(
      applySimulatorExperimentAction.bind(null, {
        kind: "assumptionDraftDiscarded",
      }),
    );
    if (prevDraft.size > 0) {
      floorPlanWorkspace.recordHistory({
        label: simulatorNotices().history.discardDraft,
        undo: () => {
          if (!this.mounted) return;
          this.setState(
            applySimulatorExperimentAction.bind(null, {
              kind: "assumptionDraftChanged",
              draft: new Map(prevDraft),
            }),
          );
        },
        redo: () => {
          if (!this.mounted) return;
          this.setState(
            applySimulatorExperimentAction.bind(null, {
              kind: "assumptionDraftDiscarded",
            }),
          );
        },
      });
    }
  }
  private async applySurfaceEdit(): Promise<void> {
    const proposal = this.state.scenario.surfaceEditProposal;
    if (proposal === null) return;
    const result = await this.executor.execute({
      kind: "local",
      command: {
        schemaVersion: 1,
        kind: "apply_reviewed_edit",
        target: {
          surfaceSessionId: this.state.workspace.surfaceSessionId,
          surfaceEpoch: this.state.workspace.surfaceEpoch,
        },
        baseDraft: proposal.baseDraft,
        proposalDigest: proposal.proposalDigest,
      },
    });
    if (!this.mounted) return;
    if (result.kind === "rejected") {
      this.setState(
        applySimulatorWorkspaceAction.bind(null, {
          kind: "operationFailed",
          message: result.message,
        }),
      );
    }
  }
  private discardSurfaceEdit(): void {
    this.setState(
      applySimulatorExperimentAction.bind(null, {
        kind: "surfaceEditDiscarded",
      }),
    );
  }
  private undoSurfaceEdit(): void {
    this.setState(
      applySimulatorExperimentAction.bind(null, { kind: "surfaceEditUndone" }),
    );
  }
  private beforeUnload(event: BeforeUnloadEvent): void {
    if (this.state.scenario.assumptionDraft.size > 0) {
      event.preventDefault();
      event.returnValue = "";
    }
  }
  private runShift(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (this.state.procedureLoad.kind === "loading") {
      return;
    }
    const request = shiftRunRequest(
      this.state,
      this.state.scenario.assumptionDraft,
    );
    if (request.kind === "invalid") {
      this.setState(
        applySimulatorExperimentAction.bind(null, {
          kind: "assumptionsInvalid",
          error: request,
        }),
        this.focusError,
      );
      return;
    }
    this.floorJob(request.run, (shift) =>
      this.showShift(simulatorNotices().history.runAssumptions, {
        kind: "experimentApplied",
        shift,
        copyId: `scenario-${crypto.randomUUID()}`,
        notice: simulatorNotices().shiftRun,
      }),
    );
  }
  private focusError(): void {
    if (this.state.scenario.error) {
      this.openDock("inputs");
      const input = document.getElementById(
        `workflow-field-${this.state.scenario.error.field}`,
      );
      const details = input?.closest("details");
      if (details) {
        details.open = true;
      }
      requestAnimationFrame(focusElement.bind(null, input));
    }
  }
  private stopFrame(): void {
    this.playback.stop();
  }
  private togglePlay(): void {
    this.controlPlayback({
      kind: this.playback.snapshot().playback === "playing" ? "pause" : "play",
    });
  }
  private controlPlayback(action: BakeryPlaybackAction): void {
    this.setState(
      commitPlaybackAction.bind(null, action, this.playback.time.get()),
    );
  }
  private visibility(): void {
    if (document.hidden) this.playback.pause();
  }
  /**
   * The run whose events step the coarse playback time. A recording has no
   * run events, so its clock reaches React state at play and pause only.
   */
  private playingRun(): Run | null {
    const workspace = this.state.workspace;
    if (workspace.kind === "production") {
      const data = workspace.production.data;
      return data.kind === "ready" ? data.run : null;
    }
    return this.state.replay.kind === "workflow" ? activeRun(this.state) : null;
  }
  /** The bakery scene follows the live time of the shift replay. */
  private followTime(): void {
    if (this.state.replay.kind === "workflow")
      this.sceneController.update(this.sceneFrame());
  }
  private applyPlaybackUpdate(update: PlaybackUpdate): void {
    if (this.mounted) {
      this.setState(
        applySimulatorReplayAction.bind(null, {
          kind: "frameUpdated",
          time: update.time,
          playback: update.playback,
        }),
      );
    }
  }
  private goTo(time: number): void {
    this.controlPlayback({ kind: "seek", seconds: time });
  }
  private navigateRecording(navigation: RecordingNavigation): void {
    this.stopFrame();
    this.setState(
      applySimulatorReplayAction.bind(null, {
        kind: "recordingNavigated",
        navigation,
      }),
    );
  }
  private openRecording(): void {
    this.stopFrame();
    this.setState(openRecordingWorkspace);
  }
  private closeRecording(): void {
    this.stopBrowserPhysics();
    this.stopFrame();
    this.setState(closeRecordingWorkspace);
  }
  private workspace(action: BakeryWorkspaceAction): void {
    // Refactor 18, step 6: the reducer ends an activity and applies its
    // result in one update, only while the token is the session's activity.
    // An activity can start after an await, so `this.state` may not show it
    // yet; only the reducer sees every queued update. The route runs the
    // side effects of the result first, as for any other action.
    if (action.kind === "productionActivitySettled" && action.then !== null) {
      const then = action.then;
      if (then.kind === "acceptRecording") {
        // The acceptance checks its candidate and its epoch itself.
        this.setState(
          applyBakeryWorkspaceAction.bind(null, { ...action, then: null }),
        );
        void this.acceptRecording(then.target);
        return;
      }
      this.workspaceEffects(then);
      this.setState(applyBakeryWorkspaceAction.bind(null, action));
      return;
    }
    if (action.kind === "acceptRecording") {
      void this.acceptRecording(action.target);
      return;
    }
    this.workspaceEffects(action);
    this.setState(applyBakeryWorkspaceAction.bind(null, action));
  }
  /** What the page does beside the reducer for a workspace action. */
  private workspaceEffects(action: BakeryWorkspaceAction): void {
    if (
      action.kind === "openRehearsal" ||
      action.kind === "closeRehearsal" ||
      action.kind === "openProduction" ||
      action.kind === "closeProduction"
    )
      this.pausePlayback();
    if (
      action.kind === "closeRehearsal" ||
      action.kind === "openProduction" ||
      action.kind === "closeProduction"
    )
      this.stopBrowserPhysics();
    if (
      action.kind === "productionPrepared" ||
      action.kind === "rehearsalPrepared" ||
      action.kind === "productionPreparationFailed" ||
      (action.kind === "productionSaveVerified" && action.data !== null) ||
      action.kind === "rehearsalEdited" ||
      (action.kind === "rehearsalReviewResolved" &&
        action.decision === "apply") ||
      (action.kind === "productionReplacementResolved" &&
        action.decision === "apply") ||
      action.kind === "productionPreviewApplied"
    )
      this.productionRunReplaced();
  }
  private async acceptRecording(
    target: PreparedRecordingAcceptance,
  ): Promise<void> {
    try {
      const reference = await recordingAcceptanceReference(this.state, target);
      if (reference === null) return;
      const current = await resolveRecordingAcceptanceReference(
        this.state,
        reference,
      );
      if (
        current === null ||
        !this.mounted ||
        this.state.workspace.surfaceSessionId !== reference.surfaceSessionId ||
        this.state.workspace.surfaceEpoch !== reference.surfaceEpoch
      )
        return;
      this.pausePlayback();
      this.setState(
        applyBakeryWorkspaceAction.bind(null, {
          kind: "acceptRecording",
          target: { ...current, accepted: target.accepted },
        }),
      );
    } catch (error) {
      console.error("Unable to verify the recording candidate.", error);
    }
  }
  private recordingLoaded(
    recording: PhysicsReplay,
    completed?: () => void,
  ): void {
    if (this.state.replay.kind === "workflow") return;
    this.stopFrame();
    this.setState(
      applySimulatorReplayAction.bind(null, {
        kind: "recordingLoaded",
        recording,
      }),
      completed,
    );
  }
  private pausePlayback(): void {
    this.controlPlayback({ kind: "pause" });
  }
  private async rehearseRecording(
    recording: PhysicsReplay,
  ): Promise<string | null> {
    if (!canPrepareWorkcell(this.state))
      return "Finish or preserve the current run and its save outcome before preparing another rehearsal.";
    const result = await rehearsalFromRecording(
      rehearsalSettings(activeRun(this.state).settings),
      recording,
    );
    if (result.kind === "rejected") return result.message;
    if (!this.mounted) return null;
    this.pausePlayback();
    return new Promise(
      this.openRehearsedRecording.bind(this, recording, {
        plan: result.plan,
        notice: simulatorNotices().trayOpened,
      }),
    );
  }
  private openRehearsedRecording(
    recording: PhysicsReplay,
    prepared: PreparedWorkcell,
    resolve: (message: string | null) => void,
  ): void {
    this.setState(
      rehearsedRecording.bind(null, recording, prepared),
      this.rehearsalOpened.bind(this, prepared, resolve),
    );
  }
  private rehearsalOpened(
    prepared: PreparedWorkcell,
    resolve: (message: string | null) => void,
  ): void {
    const workspace = this.state.workspace;
    resolve(
      workspace.kind === "production" &&
        workspace.production.data.kind === "ready" &&
        workspace.production.data.plan === prepared.plan
        ? null
        : "The open recording or run changed. Your rehearsal was not opened.",
    );
  }

  // Opening, applying or failing a production run replaces the one a browser
  // run was executing. Its late results are rejected by the commit check.
  private productionRunReplaced(): void {
    const running = this.browserProduction.running;
    if (running) {
      this.browserProduction.stop();
      this.executor.finishSimulation(
        simulationRejected(
          "stale_surface",
          "The run changed during execution.",
        ),
      );
    }
    this.browserProduction.clear();
    if (this.mounted && (running || this.state.workcellNotice !== ""))
      this.setState({
        workcellNotice: running ? simulatorNotices().browserStoppedChanged : "",
      });
  }
  private runProductionInBrowser(): void {
    const workspace = this.state.workspace;
    if (
      workspace.kind !== "production" ||
      workspace.production.data.kind !== "ready" ||
      workspace.production.readOnly.length > 0 ||
      reviewBlocks(workspace.production) ||
      productionBusy(workspace.production)
    )
      return;
    if (this.browserProduction.running || this.browserPhysics.running) return;
    this.browserProduction.start(
      workspace.production.data.plan,
      this.state.run.layout,
      {
        commit: this.commitBrowserProductionRun.bind(this),
        reset: this.resetBrowserProductionRun.bind(this),
        finished: this.browserRunFinished.bind(this),
        failed: this.browserFailed.bind(this),
      },
    );
  }
  /** True while this run may change the production run: not after Stop. */
  private runCommits(runId: number, operationId: string | null): boolean {
    const job = this.browserProduction.job;
    return (
      this.mounted &&
      (job.kind === "starting" || job.kind === "running") &&
      job.runId === runId &&
      (operationId === null || job.operationId === operationId)
    );
  }
  private resetBrowserProductionRun(
    runId: number,
    previous: ProductionWorkcells,
    next: ProductionWorkcells,
  ): Promise<boolean> {
    if (!this.mounted) return Promise.resolve(false);
    return new Promise((resolve) => {
      this.setState(
        (state) =>
          !this.runCommits(runId, null)
            ? state
            : applyBakeryWorkspaceAction(
                { kind: "productionBrowserReset", previous, next },
                state,
              ),
        this.browserProductionCommitted.bind(this, next, resolve),
      );
    });
  }
  private async commitBrowserProductionRun(
    runId: number,
    previous: ProductionWorkcells,
    next: ProductionWorkcells,
    operationId: string,
  ): Promise<boolean> {
    if (!this.mounted || !(await this.executor.verifySimulationAccess()))
      return false;
    return new Promise(
      this.applyBrowserProductionRun.bind(
        this,
        runId,
        previous,
        next,
        operationId,
      ),
    );
  }
  private applyBrowserProductionRun(
    runId: number,
    previous: ProductionWorkcells,
    next: ProductionWorkcells,
    operationId: string,
    resolve: (accepted: boolean) => void,
  ): void {
    this.setState(
      this.updateBrowserProductionRun.bind(
        this,
        runId,
        previous,
        next,
        operationId,
      ),
      this.browserProductionCommitted.bind(this, next, resolve),
    );
  }
  private updateBrowserProductionRun(
    runId: number,
    previous: ProductionWorkcells,
    next: ProductionWorkcells,
    operationId: string,
    state: State,
  ): State {
    if (!this.runCommits(runId, operationId)) return state;
    return applyBakeryWorkspaceAction(
      { kind: "productionBrowserCommitted", previous, next, operationId },
      state,
    );
  }
  private browserProductionCommitted(
    next: ProductionWorkcells,
    resolve: (accepted: boolean) => void,
  ): void {
    resolve(
      this.mounted &&
        this.state.workspace.kind === "production" &&
        this.state.workspace.production.data.kind === "ready" &&
        this.state.workspace.production.data.plan === next,
    );
  }
  private browserRunFinished(message: string): void {
    if (this.mounted) this.setState({ workcellNotice: message });
  }
  // The page shows the job of its runner; nothing else writes `browserJob`.
  // A reload during a run would lose the steps that it has not committed.
  private runJobChanged(job: RunJob): void {
    if (runJobActive(job))
      window.addEventListener("beforeunload", warnBeforeUnload);
    else window.removeEventListener("beforeunload", warnBeforeUnload);
    if (this.mounted) this.setState({ browserJob: job });
  }
  private browserFailed(message: string): void {
    this.executor.finishSimulation(
      simulationRejected("simulation_failed", message),
    );
  }
  // Stops the page's browser production run. The job of another view, such
  // as the robot comparison, belongs to that view (Refactor 18, step 5A).
  private stopBrowserPhysics(): void {
    const wasRunning = this.browserProduction.running;
    this.browserProduction.stop();
    if (this.mounted)
      this.setState(applySimulatorBrowserStop.bind(null, wasRunning));
    this.executor.finishSimulation(
      simulationRejected(
        "stale_surface",
        "The browser simulation was stopped.",
      ),
    );
  }
  private seek(event: React.ChangeEvent<HTMLInputElement>): void {
    this.goTo(Number(event.currentTarget.value));
  }
  private restart(): void {
    this.controlPlayback({ kind: "restart" });
  }
  private nextEvent(): void {
    this.controlPlayback({ kind: "next_event" });
  }
  private chooseVariant(variant: ScheduleVariant): void {
    const prevVariant = this.state.run.variant;
    this.stopFrame();
    this.setState(
      applySimulatorReplayAction.bind(null, { kind: "chooseVariant", variant }),
    );
    if (prevVariant !== variant) {
      floorPlanWorkspace.recordHistory({
        label: `Switch to ${variant} shift`,
        undo: () => {
          if (!this.mounted) return;
          this.stopFrame();
          this.setState(
            applySimulatorReplayAction.bind(null, {
              kind: "chooseVariant",
              variant: prevVariant,
            }),
          );
        },
        redo: () => {
          if (!this.mounted) return;
          this.stopFrame();
          this.setState(
            applySimulatorReplayAction.bind(null, {
              kind: "chooseVariant",
              variant,
            }),
          );
        },
      });
    }
  }
  private chooseSpeed(speed: number): void {
    this.controlPlayback({ kind: "speed", speed });
  }
  private toggleCamera(): void {
    this.applyWorkspaceViewAction({
      kind: "setCamera",
      camera:
        this.state.view.camera === "overhead" ? "perspective" : "overhead",
    });
  }
  private resetCamera(): void {
    this.applyWorkspaceViewAction({ kind: "resetCamera" });
  }
  private setLabels(labels: SceneLabelMode): void {
    this.applyWorkspaceViewAction({ kind: "setLabels", labels });
  }
  private toggleMinimap(): void {
    this.applyWorkspaceViewAction({
      kind: "setMinimap",
      visible: !this.state.view.minimap,
    });
  }
  private toggleChrome(): void {
    this.applyWorkspaceViewAction({
      kind: "setChrome",
      chrome: this.state.view.chrome === "shown" ? "hidden" : "shown",
    });
  }
  private persistViewPreferences(): void {
    const owner = this.context;
    const document = owner?.document("kitchen");
    if (document?.area !== "kitchen" || owner === null) return;
    if (document.values.scene.labels !== this.state.view.labels)
      owner.edit({
        area: "kitchen",
        command: { kind: "set_scene_labels", labels: this.state.view.labels },
      });
    if (document.values.scene.minimap !== this.state.view.minimap)
      owner.edit({
        area: "kitchen",
        command: { kind: "set_minimap", visible: this.state.view.minimap },
      });
  }
  private syncViewPreferences(): void {
    const document = this.context?.document("kitchen");
    if (document?.area !== "kitchen") return;
    const scene = document.values.scene;
    if (
      scene.labels === this.state.view.labels &&
      scene.minimap === this.state.view.minimap
    )
      return;
    this.setState(
      applyPersonalScenePreferences.bind(null, scene.labels, scene.minimap),
    );
  }
  /** H hides the interface, L cycles label detail, and Cmd/Ctrl+Z / Cmd/Ctrl+Shift+Z / Cmd/Ctrl+Y undo and redo simulator edits. */
  private shortcut(event: KeyboardEvent): void {
    if (
      !event.defaultPrevented &&
      !event.altKey &&
      (event.metaKey || event.ctrlKey) &&
      undoRedoTarget(event.target)
    ) {
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        floorPlanWorkspace.undo();
        return;
      }
      if ((key === "z" && event.shiftKey) || (key === "y" && !event.shiftKey)) {
        event.preventDefault();
        floorPlanWorkspace.redo();
        return;
      }
    }
    if (
      this.ovenVisible ||
      event.defaultPrevented ||
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      this.state.replay.kind !== "workflow" ||
      !shortcutTarget(event.target)
    )
      return;
    switch (event.key) {
      case "h":
      case "H":
        event.preventDefault();
        this.toggleChrome();
        return;
      case "l":
      case "L":
        event.preventDefault();
        this.setLabels(nextLabelMode(this.state.view.labels));
        return;
      default:
        return;
    }
  }
  render(): React.ReactNode {
    const proposal = this.state.workspace.scenarioSaveProposal;
    const canConfirmScenarioSave =
      this.props.connection.kind === "workspace" &&
      this.props.connection.canManage;
    return (
      <PlaybackTimeContext.Provider value={this.playback.time}>
        <WorkflowSimulatorShell
          robotRunner={this.browserPhysics}
          ref={this.shell}
          connection={this.props.connection}
          view={simulatorShellView(this.state)}
          host={this.host}
          layoutDetails={this.layoutDetails}
          form={this.form}
          cameraView={this.state.view}
          controlView={this.applyWorkspaceViewAction.bind(this)}
          prepareRunOpen={this.prepareRunOpen.bind(this)}
          actions={this.actions}
        />
        <AgentScenarioSave
          proposal={proposal}
          canConfirm={canConfirmScenarioSave}
          confirm={this.confirmAgentScenarioSave}
          dismiss={this.dismissAgentScenarioSave}
        />
      </PlaybackTimeContext.Provider>
    );
  }

  private async confirmAgentScenarioSave(): Promise<void> {
    const proposal = this.state.workspace.scenarioSaveProposal;
    const connection = this.props.connection;
    if (
      proposal.kind === "none" ||
      proposal.kind === "saving" ||
      proposal.kind === "failed-before-save" ||
      proposal.kind === "verified" ||
      this.scenarioSaveInFlight !== null ||
      connection.kind !== "workspace" ||
      !connection.canManage
    )
      return;
    this.scenarioSaveInFlight = proposal.effectId;
    this.setState(
      applyBakeryWorkspaceAction.bind(null, {
        kind: "scenarioSaveStarted",
        effectId: proposal.effectId,
      }),
    );
    const origin = {
      kind: "agent_effect",
      effectId: proposal.effectId,
    } as const;
    let result;
    try {
      if (proposal.payload.kind === "scenario") {
        result = await savePreparedScenarioCopy(
          connection,
          proposal.payload.copy,
          origin,
        );
      } else {
        result = await savePreparedProductionScenario(
          connection.organisationId,
          connection.mutate,
          proposal.payload.copy,
          origin,
        );
      }
    } catch {
      this.scenarioSaveInFlight = null;
      if (this.mounted)
        this.setState(
          applyBakeryWorkspaceAction.bind(null, {
            kind: "scenarioSaveSettled",
            effectId: proposal.effectId,
            outcome: {
              kind: "outcome-unknown",
              message: simulatorNotices().saveInterrupted,
            },
          }),
        );
      return;
    }
    this.scenarioSaveInFlight = null;
    if (!this.mounted) return;
    if (result.kind === "failed-before-save" && proposal.kind !== "prepared") {
      this.setState(
        applyBakeryWorkspaceAction.bind(null, {
          kind: "scenarioSaveSettled",
          effectId: proposal.effectId,
          outcome: {
            kind: proposal.kind,
            message: `${result.message} The earlier save still needs reconciliation; its original copy is retained.`,
          },
        }),
      );
      return;
    }
    if (result.kind === "verified") {
      this.setState(
        applyBakeryWorkspaceAction.bind(null, {
          kind: "scenarioSaveSettled",
          effectId: proposal.effectId,
          outcome: {
            kind: "verified",
            message: simulatorNotices().copySaved,
          },
        }),
      );
      const notice = simulatorNotices().savedAs(
        proposal.manifest.name,
        proposal.manifest.id,
      );
      if (this.state.workspace.kind === "shift")
        this.setState(
          applySimulatorWorkspaceAction.bind(null, {
            kind: "noticeChanged",
            notice,
          }),
        );
      if (this.state.workspace.kind === "production")
        this.setState(
          applyBakeryWorkspaceAction.bind(null, {
            kind: "productionNoticeShown",
            notice,
          }),
        );
      return;
    }
    this.setState(
      applyBakeryWorkspaceAction.bind(null, {
        kind: "scenarioSaveSettled",
        effectId: proposal.effectId,
        outcome: { kind: result.kind, message: result.message },
      }),
    );
  }

  private dismissAgentScenarioSave(): void {
    const proposal = this.state.workspace.scenarioSaveProposal;
    if (
      proposal.kind !== "prepared" &&
      proposal.kind !== "failed-before-save" &&
      proposal.kind !== "verified"
    )
      return;
    this.setState(
      applyBakeryWorkspaceAction.bind(null, {
        kind: "scenarioSaveProposalCleared",
        effectId: proposal.effectId,
      }),
    );
  }

  private createViewActions(): WorkflowSimulatorActionGroups {
    return {
      shell: {
        toggleDock: this.toggleDock.bind(this),
        dockKeyDown: this.dockKeyDown.bind(this),
        resetView: this.resetView.bind(this),
        openDock: this.openDock.bind(this),
        openRecording: this.openRecording.bind(this),
        toggleChrome: this.toggleChrome.bind(this),
      },
      sceneView: {
        toggleCamera: this.toggleCamera,
        resetCamera: this.resetCamera.bind(this),
        focusStation: this.sceneController.focusStation.bind(
          this.sceneController,
        ),
        setLabels: this.setLabels.bind(this),
        toggleMinimap: this.toggleMinimap,
      },
      workflowInput: {
        closeDock: this.closeDock.bind(this),
        observeOperation: this.observeOperation,
        chooseDemo: this.chooseDemo.bind(this),
        discardAssumptions: this.discardAssumptions,
        runShift: this.runShift,
        changeAssumption: this.changeAssumption.bind(this),
        stageMeasuredSettings: this.stageMeasuredSettings.bind(this),
      },
      surfaceEdit: {
        apply: this.applySurfaceEdit.bind(this),
        discard: this.discardSurfaceEdit.bind(this),
        undo: this.undoSurfaceEdit.bind(this),
      },
      scenario: {
        closeDock: this.closeDock.bind(this),
        createSample: this.createSample,
        loadProcedureId: this.loadProcedureId,
        loadScenarioId: this.loadScenarioId,
        saveScenario: this.saveScenario,
        changeCopyName: this.changeCopyName,
        changeCopyNote: this.changeCopyNote,
        useSample: this.useSample,
      },
      inspector: {
        closeDock: this.closeDock.bind(this),
        select: this.select,
        observeOperation: this.observeOperation,
        goTo: this.goTo.bind(this),
        inspectInterval: this.inspectInterval,
      },
      comparison: {
        closeDock: this.closeDock.bind(this),
        compareOutage: this.compareOutage.bind(this),
        chooseVariant: this.chooseVariant.bind(this),
        pinBaseline: this.pinBaseline,
        inspectInterval: this.inspectInterval,
      },
      playback: {
        togglePlay: this.togglePlay,
        nextEvent: this.nextEvent,
        restart: this.restart,
        changeSpeed: this.chooseSpeed.bind(this),
        toggleDock: this.toggleDock.bind(this),
        seek: this.seek,
        select: this.select,
        seekInterval: this.seekInterval,
        seekStation: this.seekStation.bind(this),
        inspectInterval: this.inspectInterval,
      },
      recording: {
        nextEvent: this.nextEvent,
        close: this.closeRecording.bind(this),
        pause: this.pausePlayback.bind(this),
        toggle: this.togglePlay,
        seek: this.goTo.bind(this),
        changeSpeed: this.chooseSpeed.bind(this),
        loaded: this.recordingLoaded.bind(this),
        navigate: this.navigateRecording.bind(this),
        rehearse: this.rehearseRecording.bind(this),
      },
      workspace: this.workspace.bind(this),
      browser: {
        runProductionInBrowser: this.runProductionInBrowser.bind(this),
        stopSimulation: this.stopBrowserPhysics.bind(this),
        persistentOvenVisible: this.persistentOvenVisible.bind(this),
      },
    };
  }
  private inspectInterval(interval: Interval): void {
    const selection = selectionForInterval(interval);
    const opening =
      this.state.view.dock !== "inspector" ||
      this.state.view.selection.kind !== selection.kind;
    this.stopFrame();
    this.setState(
      applySimulatorViewAction.bind(null, {
        kind: "navigate",
        selection,
        time: interval.start,
        focus: "inspector",
      }),
      opening ? this.focusInspector : undefined,
    );
    rememberDock("inspector");
  }
  private seekInterval(interval: Interval): void {
    this.stopFrame();
    this.setState(
      applySimulatorViewAction.bind(null, {
        kind: "navigate",
        selection: selectionForInterval(interval),
        time: interval.start,
        focus: "unchanged",
      }),
    );
  }
  private seekStation(station: StationId, time: number): void {
    this.stopFrame();
    this.setState(
      applySimulatorViewAction.bind(null, {
        kind: "navigate",
        selection: { kind: "station", id: station },
        time,
        focus: "unchanged",
      }),
    );
  }
}

function openRecordingWorkspace(state: State): State {
  return applyBakeryWorkspaceAction(
    { kind: "openRehearsal" },
    applySimulatorReplayAction({ kind: "openRecording" }, state),
  );
}

function closeRecordingWorkspace(state: State): State {
  return applyBakeryWorkspaceAction(
    { kind: "closeRehearsal" },
    applySimulatorReplayAction({ kind: "closeRecording" }, state),
  );
}

function applyPersonalScenePreferences(
  labels: SceneLabelMode,
  minimap: boolean,
  state: State,
): State {
  const labelled = applySimulatorViewAction(
    { kind: "setLabels", labels },
    state,
  );
  return applySimulatorViewAction(
    { kind: "setMinimap", visible: minimap },
    labelled,
  );
}
