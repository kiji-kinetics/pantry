import { createHash } from "node:crypto";
import type { DatabaseSync, StatementSync } from "node:sqlite";
import { fileURLToPath, URL as NodeUrl } from "node:url";

import {
  singleDatabase,
  type SingleDatabase,
} from "@kiji-kinetics/kernel/database-handles";
import {
  LostMessageError,
  SimulatedWorker,
  Simulation,
  StatementLostError,
  withSimulatedGlobals,
  WorkerStoppedError,
  type WorkerCall,
} from "@kiji-kinetics/std/simulation";

import { singleDatabaseSchema } from "../../scripts/single-database-schema.mjs";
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

export const PLATFORM_SCHEMA = singleDatabaseSchema();

export const isLostCall = (error: unknown): boolean =>
  error instanceof LostMessageError || isInjectedFault(error);

export type Row = Readonly<Record<string, string | number | null>>;

export function insertRow(
  database: DatabaseSync,
  table: string,
  values: Row,
): void {
  const columns = Object.keys(values);
  database
    .prepare(
      `INSERT INTO ${table} (${columns.join(", ")})
       VALUES (${columns.map(() => "?").join(", ")})`,
    )
    .run(...Object.values(values));
}

export async function withSimulatedPlatform<Value>(
  simulation: Simulation,
  use: () => Promise<Value>,
): Promise<Value> {
  const random = simulation.random("random ids");
  const { randomUUID } = crypto;
  const { digest } = SubtleCrypto.prototype;
  Object.assign(crypto, {
    randomUUID: () =>
      "00000000-0000-4000-8000-000000000000".replace(/0/gu, () =>
        random.between(0, 15).toString(16),
      ),
  });
  Object.assign(SubtleCrypto.prototype, {
    digest: (_algorithm: string, data: Uint8Array) =>
      Promise.resolve(
        new Uint8Array(createHash("sha256").update(data).digest()).buffer,
      ),
  });
  try {
    return await withSimulatedGlobals(
      simulation,
      (warning) => simulation.fail(new Error(warning)),
      use,
    );
  } finally {
    Object.assign(crypto, { randomUUID });
    Object.assign(SubtleCrypto.prototype, { digest });
  }
}

export class SnapshotHistory<Snapshot> {
  readonly #simulation: Simulation;
  readonly #database: DatabaseSync;
  readonly #countWrites: StatementSync;
  readonly #take: (database: DatabaseSync) => Snapshot;
  readonly #snapshots: Readonly<{ tick: number; snapshot: Snapshot }>[] = [];
  #writes = -1;
  #checked: Snapshot;

  constructor(
    simulation: Simulation,
    database: DatabaseSync,
    take: (database: DatabaseSync) => Snapshot,
  ) {
    this.#simulation = simulation;
    this.#database = database;
    this.#countWrites = database.prepare("SELECT total_changes() AS writes");
    this.#take = take;
    this.#checked = this.now;
  }

  get writes(): number {
    return this.#writes;
  }

  get now(): Snapshot {
    this.#read();
    const last = this.#snapshots.at(-1);
    if (last === undefined) throw new Error("A history starts with a snapshot");
    return last.snapshot;
  }

  takeChange(): Readonly<{ before: Snapshot; now: Snapshot }> | undefined {
    const before = this.#checked;
    const now = this.now;
    this.#checked = now;
    return before === now ? undefined : { before, now };
  }

  since(tick: number): readonly Snapshot[] {
    this.#read();
    const first = this.#snapshots.findLastIndex((taken) => taken.tick <= tick);
    return this.#snapshots
      .slice(Math.max(0, first))
      .map(({ snapshot }) => snapshot);
  }

  #read(): void {
    const writes = Number(this.#countWrites.get()?.writes);
    if (writes === this.#writes) return;
    this.#writes = writes;
    this.#snapshots.push({
      tick: this.#simulation.tick,
      snapshot: this.#take(this.#database),
    });
  }
}
