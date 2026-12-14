import {
  COLLABORATION_POINTER_ANCHOR_QUERY,
  COLLABORATION_POINTER_IDLE_MS,
  COLLABORATION_SIGNALS_QUERY,
  type CollaborationPointerAnchor,
  type CollaborationPointerPosition,
} from "@kiji-kinetics/collaboration";

/**
 * This page's own mouse pointer, for the other people of a room (FND-10,
 * Plan 111). It sends the place at most every 50 ms, not for a touch, and
 * only while a second person is in the room. It hides the pointer after 5 s
 * with no motion, when the pointer leaves the surface and when the window
 * loses the focus.
 */

/** The element that a pointer is over, and its name on each screen. */
type PointerAnchorTarget = Readonly<{
  anchor: CollaborationPointerAnchor;
  element: Element;
}>;

/**
 * Finds the named element under a pointer event, such as a sheet cell. With
 * one, the place is a share of that element; without, of the surface.
 */
export type PointerAnchorFinder = (
  target: EventTarget | null,
) => PointerAnchorTarget | null;

export type TrackedPointer = Readonly<{
  position: CollaborationPointerPosition;
  anchor?: CollaborationPointerAnchor;
}>;

type PointerTrackerConfig = Readonly<{
  /** Pointer events come from this element. */
  surface: HTMLElement;
  anchor?: PointerAnchorFinder;
  /** A second participant is in the room. */
  hasCompany(): boolean;
  /** Sends the pointer, or null to hide it. False when no socket is live. */
  send(pointer: TrackedPointer | null): boolean;
}>;

const POINTER_SEND_INTERVAL_MS = 50;

export class PointerTracker {
  readonly #config: PointerTrackerConfig;
  #surface: HTMLElement;
  #pointer: TrackedPointer | null = null;
  // The room holds a pointer of this page.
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

  /** Positions with no anchor go as shares of `element`, or of the surface. */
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

  /** The socket closed: the room holds no pointer of this page. */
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
    // Alone in the room, nobody would see the pointer: the page measures
    // nothing. The next move after a second person joins sends it.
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
    // Alone in the room, nobody would see the pointer: no frame goes out.
    // A hidden pointer goes out only when the room holds a shown one.
    if (pointer === null ? !this.#shown : !this.#config.hasCompany()) {
      return;
    }
    if (this.#config.send(pointer)) {
      this.#shown = pointer !== null;
    }
  }
}

/**
 * The socket URL of a page that says what it reads: a pointer with an
 * anchor, or the signals of its protocol. The room sends each only to such a
 * socket.
 */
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
