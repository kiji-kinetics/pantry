import { settle } from "./globals.ts";
import { SeededRandom } from "./random.ts";

const FAULT_KINDS = [
  "drop_request",
  "drop_reply",
  "delay",
  "duplicate",
  "crash_before_commit",
  "crash_after_commit",
  "crash_after_send",
  "statement_lost",
  "statement_unanswered",
] as const;

export type FaultKind = (typeof FAULT_KINDS)[number];

export type SimulationOptions = Readonly<{
  seed: string;
  startAtMs: number;
  faultRates?: Partial<Record<FaultKind, number>>;
  keep?: ReadonlySet<string> | undefined;
}>;

type SimulatedEvent = Readonly<{
  atMs: number;
  order: number;
  label: string;
  run: () => void;
}>;

export type SimulatedActor = Readonly<{
  simulation: Simulation;
  name: string;
  random: SeededRandom;
}>;

type TurnListener = Readonly<{ endTurn: () => void }>;

export type RunLimits = Readonly<{
  untilMs: number;
  maxSteps: number;
  afterStep?: () => void;
}>;

const LOST_ANSWER_MS = 100_000;
const SHORT_LATENCY_MS = 200;
const LONG_LATENCY_MS = 90_000;

export class LostMessageError extends Error {}

export class Simulation {
  readonly seed: string;
  readonly log: string[] = [];
  readonly injected: string[] = [];
  readonly actors: string[] = [];
  readonly #startAtMs: number;
  readonly #faultRates: Partial<Record<FaultKind, number>>;
  readonly #keep: ReadonlySet<string> | undefined;
  readonly #events: SimulatedEvent[] = [];
  readonly #counts = new Map<string, number>();
  readonly #turnListeners: TurnListener[] = [];
  readonly #disturbedAtMs = new Map<string, number>();
  #nowMs: number;
  #order = 0;
  #tick = 0;
  #cause = "start";
  #healed = false;
  #failure: Readonly<{ error: unknown }> | undefined;

  constructor(options: SimulationOptions) {
    this.seed = options.seed;
    this.#startAtMs = options.startAtMs;
    this.#nowMs = options.startAtMs;
    this.#faultRates = options.faultRates ?? {};
    this.#keep = options.keep;
  }

  readonly nowMs = (): number => this.#nowMs;

