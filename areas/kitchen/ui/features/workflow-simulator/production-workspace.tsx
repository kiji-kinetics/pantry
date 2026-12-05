import {
  newActivityToken,
  productionBusy,
  type ProductionActivityKind,
} from "./production-activity";
import { runJobActive } from "../production-run/run-job";
import { simulatorNotices } from "./simulator-notices";
import type { ScheduleSpatialLayout } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-layout";
import * as Views from "./workspace-views";
// Loads here, as before the split, so that the CSS order stays the same.
import "@kiji-kinetics/ui/select";
import { BakeryAppearanceControl } from "@kiji-kinetics/ui/preferences/appearance-controls";
import { SimulatorHistoryControls } from "./docks/history-controls";
import { ChevronDown, LocateFixed, Map as MapIcon } from "lucide-react";
import type {
  FinancierBakeOutcome,
  FinancierHandoffRecoveryPreset,
} from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
import type { FinancierBatterOutcome } from "@kiji-kinetics/production-simulation/recipes/financier-batter/model";
import type { FinancierPackOutcome } from "@kiji-kinetics/production-simulation/recipes/financier-pack/model";
import {
  workspaceTitle,
  type CatalogEntryId,
  type CatalogSection,
} from "./workflow-catalog";
import { downloadBakeryFile } from "../shared/file-download";
import {
  RecipeWorkspaceContext,
  type RecipeWorkspace,
} from "../production-run/recipe-workspace";
import type { SpannerLaunchRequest } from "../production-run/spanner-oven-cobot";
import {
  prepareProductionFile,
  exportProductionFile,
  type BakeryExportKind,
} from "./production-files";
import { type WorkspaceRunReview } from "./workspace-run-review";
import type { BakeryWorkspaceViewAction } from "@kiji-kinetics/bakery-model/bakery-surface";
import type { WorkspaceCameraView } from "./simulator-state";
import { prepareProductionNavigation } from "./production-navigation";
import {
  defaultAssignments,
  financierSettings,
  prepareProductionReplacement,
  acceptedProductionResults,
} from "./production-draft";
import type { BakeryProductionReplacementSource } from "@kiji-kinetics/bakery-model/bakery-surface";
import React from "react";
import {
  PlaybackScrubber,
  PlaybackTimeContext,
  PlaybackTimeText,
  elapsedText,
} from "./playback-cursor";
import type { Settings } from "@kiji-kinetics/bakery-model/bakery";
import { bakeryFingerprint } from "@kiji-kinetics/bakery-model/bakery";
import type { CompiledProcedure } from "@kiji-kinetics/bakery-model/bakery-procedure";
import type {
  ProductionTaskChoice,
  ProductionAssignment,
} from "@kiji-kinetics/bakery-model/bakery-production-scenario";
import type { ProductionWorkcell } from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import type { PreparedRehearsalEdit } from "./rehearsal-edits";
import {
  compileProductionDraft,
  editProductionDraft,
  prepareProductionPreview,
  type ProductionDraftEdit,
} from "./production-draft";
import { metrics } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-queries";
import { type Interval } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import { SceneController } from "./scene-controller";
import type { SceneLife } from "../scene/scene-life";
import type { RecordingReplayActions } from "./simulator-actions";
import {
  selectionForInterval,
  type Selection,
} from "@kiji-kinetics/production-simulation/simulator/selection";
import { MAX_EXPERIMENT_BYTES } from "@kiji-kinetics/production-simulation/recipes/bakery/workcell-experiment";
import "./production-workspace.css";
import type {
  AgentRunSaveProposal,
  BakeryWorkspaceAction,
  SimulatorConnection,
  SimulatorState,
  WorkspaceRunSaveStatus,
} from "./simulator-state";
import type {
  FinancierPreset,
  ProductionSession as State,
} from "./production-session";
import {
  recordingCandidate,
  replacementReview,
  type RecordingCandidate,
} from "./production-review";
import { readProductionScenario } from "./production-scenario-api";
// Loads here, as before the split, so that the CSS order stays the same.
import "./recording-candidate-preview";
import { acceptProductionCandidate } from "./scheduled-rehearsal";
import type { RehearsalPreset } from "@kiji-kinetics/production-simulation/simulator/rehearsal-presets";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  isDefaultProductionNotice,
  matchesDraftAssignment,
  matchesOperation,
  message,
  nativeTaskFor,
  productionReplacementLabel,
} from "./production-workspace-queries";
import {
  productionDefinitionFiles,
  leaveForRecipe,
  productionRecipeViews,
} from "./production-recipe-files";
import { productionRehearsalAuthoring } from "./production-rehearsal-authoring";
import { productionSurfaceViews } from "./production-surface-views";
import { productionAuthorViews } from "./production-author-views";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { PRODUCTION_TEXT } from "./production-messages";
import type { FloorRecipes, PreparedRecipe } from "./recipe-setup";
import { SIMULATOR_WORDS } from "../shared/simulator-words";

const WORKSPACE_TEXT = defineMessages({
  en: {
    oneBatchPrepared:
      "Financier + robot prepared: one batch of one tray on applied production timings. Its tray awaits a native result.",
    replacementReview: "Review production replacement",
    freshRun: (label: string) => `${label} as a fresh run.`,
    replaces: (current: number, proposed: number) =>
      `This replaces ${current} accepted results with ${proposed} new native requests. Saved runs are kept.`,
    confirmReplacement: "Confirm production replacement",
    discardReplacement: "Discard production replacement",
    readingFile: "Reading file…",
    fileChecked:
      "File checked. Review and confirm below; the current run is unchanged.",
    startedFromConversion:
      "Started a new rehearsal from the converted run. It no longer includes what was not carried forward.",
    rehearsal: "Multi-tray rehearsal",
    production: "Multi-batch production",
    workflow: "Workflow",
    chooseWorkflow: "Choose a workflow",
    recipes: "Recipes",
    allRecipes: "All recipes",
    views: "Production workcell views",
    editTrays: "Edit trays",
    editScenario: "Edit scenario",
    backToExamples: "Back to examples",
    sceneUnavailable:
      "3D unavailable. Workflow, Timeline, Details and file controls remain usable.",
    resizeWidth: "Resize panel width",
    resizeWidthHint: "Drag to resize width (double-click to reset)",
    playProduction: "Play production",
    unfinished: (count: number) => `${count} unfinished`,
    productionTime: "Production time",
    timeline: "Timeline",
    cameraControls: "Camera controls",
    recenter: "Recenter camera",
    topView: "Top view",
  },
  ja: {
    oneBatchPrepared:
      "フィナンシェ + ロボットを準備しました。適用済みの製造時間で1バッチ1天板です。天板はネイティブ結果を待っています。",
    replacementReview: "製造の置き換えを確認",
    freshRun: (label) => `${label}を新しい実行として行います。`,
    replaces: (current, proposed) =>
      `受け入れた結果${current}件を、新しいネイティブリクエスト${proposed}件に置き換えます。保存した実行は残ります。`,
    confirmReplacement: "製造の置き換えを確定",
    discardReplacement: "製造の置き換えを破棄",
    readingFile: "ファイルを読み込み中…",
    fileChecked:
      "ファイルを確認しました。下で確認して確定します。現在の実行は変わりません。",
    startedFromConversion:
      "変換した実行から新しいリハーサルを始めました。引き継がなかった内容は含みません。",
    rehearsal: "複数天板のリハーサル",
    production: "複数バッチの製造",
    workflow: "ワークフロー",
    chooseWorkflow: "ワークフローを選ぶ",
    recipes: "レシピ",
    allRecipes: "すべてのレシピ",
    views: "製造ワークセルの表示",
    editTrays: "天板を編集",
    editScenario: "シナリオを編集",
    backToExamples: "例に戻る",
    sceneUnavailable:
      "3D表示は利用できません。ワークフロー、タイムライン、詳細、ファイルの操作は使えます。",
    resizeWidth: "パネルの幅を変更",
    resizeWidthHint: "ドラッグで幅を変更 (ダブルクリックで元に戻す)",
    playProduction: "製造を再生",
    unfinished: (count) => `未完了${count}件`,
    productionTime: "製造の時刻",
    timeline: "タイムライン",
    cameraControls: "カメラの操作",
    recenter: "カメラを中央に戻す",
    topView: "真上",
  },
});

