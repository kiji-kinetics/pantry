import type {
  SessionBudget,
  SessionBudgetUsage,
} from "@kiji-kinetics/contracts";
import {
  acceptRunModelUsage,
  claimRunCapability,
  createSessionBudgetAccount,
  markRunBudgetIndeterminate,
  readSessionBudgetAccount,
  reconcileExpiredRunBudget,
  reconcileRunBudget,
  reserveRunBudget,
  settleControlledRunCancellation,
  settleRunBudget,
  validateCheckpointBudgetGap,
  type SessionBudgetError,
} from "@kiji-kinetics/agent/actors/agent-session-budget";
import {
  HOUR,
  type SeededRandom,
  type SimulatedActor,
} from "@kiji-kinetics/std/simulation";

import type { Row } from "../support";
import { entryKey, malformed, type Entries, type Ruling } from "./judge";
import {
  altered,
  broken,
  damagedJson,
  readDamaged,
  send,
  untilRush,
  type Damage,
} from "./requests";
import {
  accountIn,
  eventsIn,
  type RunInput,
  type SessionAccountRules,
} from "./session-account";
import type { AgentSession, BudgetsWorld } from "./world";

const PREPARATION = "attachment_preparation:message.attachment.inspect:";
const RUN_STOP_GRACE_MS = 60_000;
const DAMAGED_STATE = { code: "budget_persisted_state_invalid" };
const NO_USAGE: SessionBudgetUsage = {
  tokens: 0,
  activeWallMs: 0,
  capabilityCalls: 0,
};

type Checkpoint = Readonly<{ usage: SessionBudgetUsage; cursor: number }>;
type Answer = Readonly<
  { ok: true; value: unknown } | { ok: false; error: SessionBudgetError }
>;
type Operation<Input> = Readonly<{
  what: string;
  rule: (rules: SessionAccountRules, input: Input, before: Entries) => Ruling;
  act: (sql: SqlStorage, input: Input) => Answer;
}>;

const operation = <Input extends object>(
  what: string,
  rule: Operation<Input>["rule"],
  act: Operation<Input>["act"],
): Operation<Input> => ({ what, rule, act });

type InputOf<Act extends (sql: SqlStorage, input: never) => unknown> =
  Parameters<Act>[1];

const CREATE = operation<InputOf<typeof createSessionBudgetAccount>>(
  "an account",
  (rules, input, before) => rules.create(input, before),
  createSessionBudgetAccount,
);
const RESERVE = operation<InputOf<typeof reserveRunBudget>>(
  "a reservation",
  (rules, input, before) => rules.reserve(input, before),
  reserveRunBudget,
);
const REPORT = operation<InputOf<typeof acceptRunModelUsage>>(
  "a usage report",
  (rules, input, before) => rules.report(input, before),
  acceptRunModelUsage,
);
const CLAIM = operation<InputOf<typeof claimRunCapability>>(
  "a capability claim",
  (rules, input, before) => rules.claim(input, before),
  claimRunCapability,
);
const MARK = operation<InputOf<typeof markRunBudgetIndeterminate>>(
  "an open question",
  (rules, input, before) => rules.mark(input, before),
  markRunBudgetIndeterminate,
);
const SETTLE = operation<InputOf<typeof settleRunBudget>>(
  "a settlement",
  (rules, input, before) => rules.settle(input, "RunBudgetSettled", before),
  settleRunBudget,
);
const RECONCILE = operation<InputOf<typeof reconcileRunBudget>>(
  "a reconciliation",
  (rules, input, before) => rules.settle(input, "RunBudgetReconciled", before),
  reconcileRunBudget,
);
const CANCEL = operation<InputOf<typeof settleControlledRunCancellation>>(
  "a cancellation",
  (rules, input, before) => rules.cancel(input, before),
  settleControlledRunCancellation,
);
const EXPIRE = operation<InputOf<typeof reconcileExpiredRunBudget>>(
  "the end of the time",
  (rules, input, before) => rules.expire(input, before),
  reconcileExpiredRunBudget,
);

const FLAGS = ["afterRunEnded", "continuesTurn"];

