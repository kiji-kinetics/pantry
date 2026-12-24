import {
  isAiCurrency,
  type AiBalanceState,
  type AiCurrency,
} from "@kiji-kinetics/control-api/portal/ai-balance";

/**
 * The wallet of an Organisation, in the SQLite of its Actor. A wallet has one
 * currency and some amounts. Each amount has its used part and can have an end
 * date. The wallet knows no model and no plan: a caller adds an amount or takes
 * one. An Organisation with no wallet uses Kiji AI for free.
 */

/** From this part of its amounts, the owner hears that little is left. */
const LOW_SHARE = 0.8;

type WalletAmount = Readonly<{
  amountId: string;
  amountMicro: number;
  usedMicro: number;
}>;

export type AiWallet = Readonly<{
  currency: AiCurrency;
  state: AiBalanceState;
  leftMicro: number;
  totalMicro: number;
  /**
   * What the owner must hear now, or null when the owner knows it. The key
   * names the state and the newest amount, so each new amount gives new
   * notices.
   */
  untold: string | null;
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
    sql.exec(
      "INSERT INTO ai_wallet_amount (amount_id, amount_micro, added_at) VALUES ('trial', ?, ?)",
      input.trialMicro,
      input.now,
    );
}

/** The wallet now, or null when Kiji AI is free for the Organisation. */
export function readAiWallet(sql: SqlStorage, now: number): AiWallet | null {
  const currency = readCurrency(sql);
  if (currency === null) return null;
  const amounts = liveAmounts(sql, now);
  const totalMicro = amounts.reduce((all, one) => all + one.amountMicro, 0);
  const usedMicro = amounts.reduce((all, one) => all + one.usedMicro, 0);
  const state =
    usedMicro >= totalMicro
      ? "used_up"
      : usedMicro >= totalMicro * LOW_SHARE
        ? "low"
        : "ready";
  return {
    currency,
    state,
    leftMicro: totalMicro - usedMicro,
    totalMicro,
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
    sql.exec(
      "UPDATE ai_wallet_amount SET used_micro = used_micro + ? WHERE amount_id = ?",
      taken,
      amount.amountId,
    );
    open -= taken;
  }
  return chargeMicro - open;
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
  return sql
    .exec<WalletAmount>(
      `SELECT amount_id AS amountId, amount_micro AS amountMicro,
         used_micro AS usedMicro
       FROM ai_wallet_amount WHERE ends_at IS NULL OR ends_at > ?
       ORDER BY ends_at IS NULL, ends_at, added_at, amount_id`,
      now,
    )
    .toArray();
}
