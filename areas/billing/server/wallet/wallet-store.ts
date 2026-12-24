import {
  isAiCurrency,
  type AiBalanceAmount,
  type AiBalanceState,
  type AiCurrency,
} from "@kiji-kinetics/control-api/portal/ai-balance";
import { convertMicro } from "../prices/charge";

/**
 * The wallet of an Organisation, in the SQLite of its Actor. A wallet has one
 * currency and some amounts: the trial, the month of a plan, and credits. Each
 * amount has its used part and can have an end date. The wallet knows no model
 * and no Stripe: a caller adds an amount or takes one. An Organisation with no
 * wallet uses Kiji AI for free.
 */

/** From this part of its amounts, the owner hears that little is left. */
const LOW_SHARE = 0.8;

/**
 * A new month of a plan starts on its date, before Stripe took the payment.
 * Without the payment, its amount ends after this time.
 */
const UNPAID_MONTH_MS = 7 * 24 * 3_600_000;

type WalletAmount = Readonly<{
  amountId: string;
  amountMicro: number;
  usedMicro: number;
  addedAt: number;
  endsAt: number | null;
}>;

type WalletPlan = Readonly<{
  includedMicro: number;
  /** The end of the last month that was paid. */
  paidUntil: number;
  renews: boolean;
}>;

export type AiWallet = Readonly<{
  currency: AiCurrency;
  /** True after the first payment. The currency then stays. */
  currencyFixed: boolean;
  state: AiBalanceState;
  leftMicro: number;
  totalMicro: number;
  /** The amounts with something left. The first one is used first. */
  amounts: readonly Readonly<{
    kind: AiBalanceAmount["kind"];
    leftMicro: number;
    endsAt: number | null;
  }>[];
  /**
   * What the owner must hear now, or null when the owner knows it. The key
   * names the state and the newest amount, so each new amount gives new
   * notices.
   */
  untold: string | null;
}>;

/** An amount that a shop paid. The same `amountId` adds it one time. */
export type PaidAmount = Readonly<{
  amountId: string;
  currency: AiCurrency;
  amountMicro: number;
  endsAt: number;
}>;

/** The plan of a shop after a change at Stripe. */
export type PlanChange = Readonly<{
  currency: AiCurrency;
  includedMicro: number;
  /** The month that is paid, or null when Stripe waits for a payment. */
  paidMonth: Readonly<{ start: number; end: number }> | null;
  renews: boolean;
}>;