export async function runSession(
  world: BudgetsWorld,
  session: AgentSession,
  actor: SimulatedActor,
): Promise<void> {
  const { simulation } = world;
  const { random } = actor;
  const identity = {
    organisationId: session.bakery.organisationId,
    sessionId: session.sessionId,
  };
  const budget: SessionBudget = {
    budgetRevision: "budget_1",
    maxTokens: random.pick([500, 5_000, 1_000_000]),
    maxWallMs: random.pick([20_000, 120_000, 600_000]),
    maxToolCalls: random.pick([2, 5, 100]),
  };
  const account = new AccountClient(world, session, random);
  const checkpoints: Checkpoint[] = [];
  for (let run = 1; await untilRush(world, actor, 5 * HOUR); run += 1) {
    if (run === 1 || random.chance(0.1)) {
      const created = {
        ...identity,
        operationId: "budget_init",
        now: simulation.nowMs(),
        budget,
      };
      await account.tell(CREATE, {
        ...created,
        budget: random.chance(0.3)
          ? Object.assign({ future: true }, budget)
          : budget,
      });
      const isCreated = accountIn(session.judge.entries) !== undefined;
      if (isCreated && random.chance(0.3))
        await account.tell(CREATE, altered(random, created).input);
      if (random.chance(0.3)) {
        const wrong = broken(random, budget);
        await account.ask(
          CREATE,
          { ...created, budget: wrong.input },
          ` with a wrong ${wrong.field}`,
          wrong.field,
        );
      }
    }
    if (random.chance(0.1)) await account.readDamaged(identity);
    const runId = `run_turn_${run}_${run}_${run}`;
    const client = new RunClient(world, session, account, random, {
      ...identity,
      runId,
      reservationId: `reservation_${session.sessionId}_${runId}_${run}_${run}_${budget.budgetRevision}`,
      runtimeGeneration: run,
      turnLeaseGeneration: run,
      budgetRevision: budget.budgetRevision,
    });
    if (!(await client.reserve(`turn_${run}`))) continue;
    for (const checkpoint of checkpoints.slice(-3))
      await client.checkGap(checkpoint);
    if (random.chance(0.4)) await client.giveUp();
    else {
      await client.work(budget);
      await client.end(budget);
    }
    const after = accountIn(session.judge.entries);
    if (after !== undefined)
      checkpoints.push({ usage: after.usage, cursor: after.usageCursor });
  }
}

class AccountClient {
  readonly #world: BudgetsWorld;
  readonly #session: AgentSession;
  readonly #random: SeededRandom;

  constructor(
    world: BudgetsWorld,
    session: AgentSession,
    random: SeededRandom,
  ) {
    this.#world = world;
    this.#session = session;
    this.#random = random;
  }

  async tell<Input extends object>(
    asked: Operation<Input>,
    input: Input,
    isChecked = true,
  ): Promise<Answer | undefined> {
    const random = this.#random;
    const [answer] = await Promise.all([
      this.ask(asked, input),
      ...(random.chance(0.2) ? [this.ask(asked, input)] : []),
    ]);
    if (answer?.ok === true && random.chance(0.1))
      await this.#repeatDamaged(asked, input);
    if (answer?.ok === false && random.chance(0.3))
      await this.ask(asked, input);
    if (answer?.ok !== true) return answer;
    for (let probes = random.pick([0, 0, 1, 3]); probes > 0; probes -= 1) {
      const isBroken = isChecked && random.chance(0.3);
      const probe = isBroken
        ? broken(random, input, [...FLAGS, "budget", "usage", "outcome"])
        : altered(random, input, FLAGS);
      await this.ask(
        asked,
        probe.input,
        ` with ${isBroken ? "a wrong" : "another"} ${probe.field}`,
        isBroken ? probe.field : undefined,
      );
    }
    return answer;
  }

  ask<Input extends object>(
    asked: Operation<Input>,
    input: Input,
    changed = "",
    brokenField?: string,
  ): Promise<Answer | undefined> {
    return send(
      this.#world,
      this.#session,
      `${asked.what} ${(input as Partial<RunInput>).operationId ?? ""}${changed}`,
      (rules, before) =>
        brokenField === undefined
          ? asked.rule(rules, input, before)
          : malformed("invalid_budget_input", brokenField),
      async ({ storage }) =>
        storage.transactionSync(() => asked.act(storage.sql, input)),
    );
  }

  async readDamaged(
    identity: Readonly<{ organisationId: string; sessionId: string }>,
  ): Promise<void> {
    const row = this.#session.judge.entries.get(
      entryKey("session_budget_account", 1),
    );
    if (row === undefined) return;
    const column = this.#random.pick(
      [
        "budget_json",
        "usage_json",
        "reservation_json",
        "exhaustion_json",
      ].filter((name) => row[name] !== null),
    );
    await readDamaged(
      this.#world,
      this.#session,
      {
        ...DAMAGED_STATE,
        what: "a read of the account",
        table: "session_budget_account",
        key: "singleton",
        id: 1,
        values: {
          [column]:
            column === "exhaustion_json" && this.#random.chance(0.5)
              ? withoutReason(row)
              : damagedJson(this.#random, row[column]),
        },
      },
      (sql) => readSessionBudgetAccount(sql, identity),
    );
  }

  async #repeatDamaged<Input extends object>(
    asked: Operation<Input>,
    input: Input,
  ): Promise<void> {
    const random = this.#random;
    const { operationId, runId } = input as Partial<RunInput>;
    const event = eventsIn(this.#session.judge.entries).find(
      (row) => row.operation_id === operationId,
    );
    if (event === undefined || asked.what === CREATE.what) return;
    const hasOwner = runId !== undefined && asked.what !== RESERVE.what;
    const [values, owner] = random.pick<readonly [Damage, Partial<RunInput>]>([
      [{ payload: damagedJson(random, event.payload) }, {}],
      [{ event_id: "budget_event_other" }, {}],
      ...(hasOwner
        ? ([
            [{ run_id: "run_other" }, { runId: "run_other" }],
            [{ reservation_id: "other" }, { reservationId: "other" }],
          ] as const)
        : []),
    ]);
    await readDamaged(
      this.#world,
      this.#session,
      {
        ...DAMAGED_STATE,
        what: `${asked.what} ${operationId}`,
        table: "session_budget_event",
        key: "sequence",
        id: Number(event.sequence),
        values,
      },
      (sql) => asked.act(sql, { ...input, ...owner }),
    );
  }
}

