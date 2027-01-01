import type { CommerceMutationReceiptV1 } from "@kiji-kinetics/commerce-client";
import {
  playSeed,
  type FaultRates,
  type SimulationTarget,
} from "@kiji-kinetics/std/simulation";

import { DAY } from "../komoju-desk.ts";
import { startWorkload } from "./actors.ts";
import { CafeInvariants, hold } from "./invariants.ts";
import {
  createCafeTemplate,
  removeCafeTemplate,
  withSimulatedCafe,
  type SimulatedCafe,
} from "./world.ts";

const FAULTY_DAYS = 4;
const HEALED_DAYS = 45;
const IDLE_DAYS = 3;
const MAX_STEPS = 60_000;

const MESSAGE_RATES = [0, 0, 0.02, 0.1, 0.25];
const CRASH_RATES = [0, 0, 0.01, 0.05];
const RATES: FaultRates = {
  drop_request: MESSAGE_RATES,
  drop_reply: MESSAGE_RATES,
  delay: MESSAGE_RATES,
  duplicate: MESSAGE_RATES,
  crash_before_commit: CRASH_RATES,
  crash_after_commit: CRASH_RATES,
  crash_after_send: CRASH_RATES,
};

export async function openOrdersSimulation(): Promise<SimulationTarget> {
  const template = await createCafeTemplate();
  return {
    command: "pnpm commerce:simulate",
    play: (seed, keep) =>
      withSimulatedCafe(template, { seed, keep }, RATES, (cafe) =>
        playSeed({
          simulation: cafe.simulation,
          report: cafe.report,
          play: () => play(cafe, template.startAtMs),
          outcomes: () => countOutcomes(cafe),
        }),
      ),
    close: () => removeCafeTemplate(template),
  };
}

async function play(cafe: SimulatedCafe, startAtMs: number): Promise<void> {
  const { simulation } = cafe;
  const invariants = new CafeInvariants(cafe);
  const until = (days: number) =>
    simulation.run({
      untilMs: startAtMs + days * DAY,
      maxSteps: MAX_STEPS,
      afterStep: () => invariants.afterStep(),
    });
  const { applied } = startWorkload(cafe);
  await until(FAULTY_DAYS);
  simulation.heal();
  await until(HEALED_DAYS);
  invariants.converged();
  const writes = invariants.writes();
  const { alarms } = cafe.object;
  await until(HEALED_DAYS + IDLE_DAYS);
  hold(
    invariants.writes() === writes && cafe.object.alarms === alarms,
    "idle_costs_nothing",
    () =>
      `${invariants.writes() - writes} writes, ${cafe.object.alarms - alarms} alarms`,
  );
  simulation.spawn("the repeats", async () => {
    for (const { key, receipt, send } of applied) {
      const repeated = await send();
      const same =
        repeated.ok &&
        repeated.value.outcome === "replayed" &&
        isReceiptOf(receipt, repeated.value.receipt);
      hold(
        same && invariants.writes() === writes,
        "repeat_changes_nothing",
        () => ({
          key,
          writes: invariants.writes() - writes,
          receipt,
          repeated,
        }),
      );
    }
  });
  await until(HEALED_DAYS + IDLE_DAYS + 1);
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