type Props = Readonly<{
  cameraView: WorkspaceCameraView;
  controlView(action: BakeryWorkspaceViewAction): void;
  prepareRunOpen(id: string): Promise<void>;
  settings: Settings;
  procedure: CompiledProcedure | null;
  // The floor layout of the open run and of each run that it recomputes.
  layout: ScheduleSpatialLayout | null;
  connection: SimulatorConnection;
  saveStatus: WorkspaceRunSaveStatus;
  persistentSaveStatus: WorkspaceRunSaveStatus;
  saveChanged(
    action: Variant<
      BakeryWorkspaceAction,
      | "workspaceRunSaveStarted"
      | "workspaceRunSaveSettled"
      | "workspaceRunSaveRecovered"
      | "workspaceRunSaveMissing"
      | "workspaceRunSaveAbandoned"
      | "workspaceRunSaveProposalCleared"
    >,
  ): void;
  // An agent-prepared rehearsal save awaiting operator confirmation.
  runSaveProposal: AgentRunSaveProposal | null;
  session: State;
  playback: RecordingReplayActions;
  // Commits a prepared tray edit to the plan it was prepared from.
  rehearsalEdited(edit: PreparedRehearsalEdit): void;
  // Financier authoring: a draft edit, a compiled preview, applying it.
  authored(
    action: Variant<
      BakeryWorkspaceAction,
      | "acceptRecording"
      | "rehearsalReviewPrepared"
      | "rehearsalReviewResolved"
      | "productionReplacementPrepared"
      | "productionReplacementResolved"
      | "productionNavigated"
      | "productionPanelShown"
      | "productionCandidateDiscarded"
      | "productionBaselineChanged"
      | "productionDraftEdited"
      | "productionPreviewed"
      | "productionPreviewApplied"
      | "workspaceRunOpenPrepared"
      | "workspaceRunOpenResolved"
      | "productionActivityStarted"
      | "productionActivitySettled"
      | "productionActivityCancelled"
      | "productionNoticeShown"
      | "productionSceneChanged"
      | "financierPresetChosen"
      | "manualTaskSelected"
      | "productionPrepared"
      | "rehearsalPrepared"
      | "productionPreparationFailed"
      | "productionDefinitionOpened"
      | "productionSaveVerified"
      | "productionSaveReported"
      | "productionConversionStarted"
      | "productionReviewOpened"
      | "productionReviewClosed"
    >,
  ): void;
  browserJob: SimulatorState["browserJob"];
  browserNotice: string;
  runInBrowser(): void;
  stopSimulation(): void;
  runSpanner(launch: SpannerLaunchRequest): void;
  persistentOvenVisible(visible: boolean): void;
  close(): void;
  /** The floor that opened this workspace: its recipe and its comparisons. */
  floor: FloorRecipes;
  initialCatalogSection?: CatalogSection | null;
  returnToCatalog?: () => void;
}>;

type MenuSnapshot = Readonly<{
  panel: "workflow" | "author" | "details" | "files";
  catalogOpen: boolean;
  catalogSection: CatalogSection | null;
  activeBatchId: string | null;
  authorRoute: "cold-racking" | "oven-rack";
}>;

type RehearsalAuthoring = Readonly<{
  rackCase: "nominal" | "slip";
  preset: RehearsalPreset;
  /** The recipe view that takes the place of the production. */
  recipe: PreparedRecipe | null;
  /** The floor prepared that recipe; "Back to recipes" returns there. */
  recipeFromFloor: boolean;
  calibratedBatter: Variant<FinancierBatterOutcome, "completed"> | null;
  calibratedBake: Variant<FinancierBakeOutcome, "completed"> | null;
  calibratedPack: Variant<FinancierPackOutcome, "completed"> | null;
  handoffRecoveryPreset: FinancierHandoffRecoveryPreset;
  authorRoute: "cold-racking" | "oven-rack";
  timelineOpen: boolean;
  catalogOpen: boolean;
  catalogSection: CatalogSection | null;
  activeBatchId: string | null;
  panelHidden: boolean;
  panelWidth: number | null;
  menuHistory: readonly MenuSnapshot[];
  transitionDirection: "forward" | "back";
}>;

export class ProductionWorkspace extends React.Component<
  Props,
  RehearsalAuthoring
