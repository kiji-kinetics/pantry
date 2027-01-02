import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath, URL as NodeUrl } from "node:url";

import {
  singleDatabase,
  type SingleDatabase,
} from "@kiji-kinetics/kernel/database-handles";
import {
  SimulatedWorker,
  type FaultChoices,
  type Simulation,
  type WorkerCall,
  type WorkerCaller,
} from "@kiji-kinetics/std/simulation";

import { singleDatabaseSchema } from "../../scripts/single-database-schema.mjs";
import { SqliteD1Database } from "../sqlite-d1";

export type PlatformWorker = SimulatedWorker<SingleDatabase>;
export type PlatformCall = WorkerCall<SingleDatabase>;
export type PlatformCaller = WorkerCaller<SingleDatabase>;

export const PLATFORM_SCHEMA = singleDatabaseSchema();

export const WORKER_FAULTS: FaultChoices = {
  message: [0, 0, 0.02, 0.1, 0.2],
  crash: [0, 0, 0.005, 0.02, 0.05],
  statement: [0, 0, 0.005, 0.02, 0.05],
};

export const simulationScript = (name: string): readonly string[] => [
  fileURLToPath(new NodeUrl("../../scripts/simulate.ts", import.meta.url)),
  name,
];

export function simulatedWorker(
  simulation: Simulation,
  database: DatabaseSync,
): PlatformWorker {
  return new SimulatedWorker({
    simulation,
    database: new SqliteD1Database(database) as never,
    bind: (bound) => singleDatabase(bound as unknown as SingleDatabase),
  });
}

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
