import type { BakeryProductionReview } from "@kiji-kinetics/bakery-model/bakery-surface";
import type {
  CompiledScenario,
  HostView,
  InspectionView,
  ObservationView,
  ProductionReport,
  ReplayReport,
} from "@kiji-kinetics/production-simulation";
import type { ApplianceTaskRisk } from "@kiji-kinetics/production-simulation/recipes/bakery/appliance-execution";
import type { ApplianceScheduleFeedbackResult } from "@kiji-kinetics/production-simulation/recipes/bakery/appliance-schedule-feedback";
import { reportBakeryShift } from "@kiji-kinetics/production-simulation/recipes/bakery/shift-report";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { physicsEvidenceVisible } from "@kiji-kinetics/production-simulation/runs/physics-evidence";
import { assertNever } from "@kiji-kinetics/std";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { History } from "lucide-react";
import React from "react";
import { FactoryComparison, type FactoryResult } from "./factory-comparison";
import { FactoryOverview } from "./factory-overview";
import { FactoryPhysicsView } from "./factory-physics-view";
import { MaterialStorageHistory } from "./material-storage-history";
import type {
  SynchronizedApplianceState,
  SynchronizedCobotTransferState,
} from "./morning-shift-appliances";
import type { FactoryStations } from "./oven-workspace-appliance";
import { OvenLogistics, seconds } from "./oven-logistics";
import { ovenText } from "./oven-messages";
import { OvenPhysicsView } from "./oven-physics-view";
import { OvenResourceHistory } from "./oven-resource-history";
import { OvenSchedulingHistory } from "./oven-scheduling-history";
import { OvenStorageHistory } from "./oven-storage-history";
import { OvenTaskViews } from "./oven-task-views";
import {
  ChatProposalSection,
  OvenInspectionsSection,
} from "./oven-workspace-inspector";
import {
  sourceDescription,
  type LivePhysics,
  type Observation,
  type ObservedCell,
  type Panel,
} from "./oven-workspace-physics";
import type { ControlStart } from "./persistent-production-surface";
import { ProductionControls } from "./production-controls";
import { ProductionOverview } from "./production-overview";
import {
  ProductionRecoveryControls,
  type ReviewedRecovery,
} from "./production-recovery-controls";
import { ProductionResults } from "./production-results";
import {
  ProductionScenarioControls,
  type ReviewedScenarioControl,
} from "./production-scenario-controls";
import type { ApplianceReportState } from "./recipe-appliance-report";
import type { RecipeGraphSource } from "./recipe-graph";
import { RECIPE_MESSAGES } from "./recipe-messages";
import { RunStatus } from "./recipe-run-footer";
import {
  RecipeSplitDivider,
  RunIcon,
  TimelineLabel,
  type RecipeSurface,
} from "./recipe-workflow";
import { RecipeWorkflowGraph } from "./recipe-workflow-graph";
import type { RunSession } from "./run-session";
import { replayText, type ReplayView } from "./saved-run-continuation";
import { renderPortalStation } from "./station-registry";

const NO_STAGES: readonly [] = [];
function ignoreSeek(): void {}

function LiveCellView(
  props: Readonly<{
    cell: ObservedCell;
    observationKind: Observation["kind"];
    onSelectTask(task: string): void;
  }>,
): React.ReactNode {
  const { cell, observationKind, onSelectTask } = props;
  return (
    <div data-live-cell={cell.scene.cell.cellId}>
      {cell.frame === null ? (
        <p>{ovenText().waitingForSample(cell.scene.cell.cellId)}</p>
      ) : (
        <OvenPhysicsView
          kind={observationKind === "ready" ? "observation" : "live"}
          playback={cell.frame}
          select={onSelectTask}
        />
      )}
    </div>
  );
}

