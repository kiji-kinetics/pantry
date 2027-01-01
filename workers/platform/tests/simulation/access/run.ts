import {
  SeededRandom,
  Simulation,
  chooseFaults,
  playSeed,
  type FaultRates,
  type SimulationTarget,
} from "@kiji-kinetics/std/simulation";

import { DAY, HOUR, settle, withSimulatedPlatform } from "../support";
import {
  activateShop,
  administer,
  applyDefaults,
  chooseApprovers,
  disturbShop,
  keepConsole,
  manageMembers,
  openChannels,
  reconcile,
} from "./changes";
import { AccessLedger, type Worker } from "./ledger";
import { keepSessions, takeTurns } from "./turns";
import { closeAccessWorld, openAccessWorld, type AccessWorld } from "./world";

const START = Date.parse("2027-09-06T00:00:00Z");
const FAULTY_DAYS = 3;
const HEALED_DAYS = 5;
const MAX_STEPS = 60_000;
const RUSH_MS = 2 * HOUR;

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
    command: "pnpm platform:simulate access",
    play: async (seed, keep) => {
      const simulation = new Simulation({
        seed,
        startAtMs: START,
        settle,
        keep,
        faultRates: chooseFaults(new SeededRandom(`${seed}/faults`), RATES),
      });
      return withSimulatedPlatform(simulation, async () => {
        const world = await openAccessWorld(simulation);
        const ledger = new AccessLedger(world);
        try {
          return await playSeed({
            simulation,
            report: (warning) => ledger.report(warning),
            outcomes: () => ledger.outcomes,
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
          closeAccessWorld(world);
        }
      });
    },
    close: () => undefined,
  };
}

function startWorkload(world: AccessWorld, ledger: AccessLedger): void {
  const { simulation } = world;
  for (const shop of world.shops) {
    const shape = simulation.random(`shape of ${shop.name}`);
    const start = (
      kind: string,
      amount: number,
      run: (worker: Worker) => Promise<void>,
    ) =>
      simulation.start(`${shop.name}_${kind}`, amount, DAY, (actor) =>
        run({ ...actor, world, shop, ledger, rushMs: RUSH_MS }),
      );
    start("admin", shape.between(1, 3), administer);
    start("defaults", 1, applyDefaults);
    start("members", shape.between(1, 2), manageMembers);
    start("console", 1, keepConsole);
    start("channels", 1, openChannels);
    start("approver", 1, chooseApprovers);
    start("trouble", 1, disturbShop);
    start("asker", shape.between(3, 5), takeTurns);
    start("session", 2, keepSessions);
    for (const [kind, run] of [
      ["cron", reconcile],
      ["activation", activateShop],
    ] as const) {
      const name = `${shop.name}_${kind}`;
      simulation.spawn(name, () =>
        run({ name, random: simulation.random(name), world, shop, ledger }),
      );
    }
  }
}
