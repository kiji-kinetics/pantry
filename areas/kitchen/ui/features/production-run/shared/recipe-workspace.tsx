import React from "react";
import { PanelRight, X } from "lucide-react";
import { SegmentedControl } from "../../workflow-simulator/docks/shared";
import {
  RecipeAnimationNotice,
  RecipeBackButton,
  RecipeSplitDivider,
  RecipeStageNow,
  RecipeSurfaceSwitch,
  RecipeWorkflow,
  RunIcon,
  type RecipeClock,
  type RecipeSurface,
} from "../recipe-workflow";
import {
  runEnd,
  warpedStages,
  type AnimationPlan,
  type AnimationPlanBuilder,
  type RecipeEngine,
} from "../recipe-clock";
import type { RecipeGraphSource } from "../recipe-graph";
import { RecipeRunFooter } from "../recipe-run-footer";
import {
  RecipePlayback,
  type RecipeFrames,
  type RecipeRunSample,
  type RecipeRunState,
} from "./playback-controller";
import { stepRecipeRun, type RecipeRunStatus } from "./recipe-run";
import type { LiveSource } from "./live-value";
import { RecipeLiveSlot } from "./recipe-station";
import { useMessages } from "@kiji-kinetics/ui/language";
import { SIMULATOR_WORDS } from "../../shared/simulator-words";
import { RECIPE_MESSAGES } from "../recipe-messages";
import "./recipe-workspace.css";

/** The tabs of the Details panel: the live readings, the scenario, the results. */
type RecipePanel = "live" | "scenario" | "results";

const RECIPE_PANELS: readonly RecipePanel[] = ["live", "scenario", "results"];

/** A workspace this wide gives the Details panel a column beside the scene. */
const DOCK_MIN_WIDTH = 1000;

/** What a person changes in a workspace: the surface and the Details tab. */
export type RecipeWorkspaceView = Readonly<{
  surface: RecipeSurface;
  /** The open tab of the Details panel; null when the panel is closed. */
  panel: RecipePanel | null;
}>;

/**
 * The view of a new workspace. The Details panel starts open on the live
 * readings where the window has room for its column, and closed on a phone.
 */
export function recipeWorkspaceView(): RecipeWorkspaceView {
  const roomy =
    typeof window === "undefined" || window.innerWidth >= DOCK_MIN_WIDTH;
  return { surface: "factory", panel: roomy ? "live" : null };
}

type FooterProps = React.ComponentProps<typeof RecipeRunFooter>;

type LayoutProps = Readonly<{
  view: RecipeWorkspaceView;
  change(view: RecipeWorkspaceView): void;
  close(): void;
  status: RecipeRunStatus;
  clock: LiveSource<RecipeClock>;
  stages: FooterProps["stages"];
  seek(timeS: number): void;
  /** The animation of a draft, for the scene notice. A replay has none. */
  animation?: AnimationPlan;
  scene: React.ReactNode;
  title: React.ReactNode;
  /** Distinguishes real MuJoCo physics from scripted 3D kinematic previews. */
  simulationMode?: "mujoco" | "kinematic-preview";
  /** More buttons after the Details button. */
  pills?: React.ReactNode;
  /** The agent's name for the Scenario tab (`data-surface-target`). */
  scenarioTarget?: string;
  /** The result of the run; it opens the results. Null before a result. */
  summary: React.ReactNode | null;
  summaryType?: "button";
  /** An error of the run, under the summary. */
  alert?: React.ReactNode;
  scenario: React.ReactNode;
  results: React.ReactNode;
  graph: RecipeGraphSource;
  planned?: (build: AnimationPlanBuilder) => void;
  /** The run has not started, or a seek returned it to its prepared state. */
  prepared: boolean;
  outcome: "completed" | "failed" | null;
  footer: Pick<
    FooterProps,
    "horizonS" | "control" | "actions" | "after" | "clockNote"
  >;
}>;

/**
 * The shell of a recipe workspace: the header, the scene and the workflow
 * surfaces, the Details panel and the run bar. The Details panel holds what
 * a person reads beside the scene: the live readings of the station, the
 * scenario and the results. Nothing but the camera control and one line on
 * the current stage stands over the scene.
 */
