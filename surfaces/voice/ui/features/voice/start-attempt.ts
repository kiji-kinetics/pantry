export class StartAttempt {
  #state: "open" | "cancelled" = "open";
  readonly #closers: (() => void)[] = [];

  get cancelled(): boolean {
    return this.#state === "cancelled";
  }

  open(close: () => void): boolean {
    if (this.#state === "cancelled") {
      closeQuietly(close);
      return false;
    }
    this.#closers.push(close);
    return true;
  }

  cancel(): void {
    if (this.#state === "cancelled") return;
    this.#state = "cancelled";
    for (const close of this.#closers.splice(0).reverse()) closeQuietly(close);
  }
}

function closeQuietly(close: () => void): void {
  try {
    close();
  } catch {}
}
