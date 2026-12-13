/** How long a page waits after a `changed` frame, for the frames after it. */
const CHANGED_WAIT_MS = 300;

/**
 * The `changed` frames of a room (Plan 111): one change of the data can send
 * several frames, so the page waits `CHANGED_WAIT_MS` after the first and
 * then reads once. Each frame can mark the read, such as "the month on the
 * page changed"; the read gets true when one frame of the wait did.
 */
export class ChangedFrames {
  readonly #read: (marked: boolean) => void;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #marked = false;

  constructor(read: (marked: boolean) => void) {
    this.#read = read;
  }

  /** A `changed` frame arrived. */
  note(marked = false): void {
    this.#marked ||= marked;
    if (this.#timer !== null) return;
    this.#timer = setTimeout(this.#fire.bind(this), CHANGED_WAIT_MS);
  }

  /** The page reads itself, or it closes: the frames so far need no read. */
  settle(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
    this.#marked = false;
  }

  #fire(): void {
    const marked = this.#marked;
    this.settle();
    this.#read(marked);
  }
}
