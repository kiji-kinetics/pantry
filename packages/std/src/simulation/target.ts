import type { SeededRandom } from "./random.ts";
import { shrinkFailure } from "./shrink.ts";
import type { FaultKind, Simulation } from "./simulation.ts";

const MAX_SHRINK_RUNS = 120;

class InvariantError extends Error {
  readonly invariant: string;

  constructor(invariant: string, rule: string, detail: string) {
    super(`${invariant} (${rule}): ${detail}`);
    this.invariant = invariant;
  }
}

export type HoldInvariant<Name extends string> = (
  condition: boolean,
  invariant: Name,
  detail: () => unknown,
) => asserts condition;

export function invariantsOf<
  const Rules extends Readonly<Record<string, string>>,
>(rules: Rules): HoldInvariant<keyof Rules & string> {
  return (condition, invariant, detail) => {
    if (condition) return;
    const found = detail();
    throw new InvariantError(
      invariant,
      rules[invariant] ?? "",
      typeof found === "string" ? found : JSON.stringify(found),
    );
  };
}

export type SeedRun = Readonly<{
  seed: string;
  failure: Readonly<{ kind: string; message: string }> | null;
  steps: number;
  actors: readonly string[];
  injected: readonly string[];
  outcomes: ReadonlyMap<string, number>;
  log: readonly string[];
}>;

export type SimulationTarget = Readonly<{
  command: string;
  play: (seed: string, keep?: ReadonlySet<string>) => Promise<SeedRun>;
  close: () => void;
}>;

export type FaultRates = Partial<Record<FaultKind, readonly number[]>>;

export function chooseFaults(
  random: SeededRandom,
  rates: FaultRates,
): Partial<Record<FaultKind, number>> {
  if (random.chance(0.1)) return {};
  return Object.fromEntries(
    Object.entries(rates).map(([kind, choices]) => [
      kind,
      random.pick(choices),
    ]),
  );
}

export async function playSeed(
  options: Readonly<{
    simulation: Simulation;
    report: (error: string, sinceMs: number) => void;
    play: () => Promise<void>;
    outcomes: () => ReadonlyMap<string, number>;
  }>,
): Promise<SeedRun> {
  const { simulation } = options;
  const failure = await withSimulatedGlobals(
    simulation,
    options.report,
    async () => {
      try {
        await options.play();
        return null;
      } catch (error) {
        return error instanceof InvariantError
          ? { kind: error.invariant, message: error.message }
          : { kind: "error", message: String((error as Error).stack) };
      }
    },
  );
  return {
    seed: simulation.seed,
    failure,
    steps: simulation.tick,
    actors: simulation.actors,
    injected: simulation.injected,
    outcomes: options.outcomes(),
    log: simulation.log,
  };
}

export async function withSimulatedGlobals<Value>(
  simulation: Simulation,
  report: (error: string, sinceMs: number) => void,
  use: () => Promise<Value>,
): Promise<Value> {
  const { log, info, warn, error } = console;
  const { now } = Date;
  const record = (...parts: unknown[]) => {
    const text = parts.map(String).join(" ");
    simulation.record(text);
    return text;
  };
  const fail = (...parts: unknown[]) =>
    report(record(...parts), simulation.nowMs());
  Object.assign(console, {
    log: record,
    info: record,
    warn: fail,
    error: fail,
  });
  Object.assign(Date, { now: simulation.nowMs });
  try {
    return await use();
  } finally {
    Object.assign(console, { log, info, warn, error });
    Object.assign(Date, { now });
  }
}

export async function explainFailure(
  target: SimulationTarget,
  failed: SeedRun,
): Promise<string> {
  const keep = await shrinkFailure(
    [...failed.actors, ...failed.injected],
    async (attempt) => {
      const run = await target.play(failed.seed, attempt);
      return run.failure?.kind === failed.failure?.kind
        ? [...run.actors, ...run.injected]
        : undefined;
    },
    MAX_SHRINK_RUNS,
  );
  const run = await target.play(failed.seed, new Set(keep));
  return [
    ...run.log,
    `Seed ${run.seed} failed: ${run.failure?.message ?? "not again"}`,
    `Run it again: ${target.command} --seed ${run.seed} --keep '${keep.join(",")}'`,
  ].join("\n");
}
