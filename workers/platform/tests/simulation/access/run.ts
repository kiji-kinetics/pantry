import {
  DAY,
  HOUR,
  MINUTE,
  simulationTarget,
  type SimulationTarget,
} from "@kiji-kinetics/std/simulation";

import { WORKER_FAULTS } from "../support";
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

export const openSimulation = async (): Promise<SimulationTarget> =>
  simulationTarget({
    command: "pnpm platform:simulate access",
    startAtMs: START,
    faults: WORKER_FAULTS,
    open: async (simulation) => {
      const world = await openAccessWorld(simulation);
      const ledger = new AccessLedger(world);
      return {
        healsAtMs: START + FAULTY_DAYS * DAY,
        endsAtMs: START + HEALED_DAYS * DAY,
        start: () => startWorkload(world, ledger),
        afterStep: () => ledger.afterStep(),
        converged: () => ledger.converged(),
        report: (warning) => ledger.report(warning),
        outcomes: () => ledger.outcomes,
        close: () => closeAccessWorld(world),
      };
    },
  });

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
        run({ ...actor, world, shop, ledger, rushMs: 2 * HOUR }),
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
        run({
          ...simulation.actor(name),
          world,
          shop,
          ledger,
          rushMs: 30 * MINUTE,
        }),
      );
    }
  }
}