export function RecipeWorkspaceLayout(props: LayoutProps): React.ReactNode {
  const { view, change, status } = props;
  const { surface, panel } = view;
  const words = useMessages(SIMULATOR_WORDS);
  const messages = useMessages(RECIPE_MESSAGES).workspace;
  const workspace = React.useRef<HTMLElement>(null);
  const docked = useDockedDetails(workspace);
  const details = React.useRef<HTMLElement>(null);
  useDrawerCover(workspace, details, panel !== null && !docked);
  // The station of the scene shows its readings in the Live tab.
  const [live, setLive] = React.useState<HTMLElement | null>(null);
  const slot = React.useMemo(() => ({ element: live }), [live]);
  const stage = {
    stages: props.stages,
    clock: props.clock,
    prepared: props.prepared,
    outcome: props.outcome,
  };

  function show(next: RecipePanel | null): void {
    change({ ...view, panel: next });
  }

  // A run that starts from the Scenario tab shows its readings and its faults.
  const busy = status === "running" || status === "loading";
  const showLive = React.useRef(() => {});
  showLive.current = () => {
    if (panel === "scenario") show("live");
  };
  React.useEffect(() => {
    if (busy) showLive.current();
  }, [busy]);

  return (
    <section
      ref={workspace}
      className="production-workspace persistent-production"
      data-surface={surface}
      data-details={panel === null ? "closed" : docked ? "docked" : "drawer"}
      aria-label={messages.label}
      data-lifecycle={
        status === "running" || status === "loading" ? "running" : "settled"
      }
    >
      <div className="factory-main-canvas" hidden={surface === "workflow"}>
        {props.animation !== undefined && (
          <RecipeAnimationNotice plan={props.animation} clock={props.clock} />
        )}
        <RecipeLiveSlot.Provider value={slot}>
          {props.scene}
        </RecipeLiveSlot.Provider>
        {panel === null && (
          <button
            type="button"
            className="factory-stage-caption"
            title={messages.openDetails}
            onClick={() => show("live")}
          >
            <RecipeStageNow {...stage} line />
          </button>
        )}
      </div>
      <FactoryToolbar
        close={props.close}
        title={props.title}
        simulationMode={props.simulationMode}
        surface={surface}
        select={(next) => change({ ...view, surface: next })}
        panels={[
          {
            id: "details",
            label: words.details,
            icon: <PanelRight size={16} aria-hidden="true" />,
            // The agent's label stands on the button while the tab is closed.
            target: panel === null ? props.scenarioTarget : undefined,
          },
        ]}
        open={panel === null ? null : "details"}
        toggle={() => show(panel === null ? "live" : null)}
        pills={props.pills}
      />
      {props.alert}
      <aside
        ref={details}
        className="production-panel factory-drawer factory-details"
        aria-label={messages.detailsLabel}
        hidden={panel === null}
      >
        <div className="factory-details-heading">
          <SegmentedControl
            ariaLabel={words.details}
            role="group"
            value={panel ?? "live"}
            options={RECIPE_PANELS.map((id) => ({
              value: id,
              label: words[id],
              onSelect: () => show(id),
            }))}
          />
          <button
            type="button"
            className="factory-drawer-close"
            aria-label={words.closeDetails}
            onClick={() => show(null)}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div
          className="factory-details-body"
          data-surface-target={props.scenarioTarget}
        >
          <div className="factory-details-live" hidden={panel !== "live"}>
            <RecipeStageNow {...stage} />
            <div ref={setLive} className="factory-details-readings" />
          </div>
          <div hidden={panel !== "scenario"}>{props.scenario}</div>
          <div hidden={panel !== "results"}>{props.results}</div>
        </div>
      </aside>
      <div className="factory-workflow-canvas" hidden={surface === "factory"}>
        <RecipeWorkflow
          planned={props.planned}
          graph={props.graph}
          stages={props.stages}
          clock={props.clock}
          running={status === "running"}
          prepared={props.prepared}
          outcome={props.outcome}
          seek={props.seek}
        />
      </div>
      <RecipeSplitDivider surface={surface} />
      <RecipeRunFooter
        clock={props.clock}
        stages={props.stages}
        horizonS={props.footer.horizonS}
        completed={props.outcome === "completed"}
        status={status}
        control={props.footer.control}
        actions={props.footer.actions}
        after={props.footer.after}
        clockNote={props.footer.clockNote}
        summary={
          props.summary === null ? null : (
            <button
              type={props.summaryType}
              className="factory-summary"
              onClick={() => show(panel === "results" ? null : "results")}
            >
              {props.summary}
            </button>
          )
        }
        seek={props.seek}
      />
    </section>
  );
}

/**
 * True when the workspace is wide enough for a Details column. A narrower
 * workspace shows the panel as a drawer over the scene.
 */