  readonly nowIso = (): string => new Date(this.#nowMs).toISOString();

  get tick(): number {
    return this.#tick;
  }

  get cause(): string {
    return this.#cause;
  }

  random(name: string): SeededRandom {
    return new SeededRandom(`${this.seed}/${name}`);
  }

  actor(name: string): SimulatedActor {
    return { simulation: this, name, random: this.random(name) };
  }

  omits(id: string): boolean {
    return this.#keep?.has(id) === false;
  }

  record(text: string): void {
    const elapsed = ((this.#nowMs - this.#startAtMs) / 1_000).toFixed(3);
    this.log.push(`#${this.#tick} +${elapsed}s ${text}`);
  }

  onTurn(listener: TurnListener): void {
    this.#turnListeners.push(listener);
  }

  schedule(delayMs: number, label: string, run: () => void): () => void {
    const event: SimulatedEvent = {
      atMs: this.#nowMs + Math.max(0, Math.ceil(delayMs)),
      order: (this.#order += 1),
      label,
      run,
    };
    this.#events.push(event);
    return () => {
      const index = this.#events.indexOf(event);
      if (index !== -1) this.#events.splice(index, 1);
    };
  }

  sleep(delayMs: number, label: string): Promise<void> {
    return new Promise((resolve) => {
      this.schedule(delayMs, label, resolve);
    });
  }

  spawn(name: string, run: () => Promise<void>, delayMs = 0): void {
    this.schedule(delayMs, `${name} starts`, () => {
      run().catch((error: unknown) => this.fail(error));
    });
  }

  start(
    kind: string,
    amount: number,
    longestDelayMs: number,
    run: (actor: SimulatedActor) => Promise<void>,
  ): void {
    for (let index = 1; index <= amount; index += 1) {
      const name = `${kind}_${index}`;
      const actor = this.actor(name);
      this.actors.push(name);
      if (!this.omits(name))
        this.spawn(
          name,
          () => run(actor),
          actor.random.between(0, longestDelayMs),
        );
    }
  }

  fail(error: unknown): void {
    this.#failure ??= { error };
  }

  fault(channel: string, kind: FaultKind): boolean {
    const rate = this.#faultRates[kind] ?? 0;
    if (this.#healed || rate === 0) return false;
    const id = this.nextId(`${channel}:${kind}`);
    if (this.omits(id) || !this.random(id).chance(rate)) return false;
    this.injected.push(id);
    this.record(`fault ${id}`);
    return true;
  }

  disturb(channel: string): void {
    this.#disturbedAtMs.set(channel, this.#nowMs);
  }

  disturbedSince(channel: string, sinceMs: number): boolean {
    const atMs = this.#disturbedAtMs.get(channel);
    return atMs !== undefined && atMs >= sinceMs;
  }

  nextId(name: string): string {
    const count = (this.#counts.get(name) ?? 0) + 1;
    this.#counts.set(name, count);
    return `${name}:${count}`;
  }

  heal(): void {
    this.#healed = true;
    this.record("the faults stop");
  }

  request<Answer>(
    channel: string,
    deliver: () => Promise<Answer>,
  ): Promise<Answer> {
    const id = this.nextId(channel);
    const lost = (reject: (error: Error) => void, what: string) => {
      this.disturb(channel);
      this.schedule(LOST_ANSWER_MS, `${id} times out`, () => {
        reject(new LostMessageError(`${id}: the ${what} was lost`));
      });
    };
    return new Promise<Answer>((resolve, reject) => {
      if (this.fault(channel, "drop_request")) {
        lost(reject, "request");
        return;
      }
      this.schedule(this.latency(channel, id), `${id} arrives`, () => {
        deliver().then(
          (answer) => {
            if (this.fault(channel, "drop_reply")) lost(reject, "reply");
            else
              this.schedule(
                this.latency(channel, `${id}:reply`),
                `${id} answered`,
                () => resolve(answer),
              );
          },
          (error: unknown) => {
            this.schedule(
              this.latency(channel, `${id}:error`),
              `${id} broken`,
              () => reject(error),
            );
          },
        );
      });
      if (this.fault(channel, "duplicate"))
        this.schedule(
          this.latency(channel, `${id}:copy`),
          `${id} arrives again`,
          () => {
            deliver().catch(() => undefined);
          },
        );
    });
  }

  latency(channel: string, id: string): number {
    const longest = this.fault(channel, "delay")
      ? LONG_LATENCY_MS
      : SHORT_LATENCY_MS;
    return this.random(`${id}:latency`).between(1, longest);
  }

  async run(limits: RunLimits): Promise<void> {
    for (let steps = 0; ; steps += 1) {
      const event = this.#next(limits.untilMs);
      if (event === undefined) {
        this.#nowMs = Math.max(this.#nowMs, limits.untilMs);
        return;
      }
      if (steps >= limits.maxSteps)
        throw new Error(
          `The simulation did not end in ${limits.maxSteps} steps: next is ${event.label}`,
        );
      await this.#take(event);
      limits.afterStep?.();
    }
  }

  async #take(event: SimulatedEvent): Promise<void> {
    this.#nowMs = Math.max(this.#nowMs, event.atMs);
    this.#tick += 1;
    this.#cause = event.label;
    this.record(event.label);
    event.run();
    await settle();
    for (const listener of this.#turnListeners) listener.endTurn();
    await settle();
    if (this.#failure !== undefined) throw this.#failure.error;
  }

  #next(untilMs: number): SimulatedEvent | undefined {
    let first = -1;
    for (const [index, event] of this.#events.entries()) {
      const best = this.#events[first];
      if (
        event.atMs <= untilMs &&
        (best === undefined ||
          event.atMs < best.atMs ||
          (event.atMs === best.atMs && event.order < best.order))
      )
        first = index;
    }
    return first === -1 ? undefined : this.#events.splice(first, 1)[0];
  }
}
