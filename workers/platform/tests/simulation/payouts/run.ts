import {
  SeededRandom,
  Simulation,
  chooseFaults,
  playSeed,
  type FaultRates,
  type SimulationTarget,
} from "@kiji-kinetics/std/simulation";

import { DAY, settle } from "../support";
import { startWorkload } from "./actors";
import { PayoutLedger } from "./ledger";
import { openPayoutsWorld } from "./world";

const START = Date.parse("2027-09-06T00:00:00Z");
const FAULTY_DAYS = 8;
const HEALED_DAYS = 36;
const MAX_STEPS = 60_000;

const MESSAGE_RATES = [0, 0, 0.02, 0.1, 0.2];
const WORKER_RATES = [0, 0, 0.005, 0.02, 0.05];
const RATES: FaultRates = {
  drop_request: MESSAGE_RATES,
  drop_reply: MESSAGE_RATES,
  delay: MESSAGE_RATES,
  duplicate: MESSAGE_RATES,
  crash_before_commit: WORKER_RATES,
  crash_after_commit: WORKER_RATES,
  crash_after_send: WORKER_RATES,
  statement_lost: WORKER_RATES,
  statement_unanswered: WORKER_RATES,
};

export async function openSimulation(): Promise<SimulationTarget> {
  return {
    command: "pnpm platform:simulate payouts",
    play: async (seed, keep) => {
      const simulation = new Simulation({
        seed,
        startAtMs: START,
        settle,
        keep,
        faultRates: chooseFaults(new SeededRandom(`${seed}/faults`), RATES),
      });
      const world = await openPayoutsWorld(simulation);
      const ledger = new PayoutLedger(world);
      try {
        return await playSeed({
          simulation,
          report: (error) => ledger.unexpected.push(error),
          outcomes: () => outcomesOf(world.database),
          play: async () => {
            const until = (days: number) =>
              simulation.run({
                untilMs: START + days * DAY,
                maxSteps: MAX_STEPS,
                afterStep: () => ledger.afterStep(),
              });
            startWorkload(world, ledger);
            await until(FAULTY_DAYS);
            simulation.heal();
            await until(HEALED_DAYS);
            ledger.converged();
          },
        });
      } finally {
        world.database.close();
      }
    },
    close: () => undefined,
  };
}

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
