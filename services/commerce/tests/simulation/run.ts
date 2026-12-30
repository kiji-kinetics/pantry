import type { CommerceMutationReceiptV1 } from "@kiji-kinetics/commerce-client";
import {
  FAULT_KINDS,
  shrinkFailure,
  type FaultKind,
  type SeededRandom,
} from "@kiji-kinetics/std/simulation";

import { DAY } from "../komoju-desk.ts";
import { startWorkload } from "./actors.ts";
import {
  CafeInvariants,
  InvariantError,
  type InvariantName,
} from "./invariants.ts";
import {
  withSimulatedCafe,
  type CafeTemplate,
  type SimulatedCafe,
} from "./world.ts";

const FAULTY_DAYS = 4;
const HEALED_DAYS = 45;
const IDLE_DAYS = 3;
const MAX_STEPS = 60_000;
const MAX_SHRINK_RUNS = 120;
const BACKGROUND_FAILURE =
  /^commerce\.(alarm_delivery|due_work|due_work_pass)_failed/u;

export type SeedRun = Readonly<{
  seed: string;
  failure: Readonly<{ kind: InvariantName | "error"; message: string }> | null;
  steps: number;
  actors: readonly string[];
  injected: readonly string[];
  refusals: ReadonlyMap<string, number>;
  outcomes: ReadonlyMap<string, number>;
  log: readonly string[];
}>;

function chooseFaults(
  random: SeededRandom,
): Partial<Record<FaultKind, number>> {
  if (random.chance(0.1)) return {};
  return Object.fromEntries(
    FAULT_KINDS.map((kind) => {
      const rates = kind.startsWith("crash")
        ? [0, 0, 0.01, 0.05]
        : [0, 0, 0.02, 0.1, 0.25];
      return [kind, random.pick(rates)];
    }),
  );
}

export async function runSeed(
  template: CafeTemplate,
  seed: string,
  keep?: ReadonlySet<string>,
): Promise<SeedRun> {
  let actors: readonly string[] = [];
  let refusals: ReadonlyMap<string, number> = new Map();
  return withSimulatedCafe(template, { seed, keep }, chooseFaults, (cafe) =>
    withRecordedConsole(cafe, async (failures) => {
      const { simulation } = cafe;
      const invariants = new CafeInvariants(cafe);
      const check = () => {
        const failed = failures[0];
        if (failed !== undefined)
          throw new InvariantError("no_failed_background_work", failed);
        const broken = cafe.internalErrors[0];
        if (broken !== undefined)
          throw new InvariantError("no_internal_error", broken);
        invariants.afterStep();
      };
      const until = (days: number) =>
        simulation.run({
          untilMs: template.startAtMs + days * DAY,
          maxSteps: MAX_STEPS,
          afterStep: check,
        });
      let failure: SeedRun["failure"] = null;
      try {
        const started = startWorkload(cafe);
        ({ actors } = started);
        ({ refusals } = started.workload);
        await until(FAULTY_DAYS);
        simulation.heal();
        await until(HEALED_DAYS);
        invariants.converged();
        const writes = invariants.writes();
        const { alarms } = cafe.object;
        await until(HEALED_DAYS + IDLE_DAYS);
        if (invariants.writes() !== writes || cafe.object.alarms !== alarms)
          throw new InvariantError(
            "idle_costs_nothing",
            `${invariants.writes() - writes} writes, ${cafe.object.alarms - alarms} alarms`,
          );
        simulation.spawn("the repeats", async () => {
          for (const { key, receipt, send } of started.workload.applied) {
            const repeated = await send();
            const same =
              repeated.ok &&
              repeated.value.outcome === "replayed" &&
              isReceiptOf(receipt, repeated.value.receipt);
            if (!same || invariants.writes() !== writes)
              throw new InvariantError(
                "repeat_changes_nothing",
                JSON.stringify({
                  key,
                  writes: invariants.writes() - writes,
                  receipt,
                  repeated,
                }),
              );
          }
        });
        await until(HEALED_DAYS + IDLE_DAYS + 1);
      } catch (error) {
        failure =
          error instanceof InvariantError
            ? { kind: error.invariant, message: error.message }
            : { kind: "error", message: String((error as Error).stack) };
      }
      return {
        seed,
        failure,
        steps: simulation.tick,
        actors,
        injected: simulation.injected,
        refusals,
        outcomes: countOutcomes(cafe),
        log: simulation.log,
      };
    }),
  );
}

function isReceiptOf(
  first: CommerceMutationReceiptV1,
  repeated: CommerceMutationReceiptV1,
): boolean {
  if (JSON.stringify(first) === JSON.stringify(repeated)) return true;
  const { resource } = repeated;
  return (
    resource.kind === "refund_attempt" &&
    first.resource.kind === "refund_attempt" &&
    first.effectId === repeated.effectId &&
    first.resource.id === resource.id &&
    first.resource.revision < resource.revision
  );
}

export async function shrinkSeed(
  template: CafeTemplate,
  failed: SeedRun,
): Promise<Readonly<{ keep: readonly string[]; run: SeedRun }>> {
  const keep = await shrinkFailure(
    [...failed.actors, ...failed.injected],
    async (attempt) => {
      const run = await runSeed(template, failed.seed, attempt);
      return run.failure?.kind === failed.failure?.kind
        ? [...run.actors, ...run.injected]
        : undefined;
    },
    MAX_SHRINK_RUNS,
  );
  return { keep, run: await runSeed(template, failed.seed, new Set(keep)) };
}

export function describeFailure({
  keep,
  run,
}: Awaited<ReturnType<typeof shrinkSeed>>): string {
  return [
    ...run.log,
    `Seed ${run.seed} failed: ${run.failure?.message ?? "not again"}`,
    `Run it again: pnpm commerce:simulate --seed ${run.seed} --keep '${keep.join(",")}'`,
  ].join("\n");
}

function countOutcomes(cafe: SimulatedCafe): ReadonlyMap<string, number> {
  const counted = new Map<string, number>();
  for (const [name, table] of [
    ["order", "commerce_order"],
    ["payment", "payment"],
    ["attempt", "checkout_payment_attempt"],
    ["refund", "refund_attempt"],
    ["unplaced", "checkout_capture_unplaced"],
    ["allocation", "inventory_allocation"],
    ["fulfillment", "fulfillment"],
  ] as const)
    for (const row of cafe.database
      .prepare(
        `SELECT lifecycle_state AS state, COUNT(*) AS amount
         FROM ${table} GROUP BY lifecycle_state`,
      )
      .all())
      counted.set(`${name} ${String(row.state)}`, Number(row.amount));
  return counted;
}

async function withRecordedConsole<Value>(
  cafe: SimulatedCafe,
  use: (failures: readonly string[]) => Promise<Value>,
): Promise<Value> {
  const failures: string[] = [];
  const { log, warn } = console;
  const record = (...parts: unknown[]) => {
    const text = parts.map(String).join(" ");
    cafe.simulation.record(text);
    if (BACKGROUND_FAILURE.test(text)) failures.push(text);
  };
  console.log = record;
  console.warn = record;
  try {
    return await use(failures);
  } finally {
    console.log = log;
    console.warn = warn;
  }
}