/** Called inside the owning Actor's synchronous schema transaction. */
export function createAiWalletSchema(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS ai_wallet (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    currency TEXT NOT NULL,
    opened_at INTEGER NOT NULL,
    opened_by TEXT NOT NULL,
    told TEXT
  )`);
  sql.exec(`CREATE TABLE IF NOT EXISTS ai_wallet_amount (
    amount_id TEXT PRIMARY KEY,
    amount_micro INTEGER NOT NULL CHECK (amount_micro > 0),
    used_micro INTEGER NOT NULL DEFAULT 0
      CHECK (used_micro BETWEEN 0 AND amount_micro),
    added_at INTEGER NOT NULL,
    ends_at INTEGER
  )`);
  sql.exec(`CREATE TABLE IF NOT EXISTS ai_wallet_plan (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    included_micro INTEGER NOT NULL CHECK (included_micro > 0),
    paid_until INTEGER NOT NULL,
    renews INTEGER NOT NULL CHECK (renews IN (0, 1))
  )`);
}

/** Opens the wallet one time. A second call changes nothing. */
export function openAiWallet(
  sql: SqlStorage,
  input: Readonly<{
    currency: AiCurrency;
    /** Null: the person who owns the shop had the trial before. */
    trialMicro: number | null;
    openedBy: string;
    now: number;
  }>,
): void {
  if (readCurrency(sql) !== null) return;
  sql.exec(
    "INSERT INTO ai_wallet (singleton, currency, opened_at, opened_by) VALUES (1, ?, ?, ?)",
    input.currency,
    input.now,
    input.openedBy,
  );
  if (input.trialMicro !== null)
    insertAmount(sql, {
      amountId: "trial",
      amountMicro: input.trialMicro,
      usedMicro: 0,
      addedAt: input.now,
      endsAt: null,
    });
}

/** The wallet now, or null when Kiji AI is free for the Organisation. */
export function readAiWallet(sql: SqlStorage, now: number): AiWallet | null {
  const currency = readCurrency(sql);
  if (currency === null) return null;
  const live = liveAmounts(sql, now);
  const open = live.filter((one) => one.usedMicro < one.amountMicro);
  // An amount that is used up counts only while nothing else is left.
  const counted = open.length > 0 ? open : live;
  const totalMicro = counted.reduce((all, one) => all + one.amountMicro, 0);
  const usedMicro = counted.reduce((all, one) => all + one.usedMicro, 0);
  const state =
    usedMicro >= totalMicro
      ? "used_up"
      : usedMicro >= totalMicro * LOW_SHARE
        ? "low"
        : "ready";
  return {
    currency,
    currencyFixed: hasPaidAmount(sql),
    state,
    leftMicro: totalMicro - usedMicro,
    totalMicro,
    amounts: open.map((one) => ({
      kind: amountKind(one.amountId),
      leftMicro: one.amountMicro - one.usedMicro,
      endsAt: one.endsAt,
    })),
    untold: untoldState(sql, state),
  };
}

/**
 * Takes a charge from the amounts, the one that ends first before the others,
 * and gives back what they covered. A charge above the balance empties the
 * wallet: Kiji pays the rest, because an answer that runs finishes. The caller
 * takes each charge one time, in the transaction of its own record.
 */
export function takeFromAiWallet(
  sql: SqlStorage,
  chargeMicro: number,
  now: number,
): number {
  let open = chargeMicro;
  for (const amount of liveAmounts(sql, now)) {
    const taken = Math.min(open, amount.amountMicro - amount.usedMicro);
    if (taken <= 0) continue;
    // The month that nobody paid yet gets its row with its first charge.
    insertAmount(sql, amount);
    sql.exec(
      "UPDATE ai_wallet_amount SET used_micro = used_micro + ? WHERE amount_id = ?",
      taken,
      amount.amountId,
    );
    open -= taken;
  }
  return chargeMicro - open;
}

/**
 * Adds an amount that the shop paid. A repeat changes nothing. The first
 * payment sets the currency: the trial moves to it at the fixed rate, and the
 * answer names the old currency so that the caller moves its own records.
 */
export function addPaidAmount(
  sql: SqlStorage,
  amount: PaidAmount,
  now: number,
): AiCurrency | null {
  const { currency, moved } = settleCurrency(sql, amount.currency, now);
  const amountMicro = convertMicro(
    amount.amountMicro,
    amount.currency,
    currency,
  );
  insertAmount(sql, {
    amountId: amount.amountId,
    amountMicro,
    usedMicro: 0,
    addedAt: now,
    endsAt: amount.endsAt,
  });
  return moved;
}

/**
 * Keeps the plan and adds the month that was paid. A larger plan in the same
 * month raises the amount of that month, and keeps what was used. Null: the
 * plan ended. The month that was paid stays until its end, and a month that
 * nobody paid ends now.
 */
export function changeWalletPlan(
  sql: SqlStorage,
  change: PlanChange | null,
  now: number,
): AiCurrency | null {
  const last = readPlan(sql);
  if (change === null) {
    if (last === null || !last.renews) return null;
    sql.exec("UPDATE ai_wallet_plan SET renews = 0");
    endAmount(sql, monthId(last.paidUntil), now);
    return null;
  }
  const { currency, moved } = settleCurrency(sql, change.currency, now);
  const includedMicro = convertMicro(
    change.includedMicro,
    change.currency,
    currency,
  );
  const month = change.paidMonth;
  if (month !== null) {
    const amountId = monthId(month.start);
    insertAmount(sql, {
      amountId,
      amountMicro: includedMicro,
      usedMicro: 0,
      addedAt: now,
      endsAt: month.end,
    });
    sql.exec(
      `UPDATE ai_wallet_amount
       SET amount_micro = MAX(amount_micro, ?1), ends_at = ?2
       WHERE amount_id = ?3 AND (amount_micro < ?1 OR ends_at IS NOT ?2)`,
      includedMicro,
      month.end,
      amountId,
    );
  }
  const paidUntil = Math.max(month?.end ?? 0, last?.paidUntil ?? 0);
  // Before its first payment a plan gives nothing.
  if (paidUntil === 0) return moved;
  sql.exec(
    `INSERT INTO ai_wallet_plan (singleton, included_micro, paid_until, renews)
     VALUES (1, ?, ?, ?)
     ON CONFLICT (singleton) DO UPDATE SET
       included_micro = excluded.included_micro,
       paid_until = excluded.paid_until,
       renews = excluded.renews
     WHERE included_micro <> excluded.included_micro
       OR paid_until <> excluded.paid_until OR renews <> excluded.renews`,
    includedMicro,
    paidUntil,
    change.renews ? 1 : 0,
  );
  return moved;
}

/** Ends an amount now, after its payment went back. A repeat writes nothing. */
export function endAmount(
  sql: SqlStorage,
  amountId: string,
  now: number,
): void {
  sql.exec(
    "UPDATE ai_wallet_amount SET ends_at = ?1 WHERE amount_id = ?2 AND (ends_at IS NULL OR ends_at > ?1)",
    now,
    amountId,
  );
}

/** Keeps that the owner heard this. A repeat writes nothing. */
export function markAiWalletTold(sql: SqlStorage, told: string): void {
  sql.exec(
    "UPDATE ai_wallet SET told = ? WHERE singleton = 1 AND told IS NOT ?",
    told,
    told,
  );
}

function readCurrency(sql: SqlStorage): AiCurrency | null {
  const row = sql
    .exec<{ currency: string }>("SELECT currency FROM ai_wallet")
    .toArray()[0];
  if (row === undefined) return null;
  if (!isAiCurrency(row.currency)) throw new Error("ai_wallet_corrupt");
  return row.currency;
}

/**
 * The currency of the wallet for a payment. `moved` is the old currency when
 * the first payment changed it.
 */
function settleCurrency(
  sql: SqlStorage,
  paid: AiCurrency,
  now: number,
): Readonly<{ currency: AiCurrency; moved: AiCurrency | null }> {
  openAiWallet(sql, {
    currency: paid,
    trialMicro: null,
    openedBy: "payment",
    now,
  });
  const present = readCurrency(sql) ?? paid;
  if (present === paid || hasPaidAmount(sql))
    return { currency: present, moved: null };
  sql.exec("UPDATE ai_wallet SET currency = ?", paid);
  for (const one of storedAmounts(sql))
    sql.exec(
      "UPDATE ai_wallet_amount SET amount_micro = ?, used_micro = ? WHERE amount_id = ?",
      convertMicro(one.amountMicro, present, paid),
      convertMicro(one.usedMicro, present, paid),
      one.amountId,
    );
  return { currency: paid, moved: present };
}

function hasPaidAmount(sql: SqlStorage): boolean {
  return storedAmounts(sql).some((one) => amountKind(one.amountId) !== "trial");
}

function untoldState(sql: SqlStorage, state: AiBalanceState): string | null {
  if (state === "ready") return null;
  const newest = sql
    .exec<{ amount_id: string }>(
      "SELECT amount_id FROM ai_wallet_amount ORDER BY added_at DESC, amount_id DESC LIMIT 1",
    )
    .toArray()[0];
  const key = `${state}_${newest?.amount_id ?? "empty"}`;
  const told = sql
    .exec<{ told: string | null }>("SELECT told FROM ai_wallet")
    .toArray()[0]?.told;
  return told === key ? null : key;
}

/** The amounts that did not end. The one that ends first comes first. */
function liveAmounts(sql: SqlStorage, now: number): readonly WalletAmount[] {
  const stored = storedAmounts(sql);
  const month = unpaidMonth(readPlan(sql), now);
  return [
    ...stored,
    ...(month === null || stored.some((one) => one.amountId === month.amountId)
      ? []
      : [month]),
  ]
    .filter((one) => one.endsAt === null || one.endsAt > now)
    .sort(
      (a, b) =>
        (a.endsAt ?? Infinity) - (b.endsAt ?? Infinity) ||
        a.addedAt - b.addedAt,
    );
}

/** The month that started on its date while Stripe takes the payment. */
function unpaidMonth(
  plan: WalletPlan | null,
  now: number,
): WalletAmount | null {
  return plan?.renews === true && now >= plan.paidUntil
    ? {
        amountId: monthId(plan.paidUntil),
        amountMicro: plan.includedMicro,
        usedMicro: 0,
        addedAt: plan.paidUntil,
        endsAt: plan.paidUntil + UNPAID_MONTH_MS,
      }
    : null;
}

function readPlan(sql: SqlStorage): WalletPlan | null {
  const row = sql
    .exec<{ includedMicro: number; paidUntil: number; renews: number }>(
      `SELECT included_micro AS includedMicro, paid_until AS paidUntil, renews
       FROM ai_wallet_plan`,
    )
    .toArray()[0];
  return row === undefined ? null : { ...row, renews: row.renews === 1 };
}

function storedAmounts(sql: SqlStorage): readonly WalletAmount[] {
  return sql
    .exec<WalletAmount>(
      `SELECT amount_id AS amountId, amount_micro AS amountMicro,
         used_micro AS usedMicro, added_at AS addedAt, ends_at AS endsAt
       FROM ai_wallet_amount`,
    )
    .toArray();
}

/** Stores a new amount. An amount with the same id stays as it is. */
function insertAmount(sql: SqlStorage, amount: WalletAmount): void {
  sql.exec(
    `INSERT INTO ai_wallet_amount (amount_id, amount_micro, used_micro, added_at, ends_at)
     VALUES (?, ?, ?, ?, ?) ON CONFLICT (amount_id) DO NOTHING`,
    amount.amountId,
    amount.amountMicro,
    amount.usedMicro,
    amount.addedAt,
    amount.endsAt,
  );
}

/** The id of the month of a plan that starts at this time. */
function monthId(start: number): string {
  return `plan_${String(start)}`;
}

function amountKind(amountId: string): AiBalanceAmount["kind"] {
  if (amountId === "trial") return "trial";
  return amountId.startsWith("plan_") ? "plan" : "credits";
}
