import {
  ArrowLeft,
  ChartGantt,
  Check,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import React from "react";
import { SegmentedControl } from "../workflow-simulator/docks/shared";
import {
  holdAt,
  type AnimationPlan,
  type AnimationPlanBuilder,
} from "./recipe-clock";
import type { RecipeGraphSource } from "./recipe-graph";
import {
  RecipeWorkflowGraph,
  type RecipeGraphStage,
} from "./recipe-workflow-graph";
import { useLive, useLiveEffect } from "./shared/live";
import { sameItems, type LiveSource } from "./shared/live-value";
import { useMessages } from "@kiji-kinetics/ui/language";
import { RECIPE_MESSAGES } from "./recipe-messages";

type StageWords = (typeof RECIPE_MESSAGES)["en"]["stage"];

/** The simulation clock of a recipe run, and the latest time a seek can reach. */
export type RecipeClock = Readonly<{ timeS: number; reachedS: number }>;

export type RecipeSurface = "factory" | "workflow" | "split";

const SPLIT_STORAGE_KEY = "pantry-recipe-split-percent";
const DEFAULT_SPLIT_PERCENT = 48;
const MIN_SPLIT_PERCENT = 30;
const MAX_SPLIT_PERCENT = 68;
const COMPACT_MEDIA_QUERY = "(max-width: 840px)";
const MIN_SPLIT_WORKSPACE_WIDTH = 840;

type Stage = Readonly<{
  id: string;
  label: string;
  startS: number;
  endS: number;
}>;

type StageState = "not-started" | "current" | "done" | "failed" | "not-reached";

type WorkflowProps = Readonly<{
  graph: RecipeGraphSource;
  /** Receives the plan of a draft that ran, for the view's own original stages. */
  planned?: (plan: AnimationPlanBuilder) => void;
  stages: readonly Stage[];
  /** The playback clock; the cards read only stage changes from it. */
  clock: LiveSource<RecipeClock>;
  running: boolean;
  /** The run has not started, or a seek returned it to its prepared state. */
  prepared: boolean;
  outcome: "completed" | "failed" | null;
  seek: (timeS: number) => void;
}>;

export function RecipeSurfaceSwitch(
  props: Readonly<{
    value: RecipeSurface;
    select: (surface: RecipeSurface) => void;
    allowSplit?: boolean;
  }>,
): React.ReactNode {
  const anchor = React.useRef<HTMLSpanElement>(null);
  const compact = useCompactRecipeViewport(anchor);
  const messages = useMessages(RECIPE_MESSAGES).surface;
  const canSplit = (props.allowSplit ?? true) && !compact;

  React.useEffect(() => {
    if (!canSplit && props.value === "split") {
      props.select("factory");
    }
  }, [canSplit, props]);

  const options = canSplit
    ? [
        {
          value: "factory" as const,
          label: messages.factory,
          onSelect: props.select.bind(null, "factory"),
        },
        {
          value: "workflow" as const,
          label: messages.workflow,
          onSelect: props.select.bind(null, "workflow"),
        },
        {
          value: "split" as const,
          label: messages.split,
          onSelect: props.select.bind(null, "split"),
        },
      ]
    : [
        {
          value: "factory" as const,
          label: messages.factory,
          onSelect: props.select.bind(null, "factory"),
        },
        {
          value: "workflow" as const,
          label: messages.workflow,
          onSelect: props.select.bind(null, "workflow"),
        },
      ];

  return (
    <span ref={anchor} style={{ display: "contents" }}>
      <SegmentedControl
        ariaLabel={messages.label}
        role="group"
        value={!canSplit && props.value === "split" ? "factory" : props.value}
        options={options}
      />
    </span>
  );
}

/** Resizable vertical divider between the left Workflow slot and the right 3D Factory view. */
export function RecipeSplitDivider(
  props: Readonly<{ surface: RecipeSurface }>,
): React.ReactNode {
  const ref = React.useRef<HTMLDivElement>(null);
  const messages = useMessages(RECIPE_MESSAGES).surface;
  const [percent, setPercent] = React.useState<number>(readSplitPercent);
  const [dragging, setDragging] = React.useState(false);

  React.useLayoutEffect(() => {
    if (props.surface !== "split") return;
    const workspace = ref.current?.closest<HTMLElement>(
      ".persistent-production",
    );
    if (workspace === null || workspace === undefined) return;
    workspace.style.setProperty("--recipe-split-ratio", String(percent / 100));
  }, [props.surface, percent]);

  if (props.surface !== "split") return null;

  function applyPercent(next: number, persist: boolean): void {
    const clamped = clampSplitPercent(next);
    setPercent(clamped);
    if (persist) rememberSplitPercent(clamped);
  }

  function startResize(event: React.PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }

  function moveResize(event: React.PointerEvent<HTMLDivElement>): void {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const workspace = event.currentTarget.closest<HTMLElement>(
      ".persistent-production",
    );
    const bounds = workspace?.getBoundingClientRect();
    // The canvases end where the scene ends: a Details column takes the rest.
    const end =
      workspace
        ?.querySelector(":scope > .factory-main-canvas")
        ?.getBoundingClientRect().right ?? bounds?.right;
    if (bounds === undefined || end === undefined || end <= bounds.left) return;
    applyPercent(
      ((event.clientX - bounds.left) / (end - bounds.left)) * 100,
      false,
    );
  }

  function finishResize(event: React.PointerEvent<HTMLDivElement>): void {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    setDragging(false);
    rememberSplitPercent(percent);
  }

  function keyResize(event: React.KeyboardEvent<HTMLDivElement>): void {
    let next = percent;
    switch (event.key) {
      case "ArrowLeft":
        next -= 4;
        break;
      case "ArrowRight":
        next += 4;
        break;
      case "Home":
        next = MIN_SPLIT_PERCENT;
        break;
      case "End":
        next = MAX_SPLIT_PERCENT;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    applyPercent(next, true);
  }

  return (
    <div
      ref={ref}
      className="factory-split-divider"
      data-resize-handle=""
      data-dragging={dragging || undefined}
      role="separator"
      tabIndex={0}
      aria-label={messages.resize}
      aria-orientation="vertical"
      aria-valuemin={MIN_SPLIT_PERCENT}
      aria-valuemax={MAX_SPLIT_PERCENT}
      aria-valuenow={Math.round(percent)}
      aria-valuetext={`${Math.round(percent)}%`}
      onPointerDown={startResize}
      onPointerMove={moveResize}
      onPointerUp={finishResize}
      onPointerCancel={finishResize}
      onKeyDown={keyResize}
      onDoubleClick={() => applyPercent(DEFAULT_SPLIT_PERCENT, true)}
    />
  );
}

function useCompactRecipeViewport(
  anchor: React.RefObject<HTMLElement | null>,
): boolean {
  const [compact, setCompact] = React.useState<boolean>(() =>
    typeof window !== "undefined"
      ? window.matchMedia(COMPACT_MEDIA_QUERY).matches
      : false,
  );
  React.useEffect(() => {
    const media = window.matchMedia(COMPACT_MEDIA_QUERY);
    const workspace = anchor.current?.closest<HTMLElement>(
      ".persistent-production",
    );
    const update = (): void => {
      const narrowWorkspace =
        workspace !== null &&
        workspace !== undefined &&
        workspace.offsetWidth > 0 &&
        workspace.offsetWidth <= MIN_SPLIT_WORKSPACE_WIDTH;
      setCompact(media.matches || narrowWorkspace);
    };
    update();
    media.addEventListener("change", update);
    const observer =
      workspace !== null &&
      workspace !== undefined &&
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(update)
        : null;
    if (observer !== null && workspace !== null && workspace !== undefined) {
      observer.observe(workspace);
    }
    return () => {
      media.removeEventListener("change", update);
      observer?.disconnect();
    };
  }, [anchor]);
  return compact;
}

function clampSplitPercent(value: number): number {
  return Math.max(MIN_SPLIT_PERCENT, Math.min(MAX_SPLIT_PERCENT, value));
}

function readSplitPercent(): number {
  try {
    const raw = localStorage.getItem(SPLIT_STORAGE_KEY);
    if (raw === null) return DEFAULT_SPLIT_PERCENT;
    const parsed = Number(raw);
    return Number.isFinite(parsed)
      ? clampSplitPercent(parsed)
      : DEFAULT_SPLIT_PERCENT;
  } catch {
    return DEFAULT_SPLIT_PERCENT;
  }
}

function rememberSplitPercent(value: number): void {
  try {
    localStorage.setItem(SPLIT_STORAGE_KEY, String(Math.round(value)));
  } catch {
    /* Session state holds the width when storage is unavailable. */
  }
}

/**
 * The way back at the start of the workspace header: to the setup or the
 * list that opened the recipe. In the header of the Simulator it is a button
 * with the word "Back"; in a workspace with its own header it is the arrow.
 */
export function RecipeBackButton(
  props: Readonly<{ close: () => void }>,
): React.ReactNode {
  const messages = useMessages(RECIPE_MESSAGES);
  return (
    <button
      type="button"
      className="factory-back"
      aria-label={messages.back}
      title={messages.back}
      onClick={props.close}
    >
      <ArrowLeft size={18} aria-hidden="true" />
      <span>{messages.backWord}</span>
    </button>
  );
}

/** The icon at the start of the run control. Its words name the action. */
export function RunIcon(
  props: Readonly<{ action: "start" | "pause" | "again" }>,
): React.ReactNode {
  switch (props.action) {
    case "start":
      return <Play size={14} fill="currentColor" aria-hidden="true" />;
    case "pause":
      return <Pause size={14} fill="currentColor" aria-hidden="true" />;
    case "again":
      return <RotateCcw size={14} aria-hidden="true" />;
  }
}

/** The face of the footer Timeline toggle; the caret shows where it opens. */
export function TimelineLabel(
  props: Readonly<{ open: boolean }>,
): React.ReactNode {
  const messages = useMessages(RECIPE_MESSAGES);
  return (
    <>
      <ChartGantt size={14} aria-hidden="true" />
      <span>{messages.timeline}</span>
      {props.open ? (
        <ChevronDown size={14} aria-hidden="true" />
      ) : (
        <ChevronUp size={14} aria-hidden="true" />
      )}
    </>
  );
}

/** Presentation only. The stage times and the simulation clock stay with the workspace. */
export function RecipeWorkflow(props: WorkflowProps): React.ReactNode {
  const words = useMessages(RECIPE_MESSAGES).stage;
  // A card changes at a stage boundary, not on each playback frame.
  const cards = useLive(
    props.clock,
    (clock) => props.stages.map(cardKey.bind(null, props, clock)),
    sameItems,
  );
  const stages = props.stages.map((stage, index) =>
    stageView(props, stage, index, cards[index] ?? ""),
  );
  const endS = props.stages.at(-1)?.endS ?? 0;
  return (
    <section className="recipe-workflow" aria-label={words.list}>
      <div className="recipe-workflow-heading">
        <h3>{words.heading}</h3>
        <span>{words.summary(props.stages.length, formatSeconds(endS))}</span>
      </div>
      <ol>{stages.map(stageCard.bind(null, props, words))}</ol>
      <RecipeWorkflowGraph
        source={props.graph}
        stages={stages.map(graphStage.bind(null, props, words))}
        seek={props.seek}
        planned={props.planned}
      />
    </section>
  );
}

/** What the scene cannot show of a draft. It shows nothing for the original recipe. */
export function RecipeAnimationNotice(
  props: Readonly<{ plan: AnimationPlan; clock: LiveSource<RecipeClock> }>,
): React.ReactNode {
  const words = useMessages(RECIPE_MESSAGES).stage;
  const hold = useLive(props.clock, (clock) =>
    props.plan.kind === "mismatch" ? null : holdAt(props.plan, clock.timeS),
  );
  if (props.plan.kind === "mismatch")
    return (
      <p className="recipe-animation-notice" role="status">
        {words.original}
      </p>
    );
  return hold === null ? null : (
    <p className="recipe-animation-notice" role="status">
      {words.added(hold)}
    </p>
  );
}

type StageView = Readonly<{
  stage: Stage;
  index: number;
  state: StageState;
  reached: boolean;
}>;

function cardKey(
  props: WorkflowProps,
  clock: RecipeClock,
  stage: Stage,
  index: number,
): string {
  const state = stageState(
    props,
    clock,
    stage,
    index === props.stages.length - 1,
  );
  return `${state}:${stage.startS <= clock.reachedS}`;
}

function stageView(
  props: WorkflowProps,
  stage: Stage,
  index: number,
  key: string,
): StageView {
  const [state, reached] = key.split(":");
  return {
    stage,
    index,
    state: state as StageState,
    reached: reached === "true",
  };
}

function graphStage(
  props: WorkflowProps,
  words: StageWords,
  view: StageView,
): RecipeGraphStage {
  return {
    id: view.stage.id,
    state: view.state,
    stateLabel: stateLabel(words, view.state, props.running),
    startS: view.stage.startS,
    endS: view.stage.endS,
    reached: view.reached,
  };
}

/** One row of the stage list. A press goes to the start of a stage that has run. */
function stageCard(
  props: WorkflowProps,
  words: StageWords,
  view: StageView,
): React.ReactNode {
  const { stage, index, state } = view;
  return (
    <li key={stage.id} data-stage={stage.id} data-state={state}>
      <button
        type="button"
        aria-current={state === "current" ? "step" : undefined}
        disabled={!view.reached}
        title={view.reached ? words.goTo : undefined}
        onClick={props.seek.bind(null, stage.startS)}
      >
        <span className="recipe-workflow-mark" aria-hidden="true">
          {stateIcon(state)}
        </span>
        <span className="recipe-workflow-text">
          <strong>{stage.label.replace(/^\d+ · /u, "")}</strong>
          <span className="recipe-workflow-meta">
            <span>
              {words.meta(
                index + 1,
                stage.startS.toFixed(0),
                stage.endS.toFixed(0),
              )}
            </span>
          </span>
        </span>
        <span className="recipe-workflow-state">
          {stateLabel(words, state, props.running)}
        </span>
        {state === "current" && (
          <StageProgress clock={props.clock} stage={stage} />
        )}
      </button>
    </li>
  );
}

/** The progress of the current stage follows the clock by a DOM write. */
function StageProgress(
  props: Readonly<{ clock: LiveSource<RecipeClock>; stage: Stage }>,
): React.ReactNode {
  const bar = React.useRef<HTMLProgressElement>(null);
  const words = useMessages(RECIPE_MESSAGES).stage;
  useLiveEffect(props.clock, (clock) => {
    const { startS, endS } = props.stage;
    if (bar.current !== null)
      bar.current.value =
        (Math.min(clock.timeS, endS) - startS) / (endS - startS);
  });
  return <progress ref={bar} aria-label={words.progress} max={1} />;
}

/** The last stage stays current until the simulation reports its outcome. */
function stageState(
  props: WorkflowProps,
  clock: RecipeClock,
  stage: Stage,
  last: boolean,
): StageState {
  if (props.outcome === "completed") return "done";
  if (clock.timeS < stage.startS)
    return props.outcome === "failed" ? "not-reached" : "not-started";
  if (clock.timeS >= stage.endS && !last) return "done";
  if (props.outcome === "failed") return "failed";
  return props.prepared ? "not-started" : "current";
}

function stateLabel(
  words: StageWords,
  state: StageState,
  running: boolean,
): string {
  switch (state) {
    case "not-started":
      return words.notStarted;
    case "current":
      return running ? words.running : words.current;
    case "done":
      return words.done;
    case "failed":
      return words.failed;
    case "not-reached":
      return words.notReached;
  }
}

function stateIcon(state: StageState): React.ReactNode {
  switch (state) {
    case "done":
      return <Check size={12} strokeWidth={3} aria-hidden="true" />;
    case "failed":
      return <CircleAlert size={14} aria-hidden="true" />;
    default:
      return null;
  }
}

/** A stage label is "2 · Name"; a label with no number takes its position. */
export function stageName(
  label: string,
  index: number,
): Readonly<{ number: string; name: string }> {
  const match = /^(\d+) · (.+)$/u.exec(label);
  return match === null
    ? { number: String(index + 1), name: label }
    : { number: match[1] ?? String(index + 1), name: match[2] ?? label };
}

/** Whole seconds with no decimals; other times keep one. */
export function formatSeconds(valueS: number): string {
  return Number.isInteger(valueS) ? String(valueS) : valueS.toFixed(1);
}

type StageNowProps = Readonly<{
  stages: readonly Stage[];
  clock: LiveSource<RecipeClock>;
  /** The run has not started, or a seek returned it to its prepared state. */
  prepared: boolean;
  outcome: "completed" | "failed" | null;
  /** One line for the scene; without it, a heading for the Details panel. */
  line?: boolean;
}>;

/**
 * The stage at the clock, in words: where the run is, and the name of the
 * stage. It changes at a stage boundary, not on each playback frame.
 */
export function RecipeStageNow(props: StageNowProps): React.ReactNode {
  const { stages } = props;
  const words = useMessages(RECIPE_MESSAGES).stage;
  const index = useLive(props.clock, (clock) =>
    stages.reduce(
      (current, stage, position) =>
        clock.timeS >= stage.startS ? position : current,
      0,
    ),
  );
  const stage = stages[index];
  if (stage === undefined) return null;
  const { name } = stageName(stage.label, index);
  const endS = stages.at(-1)?.endS ?? 0;
  const [state, where, what] =
    props.outcome === "completed"
      ? ["done", words.completed, words.allDone(stages.length)]
      : props.outcome === "failed"
        ? ["failed", words.failedIn(index + 1, stages.length), name]
        : props.prepared
          ? [
              "ready",
              words.ready,
              words.summary(stages.length, formatSeconds(endS)),
            ]
          : ["current", words.of(index + 1, stages.length), name];
  return props.line === true ? (
    <>
      <span className="factory-stage-dot" data-state={state} />
      <span>{where}</span>
      <strong>{what}</strong>
    </>
  ) : (
    <div className="factory-stage-now" data-state={state}>
      <span>{where}</span>
      <h3>{what}</h3>
    </div>
  );
}
