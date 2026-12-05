// The life of one 3D scene (Refactor 18, step 9). Every scene owner moves it
// with `stepSceneLife`, and every page reads its scene status from it.

import { assertNever } from "@kiji-kinetics/std";

/**
 * `idle`: built, no load yet. `unavailable`: the load failed or the browser
 * took the WebGL context. `disposed`: the renderer is gone; nothing moves it.
 */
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
