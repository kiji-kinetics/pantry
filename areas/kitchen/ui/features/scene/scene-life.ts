import { assertNever } from "@kiji-kinetics/std";

export type SceneLife =
  "idle" | "loading" | "ready" | "unavailable" | "disposed";

export type SceneLifeEvent = "load" | "loaded" | "fail" | "dispose";

export function stepSceneLife(
  life: SceneLife,
  event: SceneLifeEvent,
): SceneLife {
  if (life === "disposed") return life;
  switch (event) {
    case "load":
      return "loading";
    case "loaded":
      return life === "loading" ? "ready" : life;
    case "fail":
      return "unavailable";
    case "dispose":
      return "disposed";
    default:
      return assertNever(event);
  }
}
