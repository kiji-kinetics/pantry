import type { SeededRandom } from "./random.ts";
import type { SimulatedActor } from "./simulation.ts";
import {
  isInjectedFault,
  type SimulatedWorker,
  type WorkerCall,
} from "./worker.ts";

const ATTEMPTS = 4;
const LONGEST_RETRY_MS = 20_000;
const LONGEST_LATENESS_MS = 2_000;

type RushingActor = SimulatedActor & Readonly<{ rushMs?: number }>;

export type WorkerCaller<Database> = RushingActor &
  Readonly<{ world: Readonly<{ worker: SimulatedWorker<Database> }> }>;

type WorkerTask<Database, Answer> = (
  database: Database,
  call: WorkerCall<Database>,
) => Promise<Answer>;

export async function send<Database, Answer>(
  { simulation, name, world }: WorkerCaller<Database>,
  what: string,
  work: WorkerTask<Database, Answer>,
): Promise<Answer | undefined> {
  try {
    return await simulation.request(name, () =>
      world.worker.run(`worker ${name}`, async (call) => {
        try {
          return await work(call.database, call);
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

export async function ask<Database, Answer>(
  caller: WorkerCaller<Database>,
  what: string,
  work: WorkerTask<Database, Answer>,
): Promise<Answer | undefined> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const answer = await send(caller, what, work);
    if (answer !== undefined) return answer;
    await pause(caller, LONGEST_RETRY_MS);
  }
  return undefined;
}

export async function oneOrTwo(
  { random }: SimulatedActor,
  act: () => Promise<unknown>,
): Promise<void> {
  await Promise.all(random.chance(0.3) ? [act(), act()] : [act()]);
}

export function pause(
  { simulation, name, random, rushMs = Infinity }: RushingActor,
  longestMs: number,
): Promise<void> {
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
  rushMs: number,
): number {
  const rush = Math.ceil((nowMs + waitMs) / rushMs) * rushMs;
  return rush - nowMs + random.between(0, LONGEST_LATENESS_MS);
}
