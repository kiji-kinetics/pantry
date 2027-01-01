import type { SingleDatabase } from "@kiji-kinetics/kernel/database-handles";
import type {
  SeededRandom,
  SimulatedActor,
  SimulatedWorker,
  Simulation,
  WorkerCall,
} from "@kiji-kinetics/std/simulation";

import { MINUTE, databaseOf, isInjectedFault } from "./support";

const ATTEMPTS = 4;
const RUSH_MS = 30 * MINUTE;

export type Caller = SimulatedActor &
  Readonly<{
    world: Readonly<{ simulation: Simulation; worker: SimulatedWorker }>;
    rushMs?: number;
  }>;

export async function send<Answer>(
  caller: Caller,
  what: string,
  work: (db: SingleDatabase, call: WorkerCall) => Promise<Answer>,
): Promise<Answer | undefined> {
  const { world, name } = caller;
  const { simulation } = world;
  try {
    return await simulation.request(name, () =>
      world.worker.run(`worker ${name}`, async (call) => {
        try {
          return await work(databaseOf(call), call);
        } catch (error) {
          if (!isInjectedFault(error)) simulation.fail(error);
          throw error;
        }
      }),
    );
  } catch (error) {
    simulation.record(`${name}: ${what} got ${String(error)}`);
    return undefined;
  }
}

export async function ask<Answer>(
  caller: Caller,
  what: string,
  work: (db: SingleDatabase, call: WorkerCall) => Promise<Answer>,
): Promise<Answer | undefined> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const answer = await send(caller, what, work);
    if (answer !== undefined) return answer;
    await pause(caller, 20_000);
  }
  return undefined;
}

export async function oneOrTwo(
  { random }: Caller,
  act: () => Promise<unknown>,
): Promise<void> {
  await Promise.all(random.chance(0.3) ? [act(), act()] : [act()]);
}

export function pause(
  { world, name, random, rushMs = RUSH_MS }: Caller,
  longestMs: number,
) {
  const { simulation } = world;
  const waitMs = random.between(100, longestMs);
  return simulation.sleep(
    longestMs > rushMs
      ? untilRush(simulation.nowMs(), waitMs, random, rushMs)
      : waitMs,
    `${name} goes on`,
  );
}

export function untilRush(
  nowMs: number,
  waitMs: number,
  random: SeededRandom,
  rushMs = RUSH_MS,
): number {
  const rush = Math.ceil((nowMs + waitMs) / rushMs) * rushMs;
  return rush - nowMs + random.between(0, 2_000);
}
