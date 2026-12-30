/**
 * Runs one pass at a time. Every request starts a pass, and two passes at once
 * would both do an item that neither has marked yet: post a delivery twice, or
 * ask twice for one refund. A request during a pass asks for one more pass
 * after it, for the work that the request committed.
 */
export class SinglePass {
  #running: Promise<void> | undefined;
  #again = false;

  run(pass: () => Promise<void>): Promise<void> {
    this.#again = this.#running !== undefined;
    this.#running ??= this.#repeat(pass);
    return this.#running;
  }

  async #repeat(pass: () => Promise<void>): Promise<void> {
    try {
      do {
        this.#again = false;
        await pass();
      } while (this.#again);
    } finally {
      this.#running = undefined;
    }
  }
}
