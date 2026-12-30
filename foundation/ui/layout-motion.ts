export const LAYOUT_MOTION_ATTRIBUTE = "data-layout-motion";
const LAYOUT_MOTION_FADE_MS = 50;
const LAYOUT_MOTION_SETTLE_MS = 230;
const LAYOUT_MOTION_RESIZE_MS = 40;
const LAYOUT_MOTION_FADE_IN_MS = 90;

let timers: number[] = [];

export function layoutMotionActive(): boolean {
  const phase = document.documentElement.getAttribute(LAYOUT_MOTION_ATTRIBUTE);
  return phase === "out" || phase === "moving";
}

export function layoutMotionResizing(): boolean {
  return (
    document.documentElement.getAttribute(LAYOUT_MOTION_ATTRIBUTE) === "ready"
  );
}

function setPhase(phase: "out" | "moving" | "ready" | "in" | null): void {
  const root = document.documentElement;
  if (phase === null) root.removeAttribute(LAYOUT_MOTION_ATTRIBUTE);
  else root.setAttribute(LAYOUT_MOTION_ATTRIBUTE, phase);
}

export function runLayoutMotion(change?: () => void): void {
  if (
    typeof window === "undefined" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    change?.();
    return;
  }
  for (const timer of timers) window.clearTimeout(timer);
  setPhase("out");
  timers = [
    window.setTimeout(() => {
      setPhase("moving");
      change?.();
    }, LAYOUT_MOTION_FADE_MS),
    window.setTimeout(
      setPhase.bind(null, "ready"),
      LAYOUT_MOTION_FADE_MS + LAYOUT_MOTION_SETTLE_MS,
    ),
    window.setTimeout(
      setPhase.bind(null, "in"),
      LAYOUT_MOTION_FADE_MS + LAYOUT_MOTION_SETTLE_MS + LAYOUT_MOTION_RESIZE_MS,
    ),
    window.setTimeout(
      setPhase.bind(null, null),
      LAYOUT_MOTION_FADE_MS +
        LAYOUT_MOTION_SETTLE_MS +
        LAYOUT_MOTION_RESIZE_MS +
        LAYOUT_MOTION_FADE_IN_MS,
    ),
  ];
}
