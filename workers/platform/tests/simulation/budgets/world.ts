import { DatabaseSync } from "node:sqlite";

import { createSessionSchema } from "@kiji-kinetics/agent/actors/agent-session-schema";
import {
  createCodeModeBudgetSchema,
  expireCodeModeOrganisationReservations,
  readNextCodeModeOrganisationAlarmAt,
} from "@kiji-kinetics/agent/actors/code-mode-budget";
import { CodeModePlatformGovernorActor } from "@kiji-kinetics/agent/actors/code-mode-platform-governor";
import { typeSafePaidUse } from "@kiji-kinetics/agent/typesafe/evaluation-ledger";
import { createTypeSafeUsageSchema } from "@kiji-kinetics/agent/typesafe/usage-store";
import { OrganisationCommerce } from "@kiji-kinetics/area-commerce/server/actors/organisation/organisation-commerce";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseOrganisationId,
  parseSessionId,
  type OrganisationId,
  type SessionId,
} from "@kiji-kinetics/kernel/ids";
import {
  SimulatedDurableObject,
  type SeededRandom,
  type Simulation,
} from "@kiji-kinetics/std/simulation";

import { createOrganisationSchema } from "../../../src/actors/organisation/schema";
import { DAY, HOUR } from "../support";
import {
  CodeModeRules,
  ORGANISATION,
  ORGANISATION_TABLES,
  PLATFORM,
  PLATFORM_TABLES,
  openIn,
  type CodeModeLedger,
} from "./code-mode";
import { EVALUATION_TABLES } from "./evaluations";
import { hold, LedgerJudge, type LedgerTables } from "./judge";
import { SESSION_TABLES, SessionAccountRules } from "./session-account";

const NO_BINDINGS = {} as Env;
const WALLET_REFUSALS = [
  "allowance_reached",
  "spending_limit_reached",
  "paid_use_unfunded",
] as const;

typeSafePaidUse.register((sql) => {
  const wallet = sql
    .exec<{ calls_left: number; refusal: (typeof WALLET_REFUSALS)[number] }>(
      "SELECT calls_left, refusal FROM simulated_wallet",
    )
    .toArray()[0];
  if (wallet === undefined) throw new Error("The bakery has no wallet");
  return wallet.calls_left === 0
    ? { ok: false, error: wallet.refusal }
    : {
        ok: true,
        value: {
          commit: () => {
            sql.exec("UPDATE simulated_wallet SET calls_left = calls_left - 1");
          },
        },
      };
});

class OrganisationLedgers {
  readonly storage: DurableObjectStorage;
  readonly codeMode: OrganisationCommerce;