export function OvenFactoryCanvas(
  props: Readonly<{
    surface: RecipeSurface;
    sessionKind: RunSession["kind"];
    hasPhysics: boolean;
    stations: FactoryStations | null;
    display: HostView | ObservationView | undefined;
    physics: LivePhysics;
    observationKind: Observation["kind"];
    appliances: readonly SynchronizedApplianceState[] | null;
    cobotTransfers: readonly SynchronizedCobotTransferState[] | null;
    selectedTask: string | null;
    selectedCell: string | null;
    onSelectFactoryCell(cell: string, task: string | null): void;
    onSelectTask(task: string): void;
  }>,
): React.ReactNode {
  const {
    surface,
    sessionKind,
    hasPhysics,
    stations,
    display,
    physics,
    observationKind,
    appliances,
    cobotTransfers,
    selectedTask,
    selectedCell,
  } = props;
  const text = ovenText();
  return (
    <div className="factory-main-canvas" hidden={surface === "workflow"}>
      {stations !== null && display !== undefined ? (
        <FactoryPhysicsView
          cells={physics.kind === "observing" ? physics.cells : []}
          stations={stations}
          appliances={appliances}
          cobotTransfers={cobotTransfers}
          logistics={display.logistics}
          time={display.time}
          selected={selectedTask}
          selectedCell={selectedCell}
          select={props.onSelectFactoryCell}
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
            selected={selectedTask}
            selectedCell={selectedCell}
            select={props.onSelectFactoryCell}
          />
        ) : (
          <div className="production-cell-scenes">
            {physics.cells.map((cell) => (
              <LiveCellView
                key={cell.scene.cell.cellId}
                cell={cell}
                observationKind={observationKind}
                onSelectTask={props.onSelectTask}
              />
            ))}
          </div>
        )
      ) : (
        <div className="factory-empty-scene">
          <h3>
            {sessionKind === "review"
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
  );
}

export function OvenScenarioPanel(
  props: Readonly<{
    panel: Panel | null;
    source: OvenRunSource;
    scenario: CompiledScenario;
    notice: string;
    live: boolean;
    session: RunSession;
    view: HostView | undefined;
    review: BakeryProductionReview | null;
    onConfirmAgent(): void;
    onDiscardAgent(): void;
    onCloseArrivals(source: string): ControlStart;
    onApplyScenarioControl(
      command: ReviewedScenarioControl | ReviewedRecovery,
    ): ControlStart;
  }>,
): React.ReactNode {
  const { panel, source, scenario, notice, live, session, view, review } =
    props;
  return (
    <div hidden={panel !== "scenario"}>
      <p>{sourceDescription(source)}</p>
      <p role="status">{notice}</p>
      {panel !== "inspector" && review !== null && (
        <ChatProposalSection
          review={review}
          onConfirm={props.onConfirmAgent}
          onDiscard={props.onDiscardAgent}
        />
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
              closeArrivals={props.onCloseArrivals}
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
              apply={props.onApplyScenarioControl}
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
              apply={props.onApplyScenarioControl}
            />
          )}
        </>
      )}
    </div>
  );
}

export function OvenResultsPanel(
  props: Readonly<{
    panel: Panel | null;
    scenario: CompiledScenario;
    comparisons: readonly FactoryResult[];
    result: FactoryResult | null;
    view: HostView | undefined;
    display: HostView | ObservationView | undefined;
    observation: Observation;
    live: boolean;
    report: ProductionReport | null;
    applianceReport: ApplianceReportState;
    selectedTask: string | null;
    onCaptureComparison(result: FactoryResult): void;
    onClearComparisons(): void;
    onSelectTask(task: string): void;
    onRerunApplianceReport(): void;
    applianceFeedback?: ApplianceScheduleFeedbackResult | null;
    onApplyApplianceFeedback?: () => void;
  }>,
): React.ReactNode {
  const {
    panel,
    scenario,
    comparisons,
    result,
    view,
    display,
    observation,
    live,
    report,
    applianceReport,
    selectedTask,
  } = props;
  return (
    <div hidden={panel !== "results"}>
      {scenario.id === "plan-70-recurring-cold-cell" && (
        <FactoryComparison
          results={comparisons}
          current={result}
          capture={props.onCaptureComparison}
          clear={props.onClearComparisons}
        />
      )}
      {view !== undefined && display !== undefined && (
        <ProductionResults
          time={display.time}
          shift={reportBakeryShift(
            scenario,
            display.logistics,
            display.resourceHistory,
            report,
            display.time,
            live && view.status.kind === "completed" ? "complete" : "partial",
          )}
          results={
            observation.kind === "ready"
              ? observation.view.results
              : view.production.kind === "available"
                ? view.production
                : null
          }
          applianceReport={applianceReport}
          selectedTask={selectedTask}
          selectTask={props.onSelectTask}
          rerunApplianceReport={props.onRerunApplianceReport}
          applianceFeedback={props.applianceFeedback}
          applyApplianceFeedback={props.onApplyApplianceFeedback}
        />
      )}
    </div>
  );
}

