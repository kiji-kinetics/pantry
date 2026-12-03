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
import { catalogName, type CatalogSection } from "./workflow-catalog";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { SIMULATOR_WORDS } from "./simulator-words";

import { ComparisonDock } from "./docks/comparison";
import { InspectorDock } from "./docks/inspector";
import { SimulatorHistoryControls } from "./docks/history-controls";
import { PlaybackDock } from "./docks/playback";
import { SceneViewControls } from "./docks/scene-view";
import { ScenariosDock } from "./docks/scenarios";
import { InputsDock } from "./docks/workflow-inputs";
import { WorkflowDock } from "./docks/workflow-dock";
import {
  clock,
  metrics,
  type Run,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule";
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

type ShellState = Readonly<{
  workflowDockSubview: "catalog" | "steps";
  initialCatalogSection: CatalogSection | null;
}>;

export class WorkflowSimulatorShell extends React.Component<Props, ShellState> {
  state: ShellState = {
    workflowDockSubview: "catalog",
    initialCatalogSection: null,
  };
  private readonly recording = React.createRef<PhysicsReplay>();
  cameraAvailable(camera: BakeryRecordingCameraView["camera"]): boolean {
    return this.recording.current?.cameraAvailable(camera) === true;
  }
  get doorInspectionAvailable(): boolean {
    return this.recording.current?.doorInspectionAvailable === true;
  }
  componentDidUpdate(previous: Props): void {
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
      this.setState({ workflowDockSubview: "steps" });
  }
  private toggleWorkflowDock(): void {
    if (
      this.props.view.dock === "workflow" &&
      this.state.workflowDockSubview === "steps"
    ) {
      this.setState({ workflowDockSubview: "catalog" });
      return;
    }
    this.setState({ workflowDockSubview: "catalog" });
    this.props.actions.shell.toggleDock("workflow");
  }
  private setWorkflowDockSubview(
    workflowDockSubview: "catalog" | "steps",
  ): void {
    this.setState({ workflowDockSubview });
  }
  private openCatalogSection(section: CatalogSection): void {
    const procedure =
      section === "rehearsal-production" ? "rehearsal" : "financier";
    const targetSection =
      section === "rehearsal-production" ? "active-production" : section;
    this.setState({ initialCatalogSection: targetSection });
    this.props.actions.shell.openRecording();
    this.props.actions.workspace({
      kind: "openProduction",
      procedure,
    });
  }
  private returnToCatalog(): void {
    this.setState({
      workflowDockSubview: "catalog",
      initialCatalogSection: null,
    });
    this.props.actions.workspace({ kind: "closeProduction" });
    this.props.actions.recording.close();
    this.props.actions.shell.openDock("workflow");
  }
  private openFinancierMorning(): void {
    this.setState({
      workflowDockSubview: "steps",
      initialCatalogSection: null,
    });
    this.props.actions.workspace({ kind: "closeProduction" });
    this.props.actions.recording.close();
    this.props.actions.shell.openDock("workflow");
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

    return (
      <div
        className="workflow-simulator"
        data-chrome={this.props.view.sceneView.chrome}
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
              subview={this.state.workflowDockSubview}
              onSubviewChange={this.setWorkflowDockSubview.bind(this)}
              openCatalogSection={this.openCatalogSection.bind(this)}
              selectBatch={this.props.actions.inspector.select}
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
          initialCatalogSection={this.state.initialCatalogSection}
          openFinancierMorning={this.openFinancierMorning.bind(this)}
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
                      onSelect: this.props.actions.shell.openRecording,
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
