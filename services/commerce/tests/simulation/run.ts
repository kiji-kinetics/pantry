import type { CommerceMutationReceiptV1 } from "@kiji-kinetics/commerce-client";
import {
  simulationTarget,
  type FaultChoices,
  type SimulationTarget,
} from "@kiji-kinetics/std/simulation";

import { DAY } from "../komoju-desk.ts";
import { startWorkload, type Workload } from "./actors.ts";
import { CafeInvariants, hold } from "./invariants.ts";
import {
  createCafeTemplate,
  openSimulatedCafe,
  removeCafeTemplate,
  type SimulatedCafe,
} from "./world.ts";

const FAULTY_DAYS = 4;
const HEALED_DAYS = 45;
const IDLE_DAYS = 3;

const FAULTS: FaultChoices = {
  message: [0, 0, 0.02, 0.1, 0.25],
  crash: [0, 0, 0.01, 0.05],
};

export async function openOrdersSimulation(): Promise<SimulationTarget> {
  const template = await createCafeTemplate();
  const { startAtMs } = template;
  return simulationTarget({
    command: "pnpm commerce:simulate",
    startAtMs,
    faults: FAULTS,
    open: (simulation) => {
      const { cafe, close } = openSimulatedCafe(template, simulation);
      const invariants = new CafeInvariants(cafe);
      let applied: Workload["applied"] = [];
      return {
        healsAtMs: startAtMs + FAULTY_DAYS * DAY,
        endsAtMs: startAtMs + HEALED_DAYS * DAY,
        start: () => {
          ({ applied } = startWorkload(cafe));
        },
        afterStep: () => invariants.afterStep(),
        converged: async (until) => {
          invariants.converged();
          await staysIdle(cafe, invariants, applied, (days) =>
            until(startAtMs + (HEALED_DAYS + days) * DAY),
          );
        },
        report: cafe.report,
        outcomes: () => countOutcomes(cafe),
        close,
      };
    },
    close: () => removeCafeTemplate(template),
  });
}

async function staysIdle(
  { simulation, object }: SimulatedCafe,
  invariants: CafeInvariants,
  applied: Workload["applied"],
  waitUntil: (days: number) => Promise<void>,
): Promise<void> {
  const writes = invariants.writes();
  const { alarms } = object;
  await waitUntil(IDLE_DAYS);
  hold(
    invariants.writes() === writes && object.alarms === alarms,
    "idle_costs_nothing",
    () =>
      `${invariants.writes() - writes} writes, ${object.alarms - alarms} alarms`,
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
  await waitUntil(IDLE_DAYS + 1);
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