export function OvenLogisticsPanel(
  props: Readonly<{
    panel: Panel | null;
    scenario: CompiledScenario;
    source: OvenRunSource;
    session: RunSession;
    view: HostView | undefined;
    display: HostView | ObservationView;
    live: boolean;
    selectedTask: string | null;
    activeAtRisk: ReadonlyMap<string, ApplianceTaskRisk> | undefined;
    inspectionNote: string;
    onSelectTask(task: string): void;
    onReviewRecovery(): void;
    onChangeInspectionNote(event: React.ChangeEvent<HTMLTextAreaElement>): void;
    onRecordInspection(
      item: InspectionView,
      outcome: "accept" | "reject",
    ): void;
  }>,
): React.ReactNode {
  const {
    panel,
    scenario,
    source,
    session,
    view,
    display,
    live,
    selectedTask,
    activeAtRisk,
    inspectionNote,
  } = props;
  return (
    <div hidden={panel !== "logistics"}>
      <FactoryOverview
        scenario={scenario}
        view={display}
        selected={selectedTask}
        select={props.onSelectTask}
      />
      {live && view !== undefined && (
        <ProductionOverview
          view={view}
          select={props.onSelectTask}
          reviewRecovery={props.onReviewRecovery}
          {...(activeAtRisk !== undefined ? { atRisk: activeAtRisk } : {})}
        />
      )}
      {live && view !== undefined && panel === "logistics" && (
        <OvenInspectionsSection
          view={view}
          session={session}
          source={source}
          inspectionNote={inspectionNote}
          onChangeNote={props.onChangeInspectionNote}
          onRecord={props.onRecordInspection}
        />
      )}
      <OvenLogistics
        view={display.logistics}
        selected={selectedTask}
        select={props.onSelectTask}
        {...(activeAtRisk !== undefined ? { atRisk: activeAtRisk } : {})}
      />
    </div>
  );
}

export function OvenHistoryPanel(
  props: Readonly<{
    panel: Panel | null;
    live: boolean;
    session: RunSession;
    view: HostView;
    display: HostView | ObservationView;
    observation: Observation;
    observationSeconds: string;
    selectedTask: string | null;
    onSetObservationSeconds(event: React.ChangeEvent<HTMLInputElement>): void;
    onObserveHistory(): void;
    onReturnToLive(): void;
    onPlayHistory(rate: number): void;
    onPauseHistory(): void;
    onSelectTask(task: string): void;
  }>,
): React.ReactNode {
  const {
    panel,
    live,
    session,
    view,
    display,
    observation,
    observationSeconds,
    selectedTask,
  } = props;
  const text = ovenText();
  return (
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
            value={observationSeconds}
            onChange={props.onSetObservationSeconds}
          />
        </label>
        <button
          disabled={
            session.kind !== "settled" || observation.kind === "loading"
          }
          onClick={props.onObserveHistory}
        >
          {text.inspectFactoryHistory}
        </button>
        <button disabled={live} onClick={props.onReturnToLive}>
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
            <button onClick={() => props.onPlayHistory(1)}>
              {text.playHistory(1)}
            </button>
            <button onClick={() => props.onPlayHistory(10)}>
              {text.playHistory(10)}
            </button>
            <button onClick={() => props.onPlayHistory(60)}>
              {text.playHistory(60)}
            </button>
            <button
              disabled={observation.playback.kind === "paused"}
              onClick={props.onPauseHistory}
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
            selected={selectedTask}
            select={props.onSelectTask}
          />
          <OvenSchedulingHistory
            view={display.schedulingHistory}
            selected={selectedTask}
            select={props.onSelectTask}
          />
          <OvenStorageHistory
            view={display.storageHistory}
            selected={selectedTask}
            select={props.onSelectTask}
          />
          <MaterialStorageHistory
            view={display.materialStorageHistory}
            selected={selectedTask}
            select={props.onSelectTask}
          />
        </>
      )}
    </div>
  );
}

export function OvenWorkflowCanvas(
  props: Readonly<{
    surface: RecipeSurface;
    graphSource: RecipeGraphSource | null;
    display: HostView | ObservationView | undefined;
    selectedTask: string | null;
    activeAtRisk: ReadonlyMap<string, ApplianceTaskRisk> | undefined;
    onSelectTask(task: string): void;
  }>,
): React.ReactNode {
  const { surface, graphSource, display, selectedTask, activeAtRisk } = props;
  const text = ovenText();
  return (
    <>
      <div className="factory-workflow-canvas" hidden={surface === "factory"}>
        {graphSource !== null && (
          <RecipeWorkflowGraph
            source={graphSource}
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
            selected={selectedTask}
            select={props.onSelectTask}
            {...(activeAtRisk !== undefined ? { atRisk: activeAtRisk } : {})}
          />
        ) : (
          <p>{text.startForWorkflow}</p>
        )}
      </div>
      <RecipeSplitDivider surface={surface} />
    </>
  );
}

