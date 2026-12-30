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
