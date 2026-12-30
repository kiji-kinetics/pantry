import { utcMonth } from "@kiji-kinetics/std";
import type { BillingPaymentState } from "@kiji-kinetics/control-api/portal/billing";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import {
  DEFAULT_PLAN_ID,
  organisationPlan,
  parseOrganisationPlan,
  type OrganisationPlan,
} from "@kiji-kinetics/tenancy/plans";
import type { TypeSafePaidUse } from "@kiji-kinetics/agent/typesafe/evaluation-ledger";
import { type TypeSafePurpose } from "@kiji-kinetics/agent/typesafe/usage-store";

export const JEV_PRICE = Object.freeze({
  rateMinor: 84,
  rateUnits: 10_000_000,
  includedUnits: 23_809_523,
});

const JEV_HOLD_MINOR = 5;
const HOUR_MS = 60 * 60 * 1_000;

export type JevPaidFeature =
  "mail_classification" | "related_cases" | "screen_relevance";

export const JEV_FEATURE_OF_PURPOSE: Readonly<
  Record<TypeSafePurpose, JevPaidFeature>
> = {
  mail_classification: "mail_classification",
  case_context_discovery_relationship: "related_cases",
  screen_relevance: "screen_relevance",
};

export type JevPaymentAccount = Readonly<{
  paymentState: BillingPaymentState;
  stripeCustomerId: string | null;
}>;

type JevPaidUse = Readonly<{
  enabled: boolean;
  spendingLimitMinor: number;
}>;

export function createJevPaidUseSchema(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS jev_paid_use (
    organisation_id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    spending_limit_minor INTEGER NOT NULL CHECK (spending_limit_minor >= 1),
    revision INTEGER NOT NULL CHECK (revision > 0),
    updated_by TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`);
  sql.exec(`CREATE TABLE IF NOT EXISTS jev_payment_account (
    organisation_id TEXT PRIMARY KEY,
    payment_state TEXT NOT NULL CHECK (payment_state IN ('none', 'active', 'past_due', 'canceled')),
    stripe_customer_id TEXT,
    updated_at INTEGER NOT NULL
  )`);
  if (
    sql
      .exec(
        "SELECT 1 FROM pragma_table_info('jev_paid_hold') WHERE name = 'reservation_id'",
      )
      .toArray().length > 0
  )
    sql.exec("DROP TABLE jev_paid_hold");
  sql.exec(`CREATE TABLE IF NOT EXISTS jev_paid_hold (
    organisation_id TEXT NOT NULL,
    feature TEXT NOT NULL CHECK (feature IN ('mail_classification', 'related_cases', 'screen_relevance')),
    hour_start INTEGER NOT NULL,
    hold_minor INTEGER NOT NULL CHECK (hold_minor > 0),
    PRIMARY KEY (organisation_id, feature, hour_start)
  )`);
}

export function readJevPlan(sql: SqlStorage): OrganisationPlan {
  const row = sql
    .exec<{ plan: string }>("SELECT plan FROM organisation_meta LIMIT 1")
    .toArray()[0];
  return parseOrganisationPlan(row?.plan) ?? organisationPlan(DEFAULT_PLAN_ID);
}

export function readJevPaidUse(
  sql: SqlStorage,
  organisationId: OrganisationId,
): JevPaidUse {
  const row = sql
    .exec<{ enabled: number; spending_limit_minor: number }>(
      "SELECT enabled, spending_limit_minor FROM jev_paid_use WHERE organisation_id = ?",
      organisationId,
    )
    .toArray()[0];
  return row === undefined
    ? {
        enabled: false,
        spendingLimitMinor: readJevPlan(sql).defaultSpendingLimitMinor,
      }
    : {
        enabled: row.enabled === 1,
        spendingLimitMinor: row.spending_limit_minor,
      };
}

export function writeJevPaidUse(
  sql: SqlStorage,
  input: Readonly<{
    organisationId: OrganisationId;
    enabled: boolean;
    spendingLimitMinor: number;
    actorId: string;
    now: number;
  }>,
): void {
  sql.exec(
    `INSERT INTO jev_paid_use (organisation_id, enabled, spending_limit_minor, revision, updated_by, updated_at)
    VALUES (?, ?, ?, 1, ?, ?)
    ON CONFLICT (organisation_id) DO UPDATE SET enabled = excluded.enabled,
      spending_limit_minor = excluded.spending_limit_minor, revision = revision + 1,
      updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    input.organisationId,
    input.enabled ? 1 : 0,
    input.spendingLimitMinor,
    input.actorId,
    input.now,
  );
}