function PrimaryRunControl(
  props: Readonly<{
    session: RunSession;
    source: OvenRunSource;
    live: boolean;
    replaying: boolean;
    onStart(): void;
    onPause(): void;
    onResume(): void;
    onRestart(): void;
  }>,
): React.ReactNode {
  const { session, source, live, replaying } = props;
  const text = ovenText();
  const control = RECIPE_MESSAGES[portalLanguage()].control;
  switch (session.kind) {
    case "review":
      return (
        <button className="production-primary" onClick={props.onStart}>
          <RunIcon action="start" />
          {source.kind === "snapshot" ? text.continueSaved : control.start}
        </button>
      );
    case "running":
      if (replaying) return <button disabled>{text.replaying}</button>;
      return (
        <button className="production-primary" onClick={props.onPause}>
          <RunIcon action="pause" />
          {control.pause}
        </button>
      );
    case "settled":
      if (session.view.status.kind === "completed") {
        return (
          <button
            className="production-primary"
            disabled={!live}
            onClick={props.onRestart}
          >
            <RunIcon action="again" />
            {control.again}
          </button>
        );
      }
      return (
        <button
          className="production-primary"
          disabled={!live || session.view.status.kind !== "paused"}
          onClick={props.onResume}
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
          onClick={props.onRestart}
        >
          <RunIcon action="again" />
          {control.again}
        </button>
      );
    default:
      return assertNever(session);
  }
}

export function OvenWorkspaceFooter(
  props: Readonly<{
    source: OvenRunSource;
    session: RunSession;
    view: HostView | undefined;
    display: HostView | ObservationView | undefined;
    live: boolean;
    panel: Panel | null;
    timeline: boolean;
    notice: string;
    replay: ReplayView;
    replayReport: ReplayReport | null;
    hasReview: boolean;
    report: ProductionReport | null;
    selectedTask: string | null;
    activeAtRisk: ReadonlyMap<string, ApplianceTaskRisk> | undefined;
    onStart(): void;
    onPause(): void;
    onResume(): void;
    onRestart(): void;
    onReviewAttention(panel: Panel): void;
    onSelectTask(task: string): void;
    onTogglePanel(panel: Panel): void;
    onReturnToLive(): void;
    onToggleTimeline(): void;
  }>,
): React.ReactNode {
  const {
    source,
    session,
    view,
    display,
    live,
    panel,
    timeline,
    notice,
    replay,
    replayReport,
    hasReview,
    report,
    selectedTask,
    activeAtRisk,
  } = props;
  const text = ovenText();
  const recipe = RECIPE_MESSAGES[portalLanguage()];
  return (
    <footer
      className="factory-bottom"
      data-timeline-open={timeline && display !== undefined}
    >
      {(session.kind === "failed" ||
        view?.status.kind === "blocked" ||
        view?.status.kind === "awaiting-inspection" ||
        hasReview ||
        replay !== "none") && (
        <button
          className="factory-attention"
          data-replay={replay}
          onClick={() =>
            props.onReviewAttention(
              view?.status.kind === "awaiting-inspection"
                ? "inspector"
                : "scenario",
            )
          }
        >
          {text.review(
            // A fault of the run comes first, then the replay.
            replay !== "none" && session.kind !== "failed"
              ? replayText(source, replayReport)
              : notice,
          )}
        </button>
      )}
      <div
        className="factory-timeline-shell"
        data-open={timeline && display !== undefined}
      >
        <div className="factory-timeline-inner">
          {timeline && display !== undefined && (
            <section
              className="factory-timeline-panel"
              aria-label={text.timeline}
            >
              <OvenTaskViews
                mode="timeline"
                view={display.logistics}
                time={display.time}
                horizon={display.horizon}
                selected={selectedTask}
                select={props.onSelectTask}
                {...(activeAtRisk !== undefined
                  ? { atRisk: activeAtRisk }
                  : {})}
              />
            </section>
          )}
        </div>
      </div>
      <div className="factory-playback">
        <PrimaryRunControl
          session={session}
          source={source}
          live={live}
          replaying={replayReport?.state === "replaying"}
          onStart={props.onStart}
          onPause={props.onPause}
          onResume={props.onResume}
          onRestart={props.onRestart}
        />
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
                onClick={() => props.onTogglePanel("results")}
              >
                <strong>{report.ordersCompleted}</strong>
                {text.ordersCompleted(report.orders.length)}
                {activeAtRisk !== undefined && activeAtRisk.size > 0 && (
                  <>
                    {" "}
                    ·{" "}
                    <span className="appliance-risk-badge" data-risk="at-risk">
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
            onClick={props.onReturnToLive}
          >
            {text.viewingHistory}
          </button>
        )}
        <div className="factory-playback-actions">
          <button
            className="production-timeline-toggle"
            aria-expanded={timeline}
            onClick={props.onToggleTimeline}
            disabled={display === undefined}
          >
            <TimelineLabel open={timeline} />
          </button>
          <button
            aria-expanded={panel === "history"}
            onClick={() => props.onTogglePanel("history")}
            disabled={view === undefined}
          >
            <History size={14} aria-hidden="true" />
            {text.panel.history}
          </button>
        </div>
      </div>
    </footer>
  );
}
