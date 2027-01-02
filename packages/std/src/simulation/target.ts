import { withSimulatedGlobals } from "./globals.ts";
import { SeededRandom } from "./random.ts";
import { shrinkFailure } from "./shrink.ts";
import { Simulation, type FaultKind } from "./simulation.ts";

const MAX_SHRINK_RUNS = 120;
const MAX_STEPS = 60_000;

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

const FAULTS = {
  message: ["drop_request", "drop_reply", "delay", "duplicate"],
  crash: ["crash_before_commit", "crash_after_commit", "crash_after_send"],
  statement: ["statement_lost", "statement_unanswered"],
} as const satisfies Record<string, readonly FaultKind[]>;

export type FaultChoices = Partial<
  Record<keyof typeof FAULTS, readonly number[]>
>;

export type SimulatedRun = Readonly<{
  healsAtMs: number;
  endsAtMs: number;
  start: () => void;
  afterStep: () => void;
  converged: (until: (atMs: number) => Promise<void>) => void | Promise<void>;
  report: (warning: string, sinceMs: number) => void;
  outcomes: () => ReadonlyMap<string, number>;
  close: () => void;
}>;

export function simulationTarget(
  options: Readonly<{
    command: string;
    startAtMs: number | ((seed: string) => number);
    faults: FaultChoices;
    open: (simulation: Simulation) => SimulatedRun | Promise<SimulatedRun>;
    close?: () => void;
  }>,
): SimulationTarget {
  const { command, startAtMs, faults, open, close = () => undefined } = options;
  return {
    command,
    close,
    play: (seed, keep) => {
      const simulation = new Simulation({
        seed,
        keep,
        startAtMs: typeof startAtMs === "number" ? startAtMs : startAtMs(seed),
        faultRates: chooseFaults(new SeededRandom(`${seed}/faults`), faults),
      });
      let report: SimulatedRun["report"] = (warning) =>
        simulation.fail(new Error(warning));
      return withSimulatedGlobals(
        simulation,
        (warning, sinceMs) => report(warning, sinceMs),
        async () => {
          const run = await open(simulation);
          report = run.report;
          try {
            const failure = await playRun(simulation, run);
            return {
              seed,
              failure,
              steps: simulation.tick,
              actors: simulation.actors,
              injected: simulation.injected,
              outcomes: run.outcomes(),
              log: simulation.log,
            };
          } finally {
            run.close();
          }
        },
      );
    },
  };
}

function chooseFaults(
  random: SeededRandom,
  choices: FaultChoices,
): Partial<Record<FaultKind, number>> {
  if (random.chance(0.1)) return {};
  return Object.fromEntries(
    Object.entries(FAULTS).flatMap(([group, kinds]) => {
      const rates = choices[group as keyof typeof FAULTS];
      return rates === undefined
        ? []
        : kinds.map((kind) => [kind, random.pick(rates)]);
    }),
  );
}

async function playRun(
  simulation: Simulation,
  run: SimulatedRun,
): Promise<SeedRun["failure"]> {
  const until = (atMs: number) =>
    simulation.run({
      untilMs: atMs,
      maxSteps: MAX_STEPS,
      afterStep: run.afterStep,
    });
  try {
    run.start();
    await until(run.healsAtMs);
    simulation.heal();
    await until(run.endsAtMs);
    await run.converged(until);
    return null;
  } catch (error) {
    return error instanceof InvariantError
      ? { kind: error.invariant, message: error.message }
      : { kind: "error", message: String((error as Error).stack) };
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
