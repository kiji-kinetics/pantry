/**
 * The size of an open modal (the standard in dialog.css). When the modal's
 * content changes, such as a view that replaces another one or a panel that
 * replaces the loading bars, the modal grows or shrinks from the size on
 * screen to the new size, with the smooth spring of the Portal theme.
 *
 * A ResizeObserver runs after layout and before paint, so the new size never
 * shows first. While a resize plays, the size is the animation's, so the
 * modal checks its content again at the end and goes on to the newest size.
 * A new window size moves the modal at once. With reduced motion the theme
 * sets the spring to zero, and the size changes at once.
 */

type Size = Readonly<{ width: number; height: number }>;

/** The longest resize; a hidden tab can hold the animation's end. */
const RESIZE_LIMIT_MS = 1000;

export class DialogSize {
  private readonly dialog: HTMLDialogElement;
  private readonly observer: ResizeObserver;
  /** The size the modal last rested at, or is on its way to. */
  private rest: Size;
  private viewport: Size;
  private resize: Animation | null = null;
  private limit = 0;

  constructor(dialog: HTMLDialogElement) {
    this.dialog = dialog;
    this.rest = borderBox(dialog);
    this.viewport = windowSize();
    this.observer = new ResizeObserver(this.follow);
    this.observer.observe(dialog);
  }

  stop(): void {
    this.observer.disconnect();
    this.resize?.cancel();
    delete this.dialog.dataset.settled;
  }

  private readonly follow = (): void => {
    // The first call comes after the first layout: the children that the
    // modal opened with have their style, so later children fade in.
    this.dialog.dataset.settled = "";
    if (this.resize === null) this.settle();
  };

  private settle(): void {
    const from = this.rest;
    const to = borderBox(this.dialog);
    const viewport = windowSize();
    this.rest = to;
    if (
      viewport.width !== this.viewport.width ||
      viewport.height !== this.viewport.height
    ) {
      this.viewport = viewport;
      return;
    }
    if (this.dialog.dataset.closing !== undefined) return;
    const widen = Math.abs(from.width - to.width) >= 1;
    if (!widen && Math.abs(from.height - to.height) < 1) return;
    const style = getComputedStyle(this.dialog);
    const duration =
      Number.parseFloat(
        style.getPropertyValue("--pantry-spring-smooth-duration"),
      ) * motionFactor(style);
    if (!(duration > 0)) return;
    const extra = boxExtra(style);
    const frame = (size: Size): Keyframe =>
      widen
        ? {
            width: `${size.width - extra.width}px`,
            height: `${size.height - extra.height}px`,
          }
        : { height: `${size.height - extra.height}px` };
    const animation = this.dialog.animate([frame(from), frame(to)], {
      duration,
      easing:
        style.getPropertyValue("--pantry-spring-smooth-ease").trim() ||
        "ease-out",
    });
    this.resize = animation;
    this.dialog.dataset.resizing = "";
    const end = this.endResize.bind(this, animation);
    animation.addEventListener("finish", end);
    animation.addEventListener("cancel", end);
    window.clearTimeout(this.limit);
    this.limit = window.setTimeout(
      animation.finish.bind(animation),
      Math.min(duration + 200, RESIZE_LIMIT_MS),
    );
  }

  private endResize(animation: Animation): void {
    if (this.resize !== animation) return;
    window.clearTimeout(this.limit);
    this.resize = null;
    delete this.dialog.dataset.resizing;
    // Content that changed during the resize: go on to its size.
    if (animation.playState === "finished" && this.dialog.open) this.settle();
  }
}

function borderBox(element: HTMLElement): Size {
  const box = element.getBoundingClientRect();
  return { width: box.width, height: box.height };
}

function windowSize(): Size {
  return { width: window.innerWidth, height: window.innerHeight };
}

/** The padding and border that `width` and `height` leave out, if any. */
function boxExtra(style: CSSStyleDeclaration): Size {
  if (style.boxSizing === "border-box") return { width: 0, height: 0 };
  const sum = (...values: string[]): number =>
    values.reduce((total, value) => total + Number.parseFloat(value), 0);
  return {
    width: sum(
      style.paddingLeft,
      style.paddingRight,
      style.borderLeftWidth,
      style.borderRightWidth,
    ),
    height: sum(
      style.paddingTop,
      style.paddingBottom,
      style.borderTopWidth,
      style.borderBottomWidth,
    ),
  };
}

/** The component preview slows every motion by this factor. */
function motionFactor(style: CSSStyleDeclaration): number {
  const factor = Number.parseFloat(
    style.getPropertyValue("--agent-motion-factor"),
  );
  return factor > 0 ? factor : 1;
}
