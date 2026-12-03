import { flushSync } from "react-dom";

/** Where a change of view goes: into a page, or back out of it. */
type ViewChangeDirection = "forward" | "back";

/**
 * The longest wait for the first frame after the start. A page that draws no
 * frame (a covered window, a tab behind another one) never takes the picture
 * of the old view, so the change then applies with no fade.
 */
const FRAME_WAIT_MS = 200;

let changes = 0;
let applying = false;

/**
 * Changes the view with a cross-fade. The browser keeps the picture of the
 * old view while `change` applies, then fades to the new view. During the
 * fade the root element has `data-view-change` with the direction, so a page
 * names the part that moves (`view-transition-name`) and gives each direction
 * its motion in CSS.
 *
 * `change` runs a moment later, so the caller must not read its result at
 * once. A browser without view transitions, a page that draws no frame and a
 * person who asked for reduced motion get the change with no fade. A change
 * inside a change applies with the outer one.
 */
export function changeView(
  direction: ViewChangeDirection,
  change: () => void,
): void {
  if (
    applying ||
    typeof document.startViewTransition !== "function" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    change();
    return;
  }
  const root = document.documentElement;
  const id = ++changes;
  let applied = false;
  const apply = (): void => {
    if (applied) return;
    applied = true;
    window.clearTimeout(wait);
    applying = true;
    try {
      flushSync(change);
    } finally {
      applying = false;
    }
  };
  root.dataset.viewChange = direction;
  const transition = document.startViewTransition(apply);
  const wait = window.setTimeout(() => {
    transition.skipTransition();
    apply();
  }, FRAME_WAIT_MS);
  // A page that draws a frame also takes the picture, however slow it is.
  window.requestAnimationFrame(() => window.clearTimeout(wait));
  // A skipped fade rejects `ready`; the change still applies.
  transition.ready.catch(() => undefined);
  void transition.finished.finally(() => {
    if (id === changes) delete root.dataset.viewChange;
  });
}