  constructor(
    ctx: DurableObjectState,
    organisationId: OrganisationId,
    wallet: Readonly<{ callsLeft: number; refusal: string }>,
  ) {
    this.storage = ctx.storage;
    createOrganisationSchema(ctx.storage);
    createCodeModeBudgetSchema(ctx.storage);
    createTypeSafeUsageSchema(ctx.storage.sql);
    ctx.storage.sql.exec(
      `INSERT OR IGNORE INTO organisation_meta
       (organisation_id, name, plan, status, created_at)
       VALUES (?, 'Bakery', 'standard', 'active', 0)`,
      organisationId,
    );
    ctx.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS simulated_wallet (
         singleton INTEGER PRIMARY KEY, calls_left INTEGER, refusal TEXT
       )`,
    );
    ctx.storage.sql.exec(
      "INSERT OR IGNORE INTO simulated_wallet VALUES (1, ?, ?)",
      wallet.callsLeft,
      wallet.refusal,
    );
    this.codeMode = new OrganisationCommerce(
      {
        ctx,
        env: NO_BINDINGS,
        command: () => Promise.reject(new Error("No command runs here")),
        rearm: () => this.#rearm(),
      },
      { afterStockPositions: () => Promise.reject(new Error("No stock here")) },
    );
  }

  async alarm(): Promise<void> {
    this.storage.transactionSync(() =>
      expireCodeModeOrganisationReservations(this.storage.sql, Date.now()),
    );
    await this.#rearm();
  }

  async #rearm(): Promise<number | null> {
    const nextAt = readNextCodeModeOrganisationAlarmAt(this.storage.sql);
    if (nextAt === null) await this.storage.deleteAlarm();
    else await this.storage.setAlarm(nextAt);
    return nextAt;
  }
}

class SessionLedger {
  readonly storage: DurableObjectStorage;
  readonly alarm?: () => Promise<void>;

  constructor(ctx: DurableObjectState) {
    this.storage = ctx.storage;
    createSessionSchema(ctx.storage.sql);
  }
}

export interface LedgerInstance {
  alarm?(): Promise<void>;
}

export type Ledger<Instance extends LedgerInstance, Rules> = Readonly<{
  name: string;
  database: DatabaseSync;
  object: SimulatedDurableObject<Instance>;
  judge: LedgerJudge;
  rules: Rules;
}>;

export type Governor = Ledger<CodeModePlatformGovernorActor, CodeModeRules>;
export type Bakery = Ledger<OrganisationLedgers, CodeModeRules> &
  Readonly<{ organisationId: OrganisationId }>;
export type AgentSession = Ledger<SessionLedger, SessionAccountRules> &
  Readonly<{ sessionId: SessionId; bakery: Bakery }>;

export type BudgetsWorld = WorldPlan &
  Readonly<{
    simulation: Simulation;
    governor: Governor;
    bakeries: readonly Bakery[];
    sessions: readonly AgentSession[];
    ledgers: readonly Ledger<LedgerInstance, unknown>[];
  }>;

export function openBudgetsWorld(
  simulation: Simulation,
  plan: WorldPlan,
): BudgetsWorld {
  const open = <Instance extends LedgerInstance, Rules>(
    name: string,
    tables: LedgerTables,
    rules: Rules,
    create: (ctx: DurableObjectState) => Instance,
    leases?: CodeModeLedger,
  ): Ledger<Instance, Rules> => {
    const database = new DatabaseSync(":memory:");
    const object = new SimulatedDurableObject<Instance>({
      simulation,
      name,
      database,
      create: (state) => {
        const instance = create(state as DurableObjectState);
        const alarm = instance.alarm?.bind(instance);
        if (alarm === undefined || leases === undefined) return instance;
        return Object.assign(instance, {
          alarm: async () => {
            const now = simulation.nowMs();
            await alarm();
            const ended = openIn(leases, judge.entries).filter(
              (row) => Number(row.lease_expires_at) <= now,
            );
            hold(ended.length === 0, "due_expiry", () => ({ name, ended }));
          },
        });
      },
    });
    const judge = new LedgerJudge({
      simulation,
      name,
      database,
      tables,
      crashes: () => object.crashes,
    });
    return { name, database, object, rules, judge };
  };
  const random = simulation.random("world");
  const bakeries = Array.from(
    { length: plan.isSpending ? random.pick([2, 5]) : random.between(1, 5) },
    (_, index): Bakery => {
      const name = `bakery_${index + 1}`;
      const organisationId = required(parseOrganisationId(name));
      const wallet = {
        callsLeft: random.between(0, 3),
        refusal: random.pick(WALLET_REFUSALS),
      };
      return {
        organisationId,
        ...open(
          name,
          { ...ORGANISATION_TABLES, ...EVALUATION_TABLES },
          new CodeModeRules(ORGANISATION, name),
          (ctx) => new OrganisationLedgers(ctx, organisationId, wallet),
          ORGANISATION,
        ),
      };
    },
  );
  const sessions = bakeries.flatMap((bakery) =>
    Array.from({ length: random.between(1, 3) }, (_, index): AgentSession => ({
      bakery,
      sessionId: required(parseSessionId(`session_${index + 1}`)),
      ...open(
        `${bakery.name}/session_${index + 1}`,
        SESSION_TABLES,
        new SessionAccountRules(),
        (ctx) => new SessionLedger(ctx),
      ),
    })),
  );
  const governor: Governor = open(
    "platform",
    PLATFORM_TABLES,
    new CodeModeRules(PLATFORM),
    (ctx) => new CodeModePlatformGovernorActor(ctx, NO_BINDINGS),
    PLATFORM,
  );
  return {
    ...plan,
    simulation,
    governor,
    bakeries,
    sessions,
    ledgers: [governor, ...bakeries, ...sessions],
  };
}

export type WorldPlan = Readonly<{
  isSpending: boolean;
  days: number;
  startAtMs: number;
}>;

export const planWorld = (random: SeededRandom): WorldPlan =>
  random.chance(0.3)
    ? {
        isSpending: true,
        days: 14,
        startAtMs:
          Date.parse("2027-01-30T00:00:00Z") + random.between(0, 1) * DAY,
      }
    : {
        isSpending: false,
        days: random.pick([1, 1, 2]),
        startAtMs:
          Date.parse("2027-01-31T00:00:00Z") + random.between(0, 23) * HOUR,
      };

export function required<Value>(
  result: Readonly<{ ok: true; value: Value } | { ok: false }>,
): Value {
  if (!result.ok) throw new Error("The simulated world needs a valid value");
  return result.value;
}
