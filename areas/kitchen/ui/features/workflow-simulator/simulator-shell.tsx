import type { EngineJobs } from "../production-run/engine-jobs";
import type {
  BakeryWorkspaceViewAction,
  BakeryRecordingCameraView,
} from "@kiji-kinetics/bakery-model/bakery-surface";
import type { WorkspaceCameraView } from "./simulator-state";
import React from "react";
import { ActionMenu, Button } from "@kiji-kinetics/ui/index";
import {
  ChevronDown,
  Eye,
  SlidersHorizontal,
  PanelRight,
  SquareDashed,
} from "lucide-react";
import { SimulatorCanvasChrome } from "./canvas-chrome";
import { PhysicsReplay } from "./physics-replay";
import { changeView } from "@kiji-kinetics/ui/view-change";
import { catalogName } from "./workflow-catalog";
import type { CatalogSection, PreparedRecipe } from "./recipe-views";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { SIMULATOR_WORDS } from "../shared/simulator-words";

import { ComparisonDock } from "./docks/comparison";
import { InspectorDock } from "./docks/inspector";
import { SimulatorHistoryControls } from "./docks/history-controls";
import { PlaybackDock } from "./docks/playback";
import { SceneViewControls } from "./docks/scene-view";
import { ScenariosDock } from "./docks/scenarios";
import { InputsDock } from "./docks/workflow-inputs";
import { WorkflowDock, type WorkflowDockDetail } from "./docks/workflow-dock";
import type { StationId } from "@kiji-kinetics/bakery-model/bakery";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { releasePhysicsResultCache } from "../production-run/physics-result-directory";
import { floorPlanWorkspace } from "./floor-plan-workspace";
import type { FactoryResult } from "../production-run/factory-comparison";
import { readOvenRunFile } from "../production-run/oven-recipe-file";
import type { SpannerLaunchRequest } from "../production-run/spanner-oven-cobot";
import { filesText } from "./production-recipe-files";
import { message } from "./production-workspace-queries";
import type { FloorRecipes } from "./recipe-setup";
import { openPersistentWorkspaceRun } from "./shared-production-run";
import {
  clock,
  metrics,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-queries";
import { type Run } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import type { WorkflowSimulatorActionGroups } from "./simulator-actions";
import {
  type SimulatorConnection,
  type SimulatorDock as Dock,
  type SimulatorShellView,
} from "./simulator-state";

const MESSAGES = defineMessages({
  en: {
    showInterface: "Show interface",
    workflow: "Workflow",
    chooseWorkflow: "Choose a workflow",
    viewDelays: (late: number) => `View delays: ${late} late`,
    late: (late: number) => `${late} late ↗`,
    panels: "Simulator panels",
    recipes: "Recipes",
    allRecipes: "All recipes",
    inputs: "Inputs",
    floorPlan: "Floor plan",
    moreTools: "More simulator tools",
    more: "More",
    shiftEnd: (complete: boolean, end: string, unfinished: number) =>
      `${complete ? "Finish" : "Shift ends"} ~${end} · ${unfinished} unfinished`,
    scenarios: "Scenarios",
    compare: "Compare",
    robotRehearsal: "Robot rehearsal",
    resetView: "Reset view",
    hideInterface: "Hide interface",
    agentApplied: "Agent changes applied to the draft.",
    undoAgent: "Undo agent changes",
    agentProposed: "Agent-proposed assumption changes",
    preview: (
      lateBefore: number,
      unfinishedBefore: number,
      lateAfter: number,
      unfinishedAfter: number,
    ) =>
      `Compiled preview: ${lateBefore} late and ${unfinishedBefore} unfinished before; ${lateAfter} late and ${unfinishedAfter} unfinished after.`,
    discard: "Discard",
    applyToDraft: "Apply to draft",
    resizePanel: "Drag to resize panel",
  },
  ja: {
    showInterface: "操作パネルを表示",
    workflow: "ワークフロー",
    chooseWorkflow: "ワークフローを選ぶ",
    viewDelays: (late) => `遅延を見る: 遅れ${late}件`,
    late: (late) => `遅れ${late}件 ↗`,
    panels: "シミュレーターのパネル",
    recipes: "レシピ",
    allRecipes: "すべてのレシピ",
    inputs: "条件",
    floorPlan: "間取り図",
    moreTools: "シミュレーターのその他の操作",
    more: "その他",
    shiftEnd: (complete, end, unfinished) =>
      `${complete ? "終了" : "シフト終了"} 約${end} · 未完了${unfinished}件`,
    scenarios: "シナリオ",
    compare: "比較",
    robotRehearsal: "ロボットのリハーサル",
    resetView: "表示をリセット",
    hideInterface: "操作パネルを隠す",
    agentApplied: "エージェントの変更を下書きに適用しました。",
    undoAgent: "エージェントの変更を元に戻す",
    agentProposed: "エージェントが提案した前提の変更",
    preview: (lateBefore, unfinishedBefore, lateAfter, unfinishedAfter) =>
      `計算したプレビュー: 変更前は遅れ${lateBefore}件・未完了${unfinishedBefore}件、変更後は遅れ${lateAfter}件・未完了${unfinishedAfter}件です。`,
    discard: "破棄",
    applyToDraft: "下書きに適用",
    resizePanel: "ドラッグしてパネル幅を調整",
  },
});

type Props = Readonly<{
  robotRunner: EngineJobs;
  connection: SimulatorConnection;
  view: SimulatorShellView;
  host: React.RefObject<HTMLDivElement | null>;
  layoutDetails: React.RefObject<HTMLDivElement | null>;
  form: React.RefObject<HTMLFormElement | null>;
  actions: WorkflowSimulatorActionGroups;
  cameraView: WorkspaceCameraView;
  controlView(action: BakeryWorkspaceViewAction): void;
  prepareRunOpen(id: string): Promise<void>;
}>;

type DockSide = "start" | "end";

const DOCK_MIN_WIDTH = 260;
const DOCK_MAX_WIDTH = 720;
const DOCK_SCENE_RESERVE = 320;
const DOCK_KEY_STEP = 24;
const DOCK_KEY_SHIFT_STEP = 64;
const DOCK_STORAGE_KEYS: Readonly<Record<DockSide, string>> = {
  start: "pantry:workflow-dock-start-width",
  end: "pantry:workflow-dock-end-width",
};
const DOCK_DEFAULT_WIDTHS: Readonly<Record<DockSide, number>> = {
  start: 400,
  end: 360,
};

function readStoredDockWidth(side: DockSide): number | null {
  try {
    const raw = window.localStorage.getItem(DOCK_STORAGE_KEYS[side]);
    if (raw === null) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) &&
      parsed >= DOCK_MIN_WIDTH &&
      parsed <= DOCK_MAX_WIDTH
      ? Math.round(parsed)
      : null;
  } catch {
    return null;
  }
}