function useDockedDetails(
  workspace: React.RefObject<HTMLElement | null>,
): boolean {
  const [docked, setDocked] = React.useState(true);
  React.useLayoutEffect(() => {
    const element = workspace.current;
    if (element === null) return;
    const update = (): void => {
      // A hidden workspace has no width: it keeps its last layout.
      if (element.offsetWidth > 0)
        setDocked(element.offsetWidth >= DOCK_MIN_WIDTH);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [workspace]);
  return docked;
}

/**
 * A drawer stands over the end of the scene. The workspace gets the width
 * that it covers as `--details-cover`, so the camera control keeps to the
 * free part of the scene.
 */
function useDrawerCover(
  workspace: React.RefObject<HTMLElement | null>,
  drawer: React.RefObject<HTMLElement | null>,
  open: boolean,
): void {
  React.useLayoutEffect(() => {
    const element = workspace.current;
    const panel = drawer.current;
    if (element === null || panel === null || !open) return;
    const update = (): void => {
      const cover =
        element.getBoundingClientRect().right -
        panel.getBoundingClientRect().left;
      element.style.setProperty("--details-cover", `${Math.max(0, cover)}px`);
    };
    update();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      element.style.removeProperty("--details-cover");
    };
  }, [workspace, drawer, open]);
}

type ToolbarPanel<Panel extends string> = Readonly<{
  id: Panel;
  label: string;
  /** An icon before the label. */
  icon?: React.ReactNode;
  /** The agent's name for the button (`data-surface-target`). */
  target?: string;
}>;

/**
 * The header of a factory workspace: the way back and the name at the start,
 * the surface switch in the middle, and the detail buttons at the end. Save
 * stands apart from the other detail buttons and shows whether the run has a
 * verified save.
 */
export function FactoryToolbar<Panel extends string>(
  props: Readonly<{
    close(): void;
    title: React.ReactNode;
    simulationMode?: "mujoco" | "kinematic-preview";
    surface: RecipeSurface;
    allowSplit?: boolean;
    select(surface: RecipeSurface): void;
    panels: readonly ToolbarPanel<Panel>[];
    open: string | null;
    toggle(panel: Panel): void;
    /** More buttons after the detail buttons. */
    pills?: React.ReactNode;
    /** The Save button of a workspace that saves its run. */
    save?: Readonly<{ id: Panel; verified: boolean }>;
  }>,
): React.ReactNode {
  const { save } = props;
  const messages = useMessages(RECIPE_MESSAGES).workspace;
  return (
    <header className="factory-toolbar">
      <div className="factory-toolbar-start">
        <RecipeBackButton close={props.close} />
        <div className="factory-title">
          <h2>{props.title}</h2>
          {props.simulationMode === "kinematic-preview" && (
            <span
              className="factory-mode-badge"
              data-simulation-mode="kinematic-preview"
              title={messages.kinematicPreviewTitle}
            >
              {messages.kinematicPreview}
            </span>
          )}
        </div>
      </div>
      <nav aria-label={messages.toolbar}>
        <RecipeSurfaceSwitch
          value={props.surface}
          allowSplit={props.allowSplit}
          select={props.select}
        />
      </nav>
      <div
        className="factory-panel-pills"
        role="group"
        aria-label={messages.panels}
      >
        {props.panels.map((panel) => (
          <button
            key={panel.id}
            type="button"
            data-surface-target={panel.target}
            aria-expanded={props.open === panel.id}
            onClick={() => props.toggle(panel.id)}
          >
            {panel.icon}
            {panel.label}
          </button>
        ))}
        {props.pills}
        {save !== undefined && (
          <button
            type="button"
            className="factory-save"
            data-saved={save.verified}
            title={save.verified ? messages.saveVerified : messages.saveBefore}
            aria-expanded={props.open === save.id}
            onClick={() => props.toggle(save.id)}
          >
            {messages.save}
          </button>
        )}
      </div>
    </header>
  );
}

/** The heading of a factory drawer: the name of its button and a close icon. */
export function FactoryDrawerHeading(
  props: Readonly<{ title: string; close(): void }>,
): React.ReactNode {
  const words = useMessages(SIMULATOR_WORDS);
  return (
    <div className="factory-drawer-heading">
      <h3>{props.title}</h3>
      <button
        type="button"
        className="factory-drawer-close"
        aria-label={words.closeDetails}
        onClick={props.close}
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  );
}

/** The run control: start, pause, resume or run again. */
export function RecipeRunControl(
  props: Readonly<{
    status: RecipeRunStatus;
    start(): void;
    pause(): void;
    restart(): void;
    pauseLabel?: string;
  }>,
): React.ReactNode {
  const messages = useMessages(RECIPE_MESSAGES).control;
  switch (props.status) {
    case "running":
      return (
        <button className="factory-primary" onClick={props.pause}>
          <RunIcon action="pause" />
          {props.pauseLabel ?? messages.pause}
        </button>
      );
    case "paused":
      return (
        <button className="factory-primary" onClick={props.start}>
          <RunIcon action="start" />
          {messages.resume}
        </button>
      );
    case "completed":
    case "blocked":
      return (
        <button className="factory-primary" onClick={props.restart}>
          <RunIcon action="again" />
          {messages.again}
        </button>
      );
    default:
      return (
        <button className="factory-primary" onClick={props.start}>
          <RunIcon action="start" />
          {messages.start}
        </button>
      );
  }
}

/** A recipe whose model the shared playback steps. */
export type RecipeRun<Sample extends RecipeRunSample, Recipe> = Readonly<{
  model(recipe: Recipe): RecipeEngine<Sample>;
  /** The timeline stages, which an animation plan maps a draft onto. */
  stages(recipe: Recipe): FooterProps["stages"];
  /** The notice when the run ends. */
  outcomeNotice(outcome: NonNullable<Sample["outcome"]>): string;
  /** The notice after Run again. */
  resetNotice: string;
  /** The notice before the first start. */
  notice: string;
  /** The model's end of the original run of a recipe, in seconds. */
  endS(recipe: Recipe): number;
}>;

/** What a recipe's content reads of its run. */
export type RecipeRunView<Sample extends RecipeRunSample, Recipe> = Readonly<{
  recipe: Recipe;
  notice: string;
  frames: LiveSource<RecipeFrames<Sample>>;
  status: RecipeRunStatus;
  outcome: Sample["outcome"];
  /** Applies a scenario with its notice; `start` runs it at once. */
  apply(next: Recipe, notice: string, start?: boolean): void;
}>;

/** The parts of the workspace that each recipe fills. */
export type RecipeContent = Readonly<{
  title: React.ReactNode;
  scene: React.ReactNode;
  summary: React.ReactNode | null;
  scenario: React.ReactNode;
  results: React.ReactNode;
  graph: RecipeGraphSource;
  actions?: React.ReactNode;
}>;

type PlaybackProps<Sample extends RecipeRunSample, Recipe> = Readonly<{
  recipe: Recipe;
  close(): void;
  run: RecipeRun<Sample, Recipe>;
  simulationMode?: "mujoco" | "kinematic-preview";
  content(run: RecipeRunView<Sample, Recipe>): RecipeContent;
}>;

type PlaybackState<Recipe> = RecipeWorkspaceView &
  RecipeRunState &
  Readonly<{ recipe: Recipe }>;

/** The workspace of a recipe that the shared playback runs, and its scenario. */
export class RecipePlaybackWorkspace<
  Sample extends RecipeRunSample,
  Recipe,
> extends React.Component<
  PlaybackProps<Sample, Recipe>,
  PlaybackState<Recipe>
> {
  private readonly playback: RecipePlayback<Sample, Recipe>;

  constructor(props: PlaybackProps<Sample, Recipe>) {
    super(props);
    const { run } = props;
    this.playback = new RecipePlayback(
      this,
      {
        recipe: () => this.state.recipe,
        model: run.model,
        stages: run.stages,
        outcomeNotice: run.outcomeNotice,
        resetNotice: run.resetNotice,
      },
      props.recipe,
    );
    this.state = {
      ...recipeWorkspaceView(),
      recipe: props.recipe,
      status: "review",
      notice: run.notice,
    };
  }

  componentWillUnmount(): void {
    this.playback.stop();
  }

  private apply(next: Recipe, notice: string, start = false): void {
    this.playback.applyScenario(next);
    // The scenario is set: the panel returns to the readings of its run.
    // A new recipe always starts a new run.
    this.setState(
      (state) => ({
        recipe: next,
        status: stepRecipeRun(state.status, { kind: "reset" }),
        panel: state.panel === null ? null : "live",
        notice,
      }),
      start ? () => this.playback.start() : undefined,
    );
  }

  render(): React.ReactNode {
    const { recipe, status, notice } = this.state;
    const { run } = this.props;
    const { playback } = this;
    const { frames, clock, animation } = playback;
    // The outcome arrives with a status change, so this render reads it.
    const outcome = frames.get().sample.outcome;
    const content = this.props.content({
      recipe,
      notice,
      frames,
      status,
      outcome,
      apply: this.apply.bind(this),
    });
    return (
      <RecipeWorkspaceLayout
        view={this.state}
        change={(view) => this.setState(view)}
        close={this.props.close}
        status={status}
        clock={clock}
        stages={warpedStages(run.stages(recipe), animation)}
        seek={playback.scrubToTime.bind(playback)}
        animation={animation}
        scene={content.scene}
        title={content.title}
        simulationMode={this.props.simulationMode ?? "kinematic-preview"}
        summary={content.summary}
        scenario={content.scenario}
        results={content.results}
        graph={content.graph}
        planned={playback.planned.bind(playback)}
        prepared={status === "review"}
        outcome={outcome?.kind ?? null}
        footer={{
          horizonS: runEnd(animation, run.endS(recipe)),
          control: (
            <RecipeRunControl
              status={status}
              start={playback.start.bind(playback)}
              pause={playback.pause.bind(playback)}
              restart={playback.restart.bind(playback)}
            />
          ),
          actions: content.actions,
        }}
      />
    );
  }
}