> {
  state: RehearsalAuthoring = {
    rackCase: "nominal",
    preset: "two-trays",
    recipe: this.props.floor.prepared,
    recipeFromFloor: this.props.floor.prepared !== null,
    calibratedBatter: null,
    calibratedBake: null,
    calibratedPack: null,
    handoffRecoveryPreset: "nominal-handoff",
    authorRoute: "cold-racking",
    timelineOpen: false,
    catalogOpen: false,
    catalogSection: this.props.initialCatalogSection ?? "active-production",
    activeBatchId: null,
    panelHidden: false,
    panelWidth: null,
    menuHistory: [],
    transitionDirection: "forward",
  };
  private readonly host = React.createRef<HTMLDivElement>();
  private readonly panelBox = React.createRef<HTMLDivElement>();
  private readonly panelScroll = React.createRef<HTMLDivElement>();
  /** The place in the Recipes list, for a person who goes back to it. */
  private listScroll = 0;
  private readonly heading = React.createRef<HTMLHeadingElement>();
  readonly recordingHeading = React.createRef<HTMLHeadingElement>();
  readonly runReviewHeading = React.createRef<HTMLHeadingElement>();
  readonly fileInput = React.createRef<HTMLInputElement>();
  readonly scene = new SceneController();
  mounted = false;
  static contextType = PlaybackTimeContext;
  declare context: React.ContextType<typeof PlaybackTimeContext>;
  private unsubscribeTime: (() => void) | null = null;
  private restoringMenu = false;
  private definitionRequested = false;

  componentDidMount(): void {
    this.mounted = true;
    this.heading.current?.focus();
    // The scene follows the live playback time, outside React state.
    this.unsubscribeTime = this.context.subscribe(this.updateScene.bind(this));
    this.updateScene();
    if (this.state.recipe !== null) leaveForRecipe(this);
    this.ensurePrepared();
  }
  /**
   * Compiles the production one time. A recipe view of the floor needs no
   * production, so the compile waits until the production itself shows.
   */
  private ensurePrepared(): void {
    if (
      this.definitionRequested ||
      this.state.recipe !== null ||
      this.props.session.data.kind !== "loading"
    )
      return;
    this.definitionRequested = true;
    void (this.props.session.procedure === "rehearsal"
      ? this.prepareRehearsal("two-trays")
      : this.prepare());
  }
  componentDidUpdate(previous: Props, previousState: RehearsalAuthoring): void {
    this.showPanelPlace(previous, previousState);
    if (
      this.props.initialCatalogSection !== undefined &&
      this.props.initialCatalogSection !== previous.initialCatalogSection
    ) {
      this.setState({
        catalogOpen: false,
        catalogSection: this.props.initialCatalogSection ?? "active-production",
        activeBatchId: null,
        panelHidden: false,
        menuHistory: [],
        transitionDirection: "forward",
      });
    }
    // The floor prepared a recipe while this workspace was open.
    const prepared = this.props.floor.prepared;
    if (prepared !== null && prepared !== previous.floor.prepared) {
      leaveForRecipe(this);
      this.setState({ recipe: prepared, recipeFromFloor: true });
    }
    // An agent-prepared save opens Files so the operator can review it.
    if (
      this.props.runSaveProposal !== null &&
      previous.runSaveProposal?.effectId !==
        this.props.runSaveProposal.effectId &&
      this.props.session.panel !== "files"
    )
      this.selectPanel("files");
    if (previous.session.panel !== this.props.session.panel) {
      if (this.props.session.panel === "timeline") {
        this.setState({ timelineOpen: true });
      } else if (this.restoringMenu) {
        this.restoringMenu = false;
      } else {
        const previousPanel =
          previous.session.panel === "timeline"
            ? "workflow"
            : previous.session.panel;
        const nextPanel = this.activePanel();
        if (previousPanel !== nextPanel) {
          this.setState({
            menuHistory: [
              ...this.state.menuHistory,
              this.currentMenuSnapshot(previousPanel),
            ],
            catalogOpen: false,
            panelHidden: false,
            transitionDirection: "forward",
          });
        } else {
          this.setState({ catalogOpen: false, panelHidden: false });
        }
      }
    }
    if (
      previous.session.review !== this.props.session.review &&
      this.props.session.review.kind === "recording"
    )
      this.recordingHeading.current?.focus();
    if (
      previous.session.review !== this.props.session.review &&
      this.props.session.review.kind === "run"
    )
      this.runReviewHeading.current?.focus();
    this.ensurePrepared();
    this.updateScene();
    if (
      previous.cameraView.cameraResetRevision !==
      this.props.cameraView.cameraResetRevision
    )
      this.scene.resetView();
  }
  /** The Recipes list: the Workflow panel with no section and no batch. */
  private showsList(): boolean {
    return (
      this.activePanel() === "workflow" &&
      this.state.catalogSection === null &&
      this.state.activeBatchId === null
    );
  }
  /**
   * A new page of the side panel opens at its top, and the Recipes list at
   * the place where the person left it, as in the Recipes panel of the floor.
   */
  private showPanelPlace(
    previous: Props,
    previousState: RehearsalAuthoring,
  ): void {
    const node = this.panelScroll.current;
    if (
      node === null ||
      (previous.session.panel === this.props.session.panel &&
        previousState.catalogSection === this.state.catalogSection &&
        previousState.activeBatchId === this.state.activeBatchId &&
        previousState.authorRoute === this.state.authorRoute)
    )
      return;
    node.scrollTop = this.showsList() ? this.listScroll : 0;
  }
  private keepListPlace(event: React.UIEvent<HTMLDivElement>): void {
    if (this.showsList()) this.listScroll = event.currentTarget.scrollTop;
  }
  private activePanel(): "workflow" | "author" | "details" | "files" {
    return this.props.session.panel === "timeline"
      ? "workflow"
      : this.props.session.panel;
  }
  currentMenuSnapshot(
    panel: "workflow" | "author" | "details" | "files" = this.activePanel(),
  ): MenuSnapshot {
    return {
      panel,
      catalogOpen: this.state.catalogOpen,
      catalogSection: this.state.catalogSection,
      activeBatchId: this.state.activeBatchId,
      authorRoute: this.state.authorRoute,
    };
  }
  selectPanel(panel: State["panel"]): void {
    const targetPanel = panel === "timeline" ? "workflow" : panel;
    const currentPanel = this.activePanel();
    if (targetPanel === "workflow" && currentPanel === "workflow") {
      this.setState({
        catalogOpen: false,
        catalogSection: null,
        activeBatchId: null,
        panelHidden: false,
        menuHistory: [],
        transitionDirection: "back",
      });
      this.panel(panel);
      return;
    }
    this.setState({
      catalogOpen: false,
      catalogSection: null,
      activeBatchId: null,
      panelHidden: false,
      transitionDirection: "forward",
    });
    this.panel(panel);
  }
  goBack(): void {
    const history = this.state.menuHistory;
    if (history.length === 0 && this.props.returnToCatalog !== undefined) {
      this.props.returnToCatalog();
      return;
    }
    const target: MenuSnapshot =
      history.length > 0
        ? history[history.length - 1]!
        : {
            panel: "workflow",
            catalogOpen: false,
            catalogSection: null,
            activeBatchId: null,
            authorRoute: "cold-racking",
          };
    const nextHistory = history.slice(0, -1);
    const currentPanel = this.activePanel();
    this.setState({
      menuHistory: nextHistory,
      catalogOpen: target.catalogOpen,
      catalogSection: target.catalogSection,
      activeBatchId: target.activeBatchId,
      authorRoute: target.authorRoute,
      panelHidden: false,
      transitionDirection: "back",
    });
    if (target.panel !== currentPanel) {
      this.restoringMenu = true;
      this.panel(target.panel);
    }
  }
  private toggleTimeline(): void {
    const timelineOpen = !(
      this.state.timelineOpen || this.props.session.panel === "timeline"
    );
    this.setState({ timelineOpen });
    if (!timelineOpen && this.props.session.panel === "timeline")
      this.panel("workflow");
  }
  /**
   * A row of the Recipes list. The production on screen shows its batches;
   * the other production and the Financier morning shift open from the floor;
   * each other row shows its setup in this panel.
   */
  openCatalogRow(id: CatalogEntryId): void {
    const own =
      this.props.session.procedure === "rehearsal"
        ? "rehearsal-production"
        : "active-production";
    if (id === own) this.openCatalogSection("active-production");
    else if (
      id === "financier-morning" ||
      id === "rehearsal-production" ||
      id === "active-production"
    )
      this.props.floor.open(id);
    else this.openCatalogSection(id);
  }
  openCatalogSection(catalogSection: CatalogSection): void {
    this.setState({
      menuHistory: [...this.state.menuHistory, this.currentMenuSnapshot()],
      catalogOpen: false,
      catalogSection,
      activeBatchId: null,
      panelHidden: false,
      transitionDirection: "forward",
    });
  }
  openBatch(activeBatchId: string): void {
    this.setState({
      menuHistory: [...this.state.menuHistory, this.currentMenuSnapshot()],
      catalogOpen: false,
      catalogSection: "active-production",
      activeBatchId,
      transitionDirection: "forward",
    });
  }
  /** The panel is a column of the frame; a person changes its width. */
  private startPanelResize(event: React.PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) return;
    const panelEl = this.panelBox.current;
    if (panelEl === null) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = panelEl.getBoundingClientRect().width;
    // The panel of the details is at the end: a pull to the start widens it.
    const direction = panelEl.matches('[data-side="end"]') ? -1 : 1;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events may not support capture.
    }
    const onMove = (moveEvent: PointerEvent): void => {
      this.setState({
        panelWidth: Math.max(
          340,
          Math.min(
            window.innerWidth * 0.6,
            Math.round(startWidth + direction * (moveEvent.clientX - startX)),
          ),
        ),
      });
    };
    const onEnd = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  }
  private resetPanelSize(): void {
    this.setState({ panelWidth: null });
  }
  private toggleCamera(): void {
    this.props.controlView({
      kind: "setCamera",
      camera:
        this.props.cameraView.camera === "overhead"
          ? "perspective"
          : "overhead",
    });
  }
  private resetCamera(): void {
    this.props.controlView({ kind: "resetCamera" });
  }
  private updateScene(): void {
    if (this.props.session.data.kind !== "ready" || this.host.current === null)
      return;
    const frame = {
      run: this.props.session.data.run,
      time: this.context.get(),
      selection: this.props.session.selection,
      top: this.props.cameraView.camera === "overhead",
      language: portalLanguage(),
    };
    const scene = this.scene.status;
    if (scene === "idle" || scene === "disposed") {
      this.scene.mount(
        this.host.current,
        frame,
        this.select.bind(this),
        this.sceneStatus.bind(this),
      );
    } else this.scene.update(frame);
  }
  componentWillUnmount(): void {
    // The session outlives the workspace: it hears the dispose of the scene,
    // so the next mount does not start from a "ready" that is gone.
    this.disposeScene();
    this.mounted = false;
    // An activity in flight ends with the workspace, so the session is not
    // left busy; the next mount asks for the production again.
    this.props.authored({
      kind: "productionActivityCancelled",
      kinds: ["reading", "opening", "saving", "preparing"],
    });
    this.definitionRequested = false;
    this.unsubscribeTime?.();
    this.props.persistentOvenVisible(false);
  }
  /**
   * Frees the scene; the next updateScene mounts a new one. React can mount
   * the same instance again (StrictMode does it at once in development).
   */
  disposeScene(): void {
    this.scene.dispose();
  }
  /** Shows a notice in the session. */
  notify(notice: string): void {
    this.props.authored({ kind: "productionNoticeShown", notice });
  }
  /** Starts a session activity and returns its token (Refactor 18, step 6). */
  begin(kind: ProductionActivityKind, notice?: string): string {
    const token = newActivityToken();
    this.props.authored(
      notice === undefined
        ? { kind: "productionActivityStarted", activity: { kind, token } }
        : {
            kind: "productionActivityStarted",
            activity: { kind, token },
            notice,
          },
    );
    return token;
  }
  /** Ends the activity of this token; its result applies only while it runs. */
  settle(token: string, then: BakeryWorkspaceAction | null = null): void {
    this.props.authored({ kind: "productionActivitySettled", token, then });
  }
  /** Ends the activity of this token with a notice. */
  settleNotice(token: string, notice: string): void {
    this.settle(token, { kind: "productionNoticeShown", notice });
  }
  /** True while the session runs the activity of this token. */
  holds(token: string): boolean {
    return this.props.session.activity.token === token;
  }
  /** A change of the run or the draft makes a preparation in flight stale. */
  cancelPreparation(): void {
    this.props.authored({
      kind: "productionActivityCancelled",
      kinds: ["preparing"],
    });
  }
  private sceneStatus(scene: SceneLife): void {
    if (this.mounted)
      this.props.authored({ kind: "productionSceneChanged", scene });
  }
  select(selection: Selection): void {
    const data = this.props.session.data;
    if (data.kind !== "ready") return;
    this.props.authored({
      kind: "productionNavigated",
      navigation: {
        from: data,
        time: this.context.get(),
        target: { kind: "selection", selection },
      },
    });
  }
  inspect(interval: Interval): void {
    const data = this.props.session.data;
    if (data.kind !== "ready") return;
    this.props.authored({
      kind: "productionNavigated",
      navigation: {
        from: data,
        time: interval.start,
        target: {
          kind: "selection",
          selection: selectionForInterval(interval),
        },
      },
    });
  }
  seek(time: number): void {
    this.props.playback.seek(time);
  }
  private scrub(event: React.ChangeEvent<HTMLInputElement>): void {
    this.seek(Number(event.currentTarget.value));
  }
  panel(panel: State["panel"]): void {
    const from = this.props.session.data;
    if (from.kind === "ready")
      this.props.authored({ kind: "productionPanelShown", from, panel });
  }
  operation(value: string | null): void {
    if (value !== null) this.inspectRequest(value);
  }
  private async prepare(
    preset: FinancierPreset = this.props.session.financierPreset,
  ): Promise<void> {
    let settings: Settings;
    try {
      settings = financierSettings(this.props.settings, preset);
    } catch (error) {
      this.notify(message(error));
      return;
    }
    await this.prepareDefinition(
      settings,
      defaultAssignments(settings),
      preset === "one-batch"
        ? WORKSPACE_TEXT[portalLanguage()].oneBatchPrepared
        : undefined,
    );
  }
  chooseFinancierPreset(value: string | null): void {
    if (value === "procedure" || value === "one-batch")
      this.props.authored({ kind: "financierPresetChosen", preset: value });
  }
  startFinancierPreset(): void {
    void this.reviewProductionReplacement(this.props.session.financierPreset);
  }
  async prepareDefinition(
    settings: Settings,
    draft: readonly ProductionAssignment[],
    notice = PRODUCTION_TEXT[portalLanguage()].productionPrepared,
  ): Promise<void> {
    this.definitionRequested = true;
    const token = this.begin("preparing");
    try {
      const procedure =
        this.props.session.sourceProcedure ?? this.props.procedure;
      const plan = await compileProductionDraft(
        settings,
        draft,
        "normal",
        null,
        this.props.session.manualTasks,
        procedure === null
          ? null
          : await bakeryFingerprint(procedure.revisionKey),
      );
      if (this.holds(token)) this.props.playback.pause();
      this.settle(token, { kind: "productionPrepared", plan, notice });
    } catch (error) {
      this.settle(token, {
        kind: "productionPreparationFailed",
        notice: message(error),
      });
    }
  }
  // Chat makes the same edits; the workspace applies them.
  editDraft(edit: ProductionDraftEdit): void {
    if (editProductionDraft(this.props.session, edit).kind === "ready")
      this.cancelPreparation();
    this.props.authored({ kind: "productionDraftEdited", edit });
  }
  toggleAssignment(
    batchId: string,
    tray: number,
    event: React.ChangeEvent<HTMLInputElement>,
  ): void {
    this.editDraft({
      kind: event.currentTarget.checked ? "assign" : "unassign",
      batchId,
      tray,
    });
  }
  changeWorker(id: string, value: string | null): void {
    if (value === null) return;
    this.editDraft({ kind: "worker", id, workerId: `human-${Number(value)}` });
  }
  private togglePredecessor(
    id: string,
    predecessorId: string,
    event: React.ChangeEvent<HTMLInputElement>,
  ): void {
    const assignment = this.props.session.draft.find(
      matchesDraftAssignment.bind(null, id),
    );
    if (assignment === undefined) return;
    const dependsOn = new Set(assignment.dependsOn);
    if (event.currentTarget.checked) dependsOn.add(predecessorId);
    else dependsOn.delete(predecessorId);
    this.editDraft({
      kind: "prerequisites",
      id,
      dependsOn: [...dependsOn],
    });
  }
  predecessorChoice(
    id: string,
    assignment: ProductionAssignment,
    predecessor: ProductionTaskChoice,
  ): React.ReactNode {
    const predecessorId = predecessor.id;
    return (
      <label key={predecessorId}>
        <input
          type="checkbox"
          checked={assignment.dependsOn.includes(predecessorId)}
          onChange={this.togglePredecessor.bind(this, id, predecessorId)}
        />
        {predecessor.label}
      </label>
    );
  }
  changeEarliestStart(
    id: string,
    event: React.ChangeEvent<HTMLInputElement>,
  ): void {
    this.editDraft({
      kind: "start",
      id,
      earliestStartSeconds: Number(event.currentTarget.value),
    });
  }
  changeVariant(value: string | null): void {
    if (value === null) return;
    this.editDraft({
      kind: "variant",
      variant: value === "outage" ? "outage" : "normal",
    });
  }
  changeName(event: React.ChangeEvent<HTMLInputElement>): void {
    this.editDraft({ kind: "name", name: event.currentTarget.value });
  }
  changeNote(event: React.ChangeEvent<HTMLTextAreaElement>): void {
    this.editDraft({ kind: "note", note: event.currentTarget.value });
  }
  moveNode(id: string, event: React.KeyboardEvent<HTMLButtonElement>): void {
    const step = event.shiftKey ? 50 : 10;
    let x = 0;
    let y = 0;
    switch (event.key) {
      case "ArrowLeft":
        x = -step;
        break;
      case "ArrowRight":
        x = step;
        break;
      case "ArrowUp":
        y = -step;
        break;
      case "ArrowDown":
        y = step;
        break;
      default:
        return;
    }
    const point = this.props.session.presentation[id];
    if (point === undefined) return;
    event.preventDefault();
    this.editDraft({
      kind: "position",
      id,
      x: point.x + x,
      y: point.y + y,
    });
  }
  applyDraft(): void {
    const preview = this.props.session.preview;
    if (preview === null) return;
    if (
      this.props.session.data.kind === "ready" &&
      acceptedProductionResults(this.props.session.data.plan) > 0
    ) {
      void this.reviewProductionReplacement("preview");
      return;
    }
    this.cancelPreparation();
    this.props.authored({ kind: "productionPreviewApplied", preview });
  }
  private async reviewProductionReplacement(
    source: BakeryProductionReplacementSource,
  ): Promise<void> {
    const token = this.begin("preparing");
    try {
      const result = await prepareProductionReplacement(
        this.props.session,
        source,
        this.props.settings,
        this.props.session.sourceProcedure ?? this.props.procedure,
        this.props.layout,
      );
      if (result.kind === "rejected") this.settleNotice(token, result.message);
      else
        this.settle(token, {
          kind: "productionReplacementPrepared",
          review: result.review,
        });
    } catch (error) {
      this.settleNotice(token, message(error));
    }
  }
  private resolveProductionReplacement(decision: "apply" | "discard"): void {
    const review = replacementReview(this.props.session);
    if (review !== null)
      this.props.authored({
        kind: "productionReplacementResolved",
        review,
        decision,
      });
  }
  productionReplacementReview(): React.ReactNode {
    const review = replacementReview(this.props.session);
    if (review === null) return null;
    const text = WORKSPACE_TEXT[portalLanguage()];
    return (
      <section
        className="workcell-save-review"
        aria-label={text.replacementReview}
      >
        <h4>{text.replacementReview}</h4>
        <p>
          {text.freshRun(productionReplacementLabel(review.summary.source))}
        </p>
        <p>
          {text.replaces(
            review.summary.currentResults,
            review.summary.proposedOperations,
          )}
        </p>
        <button
          type="button"
          onClick={this.resolveProductionReplacement.bind(this, "apply")}
        >
          {text.confirmReplacement}
        </button>
        <button
          type="button"
          onClick={this.resolveProductionReplacement.bind(this, "discard")}
        >
          {text.discardReplacement}
        </button>
      </section>
    );
  }
  discardDraft(): void {
    this.editDraft({ kind: "discard" });
  }
  async previewDraft(): Promise<void> {
    const token = this.begin("preparing");
    try {
      const preview = await prepareProductionPreview(
        this.props.session,
        this.props.procedure,
        this.props.layout,
      );
      this.settle(
        token,
        preview === null ? null : { kind: "productionPreviewed", preview },
      );
    } catch (error) {
      this.settleNotice(token, message(error));
    }
  }
  showRecipe(...args: Parameters<typeof productionRecipeViews.showRecipe>) {
    return productionRecipeViews.showRecipe.apply(this, args);
  }
  showOven(...args: Parameters<typeof productionRecipeViews.showOven>) {
    return productionRecipeViews.showOven.apply(this, args);
  }
  openSharedProduction(
    ...args: Parameters<typeof productionRecipeViews.openSharedProduction>
  ) {
    return productionRecipeViews.openSharedProduction.apply(this, args);
  }
  private closeRecipe(
    ...args: Parameters<typeof productionRecipeViews.closeRecipe>
  ) {
    return productionRecipeViews.closeRecipe.apply(this, args);
  }
  showProduction(
    ...args: Parameters<typeof productionRecipeViews.showProduction>
  ) {
    return productionRecipeViews.showProduction.apply(this, args);
  }
  private applyCafeShiftToSchedule(
    ...args: Parameters<typeof productionRecipeViews.applyCafeShiftToSchedule>
  ) {
    return productionRecipeViews.applyCafeShiftToSchedule.apply(this, args);
  }
  private applyFinancierBatterToSchedule(
    ...args: Parameters<
      typeof productionRecipeViews.applyFinancierBatterToSchedule
    >
  ) {
    return productionRecipeViews.applyFinancierBatterToSchedule.apply(
      this,
      args,
    );
  }
  private applyFinancierBakeToSchedule(
    ...args: Parameters<
      typeof productionRecipeViews.applyFinancierBakeToSchedule
    >
  ) {
    return productionRecipeViews.applyFinancierBakeToSchedule.apply(this, args);
  }
  applyHandoffRecoveryPreset(
    ...args: Parameters<typeof productionRecipeViews.applyHandoffRecoveryPreset>
  ) {
    return productionRecipeViews.applyHandoffRecoveryPreset.apply(this, args);
  }
  private applyFinancierPackToSchedule(
    ...args: Parameters<
      typeof productionRecipeViews.applyFinancierPackToSchedule
    >
  ) {
    return productionRecipeViews.applyFinancierPackToSchedule.apply(this, args);
  }
  chooseAuthorRoute(
    ...args: Parameters<typeof productionRecipeViews.chooseAuthorRoute>
  ) {
    return productionRecipeViews.chooseAuthorRoute.apply(this, args);
  }
  authorRouteChoice(
    ...args: Parameters<typeof productionRecipeViews.authorRouteChoice>
  ) {
    return productionRecipeViews.authorRouteChoice.apply(this, args);
  }
  openOvenFile(
    ...args: Parameters<typeof productionDefinitionFiles.openOvenFile>
  ) {
    return productionDefinitionFiles.openOvenFile.apply(this, args);
  }
  openDefinition(
    ...args: Parameters<typeof productionDefinitionFiles.openDefinition>
  ) {
    return productionDefinitionFiles.openDefinition.apply(this, args);
  }
  saveDefinition(
    ...args: Parameters<typeof productionDefinitionFiles.saveDefinition>
  ) {
    return productionDefinitionFiles.saveDefinition.apply(this, args);
  }
  private prepareRehearsal(
    ...args: Parameters<typeof productionRehearsalAuthoring.prepareRehearsal>
  ) {
    return productionRehearsalAuthoring.prepareRehearsal.apply(this, args);
  }
  choosePreset(
    ...args: Parameters<typeof productionRehearsalAuthoring.choosePreset>
  ) {
    return productionRehearsalAuthoring.choosePreset.apply(this, args);
  }
  startPreset(
    ...args: Parameters<typeof productionRehearsalAuthoring.startPreset>
  ) {
    return productionRehearsalAuthoring.startPreset.apply(this, args);
  }
  applyRehearsal(
    ...args: Parameters<typeof productionRehearsalAuthoring.applyRehearsal>
  ) {
    return productionRehearsalAuthoring.applyRehearsal.apply(this, args);
  }
  editRehearsal(
    ...args: Parameters<typeof productionRehearsalAuthoring.editRehearsal>
  ) {
    return productionRehearsalAuthoring.editRehearsal.apply(this, args);
  }
  addRehearsalChain(
    ...args: Parameters<typeof productionRehearsalAuthoring.addRehearsalChain>
  ) {
    return productionRehearsalAuthoring.addRehearsalChain.apply(this, args);
  }
  rackCase(...args: Parameters<typeof productionRehearsalAuthoring.rackCase>) {
    return productionRehearsalAuthoring.rackCase.apply(this, args);
  }
  rehearsalIngredients(
    ...args: Parameters<
      typeof productionRehearsalAuthoring.rehearsalIngredients
    >
  ) {
    return productionRehearsalAuthoring.rehearsalIngredients.apply(this, args);
  }
  ingredientEditor(
    ...args: Parameters<typeof productionRehearsalAuthoring.ingredientEditor>
  ) {
    return productionRehearsalAuthoring.ingredientEditor.apply(this, args);
  }
  rehearsalWorker(
    ...args: Parameters<typeof productionRehearsalAuthoring.rehearsalWorker>
  ) {
    return productionRehearsalAuthoring.rehearsalWorker.apply(this, args);
  }
  rehearsalCell(
    ...args: Parameters<typeof productionRehearsalAuthoring.rehearsalCell>
  ) {
    return productionRehearsalAuthoring.rehearsalCell.apply(this, args);
  }
  rehearsalStart(
    ...args: Parameters<typeof productionRehearsalAuthoring.rehearsalStart>
  ) {
    return productionRehearsalAuthoring.rehearsalStart.apply(this, args);
  }
  rehearsalPrerequisite(
    ...args: Parameters<
      typeof productionRehearsalAuthoring.rehearsalPrerequisite
    >
  ) {
    return productionRehearsalAuthoring.rehearsalPrerequisite.apply(this, args);
  }
  resetRehearsalTray(
    ...args: Parameters<typeof productionRehearsalAuthoring.resetRehearsalTray>
  ) {
    return productionRehearsalAuthoring.resetRehearsalTray.apply(this, args);
  }
  removeRehearsalTray(
    ...args: Parameters<typeof productionRehearsalAuthoring.removeRehearsalTray>
  ) {
    return productionRehearsalAuthoring.removeRehearsalTray.apply(this, args);
  }
  reviewRehearsalChange(
    ...args: Parameters<
      typeof productionRehearsalAuthoring.reviewRehearsalChange
    >
  ) {
    return productionRehearsalAuthoring.reviewRehearsalChange.apply(this, args);
  }
  resolveRehearsalReview(
    ...args: Parameters<
      typeof productionRehearsalAuthoring.resolveRehearsalReview
    >
  ) {
    return productionRehearsalAuthoring.resolveRehearsalReview.apply(
      this,
      args,
    );
  }
  rehearsalChangeReview(
    ...args: Parameters<
      typeof productionRehearsalAuthoring.rehearsalChangeReview
    >
  ) {
    return productionRehearsalAuthoring.rehearsalChangeReview.apply(this, args);
  }
  locked(...args: Parameters<typeof productionRehearsalAuthoring.locked>) {
    return productionRehearsalAuthoring.locked.apply(this, args);
  }
  rehearsalAuthor(
    ...args: Parameters<typeof productionRehearsalAuthoring.rehearsalAuthor>
  ) {
    return productionRehearsalAuthoring.rehearsalAuthor.apply(this, args);
  }
  trayLayout(
    ...args: Parameters<typeof productionRehearsalAuthoring.trayLayout>
  ) {
    return productionRehearsalAuthoring.trayLayout.apply(this, args);
  }
  previewTrayLayout(
    ...args: Parameters<typeof productionRehearsalAuthoring.previewTrayLayout>
  ) {
    return productionRehearsalAuthoring.previewTrayLayout.apply(this, args);
  }
  prepareTrayLayout(
    ...args: Parameters<typeof productionRehearsalAuthoring.prepareTrayLayout>
  ) {
    return productionRehearsalAuthoring.prepareTrayLayout.apply(this, args);
  }
  discardTrayLayout(
    ...args: Parameters<typeof productionRehearsalAuthoring.discardTrayLayout>
  ) {
    return productionRehearsalAuthoring.discardTrayLayout.apply(this, args);
  }
  applyTrayLayout(
    ...args: Parameters<typeof productionRehearsalAuthoring.applyTrayLayout>
  ) {
    return productionRehearsalAuthoring.applyTrayLayout.apply(this, args);
  }
  editFaults(
    ...args: Parameters<typeof productionRehearsalAuthoring.editFaults>
  ) {
    return productionRehearsalAuthoring.editFaults.apply(this, args);
  }
  outageResource(
    ...args: Parameters<typeof productionRehearsalAuthoring.outageResource>
  ) {
    return productionRehearsalAuthoring.outageResource.apply(this, args);
  }
  outageTime(
    ...args: Parameters<typeof productionRehearsalAuthoring.outageTime>
  ) {
    return productionRehearsalAuthoring.outageTime.apply(this, args);
  }
  failureTask(
    ...args: Parameters<typeof productionRehearsalAuthoring.failureTask>
  ) {
    return productionRehearsalAuthoring.failureTask.apply(this, args);
  }
  failureAfter(
    ...args: Parameters<typeof productionRehearsalAuthoring.failureAfter>
  ) {
    return productionRehearsalAuthoring.failureAfter.apply(this, args);
  }
  recoveryTask(
    ...args: Parameters<typeof productionRehearsalAuthoring.recoveryTask>
  ) {
    return productionRehearsalAuthoring.recoveryTask.apply(this, args);
  }
  recoverySeconds(
    ...args: Parameters<typeof productionRehearsalAuthoring.recoverySeconds>
  ) {
    return productionRehearsalAuthoring.recoverySeconds.apply(this, args);
  }
  rehearsalFaults(
    ...args: Parameters<typeof productionRehearsalAuthoring.rehearsalFaults>
  ) {
    return productionRehearsalAuthoring.rehearsalFaults.apply(this, args);
  }
  pinBaseline(
    ...args: Parameters<typeof productionRehearsalAuthoring.pinBaseline>
  ) {
    return productionRehearsalAuthoring.pinBaseline.apply(this, args);
  }
  clearBaseline(
    ...args: Parameters<typeof productionRehearsalAuthoring.clearBaseline>
  ) {
    return productionRehearsalAuthoring.clearBaseline.apply(this, args);
  }
  baselineComparison(
    ...args: Parameters<typeof productionRehearsalAuthoring.baselineComparison>
  ) {
    return productionRehearsalAuthoring.baselineComparison.apply(this, args);
  }
  rehearsalTray(
    ...args: Parameters<typeof productionRehearsalAuthoring.rehearsalTray>
  ) {
    return productionRehearsalAuthoring.rehearsalTray.apply(this, args);
  }
  rehearsalStep(
    ...args: Parameters<typeof productionRehearsalAuthoring.rehearsalStep>
  ) {
    return productionRehearsalAuthoring.rehearsalStep.apply(this, args);
  }
  rehearsalChoice(
    ...args: Parameters<typeof productionRehearsalAuthoring.rehearsalChoice>
  ) {
    return productionRehearsalAuthoring.rehearsalChoice.apply(this, args);
  }
  selectedOperation(): ProductionWorkcell | null {
    if (this.props.session.data.kind !== "ready") return null;
    return (
      this.props.session.data.plan.operations.find(
        matchesOperation.bind(null, this.props.session.operationId),
      ) ?? null
    );
  }
  inspectRequest(operationId: string): void {
    const data = this.props.session.data;
    if (data.kind !== "ready" || productionBusy(this.props.session)) return;
    const navigation = prepareProductionNavigation(data, {
      selection: { kind: "operation", id: operationId },
      cursorSeconds: this.props.session.cursor.time,
      playback: "paused",
    });
    if (navigation !== null)
      this.props.authored({ kind: "productionNavigated", navigation });
  }
  chooseNativeOperation(operation: ProductionWorkcell): void {
    if (this.props.session.data.kind !== "ready") return;
    const task = nativeTaskFor(this.props.session.data.run, operation.id);
    if (task !== null) this.inspect(task);
    else this.inspectRequest(operation.id);
  }
  request(): void {
    this.downloadFile("request");
  }
  save(): void {
    this.downloadFile("run");
  }
  private downloadFile(kind: BakeryExportKind): void {
    try {
      const file = exportProductionFile(this.props.session, kind);
      downloadBakeryFile(file.name, file.text);
    } catch (error) {
      this.notify(message(error));
    }
  }
  async open(event: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file === undefined || this.props.session.data.kind !== "ready") return;
    // A file candidate would race the run's own results (Refactor 18, 5B).
    if (runJobActive(this.props.browserJob)) {
      this.notify(simulatorNotices().fileDuringRun);
      return;
    }
    const session = this.props.session;
    this.props.playback.pause();
    const token = this.begin(
      "reading",
      WORKSPACE_TEXT[portalLanguage()].readingFile,
    );
    this.props.authored({
      kind: "productionReviewClosed",
      kinds: ["recording", "run"],
    });
    try {
      if (file.size > MAX_EXPERIMENT_BYTES)
        throw new Error(PRODUCTION_TEXT[portalLanguage()].fileTooLarge);
      const text = await file.text();
      const review = await prepareProductionFile(
        session,
        this.props.settings,
        text,
        this.props.connection.kind === "workspace"
          ? {
              kind: "connected",
              organisationId: this.props.connection.organisationId,
              readDefinition: readProductionScenario,
            }
          : { kind: "local" },
        this.state.rackCase,
      );
      this.settle(token, {
        kind: "productionReviewOpened",
        review,
        notice: WORKSPACE_TEXT[portalLanguage()].fileChecked,
      });
    } catch (error) {
      this.settleNotice(token, message(error));
    }
  }
  // Prepare acceptance and its successor together, then commit against this plan.
  private async acceptResult(candidate: RecordingCandidate): Promise<void> {
    if (this.props.session.data.kind !== "ready") return;
    const plan = this.props.session.data.plan;
    this.props.playback.pause();
    const token = this.begin("preparing");
    let bound: Awaited<ReturnType<typeof acceptProductionCandidate>>;
    try {
      bound = await acceptProductionCandidate(plan, candidate);
    } catch (error) {
      this.settleNotice(token, message(error));
      return;
    }
    if (
      this.props.session.data.kind !== "ready" ||
      this.props.session.data.plan !== plan
    ) {
      this.settle(token);
      return;
    }
    if (bound.kind === "rejected") {
      this.settle(token, {
        kind: "productionReviewClosed",
        kinds: ["recording"],
        notice: bound.message,
      });
      return;
    }
    this.settle(token, {
      kind: "acceptRecording",
      target: {
        kind: "production",
        candidate,
        accepted: { from: plan, plan: bound.plan },
      },
    });
    this.fileInput.current?.focus();
  }
  exportHandoff(): void {
    this.downloadFile("handoff");
  }
  startFromConversion(): void {
    this.props.authored({
      kind: "productionConversionStarted",
      notice: WORKSPACE_TEXT[portalLanguage()].startedFromConversion,
    });
  }
  resolveRunOpen(
    review: WorkspaceRunReview,
    decision: "apply" | "discard",
  ): void {
    this.cancelPreparation();
    this.props.playback.pause();
    this.props.authored({
      kind: "workspaceRunOpenResolved",
      review,
      decision,
    });
  }
  accept(): void {
    if (this.props.session.data.kind !== "ready") return;
    const review = this.props.session.review;
    if (review.kind === "run") this.resolveRunOpen(review.review, "apply");
    else if (review.kind === "recording") void this.acceptResult(review);
  }
  discardRecording(): void {
    const candidate = recordingCandidate(this.props.session);
    if (candidate === null) return;
    this.cancelPreparation();
    this.props.authored({ kind: "productionCandidateDiscarded", candidate });
    this.fileInput.current?.focus();
  }
  private recipeWorkspaceFor = {
    connection: null as SimulatorConnection | null,
    value: null as RecipeWorkspace | null,
  };
  /** One value for one connection, so the recipe views keep their context. */
  private recipeWorkspace(): RecipeWorkspace | null {
    const { connection } = this.props;
    if (this.recipeWorkspaceFor.connection !== connection)
      this.recipeWorkspaceFor = {
        connection,
        value:
          connection.kind === "workspace"
            ? {
                organisationId: connection.organisationId,
                canManage: connection.canManage,
                mutate: connection.mutate,
                chatPath: connection.chatPath,
              }
            : null,
      };
    return this.recipeWorkspaceFor.value;
  }
  render(): React.ReactNode {
    return (
      <RecipeWorkspaceContext.Provider value={this.recipeWorkspace()}>
        {this.renderSurface()}
      </RecipeWorkspaceContext.Provider>
    );
  }
  private renderRecipe(recipe: PreparedRecipe): React.ReactNode {
    const close = this.closeRecipe.bind(this);
    switch (recipe.kind) {
      case "latte":
        return <Views.LatteWorkspace recipe={recipe.value} close={close} />;
      case "blackSesame":
        return (
          <Views.BlackSesameWorkspace recipe={recipe.value} close={close} />
        );
      case "gingerTea":
        return <Views.GingerTeaWorkspace recipe={recipe.value} close={close} />;
      case "financierBatter":
        return (
          <Views.FinancierBatterWorkspace
            recipe={recipe.value}
            close={close}
            applyToSchedule={this.applyFinancierBatterToSchedule.bind(this)}
          />
        );
      case "financierBake":
        return (
          <Views.FinancierBakeWorkspace
            recipe={recipe.value}
            close={close}
            applyToSchedule={this.applyFinancierBakeToSchedule.bind(this)}
          />
        );
      case "financierPack":
        return (
          <Views.FinancierPackWorkspace
            recipe={recipe.value}
            close={close}
            applyToSchedule={this.applyFinancierPackToSchedule.bind(this)}
          />
        );
      case "pastryBench":
        return (
          <Views.PastryBenchWorkspace
            organisationId={
              this.props.connection.kind === "workspace"
                ? this.props.connection.organisationId
                : undefined
            }
            recipe={recipe.value}
            close={close}
          />
        );
      case "cafeShift":
        return (
          <Views.CafeShiftWorkspace
            recipe={recipe.value}
            close={close}
            applyToSchedule={this.applyCafeShiftToSchedule.bind(this)}
          />
        );
      case "oven":
        return (
          <Views.OvenWorkspace
            source={recipe.value}
            comparisons={this.props.floor.comparisons}
            captureComparison={this.props.floor.captureComparison}
            clearComparisons={this.props.floor.clearComparisons}
            connection={this.props.connection}
            saveStatus={this.props.persistentSaveStatus}
            saveChanged={this.props.saveChanged}
            close={close}
          />
        );
    }
  }
  private renderSurface(): React.ReactNode {
    const recipe = this.state.recipe;
    if (recipe !== null) return this.renderRecipe(recipe);
    const data = this.props.session.data;
    const activePanel =
      this.props.session.panel === "timeline"
        ? "workflow"
        : this.props.session.panel;
    const timelineOpen =
      this.state.timelineOpen || this.props.session.panel === "timeline";
    const language = portalLanguage();
    const text = WORKSPACE_TEXT[language];
    const shared = PRODUCTION_TEXT[language];
    return (
      <section
        className="production-workspace"
        aria-label={
          this.props.session.procedure === "rehearsal"
            ? text.rehearsal
            : text.production
        }
      >
        <div
          className="production-scene"
          data-scene-status={this.props.session.scene}
          ref={this.host}
        />
        <header className="production-topbar">
          <div className="production-topbar-row">
            {/* The name and its arrow are the workflow picker, as in the bar
                of the shift. The arrow is the button named "Workflow". */}
            <div className="workflow-title-picker">
              <button
                type="button"
                className="workflow-crumb"
                aria-label={text.allRecipes}
                onClick={this.selectPanel.bind(this, "workflow")}
              >
                {text.recipes}
              </button>
              <h2
                ref={this.heading}
                tabIndex={-1}
                onClick={this.selectPanel.bind(this, "workflow")}
              >
                {workspaceTitle(
                  this.state.catalogSection,
                  this.props.session.procedure === "rehearsal",
                )}
              </h2>
              <button
                type="button"
                className="workflow-title-arrow"
                aria-label={text.workflow}
                title={text.chooseWorkflow}
                aria-pressed={
                  !this.state.panelHidden && activePanel === "workflow"
                }
                onClick={this.selectPanel.bind(this, "workflow")}
              >
                <ChevronDown size={15} aria-hidden="true" />
              </button>
            </div>
            <nav aria-label={text.views}>
              <button
                type="button"
                className="production-sr-alias"
                tabIndex={-1}
                aria-pressed={
                  !this.state.panelHidden && activePanel === "author"
                }
                onClick={this.selectPanel.bind(this, "author")}
              >
                {shared.inputs}
              </button>
              <button
                type="button"
                className="production-sr-alias"
                tabIndex={-1}
                onClick={this.selectPanel.bind(this, "author")}
              >
                {this.props.session.procedure === "rehearsal"
                  ? text.editTrays
                  : text.editScenario}
              </button>
              <button
                type="button"
                aria-pressed={
                  !this.state.panelHidden &&
                  (activePanel === "details" || activePanel === "author")
                }
                onClick={this.selectPanel.bind(this, "details")}
              >
                {SIMULATOR_WORDS[language].details}
              </button>
              <button
                type="button"
                aria-pressed={
                  !this.state.panelHidden && activePanel === "files"
                }
                onClick={this.selectPanel.bind(this, "files")}
              >
                {shared.files}
              </button>
              <button
                type="button"
                className="production-sr-alias"
                tabIndex={-1}
                onClick={this.props.close}
              >
                {text.backToExamples}
              </button>
            </nav>
            <SimulatorHistoryControls />
          </div>
        </header>
        <div
          ref={this.panelBox}
          className="production-panel"
          data-panel={activePanel}
          hidden={this.state.panelHidden}
          data-side={
            activePanel === "author" || activePanel === "details"
              ? "end"
              : "start"
          }
          style={
            this.state.panelWidth !== null
              ? { width: `${this.state.panelWidth}px` }
              : undefined
          }
        >
          <div
            ref={this.panelScroll}
            className="production-panel-scroll"
            onScroll={this.keepListPlace.bind(this)}
          >
            <p
              role="status"
              className="production-notice"
              data-default={isDefaultProductionNotice(
                this.props.session.notice,
              )}
            >
              {this.props.session.notice}
            </p>
            {this.props.session.scene === "unavailable" && (
              <p>{text.sceneUnavailable}</p>
            )}
            {!this.state.panelHidden && data.kind === "ready" && (
              <div
                key={`${activePanel}-${this.state.authorRoute}`}
                className="production-panel-stage"
                data-direction={this.state.transitionDirection}
              >
                {this.content(data)}
              </div>
            )}
          </div>
          <div
            className="production-panel-resizer-x"
            role="separator"
            aria-orientation="vertical"
            aria-label={text.resizeWidth}
            title={text.resizeWidthHint}
            onPointerDown={this.startPanelResize.bind(this)}
            onDoubleClick={this.resetPanelSize.bind(this)}
          />
        </div>
        <div className="production-bottom-row">
          {data.kind === "ready" && (
            <footer
              className="production-bottom-bar"
              data-timeline-open={timelineOpen}
            >
              <div
                className="production-timeline-shell"
                data-open={timelineOpen}
              >
                <div className="production-timeline-inner">
                  {this.timelineDrawer(data)}
                </div>
              </div>
              <div className="production-transport-row">
                {this.browserExecution(data)}
                <button
                  type="button"
                  className="production-play-button"
                  onClick={this.props.playback.toggle}
                >
                  {this.props.session.cursor.playback === "playing"
                    ? SIMULATOR_WORDS[language].pause
                    : text.playProduction}
                </button>
                <div className="production-scrubber">
                  <strong>
                    <PlaybackTimeText text={elapsedText} /> /{" "}
                    {elapsedText(data.run.end)} ·{" "}
                    {text.unfinished(metrics(data.run).unfinished)}
                  </strong>
                  <label>
                    <span className="production-sr-only">
                      {text.productionTime}
                    </span>
                    <PlaybackScrubber
                      aria-label={text.productionTime}
                      min="0"
                      end={data.run.end}
                      step="any"
                      onChange={this.scrub.bind(this)}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  className="production-timeline-toggle"
                  aria-expanded={timelineOpen}
                  onClick={this.toggleTimeline.bind(this)}
                >
                  <span>{text.timeline}</span>
                  <span aria-hidden="true">{timelineOpen ? "▾" : "▴"}</span>
                </button>
              </div>
            </footer>
          )}
          <div
            className="production-camera-bar workflow-scene-controls"
            role="group"
            aria-label={text.cameraControls}
          >
            <button
              type="button"
              aria-label={text.recenter}
              data-tooltip={text.recenter}
              disabled={this.props.session.scene !== "ready"}
              onClick={this.resetCamera.bind(this)}
            >
              <LocateFixed aria-hidden="true" />
            </button>
            <div className="workflow-scene-control-group">
              <BakeryAppearanceControl />
              <button
                type="button"
                aria-label={text.topView}
                data-tooltip={text.topView}
                disabled={this.props.session.scene !== "ready"}
                aria-pressed={this.props.cameraView.camera === "overhead"}
                onClick={this.toggleCamera.bind(this)}
              >
                <MapIcon aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }
  private timelineDrawer(
    ...args: Parameters<typeof productionSurfaceViews.timelineDrawer>
  ) {
    return productionSurfaceViews.timelineDrawer.apply(this, args);
  }
  executing(...args: Parameters<typeof productionSurfaceViews.executing>) {
    return productionSurfaceViews.executing.apply(this, args);
  }
  private browserExecution(
    ...args: Parameters<typeof productionSurfaceViews.browserExecution>
  ) {
    return productionSurfaceViews.browserExecution.apply(this, args);
  }
  runInBrowser(
    ...args: Parameters<typeof productionSurfaceViews.runInBrowser>
  ) {
    return productionSurfaceViews.runInBrowser.apply(this, args);
  }
  catalogSectionContent(
    ...args: Parameters<typeof productionSurfaceViews.catalogSectionContent>
  ) {
    return productionSurfaceViews.catalogSectionContent.apply(this, args);
  }
  catalogMenuList(
    ...args: Parameters<typeof productionSurfaceViews.catalogMenuList>
  ) {
    return productionSurfaceViews.catalogMenuList.apply(this, args);
  }
  private content(...args: Parameters<typeof productionSurfaceViews.content>) {
    return productionSurfaceViews.content.apply(this, args);
  }
  hybridBatchChain(
    ...args: Parameters<typeof productionSurfaceViews.hybridBatchChain>
  ) {
    return productionSurfaceViews.hybridBatchChain.apply(this, args);
  }
  hybridBatchCard(
    ...args: Parameters<typeof productionSurfaceViews.hybridBatchCard>
  ) {
    return productionSurfaceViews.hybridBatchCard.apply(this, args);
  }
  hybridStepChip(
    ...args: Parameters<typeof productionSurfaceViews.hybridStepChip>
  ) {
    return productionSurfaceViews.hybridStepChip.apply(this, args);
  }
  nativeCanvasNode(
    ...args: Parameters<typeof productionSurfaceViews.nativeCanvasNode>
  ) {
    return productionSurfaceViews.nativeCanvasNode.apply(this, args);
  }
  plannedCanvasNode(
    ...args: Parameters<typeof productionSurfaceViews.plannedCanvasNode>
  ) {
    return productionSurfaceViews.plannedCanvasNode.apply(this, args);
  }
  selectManualTask(
    ...args: Parameters<typeof productionAuthorViews.selectManualTask>
  ) {
    return productionAuthorViews.selectManualTask.apply(this, args);
  }
  editManualTask(
    ...args: Parameters<typeof productionAuthorViews.editManualTask>
  ) {
    return productionAuthorViews.editManualTask.apply(this, args);
  }
  manualWorker(...args: Parameters<typeof productionAuthorViews.manualWorker>) {
    return productionAuthorViews.manualWorker.apply(this, args);
  }
  manualStart(...args: Parameters<typeof productionAuthorViews.manualStart>) {
    return productionAuthorViews.manualStart.apply(this, args);
  }
  manualDependency(
    ...args: Parameters<typeof productionAuthorViews.manualDependency>
  ) {
    return productionAuthorViews.manualDependency.apply(this, args);
  }
  manualPredecessor(
    ...args: Parameters<typeof productionAuthorViews.manualPredecessor>
  ) {
    return productionAuthorViews.manualPredecessor.apply(this, args);
  }
  manualAuthor(...args: Parameters<typeof productionAuthorViews.manualAuthor>) {
    return productionAuthorViews.manualAuthor.apply(this, args);
  }
  author(...args: Parameters<typeof productionAuthorViews.author>) {
    return productionAuthorViews.author.apply(this, args);
  }
  batchDetail(...args: Parameters<typeof productionAuthorViews.batchDetail>) {
    return productionAuthorViews.batchDetail.apply(this, args);
  }
  task(...args: Parameters<typeof productionAuthorViews.task>) {
    return productionAuthorViews.task.apply(this, args);
  }
  waitSummary(...args: Parameters<typeof productionAuthorViews.waitSummary>) {
    return productionAuthorViews.waitSummary.apply(this, args);
  }
  requestCard(...args: Parameters<typeof productionAuthorViews.requestCard>) {
    return productionAuthorViews.requestCard.apply(this, args);
  }
  hold(...args: Parameters<typeof productionAuthorViews.hold>) {
    return productionAuthorViews.hold.apply(this, args);
  }
  unresolvedWait(
    ...args: Parameters<typeof productionAuthorViews.unresolvedWait>
  ) {
    return productionAuthorViews.unresolvedWait.apply(this, args);
  }
  track(...args: Parameters<typeof productionAuthorViews.track>) {
    return productionAuthorViews.track.apply(this, args);
  }
  workerTrack(...args: Parameters<typeof productionAuthorViews.workerTrack>) {
    return productionAuthorViews.workerTrack.apply(this, args);
  }
  detailsModeTabs(
    ...args: Parameters<typeof productionAuthorViews.detailsModeTabs>
  ) {
    return productionAuthorViews.detailsModeTabs.apply(this, args);
  }
  details(...args: Parameters<typeof productionAuthorViews.details>) {
    return productionAuthorViews.details.apply(this, args);
  }
  materialDetails(
    ...args: Parameters<typeof productionAuthorViews.materialDetails>
  ) {
    return productionAuthorViews.materialDetails.apply(this, args);
  }
}