function writeStoredDockWidth(side: DockSide, width: number | null): void {
  try {
    if (width === null) {
      window.localStorage.removeItem(DOCK_STORAGE_KEYS[side]);
    } else {
      window.localStorage.setItem(
        DOCK_STORAGE_KEYS[side],
        String(Math.round(width)),
      );
    }
  } catch {
    // Keep resized width for this session when storage is unavailable.
  }
}

function activeDockSide(dock: Dock): DockSide | null {
  if (dock === "workflow" || dock === "scenarios") return "start";
  if (dock === "inputs" || dock === "inspector" || dock === "comparison") {
    return "end";
  }
  return null;
}

type ShellState = Readonly<{
  workflowDockPage: "catalog" | "detail";
  workflowDockDetail: WorkflowDockDetail;
  /** The results that a person keeps to compare, across recipe views. */
  comparisons: readonly FactoryResult[];
  fileNotice: string;
  dockStartWidth: number | null;
  dockEndWidth: number | null;
  resizingDock: DockSide | null;
}>;

/** A setup of these recipes moves the camera to the station of the recipe. */
const SETUP_STATIONS: Partial<Record<CatalogSection, StationId>> = {
  "financier-batter": "stage",
  "financier-bake": "bake",
  "financier-pack": "pack",
  "ginger-tea": "stage",
  "black-sesame": "stage",
};

