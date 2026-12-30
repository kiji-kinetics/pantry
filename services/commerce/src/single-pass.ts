/**
 * Runs one pass at a time. Every request starts a pass, and two passes at once
 * would both do an item that neither has marked yet: post a delivery twice, or
 * ask twice for one refund. A request during a pass asks for one more pass
 * after it, for the work that the request committed. A run has at most
 * `passesMax` passes; `later` then arranges the next run.
 */
export class SinglePass {
  readonly #passesMax: number;
  readonly #later: () => Promise<void>;
  #running: Promise<void> | undefined;
  #again = false;

  constructor(passesMax: number, later: () => Promise<void>) {
    this.#passesMax = passesMax;
    this.#later = later;
  }

  run(pass: () => Promise<void>): Promise<void> {
    this.#again = this.#running !== undefined;
    this.#running ??= this.#repeat(pass);
    return this.#running;
  }

  async #repeat(pass: () => Promise<void>): Promise<void> {
    try {
      for (let passes = 0; passes < this.#passesMax; passes += 1) {
        this.#again = false;
        await pass();
        if (!this.#again) return;
      }
      await this.#later();
    } finally {
      this.#running = undefined;
    }
  }
}
