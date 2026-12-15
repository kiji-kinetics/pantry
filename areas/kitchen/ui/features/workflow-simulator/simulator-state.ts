import {
  IDLE_ACTIVITY,
  productionBusy,
  type ProductionActivityKind,
} from "./production-activity";
import type { RecipeView } from "./page-view";
import type { CatalogSection } from "./recipe-views";
import {
  NO_REVIEW,
  rehearsalReview,
  replacementReview,
  resultPending,
  resultReview,
  reviewBlocks,
  runReview,
  withoutResult,
  type ProductionReview,
  type RecordingCandidate,
  type ResultReview,
} from "./production-review";
import {
  IDLE_RUN_JOB,
  runJobActive,
  type RunJob,
} from "../production-run/run-job";
import type { SceneLife } from "../scene/scene-life";
import { simulatorNotices } from "./simulator-notices";
import type {
  BakeryWorkspaceViewAction,
  BakeryRecordingCameraView,
  BakeryShiftDock,
} from "@kiji-kinetics/bakery-model/bakery-surface";
import type { ProductionNavigation } from "./production-navigation.ts";
import {
  workspaceRunReviewCurrent,
  workspaceRunReviewPatch,
  type WorkspaceRunReview,
} from "./workspace-run-review.ts";
import {
  productionReplacementCurrent,
  acceptedProductionResults,
  newDraftIdentity,
  identityAfterSave,
  type PreparedProductionReplacement,
} from "./production-draft.ts";
import type { PreparedRehearsalReview } from "./rehearsal-edits.ts";
import {
  summarizeRun,
  type RunSummary,
} from "@kiji-kinetics/production-simulation/simulator/run-comparison";
export type SceneLabelMode = "auto" | "all" | "off";
import { sessionPlaybackSnapshot } from "@kiji-kinetics/production-simulation/simulator/playback-state";
import type { PlaybackSnapshot } from "@kiji-kinetics/production-simulation/simulator/playback-state";
import type {
  SettingsField,
  SettingsResult,
} from "@kiji-kinetics/bakery-model/bakery";

