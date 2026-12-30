import { assertNever } from "@kiji-kinetics/std";
import type { StrictUnion } from "@kiji-kinetics/type-utils";

export type RecipeRunStatus =
  | "review"
  | "loading"
  | "running"
  | "paused"
  | "completed"
  | "blocked"
  | "failed";

export type RecipeRunEvent = StrictUnion<
  | Readonly<{ kind: "start" }>
  | Readonly<{ kind: "pause" }>
  | Readonly<{ kind: "outcome"; completed: boolean }>
  | Readonly<{ kind: "reset" }>
  | Readonly<{ kind: "load" }>
  | Readonly<{ kind: "loaded"; play: boolean }>
  | Readonly<{ kind: "fail" }>
  | Readonly<{
      kind: "seek";
      rewinds: boolean;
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
