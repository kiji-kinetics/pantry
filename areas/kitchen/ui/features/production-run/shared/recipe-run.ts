// The run status of a recipe view (Refactor 18, step 8). One reducer moves
// it. The shared playback, the siphon, the café shift and the pastry bench
// send it events, and the workspace layout takes the typed status.

import { assertNever } from "@kiji-kinetics/std";
import type { StrictUnion } from "@kiji-kinetics/type-utils";

/**
 * `blocked`: the model ended with a failure of the recipe. `failed`: the run
 * could not execute. `loading`: the pastry bench solves its run in a worker
 * before it plays it.
 */
export type RecipeRunStatus =
  | "review"
  | "loading"
  | "running"
  | "paused"
  | "completed"
  | "blocked"
  | "failed";

export type RecipeRunEvent = StrictUnion<
  /** Start a new run, or resume a paused one. */
  | Readonly<{ kind: "start" }>
  | Readonly<{ kind: "pause" }>
  /** The model reached its end. */
  | Readonly<{ kind: "outcome"; completed: boolean }>
  /** A new recipe, a new animation plan or Run again: the next run is new. */
  | Readonly<{ kind: "reset" }>
  /** The pastry bench solves a new run in a worker. */
  | Readonly<{ kind: "load" }>
  /** The solved run plays at once, or it shows its end. */
  | Readonly<{ kind: "loaded"; play: boolean }>
  | Readonly<{ kind: "fail" }>
  /**
   * A seek. `rewinds`: the model can play on from the new time. A model that
   * only steps on pauses a running run and keeps an ended one.
   */
  | Readonly<{
      kind: "seek";
      rewinds: boolean;
      /** The end that the new time shows, when it shows one. */
      ended: "completed" | "blocked" | null;
      atStart: boolean;
    }>
>;

export function stepRecipeRun(
  status: RecipeRunStatus,
  event: RecipeRunEvent,
): RecipeRunStatus {
  switch (event.kind) {
    case "start":
      return status === "review" || status === "paused" ? "running" : status;
    case "pause":
      return status === "running" ? "paused" : status;
    case "outcome":
      return status === "running" || status === "paused" || status === "review"
        ? event.completed
          ? "completed"
          : "blocked"
        : status;
    case "reset":
      return "review";
    case "load":
      return "loading";
    case "loaded":
      if (status !== "loading") return status;
      return event.play ? "running" : "completed";
    case "fail":
      return status === "loading" ? "failed" : status;
    case "seek":
      if (status === "loading" || status === "failed") return status;
      if (!event.rewinds) return status === "running" ? "paused" : status;
      if (event.ended !== null) return event.ended;
      return event.atStart ? "review" : "paused";
    default:
      return assertNever(event);
  }
}