import type { ProcedureRun } from "@kiji-kinetics/production-simulation/simulator/procedure";
import { simulateProduction } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule";
import {
  type Run,
  type ScheduleVariant,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import { type ScheduleSpatialLayout } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-layout";
import {
  selectionExists,
  selectionForRun,
  type Selection,
} from "@kiji-kinetics/production-simulation/simulator/selection";
import type { CommerceMutationTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/api";
import type {
  RunSnapshotKind,
  RunSnapshotSummary,
} from "@kiji-kinetics/kitchen-control-api/saved-runs";
import type {
  PreparedWorkspaceRun,
  WorkspaceRunSave,
} from "./workspace-runs-api.ts";
import type { PhysicsReplay } from "@kiji-kinetics/bakery-model/bakery-physics";
import {
  readyProduction,
  rehearsalSessionPatch,
} from "./scheduled-rehearsal.ts";
import type { ProductionScenario } from "@kiji-kinetics/bakery-model/bakery-production-scenario";
import type { CompiledProcedure } from "@kiji-kinetics/bakery-model/bakery-procedure";
import type { PreparedRehearsalEdit } from "./rehearsal-edits.ts";
import {
  appliedRunPatch,
  editProductionDraft,
  previewPatch,
  type PreparedProductionPreview,
  type ProductionDraftEdit,
} from "./production-draft.ts";
import {
  initialProductionSession,
  leftProductionSession,
  preparationAgain,
  type FinancierPreset,
  type ProductionReady,
  type ProductionSession,
} from "./production-session.ts";
import type {
  ProductionProcedure,
  ProductionWorkcell,
  ProductionWorkcells,
} from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import type { BakerySurfaceEditProposalV1 } from "@kiji-kinetics/bakery-model/bakery-surface";
import type {
  AgentScenarioSaveManifest,
  AgentScenarioSavePayload,
} from "@kiji-kinetics/bakery-model/bakery-agent-scenario-save";
import {
  changePlaybackSpeed,
  closePhysicsReplay,
  initialPlaybackSession,
  loadPhysicsReplay,
  navigateRecording,
  previewRecordingDoor,
  type RecordingNavigation,
  openPhysicsReplay,
  recordingReplayView,
  resetWorkflowPlayback,
  seekActivePlayback,
  updateActivePlayback,
  workflowReplay,
  type PlaybackSession,
  type PlaybackUpdate,
  type RecordingReplayView,
  type ReplayState,
} from "@kiji-kinetics/production-simulation/simulator/playback-state";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";

type BakeryWorkspaceIdentity = Readonly<{
  surfaceSessionId: string;
  surfaceEpoch: number;
  production: ProductionSession;
  // The other procedure's session, kept while the operator switches examples.
  parkedProduction: ProductionSession | null;
  runSaves: Readonly<Record<RunSnapshotKind, WorkspaceRunSaveStatus>>;
  runSaveProposal:
    | Readonly<{ kind: "none"; prepared?: never }>
    | (Readonly<{ kind: "prepared" }> & AgentRunSaveProposal);
  scenarioSaveProposal:
    | Readonly<{
        kind: "none";
        payload?: never;
        manifest?: never;
        effectId?: never;
      }>
    | Readonly<{
        kind: "prepared";
        payload: AgentScenarioSavePayload;
        manifest: AgentScenarioSaveManifest;
        effectId: string;
        message?: never;
      }>
    | Readonly<{
        kind:
          | "saving"
          | "outcome-unknown"
          | "saved-readback-failed"
          | "failed-before-save"
          | "verified";
        payload: AgentScenarioSavePayload;
        manifest: AgentScenarioSaveManifest;
        effectId: string;
        message: string;
      }>;
}>;

export type AgentRunSaveProposal = Readonly<{
  prepared: PreparedWorkspaceRun;
  effectId: string;
}>;

export type WorkspaceRunSaveStatus =
  | Readonly<{
      kind: "idle";
      organisationId?: never;
      requestId?: never;
      id?: never;
      snapshot?: never;
    }>
  | Readonly<{
      kind: "saving";
      organisationId: string;
      requestId: string;
      id: string;
      name: string;
      agentEffectId: string | null;
      snapshot?: never;
      message?: never;
    }>
  | Readonly<{
      kind: "verified";
      organisationId: string;
      requestId: string;
      snapshot: RunSnapshotSummary;
      agentEffectId: string | null;
      id?: never;
      name?: never;
      message?: never;
    }>
  | Readonly<{
      kind: "saved-readback-failed";
      organisationId: string;
      requestId: string;
      snapshot: RunSnapshotSummary;
      message: string;
      agentEffectId: string | null;
      id?: never;
      name?: never;
    }>
  | Readonly<{
      kind: "outcome-unknown";
      organisationId: string;
      requestId: string;
      id: string;
      name: string;
      message: string;
      agentEffectId: string | null;
      snapshot?: never;
    }>
  | Readonly<{
      kind: "readback-confirmed";
      organisationId: string;
      requestId: string;
      id: string;
      name: string;
      agentEffectId: string | null;
      snapshot?: never;
      message?: never;
    }>
  | Readonly<{
      kind: "not-found";
      organisationId: string;
      requestId: string;
      id: string;
      name: string;
      agentEffectId: string | null;
      snapshot?: never;
      message?: never;
    }>;

export type BakeryWorkspaceState = BakeryWorkspaceIdentity &
  (
    | Readonly<{ kind: "shift" }>
    | Readonly<{ kind: "rehearsal" }>
    | Readonly<{ kind: "production" }>
  );

export type BakeryWorkspaceAction =
  | Readonly<{ kind: "workspaceRunOpenPrepared"; review: WorkspaceRunReview }>
  | Readonly<{
      kind: "workspaceRunOpenResolved";
      review: WorkspaceRunReview;
      decision: "apply" | "discard";
    }>
  | Readonly<{ kind: "activeRunChanged" }>
  | Readonly<{ kind: "openRehearsal" }>
  | Readonly<{ kind: "closeRehearsal" }>
  | Readonly<{
      kind: "openProduction";
      procedure?: ProductionProcedure;
      financierPreset?: FinancierPreset;
    }>
  | Readonly<{ kind: "closeProduction" }>
  // Opens a prepared rehearsal run; an open financier run is kept parked.
  | Readonly<{
      kind: "openRehearsalRun";
      plan: ProductionWorkcells;
      notice: string;
    }>
  // Refactor 18, step 6: typed changes of the production session. The
  // reducer builds each change from the session that it changes.
  | Readonly<{ kind: "productionNoticeShown"; notice: string }>
  | Readonly<{ kind: "productionSceneChanged"; scene: SceneLife }>
  | Readonly<{ kind: "financierPresetChosen"; preset: FinancierPreset }>
  | Readonly<{ kind: "manualTaskSelected"; id: string }>
  // A compiled production or rehearsal plan replaces the run.
  | Readonly<{
      kind: "productionPrepared";
      plan: ProductionWorkcells;
      notice: string;
    }>
  | Readonly<{
      kind: "rehearsalPrepared";
      plan: ProductionWorkcells;
      notice: string;
      keepView: boolean;
      readOnly: readonly string[];
    }>
  | Readonly<{ kind: "productionPreparationFailed"; notice: string }>
  /** The person asks again for a production that did not prepare. */
  | Readonly<{ kind: "productionPreparationRetried" }>
  | Readonly<{
      kind: "productionDefinitionOpened";
      definition: ProductionScenario;
      procedure: CompiledProcedure | null;
      plan: ProductionWorkcells;
      notice: string;
    }>
  // A verified save. `data` is the attached run when the run is the saved one.
  | Readonly<{
      kind: "productionSaveVerified";
      definition: ProductionScenario;
      preview: ProductionWorkcells;
      data: ProductionWorkcells | null;
      notice: string;
    }>
  // Any other save outcome: the draft identity follows the session's own.
  | Readonly<{
      kind: "productionSaveReported";
      draftId: string;
      unchanged: boolean;
      notice: string;
    }>
  | Readonly<{ kind: "productionConversionStarted"; notice: string }>
  // A file result, a run result or a rack layout opens as the one review.
  | Readonly<{
      kind: "productionReviewOpened";
      review: ResultReview | Variant<ProductionReview, "layout">;
      notice?: string;
      cursor?: PlaybackUpdate;
    }>
  | Readonly<{
      kind: "productionReviewClosed";
      kinds: readonly ProductionReview["kind"][];
      notice?: string;
    }>
  // Refactor 18, step 6: a session activity starts and ends by its token,
  // so an older operation cannot end or change a newer one. The end comes
  // first, then its result, as the guards of the result refuse a busy session.
  | Readonly<{
      kind: "productionActivityStarted";
      activity: Readonly<{ kind: ProductionActivityKind; token: string }>;
      notice?: string;
    }>
  | Readonly<{
      kind: "productionActivitySettled";
      token: string;
      then: BakeryWorkspaceAction | null;
    }>
  | Readonly<{
      kind: "productionActivityCancelled";
      kinds: readonly ProductionActivityKind[];
    }>
  // A prepared tray edit, applied only to the plan it was prepared from.
  | Readonly<{
      kind: "productionBaselineChanged";
      action: "pin" | "clear";
      source: Run;
      baseline: RunSummary | null;
    }>
  | Readonly<{
      kind: "rehearsalReviewPrepared";
      review: PreparedRehearsalReview;
    }>
  | Readonly<{
      kind: "rehearsalReviewResolved";
      review: PreparedRehearsalReview;
      decision: "apply" | "discard";
    }>
  | Readonly<{
      kind: "productionCandidateDiscarded";
      candidate: RecordingCandidate;
    }>
  | Readonly<{ kind: "productionNavigated"; navigation: ProductionNavigation }>
  | Readonly<{
      kind: "productionPanelShown";
      from: ProductionReady;
      panel: ProductionSession["panel"];
    }>
  | Readonly<{ kind: "rehearsalEdited"; edit: PreparedRehearsalEdit }>
  // Financier production authoring: a draft edit, a compiled preview of the
  // draft it was prepared from, and applying that preview as a fresh run.
  | Readonly<{ kind: "productionDraftEdited"; edit: ProductionDraftEdit }>
  | Readonly<{
      kind: "productionPreviewed";
      preview: PreparedProductionPreview;
    }>
  | Readonly<{
      kind: "productionReplacementPrepared";
      review: PreparedProductionReplacement;
    }>
  | Readonly<{
      kind: "productionReplacementResolved";
      review: PreparedProductionReplacement;
      decision: "apply" | "discard";
    }>
  | Readonly<{ kind: "productionPreviewApplied"; preview: ProductionReady }>
  | Readonly<{
      kind: "acceptRecording";
      target: PreparedRecordingAcceptance;
    }>
  | Readonly<{
      kind: "productionBrowserCommitted";
      previous: ProductionWorkcells;
      next: ProductionWorkcells;
      operationId: string;
    }>
  | Readonly<{
      kind: "productionBrowserReset";
      previous: ProductionWorkcells;
      next: ProductionWorkcells;
    }>
  | Readonly<{
      kind: "workspaceRunSaveStarted";
      runKind: RunSnapshotKind;
      organisationId: string;
      requestId: string;
      id: string;
      name: string;
      agentEffectId: string | null;
    }>
  | Readonly<{
      kind: "workspaceRunSaveProposed";
      prepared: PreparedWorkspaceRun;
      effectId: string;
    }>
  | Readonly<{
      kind: "scenarioSaveProposed";
      payload: AgentScenarioSavePayload;
      manifest: AgentScenarioSaveManifest;
      effectId: string;
    }>
  | Readonly<{
      kind: "scenarioSaveProposalCleared";
      effectId: string;
    }>
  | Readonly<{
      kind: "scenarioSaveStarted";
      effectId: string;
    }>
  | Readonly<{
      kind: "scenarioSaveSettled";
      effectId: string;
      outcome: Readonly<{
        kind:
          | "outcome-unknown"
          | "saved-readback-failed"
          | "failed-before-save"
          | "verified";
        message: string;
      }>;
    }>
  | Readonly<{
      kind: "workspaceRunSaveProposalCleared";
      id: string;
      effectId: string;
    }>
  | Readonly<{
      kind: "workspaceRunSaveAbandoned";
      organisationId: string;
      requestId: string;
      id: string;
      effectId: string;
    }>
  | Readonly<{
      kind: "workspaceRunSaveSettled";
      runKind: RunSnapshotKind;
      organisationId: string;
      requestId: string;
      outcome: WorkspaceRunSave;
    }>
  | Readonly<{
      kind: "workspaceRunSaveRecovered";
      runKind: RunSnapshotKind;
      organisationId: string;
      requestId: string;
      id: string;
      name: string;
    }>
  | Readonly<{
      kind: "workspaceRunSaveMissing";
      runKind: RunSnapshotKind;
      organisationId: string;
      requestId: string;
      id: string;
      name: string;
    }>;

export type RecordingAcceptanceTarget = Readonly<{
  kind: "production";
  candidate: RecordingCandidate;
}>;

export type PreparedRecordingAcceptance = RecordingAcceptanceTarget &
  Readonly<{
    accepted: Readonly<{
      from: ProductionWorkcells;
      plan: ProductionWorkcells;
    }>;
  }>;

export type SimulatorConnection =
  | Readonly<{
      kind: "workspace";
      organisationId: string;
      canManage: boolean;
      mutate: CommerceMutationTransport;
      /** The chat page, where Ask the agent starts. */
      chatPath?: string;
    }>
  | Readonly<{
      kind: "preview";
      organisationId?: never;
      canManage?: never;
      mutate?: never;
    }>;

export type SimulatorShift =
  | Readonly<{ kind: "sample"; normal: Run; outage: Run }>
  | Readonly<{
      kind: "procedure";
      normal: ProcedureRun;
      outage: ProcedureRun;
    }>;

export type SimulatorDock = BakeryShiftDock;

/** The floor runs that the page shows, and the layout that they ran on. */
export type RunSourceState = Readonly<{
  baseline: Run;
  shift: SimulatorShift;
  variant: ScheduleVariant;
  /** The floor layout of every run of this state; null is the built-in one. */
  layout: ScheduleSpatialLayout | null;
}>;

export type SceneLoadState = Readonly<{
  /** The life of the shift scene; its scene controller writes it. */
  status: SceneLife;
}>;

export type ProcedureLoadState =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>;

type ScenarioDraftState = Readonly<{
  assumptionDraft: ReadonlyMap<SettingsField, string>;
  draftRevision: number;
  surfaceEditProposal: BakerySurfaceEditProposalV1 | null;
  surfaceEditUndo: ReadonlyMap<SettingsField, string> | null;
  error: Variant<SettingsResult, "invalid"> | null;
  notice: string;
  copyId: string;
  copyName: string;
  copyNote: string;
}>;

export type SimulatorViewState = Readonly<{
  dock: SimulatorDock;
  selection: Selection;
  camera: BakeryRecordingCameraView["camera"];
  /** The 3D camera has left its home view, so Recenter has work to do. */
  cameraMoved: boolean;
  cameraResetRevision: number;
  labels: SceneLabelMode;
  /** The corner floor-plan overview, shown while no panel covers it. */
  minimap: boolean;
  /** The scene reports whether its layout has room for the overview. */
  overviewFits: boolean;
  /** Hidden chrome leaves only the playback bar over the 3D view. */
  chrome: "shown" | "hidden";
  /** The open recipe view, in the place of the floor or the production. */
  recipe: RecipeView | null;
  /** The section of the Recipes list that a production opens on. */
  catalogSection: CatalogSection | null;
}>;

/** View choices a person keeps between visits. */
export type SimulatorViewPreferences = Pick<
  SimulatorViewState,
  "labels" | "minimap"
>;

export const defaultViewPreferences: SimulatorViewPreferences = {
  labels: "auto",
  minimap: false,
};

export type SimulatorState = Readonly<{
  workspace: BakeryWorkspaceState;
  run: RunSourceState;
  replay: PlaybackSession;
  scene: SceneLoadState;
  procedureLoad: ProcedureLoadState;
  scenario: ScenarioDraftState;
  view: SimulatorViewState;
  // Browser MuJoCo runs of the open production or rehearsal run.
  workcellNotice: string;
  /**
   * The job of the page's browser production run. Only the route writes it,
   * from the runner's job (Refactor 18, step 5B); reducers read it.
   */
  browserJob: RunJob;
}>;

export type WorkflowInputView = Pick<RunSourceState, "shift" | "variant"> &
  Pick<ReplayState, "time"> &
  Pick<SimulatorViewState, "selection"> &
  Readonly<{
    procedureLoad: ProcedureLoadState;
    assumptionDraft: ScenarioDraftState["assumptionDraft"];
    error: ScenarioDraftState["error"];
  }>;

export type ScenarioView = Pick<RunSourceState, "shift" | "layout"> &
  Pick<ScenarioDraftState, "notice" | "copyName" | "copyNote"> &
  Readonly<{ procedureLoad: ProcedureLoadState }>;

export type InspectorView = Pick<RunSourceState, "shift" | "variant"> &
  Pick<ReplayState, "time"> &
  Pick<SimulatorViewState, "selection">;

export type ComparisonView = Pick<RunSourceState, "baseline"> &
  Pick<ScenarioDraftState, "assumptionDraft">;

export type PlaybackView = Pick<ReplayState, "time" | "playback" | "speed"> &
  Pick<SimulatorViewState, "selection"> &
  Pick<ScenarioDraftState, "notice"> &
  Readonly<{ scene: SceneLoadState["status"] }>;

export type WorkspaceCameraView = Pick<
  SimulatorViewState,
  "camera" | "cameraResetRevision"
>;

export type SceneControlsView = Pick<
  SimulatorViewState,
  "cameraMoved" | "labels" | "minimap" | "chrome"
> &
  Readonly<{
    top: boolean;
    scene: SceneLoadState["status"];
    /** The overview fits and no panel covers its corner. */
    overviewAvailable: boolean;
  }>;

export type SimulatorShellView = Readonly<{
  workspace: BakeryWorkspaceState;
  dock: SimulatorDock;
  run: Run;
  sourceKind: SimulatorShift["kind"];
  hasAssumptionDraft: boolean;
  surfaceEditProposal: BakerySurfaceEditProposalV1 | null;
  canUndoSurfaceEdit: boolean;
  workflowInput: WorkflowInputView;
  scenario: ScenarioView;
  inspector: InspectorView;
  comparison: ComparisonView;
  playback: PlaybackView;
  sceneView: SceneControlsView;
  recording: RecordingReplayView;
  /** The open recipe view and the Recipes section of a production. */
  recipe: SimulatorViewState["recipe"];
  catalogSection: SimulatorViewState["catalogSection"];
  workcellNotice: string;
  browserJob: SimulatorState["browserJob"];
}>;

type SimulatorReplayAction =
  | Readonly<{ kind: "openRecording" }>
  | Readonly<{ kind: "closeRecording" }>
  | Readonly<{ kind: "recordingLoaded"; recording: PhysicsReplay }>
  | Readonly<{ kind: "recordingNavigated"; navigation: RecordingNavigation }>
  | Readonly<{
      kind: "frameUpdated";
      time: number;
      playback: "paused" | "playing";
    }>
  | Readonly<{ kind: "goTo"; time: number }>
  | Readonly<{ kind: "chooseVariant"; variant: ScheduleVariant }>
  | Readonly<{ kind: "chooseSpeed"; speed: number }>
  | Readonly<{ kind: "compareOutage" }>
  | Readonly<{ kind: "pinBaseline" }>;

export type SimulatorViewAction =
  | BakeryWorkspaceViewAction
  | Readonly<{ kind: "select"; selection: Selection }>
  | Readonly<{ kind: "selectTimeline"; selection: Selection }>
  | Readonly<{
      kind: "navigate";
      selection: Selection;
      time: number;
      focus: "inspector" | "unchanged";
    }>
  | Readonly<{ kind: "cameraMoved"; moved: boolean }>
  | Readonly<{ kind: "overviewFits"; fits: boolean }>;

export type SimulatorExperimentAction =
  | Readonly<{
      kind: "workspaceProcedureLoaded";
      shift: Variant<SimulatorShift, "procedure">;
      copyId: string;
      notice: string;
    }>
  | Readonly<{
      kind: "localSampleSelected";
      shift: Variant<SimulatorShift, "sample">;
      copyId: string;
      notice: string;
    }>
  | Readonly<{
      kind: "demoSelected";
      shift: Variant<SimulatorShift, "sample">;
      variant: ScheduleVariant;
      notice: string;
    }>
  | Readonly<{
      kind: "experimentApplied";
      shift: SimulatorShift;
      copyId: string;
      notice: string;
    }>
  | Readonly<{
      kind: "spatialLayoutRecalculated";
      shift: SimulatorShift;
      layout: ScheduleSpatialLayout | null;
      notice: string;
    }>
  | Readonly<{
      // An undo of a shown shift: the runs of kept inputs and the scenario of
      // that time. The draft revision and the epoch move on.
      kind: "shiftRestored";
      run: RunSourceState;
      scenario: ScenarioDraftState;
    }>
  | Readonly<{
      // The layout moved without a change of walk times; runs stay.
      kind: "spatialLayoutChanged";
      layout: ScheduleSpatialLayout | null;
    }>
  | Readonly<{
      kind: "assumptionDraftChanged";
      draft: ReadonlyMap<SettingsField, string>;
    }>
  | Readonly<{ kind: "assumptionDraftDiscarded" }>
  | Readonly<{
      kind: "surfaceEditPrepared";
      proposal: BakerySurfaceEditProposalV1;
    }>
  | Readonly<{ kind: "surfaceEditDiscarded" }>
  | Readonly<{
      kind: "surfaceEditApplied";
      proposal: BakerySurfaceEditProposalV1;
    }>
  | Readonly<{ kind: "surfaceEditUndone" }>
  | Readonly<{
      kind: "assumptionsInvalid";
      error: Variant<SettingsResult, "invalid">;
    }>;

type SimulatorWorkspaceAction =
  | Readonly<{ kind: "operationStarted" }>
  | Readonly<{ kind: "operationFailed"; message: string }>
  | Readonly<{
      kind: "copyNameChanged";
      name: string;
      copyId: string;
    }>
  | Readonly<{
      kind: "copyNoteChanged";
      note: string;
      copyId: string;
    }>
  | Readonly<{ kind: "noticeChanged"; notice: string }>;

/**
 * The first state of the Simulator. `shift` is the sample shift as the engine
 * ran it on `layout` (`sampleSimulatorState` in `floor-shift.ts` runs it).
 */
export function initialSimulatorState(
  dock: SimulatorDock,
  shift: Variant<SimulatorShift, "sample">,
  preferences: SimulatorViewPreferences = defaultViewPreferences,
  layout: ScheduleSpatialLayout | null = null,
): SimulatorState {
  return {
    workspace: {
      kind: "shift",
      surfaceSessionId: crypto.randomUUID(),
      surfaceEpoch: 0,
      production: initialProductionSession(),
      parkedProduction: null,
      runSaves: {
        rehearsal: { kind: "idle" },
        production: { kind: "idle" },
        appliance: { kind: "idle" },
        linea: { kind: "idle" },
        eagle: { kind: "idle" },
        "persistent-production": { kind: "idle" },
      },
      runSaveProposal: { kind: "none" },
      scenarioSaveProposal: { kind: "none" },
    },
    run: {
      baseline: shift.normal,
      shift,
      variant: "normal",
      layout,
    },
    replay: initialPlaybackSession(),
    workcellNotice: "",
    browserJob: IDLE_RUN_JOB,
    scene: { status: "idle" },
    procedureLoad: { kind: "idle" },
    scenario: {
      assumptionDraft: new Map(),
      draftRevision: 0,
      surfaceEditProposal: null,
      surfaceEditUndo: null,
      error: null,
      notice: simulatorNotices().shiftReady,
      copyId: `scenario-${crypto.randomUUID()}`,
      copyName: "",
      copyNote: "",
    },
    view: {
      dock,
      selection: { kind: "batch", id: "A" },
      camera: "perspective",
      cameraMoved: false,
      cameraResetRevision: 0,
      labels: preferences.labels,
      minimap: preferences.minimap,
      overviewFits: false,
      chrome: "shown",
      recipe: null,
      catalogSection: null,
    },
  };
}

export function normalRun(state: SimulatorState): Run {
  return state.run.shift.kind === "sample"
    ? state.run.shift.normal
    : state.run.shift.normal.schedule;
}

function outageRun(state: SimulatorState): Run {
  return state.run.shift.kind === "sample"
    ? state.run.shift.outage
    : state.run.shift.outage.schedule;
}

export function activeRun(state: SimulatorState): Run {
  return state.run.variant === "normal" ? normalRun(state) : outageRun(state);
}

/** The compiled procedure of the shift; null for the local sample. */
export function shiftProcedure(
  state: SimulatorState,
): ProcedureRun["source"] | null {
  return state.run.shift.kind === "procedure"
    ? state.run.shift.normal.source
    : null;
}

export function simulatorShellView(state: SimulatorState): SimulatorShellView {
  const replay = workflowReplay(state.replay);
  return {
    workspace: state.workspace,
    dock: state.view.dock,
    run: activeRun(state),
    sourceKind: state.run.shift.kind,
    hasAssumptionDraft: state.scenario.assumptionDraft.size > 0,
    surfaceEditProposal: state.scenario.surfaceEditProposal,
    canUndoSurfaceEdit: state.scenario.surfaceEditUndo !== null,
    workflowInput: {
      shift: state.run.shift,
      procedureLoad: state.procedureLoad,
      assumptionDraft: state.scenario.assumptionDraft,
      error: state.scenario.error,
      selection: state.view.selection,
      time: replay.time,
      variant: state.run.variant,
    },
    scenario: {
      shift: state.run.shift,
      layout: state.run.layout,
      procedureLoad: state.procedureLoad,
      notice: state.scenario.notice,
      copyName: state.scenario.copyName,
      copyNote: state.scenario.copyNote,
    },
    inspector: {
      selection: state.view.selection,
      time: replay.time,
      shift: state.run.shift,
      variant: state.run.variant,
    },
    comparison: {
      baseline: state.run.baseline,
      assumptionDraft: state.scenario.assumptionDraft,
    },
    playback: {
      time: replay.time,
      playback: replay.playback,
      speed: replay.speed,
      scene: state.scene.status,
      notice: state.scenario.notice,
      selection: state.view.selection,
    },
    sceneView: {
      top: state.view.camera === "overhead",
      cameraMoved: state.view.cameraMoved,
      labels: state.view.labels,
      minimap: state.view.minimap,
      chrome: state.view.chrome,
      scene: state.scene.status,
      overviewAvailable: overviewAvailable(state.view),
    },
    recording: recordingReplayView(state.replay),
    recipe: state.view.recipe,
    catalogSection: state.view.catalogSection,
    workcellNotice: state.workcellNotice,
    browserJob: state.browserJob,
  };
}

export function applyBakeryWorkspaceAction(
  action: BakeryWorkspaceAction,
  state: SimulatorState,
): SimulatorState {
  switch (action.kind) {
    case "activeRunChanged":
      return {
        ...state,
        workspace: {
          ...state.workspace,
          surfaceEpoch: state.workspace.surfaceEpoch + 1,
        },
      };
    case "openRehearsal":
      return {
        ...state,
        workspace: {
          kind: "rehearsal",
          surfaceSessionId: state.workspace.surfaceSessionId,
          surfaceEpoch: state.workspace.surfaceEpoch + 1,
          production: state.workspace.production,
          parkedProduction: state.workspace.parkedProduction,
          runSaves: state.workspace.runSaves,
          runSaveProposal: state.workspace.runSaveProposal,
          scenarioSaveProposal: state.workspace.scenarioSaveProposal,
        },
      };
    case "closeRehearsal":
      return {
        ...state,
        view: {
          ...state.view,
          camera: state.view.camera === "overhead" ? "overhead" : "perspective",
          recipe: null,
        },
        workspace: {
          kind: "shift",
          surfaceSessionId: state.workspace.surfaceSessionId,
          surfaceEpoch: state.workspace.surfaceEpoch + 1,
          // The way back from a production comes here too.
          production: leftProductionSession(state.workspace.production),
          parkedProduction: state.workspace.parkedProduction,
          runSaves: state.workspace.runSaves,
          runSaveProposal: state.workspace.runSaveProposal,
          scenarioSaveProposal: state.workspace.scenarioSaveProposal,
        },
      };
    case "openProduction": {
      if (state.workspace.kind !== "rehearsal") return state;
      const procedure = action.procedure ?? "financier";
      const current = presetSession(
        state.workspace.production,
        action.financierPreset,
      );
      const parked =
        state.workspace.parkedProduction === null
          ? null
          : presetSession(
              state.workspace.parkedProduction,
              action.financierPreset,
            );
      const switched = current.procedure !== procedure;
      return {
        ...state,
        view: {
          ...state.view,
          camera: state.view.camera === "overhead" ? "overhead" : "perspective",
        },
        workspace: {
          kind: "production",
          surfaceSessionId: state.workspace.surfaceSessionId,
          surfaceEpoch: state.workspace.surfaceEpoch + 1,
          production: !switched
            ? current
            : parked?.procedure === procedure
              ? parked
              : initialProductionSession(procedure, action.financierPreset),
          parkedProduction: switched ? leftProductionSession(current) : parked,
          runSaves: state.workspace.runSaves,
          runSaveProposal: state.workspace.runSaveProposal,
          scenarioSaveProposal: state.workspace.scenarioSaveProposal,
        },
      };
    }
    case "closeProduction":
      if (state.workspace.kind !== "production") return state;
      return {
        ...state,
        // A recipe view takes the place of the production and ends with it.
        view: { ...state.view, recipe: null },
        workspace: {
          kind: "rehearsal",
          surfaceSessionId: state.workspace.surfaceSessionId,
          surfaceEpoch: state.workspace.surfaceEpoch + 1,
          production: leftProductionSession(state.workspace.production),
          parkedProduction: state.workspace.parkedProduction,
          runSaves: state.workspace.runSaves,
          runSaveProposal: state.workspace.runSaveProposal,
          scenarioSaveProposal: state.workspace.scenarioSaveProposal,
        },
      };
    case "openRehearsalRun": {
      if (action.plan.procedure !== "rehearsal") return state;
      const financier =
        [state.workspace.production, state.workspace.parkedProduction].find(
          isFinancierSession,
        ) ?? null;
      const initial = initialProductionSession("rehearsal");
      return {
        ...state,
        view: {
          ...state.view,
          camera: state.view.camera === "overhead" ? "overhead" : "perspective",
        },
        workspace: {
          kind: "production",
          surfaceSessionId: state.workspace.surfaceSessionId,
          surfaceEpoch: state.workspace.surfaceEpoch + 1,
          production: {
            ...initial,
            ...rehearsalSessionPatch(
              initial,
              action.plan,
              action.notice,
              false,
              state.run.layout,
            ),
          },
          parkedProduction:
            financier === null ? null : leftProductionSession(financier),
          runSaves: state.workspace.runSaves,
          runSaveProposal: state.workspace.runSaveProposal,
          scenarioSaveProposal: state.workspace.scenarioSaveProposal,
        },
      };
    }
    case "productionActivityStarted":
      return state.workspace.kind !== "production"
        ? state
        : changeProduction(
            state,
            action.notice === undefined
              ? { activity: action.activity }
              : { activity: action.activity, notice: action.notice },
          );
    case "productionActivitySettled": {
      if (!activityHolds(state, action.token)) return state;
      const idle = changeProduction(state, { activity: IDLE_ACTIVITY });
      return action.then === null
        ? idle
        : applyBakeryWorkspaceAction(action.then, idle);
    }
    case "productionActivityCancelled":
      return state.workspace.kind === "production" &&
        state.workspace.production.activity.kind !== "idle" &&
        action.kinds.includes(state.workspace.production.activity.kind)
        ? changeProduction(state, { activity: IDLE_ACTIVITY })
        : state;
    case "productionNoticeShown":
      return changeProduction(state, { notice: action.notice });
    case "productionSceneChanged":
      return changeProduction(state, { scene: action.scene });
    case "financierPresetChosen":
      return changeProduction(state, { financierPreset: action.preset });
    case "manualTaskSelected":
      return changeProduction(state, { manualTaskId: action.id });
    case "productionPrepared":
      return state.workspace.kind !== "production"
        ? state
        : changeProduction(
            state,
            appliedRunPatch(
              state.workspace.production,
              readyProduction(action.plan, state.run.layout),
              action.notice,
            ),
          );
    case "rehearsalPrepared":
      return state.workspace.kind !== "production"
        ? state
        : changeProduction(
            state,
            rehearsalSessionPatch(
              state.workspace.production,
              action.plan,
              action.notice,
              action.keepView,
              state.run.layout,
              action.readOnly,
            ),
          );
    case "productionPreparationFailed":
      return changeProduction(state, {
        data: { kind: "failed" },
        notice: action.notice,
      });
    case "productionPreparationRetried":
      return state.workspace.kind === "production" &&
        state.workspace.production.data.kind === "failed"
        ? changeProduction(state, preparationAgain())
        : state;
    case "productionDefinitionOpened": {
      const definition = action.definition;
      return changeProduction(state, {
        draft: definition.assignments,
        manualTasks: definition.manualTasks,
        presentation: definition.presentation,
        draftVariant: definition.variant,
        draftName: definition.name,
        draftNote: definition.note,
        identity: { kind: "saved", definition },
        sourceProcedure: action.procedure,
        preview: readyProduction(action.plan, state.run.layout),
        notice: action.notice,
      });
    }
    case "productionSaveVerified": {
      const saved: Partial<ProductionSession> = {
        identity: { kind: "saved", definition: action.definition },
        preview: readyProduction(action.preview, state.run.layout),
        notice: action.notice,
      };
      return changeProduction(
        state,
        action.data === null
          ? saved
          : { ...saved, data: readyProduction(action.data, state.run.layout) },
      );
    }
    case "productionSaveReported":
      return state.workspace.kind !== "production"
        ? state
        : changeProduction(state, {
            identity: identityAfterSave(
              state.workspace.production.identity,
              action.draftId,
              action.unchanged,
            ),
            notice: action.notice,
          });
    case "productionConversionStarted":
      return changeProduction(state, { readOnly: [], notice: action.notice });
    case "productionReviewOpened": {
      if (state.workspace.kind !== "production") return state;
      // A rack layout waits while a candidate, a run or a change waits.
      if (
        action.review.kind === "layout" &&
        reviewBlocks(state.workspace.production)
      )
        return state;
      return changeProduction(state, {
        review: action.review,
        panel: action.review.kind === "layout" ? "author" : "files",
        ...(action.notice === undefined ? {} : { notice: action.notice }),
        ...(action.cursor === undefined ? {} : { cursor: action.cursor }),
      });
    }
    case "productionReviewClosed":
      return state.workspace.kind !== "production" ||
        !action.kinds.includes(state.workspace.production.review.kind)
        ? action.notice === undefined
          ? state
          : changeProduction(state, { notice: action.notice })
        : changeProduction(state, {
            review: NO_REVIEW,
            ...(action.notice === undefined ? {} : { notice: action.notice }),
          });
    case "workspaceRunOpenPrepared": {
      if (
        !canOpenWorkspaceRun(state) ||
        state.workspace.kind !== "production" ||
        resultPending(state.workspace.production) ||
        !workspaceRunReviewCurrent(state.workspace.production, action.review)
      )
        return state;
      const session = state.workspace.production;
      return changeProduction(state, {
        review: { kind: "run", review: action.review },
        panel: "files",
        cursor: { time: session.cursor.time, playback: "paused" },
        notice: simulatorNotices().savedRunChecked,
      });
    }
    case "workspaceRunOpenResolved": {
      if (state.workspace.kind !== "production") return state;
      const session = state.workspace.production;
      if (runReview(session) !== action.review) return state;
      if (action.decision === "discard")
        return changeProduction(state, {
          review: NO_REVIEW,
          notice: simulatorNotices().savedRunDiscarded,
        });
      if (
        !canOpenWorkspaceRun(state) ||
        !workspaceRunReviewCurrent(session, action.review)
      )
        return state;
      return changeProduction(
        state,
        workspaceRunReviewPatch(session, action.review, state.run.layout),
      );
    }
    case "productionPanelShown": {
      if (
        state.workspace.kind !== "production" ||
        state.workspace.production.data !== action.from
      )
        return state;
      return changeProduction(state, { panel: action.panel });
    }
    case "productionNavigated": {
      if (
        state.workspace.kind !== "production" ||
        productionBusy(state.workspace.production) ||
        state.workspace.production.data !== action.navigation.from
      )
        return state;
      const { from, time, target } = action.navigation;
      if (!Number.isFinite(time) || time < 0 || time > from.run.end)
        return state;
      if (target.kind === "operation") {
        if (!from.plan.operations.includes(target.operation)) return state;
        return changeProduction(state, {
          operationId: target.operation.id,
          panel: "files",
          cursor: { time, playback: "paused" },
        });
      }
      if (!selectionExists(from.run, target.selection)) return state;
      let operationId = state.workspace.production.operationId;
      if (target.selection.kind === "task") {
        const operation = from.plan.operations.find(
          productionOperationHasId.bind(null, target.selection.id),
        );
        if (operation !== undefined) operationId = operation.id;
      }
      return changeProduction(state, {
        selection: target.selection,
        operationId,
        panel: "details",
        cursor: { time, playback: "paused" },
      });
    }
    case "productionBaselineChanged": {
      if (state.workspace.kind !== "production") return state;
      const session = state.workspace.production;
      if (
        session.data.kind !== "ready" ||
        productionBusy(session) ||
        (session.preview?.run ?? session.data.run) !== action.source ||
        session.baseline !== action.baseline
      )
        return state;
      return changeProduction(state, {
        baseline: action.action === "pin" ? summarizeRun(action.source) : null,
        notice:
          action.action === "pin"
            ? simulatorNotices().baselinePinned
            : simulatorNotices().baselineCleared,
      });
    }
    case "rehearsalReviewPrepared": {
      if (
        !canReviewRehearsal(state) ||
        state.workspace.kind !== "production" ||
        state.workspace.production.data.kind !== "ready" ||
        state.workspace.production.data.plan !== action.review.edit.from ||
        rehearsalReview(state.workspace.production) !== null
      )
        return state;
      return changeProduction(state, {
        review: { kind: "rehearsal", review: action.review },
        panel: "author",
        notice: simulatorNotices().reviewChange,
      });
    }
    case "rehearsalReviewResolved": {
      if (
        state.workspace.kind !== "production" ||
        rehearsalReview(state.workspace.production) !== action.review ||
        state.workspace.production.data.kind !== "ready" ||
        state.workspace.production.data.plan !== action.review.edit.from
      )
        return state;
      if (action.decision === "discard")
        return changeProduction(state, {
          review: NO_REVIEW,
          notice: simulatorNotices().changeDiscarded,
        });
      if (!canReviewRehearsal(state)) return state;
      return changeProduction(
        state,
        rehearsalSessionPatch(
          state.workspace.production,
          action.review.edit.plan,
          action.review.edit.notice,
          false,
          state.run.layout,
        ),
      );
    }
    case "rehearsalEdited": {
      if (state.workspace.kind !== "production") return state;
      if (runJobActive(state.browserJob)) return state;
      const session = state.workspace.production;
      if (
        session.procedure !== "rehearsal" ||
        session.readOnly.length > 0 ||
        session.data.kind !== "ready" ||
        session.data.plan !== action.edit.from
      )
        return state;
      return changeProduction(state, {
        ...rehearsalSessionPatch(
          session,
          action.edit.plan,
          action.edit.notice,
          true,
          state.run.layout,
        ),
        cursor: { time: session.cursor.time, playback: "paused" },
      });
    }
    case "productionDraftEdited": {
      if (state.workspace.kind !== "production") return state;
      const session = state.workspace.production;
      if (session.procedure !== "financier" || session.data.kind !== "ready")
        return state;
      const result = editProductionDraft(session, action.edit);
      return changeProduction(
        state,
        result.kind === "ready" ? result.patch : { notice: result.message },
      );
    }
    case "productionPreviewed": {
      if (state.workspace.kind !== "production") return state;
      const patch = previewPatch(state.workspace.production, action.preview);
      return patch === null ? state : changeProduction(state, patch);
    }
    case "productionReplacementPrepared": {
      if (
        !canReplaceProduction(state) ||
        state.workspace.kind !== "production" ||
        replacementReview(state.workspace.production) !== null ||
        !productionReplacementCurrent(state.workspace.production, action.review)
      )
        return state;
      return changeProduction(state, {
        review: { kind: "replacement", review: action.review },
        panel: "author",
        notice: simulatorNotices().reviewReplacement,
      });
    }
    case "productionReplacementResolved": {
      if (
        state.workspace.kind !== "production" ||
        replacementReview(state.workspace.production) !== action.review
      )
        return state;
      if (action.decision === "discard")
        return changeProduction(state, {
          review: NO_REVIEW,
          notice: simulatorNotices().replacementDiscarded,
        });
      if (
        !canReplaceProduction(state) ||
        !productionReplacementCurrent(state.workspace.production, action.review)
      )
        return state;
      const session = state.workspace.production;
      const preset = action.review.summary.source;
      return changeProduction(state, {
        ...appliedRunPatch(
          session,
          action.review.proposed,
          simulatorNotices().replacementApplied,
        ),
        review: NO_REVIEW,
        ...(preset === "preview"
          ? {}
          : {
              identity: newDraftIdentity(),
              sourceProcedure: null,
              financierPreset: preset,
            }),
      });
    }
    case "productionPreviewApplied": {
      if (state.workspace.kind !== "production") return state;
      const session = state.workspace.production;
      if (
        !canReplaceProduction(state) ||
        session.data.kind !== "ready" ||
        acceptedProductionResults(session.data.plan) > 0 ||
        replacementReview(session) !== null ||
        session.procedure !== "financier" ||
        session.preview === null ||
        session.preview !== action.preview
      )
        return state;
      return changeProduction(
        state,
        appliedRunPatch(
          session,
          action.preview,
          simulatorNotices().previewApplied,
        ),
      );
    }
    case "productionCandidateDiscarded": {
      if (
        state.workspace.kind !== "production" ||
        state.workspace.production.review !== action.candidate
      )
        return state;
      return changeProduction(state, {
        review: NO_REVIEW,
        notice: simulatorNotices().runKept,
      });
    }
    case "acceptRecording": {
      const target = action.target;
      if (state.workspace.kind !== "production") return state;
      const session = state.workspace.production;
      if (session.data.kind !== "ready" || session.review !== target.candidate)
        return state;
      const result =
        target.accepted.from === session.data.plan
          ? { kind: "ready" as const, plan: target.accepted.plan }
          : {
              kind: "rejected" as const,
              message: simulatorNotices().runChangedBeforeAcceptance,
            };
      if (result.kind === "rejected")
        return changeProduction(state, {
          review: NO_REVIEW,
          notice: result.message,
        });
      const operation = result.plan.operations.find(
        productionOperationHasId.bind(null, target.candidate.operationId),
      );
      if (operation === undefined) return state;
      const accepted: ProductionReady = {
        kind: "ready",
        plan: result.plan,
        run: simulateProduction(result.plan, state.run.layout),
      };
      return changeProduction(state, {
        data: accepted,
        preview: accepted,
        cursor: { time: 0, playback: "paused" },
        review: NO_REVIEW,
        operationId: operation.id,
        selection: { kind: "batch", id: operation.batchId },
        notice: simulatorNotices().evidenceAccepted,
      });
    }
    case "productionBrowserCommitted": {
      // Run in browser authorizes its own results. A changed run rejects them.
      if (state.workspace.kind !== "production") return state;
      const session = state.workspace.production;
      if (
        session.data.kind !== "ready" ||
        session.data.plan !== action.previous
      )
        return state;
      const operation = action.next.operations.find(
        productionOperationHasId.bind(null, action.operationId),
      );
      if (operation === undefined) return state;
      const run = simulateProduction(action.next, state.run.layout);
      const committed: ProductionReady = {
        kind: "ready",
        plan: action.next,
        run,
      };
      return changeProduction(state, {
        data: committed,
        // Only a preview of the running plan follows its results. A draft
        // stays unchanged; applying it replaces this run.
        preview:
          session.preview !== null && session.preview.plan === action.previous
            ? committed
            : session.preview,
        cursor: {
          time: Math.min(session.cursor.time, run.end),
          playback: "paused",
        },
        review: withoutResult(session),
        operationId: operation.id,
        selection: { kind: "batch", id: operation.batchId },
        notice:
          operation.attempt.kind === "awaiting-evidence"
            ? `Running ${operation.id} in this browser.`
            : `Browser result accepted for ${operation.id}. Production recomputed through the same scheduler.`,
      });
    }
    case "productionBrowserReset": {
      if (state.workspace.kind !== "production") return state;
      const session = state.workspace.production;
      if (
        session.data.kind !== "ready" ||
        session.data.plan !== action.previous
      )
        return state;
      const run = simulateProduction(action.next, state.run.layout);
      const reset: ProductionReady = {
        kind: "ready",
        plan: action.next,
        run,
      };
      return changeProduction(state, {
        data: reset,
        preview:
          session.preview !== null && session.preview.plan === action.previous
            ? reset
            : session.preview,
        cursor: { time: 0, playback: "paused" },
        review: withoutResult(session),
        notice: simulatorNotices().resultsCleared,
      });
    }
    case "workspaceRunSaveProposed": {
      if (
        !(
          state.workspace.kind === "rehearsal" ||
          (state.workspace.kind === "production" &&
            state.workspace.production.procedure === "rehearsal")
        ) ||
        action.prepared.snapshot.kind !== "rehearsal"
      )
        return state;
      const save = state.workspace.runSaves.rehearsal;
      if (
        save.kind !== "idle" &&
        save.agentEffectId !== null &&
        (save.kind === "saving" ||
          save.kind === "outcome-unknown" ||
          save.kind === "saved-readback-failed" ||
          save.kind === "not-found")
      )
        return state;
      return {
        ...state,
        workspace: {
          ...state.workspace,
          runSaveProposal: {
            kind: "prepared",
            prepared: action.prepared,
            effectId: action.effectId,
          },
        },
      };
    }
    case "scenarioSaveProposed": {
      if (state.workspace.scenarioSaveProposal.kind !== "none") return state;
      if (
        (action.payload.kind === "scenario" &&
          state.workspace.kind !== "shift") ||
        (action.payload.kind === "production-scenario" &&
          state.workspace.kind !== "production")
      )
        return state;
      return {
        ...state,
        workspace: {
          ...state.workspace,
          scenarioSaveProposal: {
            kind: "prepared",
            payload: action.payload,
            manifest: action.manifest,
            effectId: action.effectId,
          },
        },
      };
    }
    case "scenarioSaveProposalCleared": {
      if (
        (state.workspace.scenarioSaveProposal.kind !== "prepared" &&
          state.workspace.scenarioSaveProposal.kind !== "failed-before-save" &&
          state.workspace.scenarioSaveProposal.kind !== "verified") ||
        state.workspace.scenarioSaveProposal.effectId !== action.effectId
      )
        return state;
      return {
        ...state,
        workspace: {
          ...state.workspace,
          scenarioSaveProposal: { kind: "none" },
        },
      };
    }
    case "scenarioSaveStarted": {
      const proposal = state.workspace.scenarioSaveProposal;
      if (
        (proposal.kind !== "prepared" &&
          proposal.kind !== "outcome-unknown" &&
          proposal.kind !== "saved-readback-failed") ||
        proposal.effectId !== action.effectId
      )
        return state;
      return {
        ...state,
        workspace: {
          ...state.workspace,
          scenarioSaveProposal: {
            kind: "saving",
            payload: proposal.payload,
            manifest: proposal.manifest,
            effectId: proposal.effectId,
            message: simulatorNotices().savingCopy,
          },
        },
      };
    }
    case "scenarioSaveSettled": {
      const proposal = state.workspace.scenarioSaveProposal;
      if (proposal.kind !== "saving" || proposal.effectId !== action.effectId)
        return state;
      return {
        ...state,
        workspace: {
          ...state.workspace,
          scenarioSaveProposal: {
            kind: action.outcome.kind,
            payload: proposal.payload,
            manifest: proposal.manifest,
            effectId: proposal.effectId,
            message: action.outcome.message,
          },
        },
      };
    }
    case "workspaceRunSaveProposalCleared": {
      const proposal = state.workspace.runSaveProposal;
      if (
        proposal.kind !== "prepared" ||
        proposal.prepared.id !== action.id ||
        proposal.effectId !== action.effectId
      )
        return state;
      return {
        ...state,
        workspace: { ...state.workspace, runSaveProposal: { kind: "none" } },
      };
    }
    case "workspaceRunSaveAbandoned": {
      const save = state.workspace.runSaves.rehearsal;
      if (
        save.kind !== "not-found" ||
        save.organisationId !== action.organisationId ||
        save.requestId !== action.requestId ||
        save.id !== action.id ||
        save.agentEffectId !== action.effectId
      )
        return state;
      const reset = withWorkspaceRunSave(state, "rehearsal", {
        kind: "idle",
      });
      return applyBakeryWorkspaceAction(
        {
          kind: "workspaceRunSaveProposalCleared",
          id: action.id,
          effectId: action.effectId,
        },
        reset,
      );
    }
    case "workspaceRunSaveStarted": {
      const current = state.workspace.runSaves[action.runKind];
      if (
        current.kind !== "idle" &&
        current.organisationId === action.organisationId &&
        (current.kind === "saving" ||
          current.kind === "outcome-unknown" ||
          current.kind === "saved-readback-failed")
      )
        return state;
      if (
        current.kind === "not-found" &&
        current.organisationId === action.organisationId &&
        (current.id !== action.id ||
          current.name !== action.name ||
          current.agentEffectId !== action.agentEffectId)
      )
        return state;
      const saving: WorkspaceRunSaveStatus = {
        kind: "saving",
        organisationId: action.organisationId,
        requestId: action.requestId,
        id: action.id,
        name: action.name,
        agentEffectId: action.agentEffectId,
      };
      return withWorkspaceRunSave(state, action.runKind, saving);
    }
    case "workspaceRunSaveSettled": {
      const current = state.workspace.runSaves[action.runKind];
      if (
        current.kind !== "saving" ||
        current.organisationId !== action.organisationId ||
        current.requestId !== action.requestId
      )
        return state;
      const settled = settledWorkspaceRunSave(
        current,
        action.runKind,
        action.outcome,
      );
      const updated = withWorkspaceRunSave(state, action.runKind, settled);
      if (settled.kind === "verified" && current.agentEffectId !== null)
        return applyBakeryWorkspaceAction(
          {
            kind: "workspaceRunSaveProposalCleared",
            id: settled.snapshot.id,
            effectId: current.agentEffectId,
          },
          updated,
        );
      return updated;
    }
    case "workspaceRunSaveRecovered": {
      const current = state.workspace.runSaves[action.runKind];
      if (
        (current.kind !== "outcome-unknown" &&
          current.kind !== "saved-readback-failed" &&
          current.kind !== "not-found") ||
        current.organisationId !== action.organisationId ||
        current.requestId !== action.requestId
      )
        return state;
      const id =
        current.kind === "saved-readback-failed"
          ? current.snapshot.id
          : current.id;
      const name =
        current.kind === "saved-readback-failed"
          ? current.snapshot.name
          : current.name;
      if (id !== action.id || name !== action.name) return state;
      const updated = withWorkspaceRunSave(state, action.runKind, {
        kind: "readback-confirmed",
        organisationId: current.organisationId,
        requestId: current.requestId,
        id,
        name,
        agentEffectId: current.agentEffectId,
      });
      if (current.agentEffectId !== null)
        return applyBakeryWorkspaceAction(
          {
            kind: "workspaceRunSaveProposalCleared",
            id,
            effectId: current.agentEffectId,
          },
          updated,
        );
      return updated;
    }
    case "workspaceRunSaveMissing": {
      const current = state.workspace.runSaves[action.runKind];
      if (
        (current.kind !== "outcome-unknown" &&
          current.kind !== "saved-readback-failed" &&
          current.kind !== "not-found") ||
        current.organisationId !== action.organisationId ||
        current.requestId !== action.requestId
      )
        return state;
      const id =
        current.kind === "saved-readback-failed"
          ? current.snapshot.id
          : current.id;
      const name =
        current.kind === "saved-readback-failed"
          ? current.snapshot.name
          : current.name;
      if (id !== action.id || name !== action.name) return state;
      return withWorkspaceRunSave(state, action.runKind, {
        kind: "not-found",
        organisationId: current.organisationId,
        requestId: current.requestId,
        id,
        name,
        agentEffectId: current.agentEffectId,
      });
    }
    default:
      return assertNever(action, "Unexpected simulator action");
  }
}

function withWorkspaceRunSave(
  state: SimulatorState,
  runKind: RunSnapshotKind,
  save: WorkspaceRunSaveStatus,
): SimulatorState {
  return {
    ...state,
    workspace: {
      ...state.workspace,
      runSaves: { ...state.workspace.runSaves, [runKind]: save },
    },
  };
}

function settledWorkspaceRunSave(
  started: Variant<WorkspaceRunSaveStatus, "saving">,
  runKind: RunSnapshotKind,
  outcome: WorkspaceRunSave,
): WorkspaceRunSaveStatus {
  switch (outcome.kind) {
    case "verified":
      if (
        outcome.snapshot.id !== started.id ||
        outcome.snapshot.kind !== runKind
      )
        return unknownWorkspaceRunSave(started);
      return {
        kind: "verified",
        organisationId: started.organisationId,
        requestId: started.requestId,
        snapshot: outcome.snapshot,
        agentEffectId: started.agentEffectId,
      };
    case "saved-readback-failed":
      if (
        outcome.snapshot.id !== started.id ||
        outcome.snapshot.kind !== runKind
      )
        return unknownWorkspaceRunSave(started);
      return {
        kind: "saved-readback-failed",
        organisationId: started.organisationId,
        requestId: started.requestId,
        snapshot: outcome.snapshot,
        message: outcome.message,
        agentEffectId: started.agentEffectId,
      };
    case "outcome-unknown":
      return {
        kind: "outcome-unknown",
        organisationId: started.organisationId,
        requestId: started.requestId,
        id: started.id,
        name: started.name,
        message: outcome.message,
        agentEffectId: started.agentEffectId,
      };
    default:
      return assertNever(outcome, "Unexpected simulator action");
  }
}

function unknownWorkspaceRunSave(
  started: Variant<WorkspaceRunSaveStatus, "saving">,
): WorkspaceRunSaveStatus {
  return {
    kind: "outcome-unknown",
    organisationId: started.organisationId,
    requestId: started.requestId,
    id: started.id,
    name: started.name,
    message: `The save outcome for ${started.id} is uncertain. Check that run before another save.`,
    agentEffectId: started.agentEffectId,
  };
}

// A recording opened in the rehearsal workspace replaces what chat observed.
function activateRehearsalRun(
  previous: SimulatorState,
  next: SimulatorState,
): SimulatorState {
  return previous.workspace.kind === "rehearsal"
    ? applyBakeryWorkspaceAction({ kind: "activeRunChanged" }, next)
    : next;
}

export function applySimulatorReplayAction(
  action: SimulatorReplayAction,
  state: SimulatorState,
): SimulatorState {
  switch (action.kind) {
    case "openRecording":
      return { ...state, replay: openPhysicsReplay(state.replay) };
    case "closeRecording":
      return {
        ...state,
        view: {
          ...state.view,
          camera: state.view.camera === "overhead" ? "overhead" : "perspective",
          recipe: null,
        },
        replay: closePhysicsReplay(state.replay),
      };
    case "recordingLoaded":
      return activateRehearsalRun(state, {
        ...state,
        view: {
          ...state.view,
          camera: state.view.camera === "overhead" ? "overhead" : "perspective",
        },
        replay: loadPhysicsReplay(state.replay, action.recording),
      });
    case "recordingNavigated": {
      if (
        state.workspace.kind !== "rehearsal" ||
        state.replay.kind !== "recording"
      )
        return state;
      const replay = navigateRecording(state.replay, action.navigation);
      return replay === state.replay ? state : { ...state, replay };
    }
    case "frameUpdated":
      if (state.workspace.kind === "production")
        return changeProduction(state, {
          cursor: { time: action.time, playback: action.playback },
        });
      return {
        ...state,
        replay: updateActivePlayback(state.replay, action),
      };
    case "goTo":
      if (state.workspace.kind === "production") {
        if (!Number.isFinite(action.time)) return state;
        return changeProduction(state, {
          cursor: {
            time: Math.max(
              0,
              Math.min(simulatorPlaybackSnapshot(state).end, action.time),
            ),
            playback: "paused",
          },
        });
      }
      return {
        ...state,
        replay: seekActivePlayback(
          state.replay,
          action.time,
          activeRun(state).end,
        ),
      };
    case "chooseVariant":
      if (action.variant === state.run.variant) return state;
      return applyBakeryWorkspaceAction(
        { kind: "activeRunChanged" },
        {
          ...state,
          run: { ...state.run, variant: action.variant },
          view: {
            ...state.view,
            selection: selectionForRun(
              action.variant === "normal" ? normalRun(state) : outageRun(state),
              state.view.selection,
            ),
          },
          replay: resetWorkflowPlayback(state.replay),
        },
      );
    case "chooseSpeed":
      if (state.workspace.kind === "production") return state;
      return {
        ...state,
        replay: changePlaybackSpeed(state.replay, action.speed),
      };
    case "compareOutage": {
      const compared: SimulatorState = {
        ...state,
        view: {
          ...state.view,
          selection: selectionForRun(outageRun(state), state.view.selection),
        },
        run: {
          ...state.run,
          baseline: normalRun(state),
          variant: "outage",
        },
        replay: resetWorkflowPlayback(state.replay),
      };
      return state.run.variant === "outage"
        ? compared
        : applyBakeryWorkspaceAction({ kind: "activeRunChanged" }, compared);
    }
    case "pinBaseline":
      return {
        ...state,
        run: { ...state.run, baseline: activeRun(state) },
      };
    default:
      return assertNever(action, "Unexpected simulator action");
  }
}

export function applySimulatorViewAction(
  action: SimulatorViewAction,
  state: SimulatorState,
): SimulatorState {
  switch (action.kind) {
    case "openDock":
      return { ...state, view: { ...state.view, dock: action.dock } };
    case "resetView":
      return {
        ...state,
        view: {
          ...state.view,
          dock: "closed",
          camera: "perspective",
          cameraMoved: false,
          cameraResetRevision: state.view.cameraResetRevision + 1,
        },
      };
    case "select":
      if (!selectionExists(activeRun(state), action.selection)) return state;
      return {
        ...state,
        view: {
          ...state.view,
          selection: action.selection,
          dock: "inspector",
        },
      };
    case "selectTimeline":
      if (!selectionExists(activeRun(state), action.selection)) return state;
      return {
        ...state,
        view: { ...state.view, selection: action.selection },
      };
    case "navigate": {
      if (state.workspace.kind !== "shift") return state;
      const run = activeRun(state);
      if (
        !selectionExists(run, action.selection) ||
        !Number.isFinite(action.time) ||
        action.time < 0 ||
        action.time > run.end
      )
        return state;
      return {
        ...state,
        view: {
          ...state.view,
          selection: action.selection,
          dock: action.focus === "inspector" ? "inspector" : state.view.dock,
        },
        replay: seekActivePlayback(state.replay, action.time, run.end),
      };
    }
    case "setCamera":
      if (
        action.camera !== "perspective" &&
        action.camera !== "overhead" &&
        (state.workspace.kind !== "rehearsal" ||
          state.replay.kind !== "recording")
      )
        return state;
      return {
        ...state,
        view: {
          ...state.view,
          camera: action.camera,
          cameraResetRevision:
            action.camera === "perspective" || action.camera === "overhead"
              ? state.view.cameraResetRevision
              : state.view.cameraResetRevision + 1,
        },
      };
    case "setDoorPreview":
      if (
        state.workspace.kind !== "rehearsal" ||
        state.replay.kind !== "recording"
      )
        return state;
      return {
        ...state,
        replay: previewRecordingDoor(state.replay, action.degrees),
      };
    case "resetCamera":
      return {
        ...state,
        view: {
          ...state.view,
          camera: "perspective",
          cameraMoved: false,
          cameraResetRevision: state.view.cameraResetRevision + 1,
        },
      };
    case "cameraMoved":
      return { ...state, view: { ...state.view, cameraMoved: action.moved } };
    case "setLabels":
      return { ...state, view: { ...state.view, labels: action.labels } };
    case "setMinimap":
      return { ...state, view: { ...state.view, minimap: action.visible } };
    case "overviewFits":
      return { ...state, view: { ...state.view, overviewFits: action.fits } };
    case "setChrome":
      return {
        ...state,
        view: {
          ...state.view,
          chrome: action.chrome,
        },
      };
    default:
      return assertNever(action, "Unexpected simulator action");
  }
}

/**
 * The corner overview can show while the interface is up, the layout has room
 * and no panel covers the corner.
 */
function overviewAvailable(view: SimulatorViewState): boolean {
  return (
    view.chrome === "shown" && view.overviewFits && leavesCornerClear(view.dock)
  );
}

export function overviewShown(view: SimulatorViewState): boolean {
  return view.minimap && overviewAvailable(view);
}

/** Panels on the right or along the bottom cover the corner overview. */
function leavesCornerClear(dock: SimulatorDock): boolean {
  switch (dock) {
    case "closed":
    case "workflow":
    case "inputs":
    case "scenarios":
    case "timeline":
      return true;
    case "inspector":
    case "comparison":
    case "floorPlan":
      return false;
    default:
      return assertNever(dock, "Unexpected simulator action");
  }
}

export function applySimulatorSceneStatus(
  status: SceneLoadState["status"],
  state: SimulatorState,
): SimulatorState {
  switch (status) {
    case "idle":
    case "loading":
    case "ready":
    case "unavailable":
    case "disposed":
      return { ...state, scene: { status } };
    default:
      return assertNever(status, "Unexpected simulator action");
  }
}

export function applySimulatorExperimentAction(
  action: SimulatorExperimentAction,
  state: SimulatorState,
): SimulatorState {
  switch (action.kind) {
    case "workspaceProcedureLoaded":
      return resetForNewExperiment(
        state,
        action.shift,
        "normal",
        action.copyId,
        action.notice,
      );
    case "localSampleSelected":
      return resetForNewExperiment(
        state,
        action.shift,
        "normal",
        action.copyId,
        action.notice,
      );
    case "demoSelected":
      return resetForNewExperiment(
        state,
        action.shift,
        action.variant,
        state.scenario.copyId,
        action.notice,
      );
    case "experimentApplied":
      return resetForNewExperiment(
        state,
        action.shift,
        "normal",
        action.copyId,
        action.notice,
      );
    case "shiftRestored":
      return applyBakeryWorkspaceAction(
        { kind: "activeRunChanged" },
        {
          ...state,
          run: action.run,
          scenario: {
            ...action.scenario,
            draftRevision: state.scenario.draftRevision + 1,
          },
        },
      );
    case "spatialLayoutChanged":
      return { ...state, run: { ...state.run, layout: action.layout } };
    case "spatialLayoutRecalculated": {
      const nextState: SimulatorState = {
        ...state,
        run: {
          ...state.run,
          shift: action.shift,
          layout: action.layout,
        },
        scenario: {
          ...state.scenario,
          notice: action.notice,
        },
      };
      const nextRun = activeRun(nextState);
      const currentWorkflowReplay = workflowReplay(state.replay);
      const clampedTime = Math.max(
        0,
        Math.min(nextRun.end, currentWorkflowReplay.time),
      );
      return applyBakeryWorkspaceAction(
        { kind: "activeRunChanged" },
        {
          ...nextState,
          view: {
            ...nextState.view,
            selection: selectionForRun(nextRun, state.view.selection),
          },
          replay: updateActivePlayback(state.replay, {
            time: clampedTime,
            playback: currentWorkflowReplay.playback,
          }),
        },
      );
    }
    case "assumptionDraftChanged":
      return {
        ...state,
        scenario: {
          ...state.scenario,
          assumptionDraft: action.draft,
          draftRevision: state.scenario.draftRevision + 1,
          surfaceEditProposal: null,
          surfaceEditUndo: null,
          error: null,
        },
      };
    case "assumptionDraftDiscarded":
      return {
        ...state,
        procedureLoad: { kind: "idle" },
        scenario: {
          ...state.scenario,
          assumptionDraft: new Map(),
          draftRevision: state.scenario.draftRevision + 1,
          surfaceEditProposal: null,
          surfaceEditUndo: null,
          error: null,
        },
      };
    case "surfaceEditPrepared":
      return {
        ...state,
        scenario: {
          ...state.scenario,
          surfaceEditProposal: action.proposal,
        },
      };
    case "surfaceEditDiscarded":
      return {
        ...state,
        scenario: { ...state.scenario, surfaceEditProposal: null },
      };
    case "surfaceEditApplied": {
      const draft = new Map(state.scenario.assumptionDraft);
      for (const edit of action.proposal.edits)
        draft.set(edit.field, String(edit.value));
      return {
        ...state,
        scenario: {
          ...state.scenario,
          assumptionDraft: draft,
          draftRevision: state.scenario.draftRevision + 1,
          surfaceEditProposal: null,
          surfaceEditUndo: state.scenario.assumptionDraft,
          error: null,
          notice: simulatorNotices().agentChangesInDraft,
        },
      };
    }
    case "surfaceEditUndone":
      if (state.scenario.surfaceEditUndo === null) return state;
      return {
        ...state,
        scenario: {
          ...state.scenario,
          assumptionDraft: state.scenario.surfaceEditUndo,
          draftRevision: state.scenario.draftRevision + 1,
          surfaceEditProposal: null,
          surfaceEditUndo: null,
          error: null,
          notice: simulatorNotices().agentChangesUndone,
        },
      };
    case "assumptionsInvalid":
      return {
        ...state,
        scenario: { ...state.scenario, error: action.error },
      };
    default:
      return assertNever(action, "Unexpected simulator action");
  }
}

export function applySimulatorWorkspaceAction(
  action: SimulatorWorkspaceAction,
  state: SimulatorState,
): SimulatorState {
  switch (action.kind) {
    case "operationStarted":
      return { ...state, procedureLoad: { kind: "loading" } };
    case "operationFailed":
      return {
        ...state,
        procedureLoad: { kind: "failed", message: action.message },
      };
    case "copyNameChanged":
      return {
        ...state,
        scenario: {
          ...state.scenario,
          copyName: action.name,
          copyId: action.copyId,
        },
      };
    case "copyNoteChanged":
      return {
        ...state,
        scenario: {
          ...state.scenario,
          copyNote: action.note,
          copyId: action.copyId,
        },
      };
    case "noticeChanged":
      return {
        ...state,
        scenario: { ...state.scenario, notice: action.notice },
      };
    default:
      return assertNever(action, "Unexpected simulator action");
  }
}

function resetForShift(
  state: SimulatorState,
  shift: SimulatorShift,
  variant: ScheduleVariant,
  copyId: string,
  notice: string,
): SimulatorState {
  return applyBakeryWorkspaceAction(
    { kind: "activeRunChanged" },
    {
      ...state,
      run: { ...state.run, shift, variant },
      replay: resetWorkflowPlayback(state.replay),
      scenario: {
        ...state.scenario,
        copyId,
        notice,
        draftRevision: state.scenario.draftRevision + 1,
        surfaceEditProposal: null,
        surfaceEditUndo: null,
      },
      view: { ...state.view, selection: { kind: "batch", id: "A" } },
    },
  );
}

function isFinancierSession(session: ProductionSession | null): boolean {
  return session?.procedure === "financier";
}

function productionRunIdentityChanged(
  previous: ProductionSession,
  next: ProductionSession,
): boolean {
  if (previous.data.kind !== next.data.kind) return true;
  return (
    previous.data.kind === "ready" &&
    next.data.kind === "ready" &&
    previous.data.plan !== next.data.plan
  );
}

function productionOperationHasId(
  id: string,
  operation: ProductionWorkcell,
): boolean {
  return operation.id === id;
}

function resetForNewExperiment(
  state: SimulatorState,
  shift: SimulatorShift,
  variant: ScheduleVariant,
  copyId: string,
  notice: string,
): SimulatorState {
  const reset = resetForShift(state, shift, variant, copyId, notice);
  return {
    ...reset,
    procedureLoad: { kind: "idle" },
    scenario: {
      ...reset.scenario,
      assumptionDraft: new Map(),
      error: null,
    },
  };
}

// Financier + robot reopens an existing financier run with the preset chosen,
// so the operator replaces the run explicitly.
function presetSession(
  session: ProductionSession,
  preset: FinancierPreset | undefined,
): ProductionSession {
  if (
    preset === undefined ||
    session.procedure !== "financier" ||
    session.financierPreset === preset
  )
    return session;
  return {
    ...session,
    financierPreset: preset,
    notice: simulatorNotices().productionStillOpen,
  };
}

export function simulatorPlaybackSnapshot(
  state: SimulatorState,
): PlaybackSnapshot {
  if (state.workspace.kind === "production") {
    const session = state.workspace.production;
    return {
      ...session.cursor,
      speed: session.procedure === "rehearsal" ? 1 : 120,
      end: session.data.kind === "ready" ? session.data.run.end : 0,
    };
  }
  return sessionPlaybackSnapshot(state.replay, activeRun(state).end);
}

export function canOpenWorkspaceRun(state: SimulatorState): boolean {
  if (state.workspace.kind !== "production") return false;
  const session = state.workspace.production;
  const save =
    state.workspace.runSaves[
      session.procedure === "rehearsal" ? "rehearsal" : "production"
    ];
  return (
    session.data.kind === "ready" &&
    !productionBusy(session) &&
    session.review.kind !== "recording" &&
    session.review.kind !== "rehearsal" &&
    session.review.kind !== "replacement" &&
    !runJobActive(state.browserJob) &&
    state.workspace.runSaveProposal.kind === "none" &&
    state.workspace.scenarioSaveProposal.kind === "none" &&
    save.kind !== "saving" &&
    save.kind !== "outcome-unknown" &&
    save.kind !== "saved-readback-failed"
  );
}

export function canReviewRehearsal(state: SimulatorState): boolean {
  if (state.workspace.kind !== "production") return false;
  const session = state.workspace.production;
  const save = state.workspace.runSaves.rehearsal;
  return (
    session.procedure === "rehearsal" &&
    session.data.kind === "ready" &&
    session.readOnly.length === 0 &&
    !productionBusy(session) &&
    !resultPending(session) &&
    !runJobActive(state.browserJob) &&
    state.workspace.runSaveProposal.kind === "none" &&
    save.kind !== "saving" &&
    save.kind !== "outcome-unknown" &&
    save.kind !== "saved-readback-failed"
  );
}

export function canReplaceProduction(state: SimulatorState): boolean {
  if (state.workspace.kind !== "production") return false;
  const session = state.workspace.production;
  const save = state.workspace.runSaves.production;
  return (
    session.procedure === "financier" &&
    session.data.kind === "ready" &&
    !resultPending(session) &&
    !productionBusy(session) &&
    !runJobActive(state.browserJob) &&
    state.workspace.runSaveProposal.kind === "none" &&
    state.workspace.scenarioSaveProposal.kind === "none" &&
    save.kind !== "saving" &&
    save.kind !== "outcome-unknown" &&
    save.kind !== "saved-readback-failed"
  );
}

export function applySimulatorBrowserStop(
  wasRunning: boolean,
  state: SimulatorState,
): SimulatorState {
  const message = wasRunning ? simulatorNotices().browserStopped : "";
  // The runner moves the job; the page only says that the run stopped.
  const stopped: SimulatorState = { ...state, workcellNotice: message };
  return wasRunning && state.workspace.kind === "production"
    ? changeProduction(stopped, { notice: message })
    : stopped;
}

/** True while the open production session runs the activity of this token. */
function activityHolds(state: SimulatorState, token: string): boolean {
  return (
    state.workspace.kind === "production" &&
    state.workspace.production.activity.token === token
  );
}

/**
 * The review that stays after a session change. A replacement or a saved run
 * that no longer matches the session closes. A rehearsal change or a rack
 * layout belongs to the plan it was prepared from, so a new plan closes it,
 * unless the change itself opens the layout review.
 */
function currentReview(
  previous: ProductionSession,
  next: ProductionSession,
  patched: boolean,
): ProductionReview {
  const review = next.review;
  if (
    (review.kind === "replacement" &&
      !productionReplacementCurrent(next, review.review)) ||
    (review.kind === "run" && !workspaceRunReviewCurrent(next, review.review))
  )
    return NO_REVIEW;
  if (!productionRunIdentityChanged(previous, next)) return review;
  if (review.kind === "rehearsal") return NO_REVIEW;
  if (review.kind === "layout")
    return patched && review !== previous.review ? review : NO_REVIEW;
  return review;
}

/**
 * The one change of the production session. Each typed action builds its
 * patch from the session it changes; no component sends a patch.
 */
function changeProduction(
  state: SimulatorState,
  patch: Partial<ProductionSession>,
): SimulatorState {
  if (state.workspace.kind !== "production") return state;
  const previous = state.workspace.production;
  const candidate: ProductionSession = { ...previous, ...patch };
  const session: ProductionSession = {
    ...candidate,
    review: currentReview(previous, candidate, "review" in patch),
  };
  const changed =
    productionRunIdentityChanged(previous, session) ||
    resultReview(previous) !== resultReview(session);
  const observed: SimulatorState = {
    ...state,
    workspace: {
      kind: "production",
      surfaceSessionId: state.workspace.surfaceSessionId,
      surfaceEpoch: state.workspace.surfaceEpoch,
      production: session,
      parkedProduction: state.workspace.parkedProduction,
      runSaves: state.workspace.runSaves,
      runSaveProposal: state.workspace.runSaveProposal,
      scenarioSaveProposal: state.workspace.scenarioSaveProposal,
    },
  };
  return changed
    ? applyBakeryWorkspaceAction({ kind: "activeRunChanged" }, observed)
    : observed;
}
