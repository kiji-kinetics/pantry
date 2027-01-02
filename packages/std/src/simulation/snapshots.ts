import type { DatabaseSync, StatementSync } from "node:sqlite";

import type { Simulation } from "./simulation.ts";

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
    let first = this.#snapshots.length - 1;
    while (first > 0 && (this.#snapshots[first]?.tick ?? 0) > tick) first -= 1;
    return this.#snapshots.slice(first).map(({ snapshot }) => snapshot);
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
