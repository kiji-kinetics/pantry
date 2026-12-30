import {
  COLLABORATION_POINTER_ANCHOR_QUERY,
  COLLABORATION_POINTER_IDLE_MS,
  COLLABORATION_SIGNALS_QUERY,
  type CollaborationPointerAnchor,
  type CollaborationPointerPosition,
} from "@kiji-kinetics/collaboration";

type PointerAnchorTarget = Readonly<{
  anchor: CollaborationPointerAnchor;
  element: Element;
}>;

export type PointerAnchorFinder = (
  target: EventTarget | null,
) => PointerAnchorTarget | null;

export type TrackedPointer = Readonly<{
  position: CollaborationPointerPosition;
  anchor?: CollaborationPointerAnchor;
}>;

type PointerTrackerConfig = Readonly<{
  surface: HTMLElement;
  anchor?: PointerAnchorFinder;
  hasCompany(): boolean;
  send(pointer: TrackedPointer | null): boolean;
}>;

const POINTER_SEND_INTERVAL_MS = 50;

export class PointerTracker {
  readonly #config: PointerTrackerConfig;
  #surface: HTMLElement;
  #pointer: TrackedPointer | null = null;
  #shown = false;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #idle: ReturnType<typeof setTimeout> | null = null;
  readonly #move = this.#onMove.bind(this);
  readonly #hide = this.hide.bind(this);
  readonly #flush = this.#send.bind(this);

  constructor(config: PointerTrackerConfig) {
    this.#config = config;
    this.#surface = config.surface;
    config.surface.addEventListener("pointermove", this.#move);
    config.surface.addEventListener("pointerleave", this.#hide);
    config.surface.addEventListener("pointercancel", this.#hide);
    window.addEventListener("blur", this.#hide);
  }

  setSurface(element: HTMLElement | null): void {
    this.#surface = element ?? this.#config.surface;
  }

  hide(): void {
    this.#clearTimers();
    if (this.#pointer === null) {
      return;
    }
    this.#pointer = null;
    this.#send();
  }

  lost(): void {
    this.#clearTimers();
    this.#pointer = null;
    this.#shown = false;
  }

  dispose(): void {
    this.hide();
    const surface = this.#config.surface;
    surface.removeEventListener("pointermove", this.#move);
    surface.removeEventListener("pointerleave", this.#hide);
    surface.removeEventListener("pointercancel", this.#hide);
    window.removeEventListener("blur", this.#hide);
  }

  #clearTimers(): void {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
    }
    if (this.#idle !== null) {
      clearTimeout(this.#idle);
    }
    this.#timer = null;
    this.#idle = null;
  }

  #onMove(event: PointerEvent): void {
    if (event.pointerType === "touch" || !this.#config.hasCompany()) {
      return;
    }
    const anchored = this.#config.anchor?.(event.target) ?? null;
    const rect = (anchored?.element ?? this.#surface).getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return;
    }
    const position = {
      x: unit((event.clientX - rect.left) / rect.width),
      y: unit((event.clientY - rect.top) / rect.height),
    };
    this.#pointer =
      anchored === null ? { position } : { position, anchor: anchored.anchor };
    if (this.#timer === null) {
      this.#timer = setTimeout(this.#flush, POINTER_SEND_INTERVAL_MS);
    }
    if (this.#idle !== null) {
      clearTimeout(this.#idle);
    }
    this.#idle = setTimeout(this.#hide, COLLABORATION_POINTER_IDLE_MS);
  }

  #send(): void {
    this.#timer = null;
    const pointer = this.#pointer;
    if (pointer === null ? !this.#shown : !this.#config.hasCompany()) {
      return;
    }
    if (this.#config.send(pointer)) {
      this.#shown = pointer !== null;
    }
  }
}

export function withSocketFeatures(
  url: string,
  features: Readonly<{ pointerAnchors: boolean; signals: boolean }>,
): string {
  if (!features.pointerAnchors && !features.signals) return url;
  const parsed = new URL(url);
  if (features.pointerAnchors)
    parsed.searchParams.set(COLLABORATION_POINTER_ANCHOR_QUERY, "1");
  if (features.signals)
    parsed.searchParams.set(COLLABORATION_SIGNALS_QUERY, "1");
  return parsed.href;
}

function unit(value: number): number {
  return Math.max(0, Math.min(1, value));
}