function withoutReason(row: Row): string {
  const budget = JSON.parse(String(row.budget_json)) as SessionBudget;
  const usage = JSON.parse(String(row.usage_json)) as SessionBudgetUsage;
  const exhaustion = JSON.parse(String(row.exhaustion_json)) as object;
  const isOverTokens = usage.tokens >= budget.maxTokens;
  const isOverCalls = usage.capabilityCalls >= budget.maxToolCalls;
  const dimension = isOverTokens ? "capability_calls" : "tokens";
  return isOverTokens && isOverCalls
    ? "[]"
    : JSON.stringify({ ...exhaustion, dimension });
}

class RunClient {
  readonly #world: BudgetsWorld;
  readonly #session: AgentSession;
  readonly #account: AccountClient;
  readonly #random: SeededRandom;
  readonly #run: Omit<RunInput, "operationId" | "now">;
  #usage = NO_USAGE;
  readonly #sent: string[] = [];

  constructor(
    world: BudgetsWorld,
    session: AgentSession,
    account: AccountClient,
    random: SeededRandom,
    run: Omit<RunInput, "operationId" | "now">,
  ) {
    this.#world = world;
    this.#session = session;
    this.#account = account;
    this.#random = random;
    this.#run = run;
  }

  async reserve(turnId: string): Promise<boolean> {
    const input = {
      ...this.#input("budget_reserve"),
      turnId,
      continuesTurn: this.#random.chance(0.2),
    };
    const answer = await this.#account.tell(RESERVE, input);
    return answer?.ok === true;
  }