export function readJevPaymentAccount(
  sql: SqlStorage,
  organisationId: OrganisationId,
): JevPaymentAccount {
  const row = sql
    .exec<{
      payment_state: BillingPaymentState;
      stripe_customer_id: string | null;
    }>(
      "SELECT payment_state, stripe_customer_id FROM jev_payment_account WHERE organisation_id = ?",
      organisationId,
    )
    .toArray()[0];
  return row === undefined
    ? { paymentState: "none", stripeCustomerId: null }
    : {
        paymentState: row.payment_state,
        stripeCustomerId: row.stripe_customer_id,
      };
}

export function writeJevPaymentAccount(
  sql: SqlStorage,
  input: Readonly<{
    organisationId: OrganisationId;
    account: JevPaymentAccount;
    now: number;
  }>,
): boolean {
  const current = readJevPaymentAccount(sql, input.organisationId);
  if (
    current.paymentState === input.account.paymentState &&
    current.stripeCustomerId === input.account.stripeCustomerId
  )
    return false;
  sql.exec(
    `INSERT INTO jev_payment_account (organisation_id, payment_state, stripe_customer_id, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (organisation_id) DO UPDATE SET payment_state = excluded.payment_state,
      stripe_customer_id = excluded.stripe_customer_id, updated_at = excluded.updated_at`,
    input.organisationId,
    input.account.paymentState,
    input.account.stripeCustomerId,
    input.now,
  );
  return true;
}

function jevMonthChargeMinor(tokens: number): number {
  const above = Math.max(0, tokens - JEV_PRICE.includedUnits);
  return Math.ceil((above * JEV_PRICE.rateMinor) / JEV_PRICE.rateUnits);
}

function readMonthlyPantryJevTokens(
  sql: SqlStorage,
  organisationId: OrganisationId,
  since: number,
  until: number,
): number {
  const row = sql
    .exec<{ tokens: number }>(
      `SELECT COALESCE(SUM(CASE
        WHEN settlement_state = 'settled' AND input_tokens IS NOT NULL THEN input_tokens
        ELSE reserved_input_tokens END), 0) AS tokens
      FROM typesafe_evaluation WHERE organisation_id = ? AND funding = 'pantry_platform'
        AND reserved_at >= ? AND reserved_at < ?`,
      organisationId,
      since,
      until,
    )
    .toArray()[0];
  if (row === undefined) throw new Error("typesafe_usage_corrupt");
  return row.tokens;
}

export function jevSpendingLimitReached(
  spentMinor: number,
  spendingLimitMinor: number,
): boolean {
  return spentMinor + JEV_HOLD_MINOR >= spendingLimitMinor;
}

export function readJevPaidSpendMinor(
  sql: SqlStorage,
  organisationId: OrganisationId,
  now: number,
): number {
  const month = utcMonth(now);
  return jevMonthChargeMinor(
    readMonthlyPantryJevTokens(sql, organisationId, month.start, month.next),
  );
}

export const admitJevPaidUse: TypeSafePaidUse = (sql, call) => {
  const paid = readJevPaidUse(sql, call.organisationId);
  if (!paid.enabled) return { ok: false, error: "allowance_reached" };
  if (readJevPaymentAccount(sql, call.organisationId).paymentState !== "active")
    return { ok: false, error: "paid_use_unfunded" };
  const month = utcMonth(call.now);
  const chargeMinor = jevMonthChargeMinor(
    readMonthlyPantryJevTokens(
      sql,
      call.organisationId,
      month.start,
      month.next,
    ) + call.reservedInputTokens,
  );
  if (chargeMinor + JEV_HOLD_MINOR > paid.spendingLimitMinor)
    return { ok: false, error: "spending_limit_reached" };
  const feature = JEV_FEATURE_OF_PURPOSE[call.purpose];
  const hourStart = Math.floor(call.now / HOUR_MS) * HOUR_MS;
  return {
    ok: true,
    value: {
      commit: () => {
        sql.exec(
          `INSERT INTO jev_paid_hold (organisation_id, feature, hour_start, hold_minor)
          VALUES (?, ?, ?, ?) ON CONFLICT (organisation_id, feature, hour_start) DO NOTHING`,
          call.organisationId,
          feature,
          hourStart,
          JEV_HOLD_MINOR,
        );
      },
    },
  };
};

export function readJevPaidHold(
  sql: SqlStorage,
  organisationId: OrganisationId,
  feature: JevPaidFeature,
  hourStart: number,
): boolean {
  return (
    sql
      .exec(
        "SELECT 1 FROM jev_paid_hold WHERE organisation_id = ? AND feature = ? AND hour_start = ?",
        organisationId,
        feature,
        hourStart,
      )
      .toArray().length > 0
  );
}