export class WorkflowSimulatorShell extends React.Component<Props, ShellState> {
  state: ShellState = {
    workflowDockPage: "catalog",
    workflowDockDetail: "steps",
    comparisons: [],
    fileNotice: "",
    dockStartWidth: readStoredDockWidth("start"),
    dockEndWidth: readStoredDockWidth("end"),
    resizingDock: null,
  };
  private readonly rootRef = React.createRef<HTMLDivElement>();
  private readonly recording = React.createRef<PhysicsReplay>();
  private cleanupDockResize: (() => void) | null = null;
  private mounted = false;
  private fileGeneration = 0;
  cameraAvailable(camera: BakeryRecordingCameraView["camera"]): boolean {
    return this.recording.current?.cameraAvailable(camera) === true;
  }
  get doorInspectionAvailable(): boolean {
    return this.recording.current?.doorInspectionAvailable === true;
  }
  componentDidMount(): void {
    this.mounted = true;
    this.syncOrganisationScope(null);
  }
  componentWillUnmount(): void {
    this.mounted = false;
    this.fileGeneration++;
    this.cleanupDockResize?.();
    this.cleanupDockResize = null;
  }
  private dockMaxWidth(): number {
    const containerWidth =
      this.rootRef.current?.getBoundingClientRect().width ?? window.innerWidth;
    return Math.max(
      DOCK_MIN_WIDTH,
      Math.min(DOCK_MAX_WIDTH, Math.floor(containerWidth - DOCK_SCENE_RESERVE)),
    );
  }
  private clampDockWidth(width: number): number {
    return Math.max(
      DOCK_MIN_WIDTH,
      Math.min(this.dockMaxWidth(), Math.round(width)),
    );
  }
  private currentDockWidth(side: DockSide): number {
    const stored =
      side === "start" ? this.state.dockStartWidth : this.state.dockEndWidth;
    if (stored !== null) return this.clampDockWidth(stored);
    const selector =
      side === "start"
        ? ".workflow-stage > .workflow-dock-left:not([hidden])"
        : ".workflow-stage > .workflow-dock-right:not([hidden])";
    const measured =
      this.rootRef.current
        ?.querySelector<HTMLElement>(selector)
        ?.getBoundingClientRect().width ?? DOCK_DEFAULT_WIDTHS[side];
    return this.clampDockWidth(measured);
  }
  private setDockWidth(
    side: DockSide,
    width: number | null,
    persist: boolean,
  ): void {
    const next = width === null ? null : this.clampDockWidth(width);
    if (persist) writeStoredDockWidth(side, next);
    if (side === "start") this.setState({ dockStartWidth: next });
    else this.setState({ dockEndWidth: next });
  }
  private startDockResize(
    side: DockSide,
    event: React.PointerEvent<HTMLDivElement>,
  ): void {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    this.cleanupDockResize?.();
    const startX = event.clientX;
    const startWidth = this.currentDockWidth(side);
    const direction = side === "start" ? 1 : -1;
    let latestWidth = startWidth;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events may not support capture.
    }
    this.setState({ resizingDock: side });
    const onMove = (moveEvent: PointerEvent): void => {
      latestWidth = this.clampDockWidth(
        startWidth + direction * (moveEvent.clientX - startX),
      );
      this.setDockWidth(side, latestWidth, false);
    };
    const cleanup = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      if (this.cleanupDockResize === cleanup) this.cleanupDockResize = null;
    };
    const onEnd = (): void => {
      cleanup();
      writeStoredDockWidth(side, latestWidth);
      if (this.mounted) this.setState({ resizingDock: null });
    };
    this.cleanupDockResize = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  }
  private resetDockWidth(side: DockSide): void {
    this.setDockWidth(side, null, true);
  }
  private dockResizerKeyDown(
    side: DockSide,
    event: React.KeyboardEvent<HTMLDivElement>,
  ): void {
    const step = event.shiftKey ? DOCK_KEY_SHIFT_STEP : DOCK_KEY_STEP;
    const direction = side === "start" ? 1 : -1;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      this.setDockWidth(
        side,
        this.currentDockWidth(side) + direction * step,
        true,
      );
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      this.setDockWidth(
        side,
        this.currentDockWidth(side) - direction * step,
        true,
      );
    } else if (event.key === "Home") {
      event.preventDefault();
      this.setDockWidth(side, DOCK_MIN_WIDTH, true);
    } else if (event.key === "End") {
      event.preventDefault();
      this.setDockWidth(side, this.dockMaxWidth(), true);
    } else if (event.key === "Enter" || event.key === "0") {
      event.preventDefault();
      this.resetDockWidth(side);
    }
  }
  private syncOrganisationScope(previousOrgId: string | null): void {
    const nextOrgId =
      this.props.connection.kind === "workspace"
        ? this.props.connection.organisationId
        : null;
    floorPlanWorkspace.setOrganisationId(nextOrgId);
    if (
      previousOrgId !== null &&
      nextOrgId !== null &&
      previousOrgId !== nextOrgId
    ) {
      void releasePhysicsResultCache();
    }
  }
  componentDidUpdate(previous: Props): void {
    const prevOrgId =
      previous.connection.kind === "workspace"
        ? previous.connection.organisationId
        : null;
    const nextOrgId =
      this.props.connection.kind === "workspace"
        ? this.props.connection.organisationId
        : null;
    if (prevOrgId !== nextOrgId) {
      this.syncOrganisationScope(prevOrgId);
    }
    if (previous.view.recording.open && !this.props.view.recording.open) {
      focusPhysicsTrigger();
    }
    // A newly loaded procedure shows its steps in the Workflow panel.
    const shift = this.props.view.scenario.shift;
    const before = previous.view.scenario.shift;
    if (
      shift.kind === "procedure" &&
      (before.kind !== "procedure" ||
        before.normal.source !== shift.normal.source)
    )
      this.showWorkflowSteps();
  }
  private toggleWorkflowDock(): void {
    if (
      this.props.view.dock === "workflow" &&
      this.state.workflowDockPage === "detail"
    ) {
      this.showWorkflowCatalog();
      return;
    }
    this.showWorkflowCatalog();
    this.props.actions.shell.toggleDock("workflow");
  }
  private showWorkflowCatalog(): void {
    this.setState({ workflowDockPage: "catalog" });
  }
  private showWorkflowSteps(): void {
    this.setState({ workflowDockPage: "detail", workflowDockDetail: "steps" });
  }
  /**
   * A production opens its own page. Each other entry shows its setup in the
   * Recipes panel, and the floor stays in view until a person prepares it.
   */
  private openCatalogSection(section: CatalogSection): void {
    if (section === "active-production" || section === "rehearsal-production") {
      changeView("forward", () => {
        this.props.actions.shell.page({
          kind: "productionOpened",
          production: {
            procedure:
              section === "rehearsal-production" ? "rehearsal" : "financier",
          },
          catalogSection: "active-production",
        });
      });
      return;
    }
    this.setState({
      workflowDockPage: "detail",
      workflowDockDetail: section,
      fileNotice: "",
    });
    this.props.actions.shell.openDock("workflow");
    const station = SETUP_STATIONS[section];
    if (station !== undefined)
      this.props.actions.sceneView.focusStation(station);
  }
  /** The recipe view takes the place of the floor. */
  private prepareRecipe(recipe: PreparedRecipe): void {
    changeView("forward", () => {
      const detail = this.state.workflowDockDetail;
      this.props.actions.shell.page({
        kind: "recipeOpened",
        recipe,
        from: "floor",
        catalogSection:
          this.state.workflowDockPage === "detail" && detail !== "steps"
            ? detail
            : null,
      });
    });
  }

  private async openRecipeFile(
    event: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file === undefined) return;
    const generation = ++this.fileGeneration;
    this.setState({ fileNotice: filesText().checkingRoute });
    try {
      const source = await readOvenRunFile(file);
      if (generation !== this.fileGeneration) return;
      if (!source.ok) {
        this.setState({ fileNotice: source.error });
        return;
      }
      this.setState({ fileNotice: "" });
      this.prepareRecipe({ kind: "oven", value: source.value });
    } catch (error) {
      if (generation === this.fileGeneration)
        this.setState({ fileNotice: message(error) });
    }
  }
  private async openSharedRun(id: string): Promise<void> {
    const connection = this.props.connection;
    if (connection.kind !== "workspace") return;
    const source = await openPersistentWorkspaceRun(
      connection.organisationId,
      id,
      controlRead,
    );
    if (this.mounted) this.prepareRecipe({ kind: "oven", value: source });
  }
  private runSpanner(launch: SpannerLaunchRequest): void {
    this.openRecording();
    this.recording.current?.launchSpanner(launch);
  }
  private openRecording(): void {
    this.props.actions.shell.page({ kind: "recordingOpened" });
  }
  private captureComparison(result: FactoryResult): void {
    const comparisons: FactoryResult[] = [];
    for (const previous of this.state.comparisons)
      if (previous.identity !== result.identity) comparisons.push(previous);
    comparisons.push(result);
    this.setState({ comparisons });
  }
  private clearComparisons(): void {
    this.setState({ comparisons: [] });
  }
  private readonly floorActions = {
    captureComparison: this.captureComparison.bind(this),
    clearComparisons: this.clearComparisons.bind(this),
    open: this.openFromProduction.bind(this),
  };
  private floor(): FloorRecipes {
    return {
      comparisons: this.state.comparisons,
      ...this.floorActions,
    };
  }
  private returnToCatalog(): void {
    changeView("back", () => {
      this.setState({ workflowDockPage: "catalog" });
      this.props.actions.shell.page({ kind: "recordingClosed" });
      this.props.actions.shell.openDock("workflow");
    });
  }
  /** A row of a production page's Recipes list that the floor opens. */
  private openFromProduction(
    id: "financier-morning" | "rehearsal-production" | "active-production",
  ): void {
    if (id === "financier-morning") {
      this.openFinancierMorning();
      return;
    }
    this.props.actions.shell.page({ kind: "recordingClosed" });
    this.openCatalogSection(id);
  }
  private openFinancierMorning(): void {
    changeView("back", () => {
      this.setState({
        workflowDockPage: "detail",
        workflowDockDetail: "steps",
      });
      this.props.actions.shell.page({ kind: "recordingClosed" });
      this.props.actions.shell.openDock("workflow");
    });
  }
  private toggleInspectorDock(): void {
    if (
      this.props.view.dock === "inspector" ||
      this.props.view.dock === "inputs"
    ) {
      this.props.actions.shell.openDock("closed");
      return;
    }
    this.props.actions.shell.openDock("inspector");
  }
  private renderDockToggle(
    dock: Exclude<Dock, "closed" | "workflow">,
    label: string,
    icon: React.ReactNode,
    disabled = false,
    srAlias = false,
  ): React.ReactNode {
    const onClick =
      dock === "inspector"
        ? this.toggleInspectorDock.bind(this)
        : this.props.actions.shell.toggleDock.bind(this, dock);
    const expanded =
      dock === "inspector"
        ? this.props.view.dock === "inspector" ||
          this.props.view.dock === "inputs"
        : this.props.view.dock === dock;
    return (
      <button
        id={`workflow-toggle-${dock}`}
        className={srAlias ? "production-sr-alias" : undefined}
        tabIndex={srAlias ? -1 : undefined}
        aria-label={label}
        title={label}
        aria-expanded={expanded}
        aria-controls={`workflow-dock-${dock}`}
        disabled={disabled}
        onClick={onClick}
      >
        {icon}
        <span className="workflow-command-label">{label}</span>
      </button>
    );
  }

  render(): React.ReactNode {
    const run = this.props.view.run;
    const result = metrics(run);
    const dock = this.props.view.dock;
    const dockSide = activeDockSide(dock);
    const floor = this.floor();
    const frameStyle: React.CSSProperties & {
      "--frame-start-set"?: string;
      "--frame-end-set"?: string;
    } = {};
    if (this.state.dockStartWidth !== null) {
      frameStyle["--frame-start-set"] = `${this.state.dockStartWidth}px`;
    }
    if (this.state.dockEndWidth !== null) {
      frameStyle["--frame-end-set"] = `${this.state.dockEndWidth}px`;
    }

    return (
      <div
        ref={this.rootRef}
        className="workflow-simulator"
        style={frameStyle}
        data-chrome={this.props.view.sceneView.chrome}
        data-resizing={this.state.resizingDock !== null ? "true" : undefined}
        onKeyDown={this.props.actions.shell.dockKeyDown.bind(this)}
      >
        <SimulatorCanvasChrome />
        <div
          className="workflow-layer"
          inert={this.props.view.recording.open}
          aria-hidden={this.props.view.recording.open}
        >
          <div className="workflow-scene" ref={this.props.host} />
          {this.props.view.sceneView.chrome === "hidden" ? (
            <button
              id="workflow-chrome-restore"
              type="button"
              className="workflow-chrome-restore"
              onClick={this.props.actions.shell.toggleChrome}
            >
              <Eye size={15} aria-hidden="true" />
              {MESSAGES[portalLanguage()].showInterface}
              <kbd>H</kbd>
            </button>
          ) : null}
          {this.renderTopbar(run, result)}
          {this.renderSurfaceEdit()}
          <div className="workflow-stage">
            <WorkflowDock
              connection={this.props.connection}
              state={this.props.view.workflowInput}
              actions={this.props.actions.workflowInput}
              open={dock === "workflow"}
              page={this.state.workflowDockPage}
              detail={this.state.workflowDockDetail}
              live={
                !this.props.view.recording.open ||
                this.props.view.recipe?.from === "floor"
              }
              showCatalog={this.showWorkflowCatalog.bind(this)}
              showSteps={this.showWorkflowSteps.bind(this)}
              openCatalogSection={this.openCatalogSection.bind(this)}
              selectBatch={this.props.actions.inspector.select}
              setup={{
                connection: this.props.connection,
                settings: run.settings,
                procedure:
                  this.props.view.scenario.shift.kind === "procedure"
                    ? this.props.view.scenario.shift.normal.source
                    : null,
                persistentSaveStatus:
                  this.props.view.workspace.runSaves["persistent-production"],
                saveChanged: this.props.actions.workspace,
                prepared: this.prepareRecipe.bind(this),
                runSpanner: this.runSpanner.bind(this),
                openSharedRun: this.openSharedRun.bind(this),
                previewEquipment: this.props.actions.sceneView.previewEquipment,
              }}
              floor={floor}
              fileNotice={this.state.fileNotice}
              openFile={this.openRecipeFile.bind(this)}
            />
            <InputsDock
              state={this.props.view.workflowInput}
              actions={this.props.actions.workflowInput}
              form={this.props.form}
              run={run}
              open={dock === "inputs"}
              openInspector={this.props.actions.shell.openDock.bind(
                this,
                "inspector",
              )}
              selectInspector={this.props.actions.inspector.select}
            />
            <ScenariosDock
              connection={this.props.connection}
              state={this.props.view.scenario}
              actions={this.props.actions.scenario}
              open={dock === "scenarios"}
              run={run}
              stageMeasuredSettings={
                this.props.actions.workflowInput.stageMeasuredSettings
              }
              onVerifyInBrowser={this.openCatalogSection.bind(
                this,
                "active-production",
              )}
            />
            <InspectorDock
              connection={this.props.connection}
              run={run}
              state={this.props.view.inspector}
              actions={this.props.actions.inspector}
              layoutDetails={this.props.layoutDetails}
              open={dock === "inspector"}
              openInputs={this.props.actions.shell.openDock.bind(
                this,
                "inputs",
              )}
            />
            <ComparisonDock
              run={run}
              state={this.props.view.comparison}
              actions={this.props.actions.comparison}
              open={dock === "comparison"}
            />
            {dockSide !== null ? (
              <div
                className="workflow-dock-resizer"
                data-side={dockSide}
                data-dragging={
                  this.state.resizingDock === dockSide ? "true" : undefined
                }
                data-resize-handle=""
                role="separator"
                aria-orientation="vertical"
                aria-label={MESSAGES[portalLanguage()].resizePanel}
                aria-valuemin={DOCK_MIN_WIDTH}
                aria-valuemax={this.dockMaxWidth()}
                aria-valuenow={this.currentDockWidth(dockSide)}
                tabIndex={0}
                onPointerDown={this.startDockResize.bind(this, dockSide)}
                onDoubleClick={this.resetDockWidth.bind(this, dockSide)}
                onKeyDown={this.dockResizerKeyDown.bind(this, dockSide)}
              />
            ) : null}
          </div>
          <div className="workflow-bottom-bar">
            <PlaybackDock
              run={run}
              result={result}
              timelineOpen={dock === "timeline"}
              state={this.props.view.playback}
              actions={this.props.actions.playback}
            />
            <SceneViewControls
              view={this.props.view.sceneView}
              actions={this.props.actions.sceneView}
            />
          </div>
        </div>
        <PhysicsReplay
          robotRunner={this.props.robotRunner}
          ref={this.recording}
          cameraView={this.props.cameraView}
          controlView={this.props.controlView}
          prepareRunOpen={this.props.prepareRunOpen}
          workspace={this.props.view.workspace}
          workspaceAction={this.props.actions.workspace}
          productionSettings={run.settings}
          productionLayout={this.props.view.scenario.layout}
          productionProcedure={
            this.props.view.scenario.shift.kind === "procedure"
              ? this.props.view.scenario.shift.normal.source
              : null
          }
          connection={this.props.connection}
          view={this.props.view.recording}
          actions={this.props.actions.recording}
          browserNotice={this.props.view.workcellNotice}
          browserJob={this.props.view.browserJob}
          browser={this.props.actions.browser}
          floor={floor}
          recipe={this.props.view.recipe}
          catalogSection={this.props.view.catalogSection}
          page={this.props.actions.shell.page}
          returnToCatalog={this.returnToCatalog.bind(this)}
        />
      </div>
    );
  }

  private renderTopbar(
    run: Run,
    result: ReturnType<typeof metrics>,
  ): React.ReactNode {
    const dock = this.props.view.dock;
    const language = portalLanguage();
    const messages = MESSAGES[language];
    const words = SIMULATOR_WORDS[language];
    const title = catalogName("financier-morning", language);
    const compact =
      this.props.view.playback.playback === "playing" &&
      (dock === "closed" || dock === "timeline");
    return (
      <header className="workflow-topbar" data-compact={compact}>
        <div className="workflow-topbar-row">
          {/* The header reads as a path: Simulator / Recipes / the shift.
              "Recipes" opens the list of recipes, robots and shifts, and a
              press on the name does the same. The arrow, with the name
              "Workflow", stays for a journey that opens the list by it. */}
          <div className="workflow-title-picker">
            <button
              type="button"
              className="workflow-crumb"
              aria-label={messages.allRecipes}
              aria-expanded={dock === "workflow"}
              aria-controls="workflow-dock-workflow"
              onClick={this.toggleWorkflowDock.bind(this)}
            >
              {messages.recipes}
            </button>
            <h1 title={title} onClick={this.toggleWorkflowDock.bind(this)}>
              {title}
            </h1>
            <button
              id="workflow-toggle-workflow"
              className="workflow-title-arrow production-sr-alias"
              style={{ right: "12px" }}
              tabIndex={-1}
              aria-label={messages.workflow}
              title={messages.chooseWorkflow}
              aria-expanded={dock === "workflow"}
              aria-controls="workflow-dock-workflow"
              onClick={this.toggleWorkflowDock.bind(this)}
            >
              <ChevronDown size={15} aria-hidden="true" />
            </button>
          </div>
          {result.late > 0 && (
            <button
              className="workflow-delay-summary"
              data-late={result.late > 0}
              aria-label={messages.viewDelays(result.late)}
              onClick={this.props.actions.shell.openDock.bind(
                this,
                "comparison",
              )}
            >
              {messages.late(result.late)}
            </button>
          )}
          {!this.props.view.recording.open && <SimulatorHistoryControls />}
          <nav aria-label={messages.panels}>
            <button
              type="button"
              className="production-sr-alias"
              style={{ right: "6px" }}
              tabIndex={-1}
              onClick={this.openCatalogSection.bind(this, "cafe-shift")}
            >
              {messages.recipes}
            </button>
            {this.renderDockToggle(
              "inputs",
              messages.inputs,
              <SlidersHorizontal size={15} aria-hidden="true" />,
              false,
              true,
            )}
            {this.renderDockToggle(
              "floorPlan",
              messages.floorPlan,
              <SquareDashed size={15} aria-hidden="true" />,
              this.props.view.sceneView.scene === "unavailable",
            )}
            <ActionMenu
              label={messages.moreTools}
              trigger={
                <button
                  id="workflow-more"
                  type="button"
                  aria-label={messages.moreTools}
                  title={messages.moreTools}
                >
                  <span className="workflow-command-label">
                    {messages.more}
                  </span>
                  <ChevronDown size={15} aria-hidden="true" />
                </button>
              }
              sections={[
                {
                  id: "shift",
                  label: messages.shiftEnd(
                    run.kind === "complete",
                    clock(Math.round(run.end / 60) * 60).slice(0, 5),
                    result.unfinished,
                  ),
                  // Real shift data works without a workspace, so the local
                  // demo opens Scenarios too.
                  items: [
                    {
                      id: "scenarios",
                      label: messages.scenarios,
                      onSelect: this.props.actions.shell.toggleDock.bind(
                        this,
                        "scenarios",
                      ),
                    },
                    {
                      id: "compare",
                      label: messages.compare,
                      onSelect: this.props.actions.shell.toggleDock.bind(
                        this,
                        "comparison",
                      ),
                    },
                    {
                      id: "rehearsal",
                      label: messages.robotRehearsal,
                      onSelect: this.openRecording.bind(this),
                    },
                  ],
                },
                {
                  id: "view",
                  items: [
                    {
                      id: "reset",
                      label: messages.resetView,
                      onSelect: this.props.actions.shell.resetView.bind(this),
                    },
                    {
                      id: "hide",
                      label: messages.hideInterface,
                      shortcut: "H",
                      onSelect: this.props.actions.shell.toggleChrome,
                    },
                  ],
                },
              ]}
            />
            {this.renderDockToggle(
              "inspector",
              words.details,
              <PanelRight size={15} aria-hidden="true" />,
            )}
          </nav>
        </div>
      </header>
    );
  }

  private renderSurfaceEdit(): React.ReactNode {
    const proposal = this.props.view.surfaceEditProposal;
    const messages = MESSAGES[portalLanguage()];
    if (proposal === null) {
      return this.props.view.canUndoSurfaceEdit ? (
        <div className="workflow-surface-edit">
          <span>{messages.agentApplied}</span>
          <Button onClick={this.props.actions.surfaceEdit.undo}>
            {messages.undoAgent}
          </Button>
        </div>
      ) : null;
    }
    return (
      <section className="workflow-surface-edit" aria-live="polite">
        <div>
          <strong>{messages.agentProposed}</strong>
          <ul>{proposal.summary.map(renderSurfaceEditSummary)}</ul>
          <p>
            {messages.preview(
              proposal.preview.before.lateBatches,
              proposal.preview.before.unfinishedBatches,
              proposal.preview.after.lateBatches,
              proposal.preview.after.unfinishedBatches,
            )}
          </p>
        </div>
        <div className="workflow-surface-edit-actions">
          <Button
            variant="link"
            onClick={this.props.actions.surfaceEdit.discard}
          >
            {messages.discard}
          </Button>
          <Button
            variant="primary"
            onClick={this.props.actions.surfaceEdit.apply}
          >
            {messages.applyToDraft}
          </Button>
        </div>
      </section>
    );
  }
}

function renderSurfaceEditSummary(summary: string): React.ReactNode {
  return <li key={summary}>{summary}</li>;
}

function focusPhysicsTrigger(): void {
  document.getElementById("workflow-more")?.focus();
}
