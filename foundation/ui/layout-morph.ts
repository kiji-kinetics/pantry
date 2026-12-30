import "./layout-morph.css";
import { themeSpring } from "./theme-spring";

export type MorphEnd = Readonly<{
  rect: DOMRectReadOnly;
  radius: string;
  content: HTMLElement;
  context?: string;
}>;

const SETTLE_MARGIN_MS = 250;

export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

type LayoutMorph = Readonly<{
  play: (to: MorphEnd) => Promise<void>;
  cancel: () => void;
}>;

export function holdLayoutMorph(
  from: MorphEnd,
  backdropFade: "in" | "out" | null,
): LayoutMorph {
  const root = document.createElement("div");
  root.className = "layout-morph";
  root.setAttribute("aria-hidden", "true");
  root.inert = true;
  const topLayer = typeof root.showPopover === "function";
  if (topLayer) root.setAttribute("popover", "manual");
  let backdrop: HTMLDivElement | null = null;
  if (backdropFade !== null) {
    backdrop = document.createElement("div");
    backdrop.className = "layout-morph-backdrop";
    if (backdropFade === "in") backdrop.style.opacity = "0";
    root.append(backdrop);
  }
  const surface = document.createElement("div");
  surface.className = "layout-morph-surface";
  Object.assign(surface.style, boxStyle(from));
  const outgoing = layer(from);
  surface.append(outgoing);
  root.append(surface);
  document.body.append(root);
  if (topLayer) root.showPopover();

  let removed = false;
  const remove = (): void => {
    if (removed) return;
    removed = true;
    if (topLayer && root.matches(":popover-open")) root.hidePopover();
    root.remove();
  };
  const play = (to: MorphEnd): Promise<void> => {
    if (removed) return Promise.resolve();
    if (topLayer) {
      root.hidePopover();
      root.showPopover();
    }
    const timing = morphTiming();
    const incoming = layer(to);
    surface.append(incoming);
    const move = { duration: timing.duration, easing: timing.easing };
    const animations: Animation[] = [
      surface.animate([boxStyle(from), boxStyle(to)], {
        ...move,
        fill: "both",
      }),
      outgoing.animate(
        [
          { transform: "scale(1)" },
          { transform: `scale(${to.rect.width / from.rect.width})` },
        ],
        { ...move, fill: "both" },
      ),
      incoming.animate(
        [
          { transform: `scale(${from.rect.width / to.rect.width})` },
          { transform: "scale(1)" },
        ],
        { ...move, fill: "both" },
      ),
      outgoing.animate(
        [
          { opacity: 1, filter: "blur(0px)" },
          { opacity: 0, filter: "blur(4px)" },
        ],
        { duration: timing.duration * 0.55, easing: "ease-out", fill: "both" },
      ),
      incoming.animate(
        [
          { opacity: 0, filter: "blur(4px)" },
          { opacity: 1, filter: "blur(0px)" },
        ],
        {
          duration: timing.duration * 0.6,
          delay: timing.duration * 0.3,
          easing: "ease-out",
          fill: "both",
        },
      ),
    ];
    if (backdrop !== null)
      animations.push(
        backdrop.animate(
          backdropFade === "in"
            ? [{ opacity: 0 }, { opacity: 1 }]
            : [{ opacity: 1 }, { opacity: 0 }],
          { duration: timing.duration * 0.8, easing: "ease-out", fill: "both" },
        ),
      );
    return new Promise((resolve) => {
      const finish = (): void => {
        window.clearTimeout(limit);
        remove();
        resolve();
      };
      const limit = window.setTimeout(
        finish,
        timing.duration + SETTLE_MARGIN_MS,
      );
      void Promise.all(animations.map(finished)).then(finish, finish);
    });
  };
  return { play, cancel: remove };
}

function boxStyle(end: MorphEnd): Keyframe & Partial<CSSStyleDeclaration> {
  return {
    left: `${end.rect.left}px`,
    top: `${end.rect.top}px`,
    width: `${end.rect.width}px`,
    height: `${end.rect.height}px`,
    borderRadius: end.radius,
  };
}

function layer(end: MorphEnd): HTMLDivElement {
  const wrapper = document.createElement("div");
  wrapper.className =
    end.context === undefined
      ? "layout-morph-layer"
      : `layout-morph-layer ${end.context}`;
  wrapper.style.width = `${end.rect.width}px`;
  const copy = end.content.cloneNode(true) as HTMLElement;
  copy.removeAttribute("id");
  for (const element of copy.querySelectorAll("[id]"))
    element.removeAttribute("id");
  copy.style.width = `${end.rect.width}px`;
  wrapper.append(copy);
  return wrapper;
}

function morphTiming(): Readonly<{ duration: number; easing: string }> {
  const spring = themeSpring(document.documentElement, "glide");
  return spring.duration > 0 ? spring : { ...spring, duration: 390 };
}

function finished(animation: Animation): Promise<Animation> {
  return animation.finished;
}
