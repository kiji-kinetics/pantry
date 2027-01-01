import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath, URL as NodeUrl } from "node:url";

import {
  singleDatabase,
  type SingleDatabase,
} from "@kiji-kinetics/kernel/database-handles";
import {
  SimulatedWorker,
  Simulation,
  StatementLostError,
  WorkerStoppedError,
  type WorkerCall,
} from "@kiji-kinetics/std/simulation";

import { SqliteD1Database } from "../sqlite-d1";

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const simulationScript = (name: string): readonly string[] => [
  fileURLToPath(new NodeUrl("../../scripts/simulate.ts", import.meta.url)),
  name,
];

export const settle = () =>
  new Promise<void>((resolve) => setImmediate(resolve));

export function simulatedWorker(
  simulation: Simulation,
  database: DatabaseSync,
): SimulatedWorker {
  return new SimulatedWorker({
    simulation,
    database: new SqliteD1Database(database) as never,
  });
}

export function databaseOf(call: WorkerCall): SingleDatabase {
  return singleDatabase(call.database as unknown as SingleDatabase);
}

export function isInjectedFault(error: unknown): boolean {
  return (
    error instanceof StatementLostError || error instanceof WorkerStoppedError
  );
}

export type Row = Readonly<Record<string, string | number | null>>;

export class SnapshotHistory<Snapshot> {
  readonly #simulation: Simulation;
  readonly #database: DatabaseSync;
  readonly #take: (database: DatabaseSync) => Snapshot;
  readonly #snapshots: Readonly<{ tick: number; snapshot: Snapshot }>[] = [];
  #writes = -1;

  constructor(
    simulation: Simulation,
    database: DatabaseSync,
    take: (database: DatabaseSync) => Snapshot,
  ) {
    this.#simulation = simulation;
    this.#database = database;
    this.#take = take;
    this.refresh();
  }

  get writes(): number {
    return this.#writes;
  }

  get now(): Snapshot {
    this.refresh();
    return this.#last();
  }

  refresh(): Readonly<{ before: Snapshot; now: Snapshot }> | undefined {
    const row = this.#database
      .prepare("SELECT total_changes() AS writes")
      .get();
    const writes = Number(row?.writes);
    if (writes === this.#writes) return undefined;
    this.#writes = writes;
    const now = this.#take(this.#database);
    const before = this.#snapshots.at(-1)?.snapshot ?? now;
    this.#snapshots.push({ tick: this.#simulation.tick, snapshot: now });
    return { before, now };
  }

  since(tick: number): readonly Snapshot[] {
    this.refresh();
    const first = this.#snapshots.findLastIndex((taken) => taken.tick <= tick);
    return this.#snapshots
      .slice(Math.max(0, first))
      .map(({ snapshot }) => snapshot);
  }

  #last(): Snapshot {
    const last = this.#snapshots.at(-1);
    if (last === undefined) throw new Error("A history starts with a snapshot");
    return last.snapshot;
  }
}
