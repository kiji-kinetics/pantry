const CHANGED_WAIT_MS = 300;

export class ChangedFrames {
  readonly #read: (marked: boolean) => void;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #marked = false;

  constructor(read: (marked: boolean) => void) {
    this.#read = read;
  }

  note(marked = false): void {
    this.#marked ||= marked;
    if (this.#timer !== null) return;
    this.#timer = setTimeout(this.#fire.bind(this), CHANGED_WAIT_MS);
  }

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
