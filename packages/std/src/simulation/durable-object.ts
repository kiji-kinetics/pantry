import type { Simulation } from "./simulation.ts";

type SqlRow = Record<string, unknown>;
type SqlBinding = string | number | bigint | null | Uint8Array;

export interface SimulatedSqlDatabase {
  exec(query: string): void;
  prepare(query: string): { all(...bindings: SqlBinding[]): unknown[] };
}

export type SimulatedObjectMemory = Readonly<{
  values: ReadonlyMap<string, unknown>;
  alarmAtMs: number | null;
}>;

interface SimulatedObject {
  alarm?(): Promise<void>;
}

const ALARM_RETRY_MS = 2_000;
const ALARM_LATENESS_MS = 1_000;

export class ObjectStoppedError extends Error {}

export class SimulatedDurableObject<Instance extends SimulatedObject> {
  readonly name: string;
  alarms = 0;
  readonly #simulation: Simulation;
  readonly #database: SimulatedSqlDatabase;
  readonly #create: (state: unknown) => Instance;
  readonly #statements = new Map<
    string,
    ReturnType<SimulatedSqlDatabase["prepare"]>
  >();
  readonly #values: Map<string, unknown>;
  readonly #waiting = new Set<(error: Error) => void>();
  #instance: Instance | undefined;
  #generation = 0;
  #alarmAtMs: number | null;
  #alarmEvent: Readonly<{ atMs: number; cancel: () => void }> | undefined;
  #alarmRunning = false;
  #startsAtMs = 0;
  #depth = 0;
  #turnOpen = false;
  #turnUsed = false;
  #undo: (() => void)[] = [];
  #outputs: (() => void)[] = [];

  constructor(
    options: Readonly<{
      simulation: Simulation;
      name: string;
      database: SimulatedSqlDatabase;
      create: (state: unknown) => Instance;
      memory?: SimulatedObjectMemory;
    }>,
  ) {
    this.name = options.name;
    this.#simulation = options.simulation;
    this.#database = options.database;
    this.#create = options.create;
    this.#values = new Map(options.memory?.values);
    this.#alarmAtMs = options.memory?.alarmAtMs ?? null;
    this.#simulation.onTurn({ endTurn: () => this.#endTurn() });
    this.#armAlarm();
  }