  async checkGap(checkpoint: Checkpoint): Promise<void> {
    const before = accountIn(this.#session.judge.entries);
    if (before === undefined) return;
    const event = eventsIn(this.#session.judge.entries).find(
      ({ sequence }) => sequence === checkpoint.cursor,
    );
    if (event === undefined) return;
    const input = {
      organisationId: this.#run.organisationId,
      sessionId: this.#run.sessionId,
      budgetRevision: this.#run.budgetRevision,
      checkpointUsage: this.#random.chance(0.1)
        ? { ...checkpoint.usage, tokens: checkpoint.usage.tokens + 1 }
        : checkpoint.usage,
      checkpointUsageCursor: checkpoint.cursor,
      account: before,
      activeRunId: this.#run.runId,
      activeReservationId: this.#run.reservationId,
    };
    await send(
      this.#world,
      this.#session,
      `the gap since event ${checkpoint.cursor}`,
      (rules, now) =>
        rules.gap(
          { ...input, account: accountIn(now) ?? before },
          checkpoint.usage,
          now,
        ),
      async ({ storage }) => {
        const account = readSessionBudgetAccount(storage.sql, input);
        return account.ok
          ? validateCheckpointBudgetGap(storage.sql, {
              ...input,
              account: account.value,
            })
          : account;
      },
    );
  }

  async giveUp(): Promise<void> {
    const random = this.#random;
    const claims = random.pick([0, 1, 1, 2]);
    const claimId = random.chance(0.8) ? `${PREPARATION}prep` : "effect";
    for (let claim = 1; claim <= claims; claim += 1)
      await this.#account.tell(CLAIM, {
        ...this.#input("claim"),
        claimId: `${claimId}_${claim}`,
      });
    if (random.chance(0.6)) await this.#cancel();
    else
      await this.#account.tell(SETTLE, {
        ...this.#input("settle"),
        usage: { ...NO_USAGE, capabilityCalls: claims },
        outcome: random.pick(["failed", "cancelled"] as const),
      });
  }

  async work(budget: SessionBudget): Promise<void> {
    const random = this.#random;
    const isPreparation = random.chance(0.4);
    const steps = random.pick([0, 1, 2, 4]);
    for (let step = 1; step <= steps; step += 1) {
      await this.#world.simulation.sleep(
        random.between(1, random.pick([1_000, budget.maxWallMs / 2])),
        this.#run.runId,
      );
      if (isPreparation || random.chance(0.5)) {
        const claimId = isPreparation
          ? `${PREPARATION}prep_${step}`
          : `effect_${step}`;
        const claimed = await this.#account.tell(CLAIM, {
          ...this.#input("claim"),
          claimId,
        });
        if (claimed?.ok === true) this.#uses({ capabilityCalls: 1 });
      } else await this.#report(budget);
      if (random.chance(0.2)) await this.#mark();
    }
    if (random.chance(0.1)) await this.#staleRequest();
    if (random.chance(0.1))
      await this.#account.ask(
        CLAIM,
        {
          ...this.#input("claim"),
          operationId: random.pick(this.#sent),
          claimId: "effect_0",
        },
        " with the identity of an earlier request",
      );
  }

  async end(budget: SessionBudget): Promise<void> {
    const random = this.#random;
    const { simulation } = this.#world;
    if (random.chance(0.15)) {
      await simulation.sleep(budget.maxWallMs, this.#run.runId);
      await this.#report(budget, true);
    }
    const outcome = random.pick(["succeeded", "failed", "cancelled"] as const);
    const usage = random.chance(0.75)
      ? this.#usage
      : { ...this.#usage, tokens: budget.maxTokens + 1 };
    switch (random.pick(["settle", "settle", "cancel", "expire", "leave"])) {
      case "settle": {
        const settled = await this.#account.tell(SETTLE, {
          ...this.#input("settle"),
          usage,
          outcome,
        });
        if (settled?.ok !== false) return;
        await this.#account.tell(RECONCILE, {
          ...this.#input("reconcile"),
          usage,
          outcome,
        });
        return;
      }
      case "cancel":
        await this.#cancel();
        return;
      case "expire": {
        const held = accountIn(this.#session.judge.entries)?.reservation;
        if (held === undefined || held.kind === "none") return;
        const endsAt = held.reservation.deadlineAt + RUN_STOP_GRACE_MS;
        for (const atMs of [
          endsAt - RUN_STOP_GRACE_MS - 1,
          endsAt - 1,
          endsAt,
        ]) {
          await simulation.sleep(atMs - simulation.nowMs(), this.#run.runId);
          await this.#account.tell(EXPIRE, {
            organisationId: this.#run.organisationId,
            sessionId: this.#run.sessionId,
            operationId: `budget_deadline_${held.reservation.reservationId}`,
            now: atMs,
          });
        }
        return;
      }
      default:
        return;
    }
  }

  async #cancel(): Promise<void> {
    const now = this.#world.simulation.nowMs();
    await this.#account.tell(CANCEL, { ...this.#run, now }, false);
  }

  #uses(more: Partial<SessionBudgetUsage>): void {
    this.#usage = {
      tokens: this.#usage.tokens + (more.tokens ?? 0),
      activeWallMs: this.#usage.activeWallMs + (more.activeWallMs ?? 0),
      capabilityCalls:
        this.#usage.capabilityCalls + (more.capabilityCalls ?? 0),
    };
  }

  #input(what: string): RunInput {
    const operationId = `${what}_${this.#run.runId}_${this.#sent.length + 1}`;
    this.#sent.push(operationId);
    return {
      ...this.#run,
      operationId,
      now: this.#world.simulation.nowMs(),
    };
  }

  async #report(
    budget: SessionBudget,
    hasRunEnded = this.#random.chance(0.2),
  ): Promise<void> {
    const random = this.#random;
    const account = accountIn(this.#session.judge.entries);
    const left = budget.maxTokens - (account?.usage.tokens ?? 0);
    const tokens = random.pick([10, 100, 100, left, left + 1, -1]);
    const usage = {
      ...this.#usage,
      tokens: Math.max(0, this.#usage.tokens + tokens),
    };
    const reported = await this.#account.tell(REPORT, {
      ...this.#input("report"),
      usage,
      ...(hasRunEnded ? { afterRunEnded: true } : {}),
    });
    if (reported?.ok === true) this.#usage = usage;
  }

  async #mark(): Promise<void> {
    if (this.#random.chance(0.3))
      await this.#account.ask(
        MARK,
        { ...this.#input("mark"), reason: "future_reason" as never },
        " with an unknown reason",
        "reason",
      );
    await this.#account.tell(MARK, {
      ...this.#input("mark"),
      reason: this.#random.pick([
        "model_receipt_missing",
        "provider_effect_indeterminate",
      ] as const),
    });
  }

  async #staleRequest(): Promise<void> {
    const input = altered(this.#random, this.#input("stale"), [
      "operationId",
      "now",
    ]).input;
    await this.#account.tell(SETTLE, {
      ...input,
      usage: this.#usage,
      outcome: "failed",
    });
  }
}
