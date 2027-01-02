import {
  DAY,
  simulationTarget,
  type SimulationTarget,
} from "@kiji-kinetics/std/simulation";

import { WORKER_FAULTS } from "../support";
import { startWorkload } from "./actors";
import { PayoutLedger } from "./ledger";
import { openPayoutsWorld } from "./world";

const START = Date.parse("2027-09-06T00:00:00Z");
const FAULTY_DAYS = 8;
const HEALED_DAYS = 36;

export const openSimulation = async (): Promise<SimulationTarget> =>
  simulationTarget({
    command: "pnpm platform:simulate payouts",
    startAtMs: START,
    faults: WORKER_FAULTS,
    open: async (simulation) => {
      const world = await openPayoutsWorld(simulation);
      const ledger = new PayoutLedger(world);
      return {
        healsAtMs: START + FAULTY_DAYS * DAY,
        endsAtMs: START + HEALED_DAYS * DAY,
        start: () => startWorkload(world, ledger),
        afterStep: () => ledger.afterStep(),
        converged: () => ledger.converged(),
        report: (warning) => ledger.unexpected.push(warning),
        outcomes: () => outcomesOf(world.database),
        close: () => world.database.close(),
      };
    },
  });

function outcomesOf(
  database: Awaited<ReturnType<typeof openPayoutsWorld>>["database"],
): ReadonlyMap<string, number> {
  return new Map(
    database
      .prepare(
        `SELECT 'payout ' || state_kind AS state, COUNT(*) AS amount
         FROM supplier_payout GROUP BY state_kind
         UNION ALL
         SELECT 'payable ' || lifecycle, COUNT(*)
         FROM supplier_payable GROUP BY lifecycle
         UNION ALL
         SELECT 'report ' || status, COUNT(*)
         FROM supplier_payout_event GROUP BY status`,
      )
      .all()
      .map(({ state, amount }) => [String(state), Number(amount)]),
  );
}