  memory(): SimulatedObjectMemory {
    return { values: new Map(this.#values), alarmAtMs: this.#alarmAtMs };
  }

  get crashes(): number {
    return this.#generation;
  }

  get stopped(): boolean {
    return this.#simulation.nowMs() < this.#startsAtMs;
  }

  stop(lengthMs: number): void {
    this.#startsAtMs = this.#simulation.nowMs() + lengthMs;
    this.#simulation.record(`${this.name} stops for ${lengthMs} ms`);
    this.#crash("commit");
    this.#armAlarm();
  }

  call<Answer>(use: (instance: Instance) => Promise<Answer>): Promise<Answer> {
    if (this.stopped)
      return Promise.reject(new ObjectStoppedError(`${this.name} stopped`));
    return new Promise((resolve, reject) => {
      const leave = this.#enter(reject);
      use(this.#live()).then(
        (answer) =>
          this.#outputs.push(() => {
            leave();
            resolve(answer);
          }),
        (error: unknown) =>
          this.#outputs.push(() => {
            leave();
            reject(error);
          }),
      );
    });
  }

  outside<Answer>(
    channel: string,
    deliver: () => Promise<Answer>,
  ): Promise<Answer> {
    const generation = this.#generation;
    return new Promise((resolve, reject) => {
      const resume = (act: () => void) => {
        if (generation !== this.#generation) return;
        this.#turnUsed = true;
        act();
      };
      this.#outputs.push(() => {
        this.#simulation.request(channel, deliver).then(
          (answer) => resume(() => resolve(answer)),
          (error: unknown) => resume(() => reject(error)),
        );
      });
    });
  }

  #enter(reject: (error: Error) => void): () => void {
    this.#turnUsed = true;
    this.#waiting.add(reject);
    return () => this.#waiting.delete(reject);
  }

  #live(): Instance {
    try {
      this.#instance ??= this.#construct();
      return this.#instance;
    } catch (error) {
      this.#simulation.fail(error);
      throw error;
    }
  }

  #construct(): Instance {
    return this.#create({
      id: { toString: () => this.name, name: this.name },
      storage: this.#storage(),
      waitUntil: (work: Promise<unknown>) => {
        work.catch((error: unknown) => this.#simulation.fail(error));
      },
      blockConcurrencyWhile: <Value>(work: () => Promise<Value>) => work(),
    });
  }

  #endTurn(): void {
    if (this.#turnUsed) {
      const turn = `${this.name} at ${this.#simulation.cause}`;
      if (this.#simulation.fault(turn, "crash_before_commit"))
        this.#crash("rollback");
      else if (this.#simulation.fault(turn, "crash_after_commit"))
        this.#crash("commit");
      else {
        this.#commit();
        const outputs = this.#outputs;
        this.#outputs = [];
        for (const output of outputs) output();
        if (this.#simulation.fault(turn, "crash_after_send"))
          this.#crash("commit");
      }
    }
    this.#turnUsed = false;
    this.#armAlarm();
  }

  #commit(): void {
    if (this.#turnOpen) this.#database.exec("COMMIT");
    this.#turnOpen = false;
    this.#undo = [];
  }

  #crash(writes: "commit" | "rollback"): void {
    if (writes === "commit") this.#commit();
    else {
      if (this.#turnOpen) this.#database.exec("ROLLBACK");
      this.#turnOpen = false;
      for (const undo of this.#undo.reverse()) undo();
      this.#undo = [];
    }
    this.#outputs = [];
    this.#simulation.disturb(this.name);
    this.#generation += 1;
    this.#instance = undefined;
    const waiting = [...this.#waiting];
    this.#waiting.clear();
    for (const reject of waiting)
      reject(new ObjectStoppedError(`${this.name} stopped`));
    if (this.#alarmRunning) {
      this.#alarmRunning = false;
      this.#retryAlarm();
    }
  }

  #retryAlarm(): void {
    const retryAtMs = this.#simulation.nowMs() + ALARM_RETRY_MS;
    this.#alarmAtMs = Math.min(this.#alarmAtMs ?? retryAtMs, retryAtMs);
  }

  #armAlarm(): void {
    const dueAtMs =
      this.#alarmRunning || this.#alarmAtMs === null
        ? null
        : Math.max(this.#alarmAtMs, this.#startsAtMs);
    if (this.#alarmEvent?.atMs === dueAtMs) return;
    this.#alarmEvent?.cancel();
    this.#alarmEvent = undefined;
    if (dueAtMs === null) return;
    const lateness = this.#simulation
      .random(this.#simulation.nextId(`${this.name}:alarm`))
      .between(0, ALARM_LATENESS_MS);
    this.#alarmEvent = {
      atMs: dueAtMs,
      cancel: this.#simulation.schedule(
        dueAtMs - this.#simulation.nowMs() + lateness,
        `${this.name} alarm`,
        () => this.#runAlarm(),
      ),
    };
  }

  #runAlarm(): void {
    this.#alarmEvent = undefined;
    this.#turnUsed = true;
    this.#setAlarm(null);
    this.#alarmRunning = true;
    this.alarms += 1;
    const generation = this.#generation;
    const ended = (failed: boolean) => {
      if (generation !== this.#generation) return;
      this.#alarmRunning = false;
      if (failed) this.#retryAlarm();
    };
    (this.#live().alarm?.() ?? Promise.resolve()).then(
      () => ended(false),
      () => ended(true),
    );
  }

  #setAlarm(atMs: number | null): void {
    const before = this.#alarmAtMs;
    this.#undo.push(() => {
      this.#alarmAtMs = before;
    });
    this.#alarmAtMs = atMs;
  }

  #write(key: string, change: () => void): void {
    const had = this.#values.has(key);
    const before = this.#values.get(key);
    this.#undo.push(() => {
      if (had) this.#values.set(key, before);
      else this.#values.delete(key);
    });
    change();
  }

  #openTurn(): void {
    if (this.#turnOpen) return;
    this.#database.exec("BEGIN");
    this.#turnOpen = true;
  }

  #sql(query: string, bindings: SqlBinding[]): SqlRow[] {
    this.#openTurn();
    if (bindings.length === 0 && /;\s*\S/u.test(query)) {
      this.#database.exec(query);
      return [];
    }
    let statement = this.#statements.get(query);
    if (statement === undefined) {
      statement = this.#database.prepare(query);
      this.#statements.set(query, statement);
    }
    return statement.all(...bindings) as SqlRow[];
  }

  #storage() {
    return {
      sql: {
        exec: (query: string, ...bindings: SqlBinding[]) => {
          const rows = this.#sql(query, bindings);
          return { toArray: () => rows };
        },
      },
      transactionSync: <Value>(work: () => Value): Value => {
        this.#openTurn();
        const savepoint = `simulated_${this.#depth}`;
        this.#database.exec(`SAVEPOINT ${savepoint}`);
        this.#depth += 1;
        try {
          const value = work();
          this.#database.exec(`RELEASE ${savepoint}`);
          return value;
        } catch (error) {
          this.#database.exec(`ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);
          throw error;
        } finally {
          this.#depth -= 1;
        }
      },
      get: async (key: string) => structuredClone(this.#values.get(key)),
      put: async (key: string, value: unknown) =>
        this.#write(key, () => this.#values.set(key, structuredClone(value))),
      delete: async (key: string) =>
        this.#write(key, () => this.#values.delete(key)),
      getAlarm: async () => this.#alarmAtMs,
      setAlarm: async (at: number | Date) => this.#setAlarm(Number(at)),
      deleteAlarm: async () => this.#setAlarm(null),
    };
  }
}
