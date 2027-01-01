import {
  SeededRandom,
  Simulation,
  chooseFaults,
  playSeed,
  type FaultRates,
  type SimulationTarget,
} from "@kiji-kinetics/std/simulation";

import { DAY, HOUR, settle } from "../support";
import {
  ORGANISATION,
  PLATFORM,
  executionsIn,
  mayExpire,
  openIn,
} from "./code-mode";
import { startEvaluations } from "./evaluators";
import {
  operatePlatform,
  runCodeModeTurns,
  spendMoney,
  suspendBakery,
} from "./executions";
import { hold } from "./judge";
import { runSession } from "./runs";
import {
  openBudgetsWorld,
  planWorld,
  type Bakery,
  type BudgetsWorld,
  type Governor,
} from "./world";

const HEALED_MS = 2 * HOUR;
const MAX_STEPS = 60_000;

const RATES_OF_MESSAGES = [0, 0, 0.01, 0.05, 0.1];
const RATES_OF_CRASHES = [0, 0, 0.005, 0.02, 0.05];
const RATES: FaultRates = {
  drop_request: RATES_OF_MESSAGES,
  drop_reply: RATES_OF_MESSAGES,
  delay: RATES_OF_MESSAGES,
  duplicate: RATES_OF_MESSAGES,
  crash_before_commit: RATES_OF_CRASHES,
  crash_after_commit: RATES_OF_CRASHES,
  crash_after_send: RATES_OF_CRASHES,
};

export async function openSimulation(): Promise<SimulationTarget> {
  return {
    command: "pnpm platform:simulate budgets",
    play: async (seed, keep) => {
      const plan = planWorld(new SeededRandom(`${seed}/plan`));
      const simulation = new Simulation({
        seed,
        startAtMs: plan.startAtMs,
        settle,
        keep,
        faultRates: chooseFaults(new SeededRandom(`${seed}/faults`), RATES),
      });
      const world = openBudgetsWorld(simulation, plan);
      const unexpected: unknown[] = [];
      try {
        return await playSeed({
          simulation,
          report: (error) => unexpected.push(error),
          outcomes: () => outcomesOf(world),
          play: async () => {
            const until = (atMs: number) =>
              simulation.run({
                untilMs: atMs,
                maxSteps: MAX_STEPS,
                afterStep: () => afterStep(world),
              });
            startWorkload(world);
            const healsAtMs = plan.startAtMs + plan.days * DAY;
            await until(healsAtMs);
            simulation.heal();
            await until(healsAtMs + HEALED_MS);
            converged(world);
            hold(unexpected.length === 0, "no_surprise", () => unexpected);
          },
        });
      } finally {
        for (const { database } of world.ledgers) database.close();
      }
    },
    close: () => undefined,
  };
}

function startWorkload(world: BudgetsWorld): void {
  const { simulation } = world;
  const random = simulation.random("workload");
  if (world.isSpending) {
    for (const bakery of world.bakeries)
      simulation.start(`${bakery.name}/spender`, 1, HOUR, (actor) =>
        spendMoney(world, bakery, actor),
      );
    return;
  }
  for (const bakery of world.bakeries) {
    startEvaluations(world, bakery);
    if (random.chance(0.25))
      simulation.start(`${bakery.name}/lawyer`, 1, HOUR, (actor) =>
        suspendBakery(world, bakery, actor),
      );
  }
  for (const session of world.sessions) {
    simulation.start(`${session.name}/turns`, 1, HOUR, (actor) =>
      runCodeModeTurns(world, session, actor),
    );
    simulation.start(`${session.name}/runs`, 1, HOUR, (actor) =>
      runSession(world, session, actor),
    );
  }
  if (random.chance(0.4))
    simulation.start("operator", 1, HOUR, (actor) =>
      operatePlatform(world, actor),
    );
}

const codeModeLedgers = ({ governor, bakeries }: BudgetsWorld) =>
  [
    [PLATFORM, governor],
    ...bakeries.map((bakery) => [ORGANISATION, bakery] as const),
  ] as readonly (readonly [
    typeof PLATFORM | typeof ORGANISATION,
    Governor | Bakery,
  ])[];

function afterStep(world: BudgetsWorld): void {
  for (const { judge } of world.ledgers) judge.afterStep(mayExpire);
  for (const [kind, { name, judge, object }] of codeModeLedgers(world)) {
    const endsAt = openIn(kind, judge.entries).map((row) =>
      Number(row.lease_expires_at),
    );
    const { alarmAtMs } = object.memory();
    hold(
      endsAt.length === 0
        ? alarmAtMs === null || alarmAtMs <= world.simulation.nowMs()
        : alarmAtMs !== null && alarmAtMs <= Math.min(...endsAt),
      "armed_alarm",
      () => ({ name, endsAt, alarmAtMs }),
    );
  }
}

function converged(world: BudgetsWorld): void {
  for (const [kind, { name, judge, object }] of codeModeLedgers(world)) {
    const open = openIn(kind, judge.entries);
    hold(
      open.length === 0 && object.memory().alarmAtMs === null,
      "nothing_held",
      () => ({ name, open, alarmAtMs: object.memory().alarmAtMs }),
    );
  }
  const admitted = new Map(
    executionsIn(PLATFORM, world.governor.judge.entries).map((row) => [
      row.execution_id,
      row,
    ]),
  );
  for (const { judge } of world.bakeries)
    for (const row of executionsIn(ORGANISATION, judge.entries)) {
      const platform = admitted.get(row.execution_id ?? null);
      hold(
        platform !== undefined &&
          platform.organisation_id === row.organisation_id &&
          platform.reserved_cost_micros === row.reserved_cost_micros,
        "platform_first",
        () => ({ row, platform }),
      );
      hold(
        !["settled", "reconciled"].includes(String(platform?.state)) ||
          [
            "receipt_id",
            "receipt_digest",
            "actual_cost_micros",
            "outcome",
          ].every((column) => platform?.[column] === row[column]),
        "same_receipt",
        () => ({ row, platform }),
      );
    }
}

function outcomesOf(world: BudgetsWorld): ReadonlyMap<string, number> {
  const outcomes = new Map<string, number>();
  const count = (name: string, amount = 1) =>
    outcomes.set(name, (outcomes.get(name) ?? 0) + amount);
  for (const { judge } of world.ledgers) {
    for (const [code, amount] of judge.refused)
      count(`refused ${code}`, amount);
    for (const [key, row] of judge.entries) {
      const table = key.slice(0, key.indexOf("/"));
      const state = row.state ?? row.kind;
      if (state !== undefined) count(`${table} ${state}`);
    }
  }
  return outcomes;
}
