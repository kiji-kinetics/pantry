import type React from "react";
import type { RecipeClock } from "../recipe-workflow";
import { deriveLive, LiveValue, type LiveSource } from "./live-value";
import {
  stepRecipeRun,
  type RecipeRunEvent,
  type RecipeRunStatus,
} from "./recipe-run";

import {
  ORIGINAL_ANIMATION,
  warpedEngine,
  type AnimationPlan,
  type AnimationPlanBuilder,
  type RecipeEngine,
} from "../recipe-clock";

type RecipeRunOutcome =
  | Readonly<{ kind: "completed" }>
  | Readonly<{ kind: "failed"; reason: string }>;

export type RecipeRunSample = Readonly<{
  timeS: number;
  outcome: RecipeRunOutcome | null;
}>;

export type RecipeFrames<Sample> = Readonly<{
  sample: Sample;
  samples: readonly Sample[];
  history: readonly Sample[];
}>;

export type RecipeRunState = Readonly<{
  status: RecipeRunStatus;
  notice: string;
}>;

export function recipeFrames<Sample>(sample: Sample): RecipeFrames<Sample> {
  return { sample, samples: [sample], history: [sample] };
}

function recipeClock<Sample extends RecipeRunSample>(
  frames: LiveSource<RecipeFrames<Sample>>,
): LiveSource<RecipeClock> {
  return deriveLive(frames, clockOf);
}

function clockOf<Sample extends RecipeRunSample>(
  frames: RecipeFrames<Sample>,
): RecipeClock {
  return {
    timeS: frames.sample.timeS,
    reachedS: frames.history.at(-1)?.timeS ?? frames.sample.timeS,
  };
}

type RecipePlaybackOptions<Sample extends RecipeRunSample, Recipe> = Readonly<{
  recipe: () => Recipe;
  model: (recipe: Recipe) => RecipeEngine<Sample>;
  stages: (recipe: Recipe) => Parameters<AnimationPlanBuilder>[0];
  outcomeNotice: (outcome: NonNullable<Sample["outcome"]>) => string;
  resetNotice: string;
  runningNotice?: () => string;
  pausedNotice?: (timeS: number) => string;
  stepsPerTick?: number;
  tickMs?: number;
  warpStepS?: number;
}>;

const STEPS_PER_TICK = 5;
const TICK_MS = 36;
const WARP_STEP_S = 0.04;

export class RecipePlayback<Sample extends RecipeRunSample, Recipe> {
  private engine: RecipeEngine<Sample>;
  private plan: AnimationPlan = ORIGINAL_ANIMATION;
  private timer: number | null = null;
  readonly frames: LiveValue<RecipeFrames<Sample>>;
  readonly clock: LiveSource<RecipeClock>;

  constructor(
    private readonly view: React.Component<unknown, RecipeRunState>,
    private readonly options: RecipePlaybackOptions<Sample, Recipe>,
    recipe: Recipe,
  ) {
    this.engine = this.animated(recipe);
    this.frames = new LiveValue(recipeFrames(this.engine.initialSample()));
    this.clock = recipeClock(this.frames);
  }

  get animation(): AnimationPlan {
    return this.plan;
  }

  initialSample(): Sample {
    return this.engine.initialSample();
  }

  stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  private send(event: RecipeRunEvent, notice?: string): void {
    this.view.setState((state) => ({
      status: stepRecipeRun(state.status, event),
      notice: notice ?? state.notice,
    }));
  }

  start(): void {
    const status = this.view.state.status;
    if (status !== "review" && status !== "paused") return;
    this.play();
  }

  private play(): void {
    this.send({ kind: "start" }, this.options.runningNotice?.() ?? "");
    this.stop();
    this.timer = window.setInterval(() => {
      const batch = this.engine.stepBatch(
        this.options.stepsPerTick ?? STEPS_PER_TICK,
      );
      const last = batch.at(-1);
      if (last === undefined) {
        this.stop();
        return;
      }
      const prev = this.frames.get();
      this.frames.set({
        sample: last,
        samples: batch,
        history: [...prev.history, ...batch],
      });
      if (last.outcome !== null) {
        this.stop();
        this.send(
          { kind: "outcome", completed: last.outcome.kind === "completed" },
          this.options.outcomeNotice(last.outcome),
        );
      }
    }, this.options.tickMs ?? TICK_MS);
  }

  pause(): void {
    this.stop();
    if (this.view.state.status !== "running") return;
    this.send(
      { kind: "pause" },
      this.options.pausedNotice?.(this.frames.get().sample.timeS),
    );
  }

  restart(): void {
    this.stop();
    this.engine = this.animated(this.options.recipe());
    this.frames.set(recipeFrames(this.engine.initialSample()));
    this.send({ kind: "reset" }, this.options.resetNotice);
    this.play();
  }

  applyScenario(next: Recipe): void {
    this.stop();
    this.plan = ORIGINAL_ANIMATION;
    this.engine = this.animated(next);
    this.frames.set(recipeFrames(this.engine.initialSample()));
  }

  planned(build: AnimationPlanBuilder): void {
    this.stop();
    const recipe = this.options.recipe();
    this.plan = build(this.options.stages(recipe));
    this.engine = this.animated(recipe);
    this.frames.set(recipeFrames(this.engine.initialSample()));
    this.send({ kind: "reset" });
  }

  scrubToTime(targetS: number): void {
    const running = this.view.state.status === "running";
    this.pause();
    const frames = this.frames.get();
    let best = frames.history[0];
    if (best === undefined) return;
    for (const item of frames.history) {
      if (Math.abs(item.timeS - targetS) < Math.abs(best.timeS - targetS)) {
        best = item;
      }
    }
    this.frames.set({ sample: best, samples: [best], history: frames.history });
    if (!running && best.outcome !== frames.sample.outcome)
      this.view.forceUpdate();
  }

  private animated(recipe: Recipe): RecipeEngine<Sample> {
    return warpedEngine(
      this.options.model(recipe),
      this.plan,
      this.options.warpStepS ?? WARP_STEP_S,
    );
  }
}
