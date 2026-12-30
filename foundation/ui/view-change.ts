import { flushSync } from "react-dom";

type ViewChangeDirection = "forward" | "back";

const FRAME_WAIT_MS = 200;

let changes = 0;
let applying = false;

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
  window.requestAnimationFrame(() => window.clearTimeout(wait));
  transition.ready.catch(() => undefined);
  void transition.finished.finally(() => {
    if (id === changes) delete root.dataset.viewChange;
  });
}
