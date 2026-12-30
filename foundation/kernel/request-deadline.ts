export class RequestDeadline {
  readonly #controller = new AbortController();
  readonly #timer: ReturnType<typeof setTimeout>;
  readonly signal: AbortSignal;

  constructor(timeoutMs: number, callerSignal?: AbortSignal) {
    this.#timer = setTimeout(expire, timeoutMs, this.#controller);
    this.signal =
      callerSignal === undefined
        ? this.#controller.signal
        : AbortSignal.any([callerSignal, this.#controller.signal]);
  }

  get expired(): boolean {
    return this.#controller.signal.aborted;
  }

  end(): void {
    clearTimeout(this.#timer);
  }
}

function expire(controller: AbortController): void {
  controller.abort(new DOMException("The request timed out", "TimeoutError"));
}
