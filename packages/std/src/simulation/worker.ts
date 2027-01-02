import { LostMessageError, type Simulation } from "./simulation.ts";

interface SimulatedStatement {
  bind(...values: unknown[]): SimulatedStatement;
  run(): Promise<unknown>;
  first(column?: string): Promise<unknown>;
  all(): Promise<unknown>;
  raw(options?: unknown): Promise<unknown>;
}

export interface SimulatedWorkerDatabase {
  prepare(query: string): SimulatedStatement;
  batch(statements: SimulatedStatement[]): Promise<unknown[]>;
}

class WorkerStoppedError extends Error {}

class StatementLostError extends Error {}

export const isInjectedFault = (error: unknown): boolean =>
  error instanceof StatementLostError || error instanceof WorkerStoppedError;

export const isLostCall = (error: unknown): boolean =>
  error instanceof LostMessageError || isInjectedFault(error);

export type WorkerCall<Database> = Readonly<{
  database: Database;
  outside: <Answer>(
    channel: string,
    deliver: () => Promise<Answer>,
  ) => Promise<Answer>;
}>;

export class SimulatedWorker<Database> {
  readonly #simulation: Simulation;
  readonly #database: SimulatedWorkerDatabase;
  readonly #bind: (database: SimulatedWorkerDatabase) => Database;

  constructor(
    options: Readonly<{
      simulation: Simulation;
      database: SimulatedWorkerDatabase;
      bind: (database: SimulatedWorkerDatabase) => Database;
    }>,
  ) {
    this.#simulation = options.simulation;
    this.#database = options.database;
    this.#bind = options.bind;
  }

  run<Answer>(
    name: string,
    work: (call: WorkerCall<Database>) => Promise<Answer>,
  ): Promise<Answer> {
    return new Promise((resolve, reject) => {
      const invocation = new WorkerInvocation(
        this.#simulation,
        this.#simulation.nextId(name),
        reject,
      );
      work({
        database: this.#bind(new StepDatabase(this.#database, invocation)),
        outside: (channel, deliver) => invocation.outside(channel, deliver),
      }).then(resolve, reject);
    });
  }
}

class WorkerInvocation {
  readonly #simulation: Simulation;
  readonly #name: string;
  readonly #reject: (error: Error) => void;
  #stopped = false;

  constructor(
    simulation: Simulation,
    name: string,
    reject: (error: Error) => void,
  ) {
    this.#simulation = simulation;
    this.#name = name;
    this.#reject = reject;
  }

  outside<Answer>(
    channel: string,
    deliver: () => Promise<Answer>,
  ): Promise<Answer> {
    return new Promise((resolve, reject) => {
      if (this.#stops("crash_before_commit")) return;
      const resume = (act: () => void) => {
        if (!this.#stopped && !this.#stops("crash_after_send")) act();
      };
      this.#simulation.request(channel, deliver).then(
        (answer) => resume(() => resolve(answer)),
        (error: unknown) => resume(() => reject(error)),
      );
    });
  }

  statement<Answer>(execute: () => Promise<Answer>): Promise<Answer> {
    return new Promise((resolve, reject) => {
      if (this.#stops("crash_before_commit")) return;
      const id = this.#simulation.nextId(`${this.#name}:sql`);
      const isLost = this.#simulation.fault(this.#name, "statement_lost");
      this.#simulation.schedule(
        this.#simulation.latency(this.#name, id),
        id,
        () => {
          if (isLost) {
            reject(new StatementLostError(`${id} was lost`));
            return;
          }
          execute().then((answer) => {
            if (this.#stops("crash_after_commit")) return;
            if (this.#simulation.fault(this.#name, "statement_unanswered"))
              reject(new StatementLostError(`${id} has no answer`));
            else resolve(answer);
          }, reject);
        },
      );
    });
  }

  #stops(
    kind: "crash_before_commit" | "crash_after_commit" | "crash_after_send",
  ): boolean {
    if (this.#stopped) return true;
    if (!this.#simulation.fault(this.#name, kind)) return false;
    this.#stopped = true;
    this.#simulation.disturb(this.#name);
    this.#reject(new WorkerStoppedError(`${this.#name} stopped`));
    return true;
  }
}

class StepDatabase implements SimulatedWorkerDatabase {
  readonly #database: SimulatedWorkerDatabase;
  readonly #invocation: WorkerInvocation;

  constructor(database: SimulatedWorkerDatabase, invocation: WorkerInvocation) {
    this.#database = database;
    this.#invocation = invocation;
  }

  prepare(query: string): StepStatement {
    return new StepStatement(this.#database.prepare(query), this.#invocation);
  }

  batch(statements: StepStatement[]): Promise<unknown[]> {
    return this.#invocation.statement(() =>
      this.#database.batch(statements.map(({ statement }) => statement)),
    );
  }

  withSession(): StepDatabase {
    return this;
  }
}

class StepStatement implements SimulatedStatement {
  readonly statement: SimulatedStatement;
  readonly #invocation: WorkerInvocation;

  constructor(statement: SimulatedStatement, invocation: WorkerInvocation) {
    this.statement = statement;
    this.#invocation = invocation;
  }

  bind(...values: unknown[]): StepStatement {
    return new StepStatement(this.statement.bind(...values), this.#invocation);
  }

  run(): Promise<unknown> {
    return this.#invocation.statement(() => this.statement.run());
  }

  first(column?: string): Promise<unknown> {
    return this.#invocation.statement(() => this.statement.first(column));
  }

  all(): Promise<unknown> {
    return this.#invocation.statement(() => this.statement.all());
  }

  raw(options?: unknown): Promise<unknown> {
    return this.#invocation.statement(() => this.statement.raw(options));
  }
}
