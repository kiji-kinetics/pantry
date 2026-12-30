import type {
  LedgerErrorCode,
  LedgerRefusal,
} from "@kiji-kinetics/ledger-contracts";

import { sqlNumber, sqlOptionalText, sqlRows } from "./sql.ts";

const CLOSE_STALE_MS = 3 * 60_000;

export const LEDGER_CLOSE_OWNER_COLUMNS = `
ALTER TABLE ledger_period ADD COLUMN close_id TEXT;
ALTER TABLE ledger_period ADD COLUMN close_began_at TEXT;`;

type Outcome<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; refusal: LedgerRefusal }>;

function refusal(code: LedgerErrorCode, message: string): Outcome<never> {
  return { ok: false, refusal: { code, message } };
}

function ownerOf(
  sql: SqlStorage,
  month: string,
): Readonly<{ closeId: string | null; beganAt: string | null }> {
  const row = sqlRows(
    sql,
    "SELECT close_id, close_began_at FROM ledger_period WHERE month = ?",
    month,
  )[0];
  return row === undefined
    ? { closeId: null, beganAt: null }
    : {
        closeId: sqlOptionalText(row, "close_id"),
        beganAt: sqlOptionalText(row, "close_began_at"),
      };
}

export function closeIsStale(
  sql: SqlStorage,
  month: string,
  now: string,
): boolean {
  const owner = ownerOf(sql, month);
  return (
    owner.closeId === null ||
    owner.beganAt === null ||
    Date.parse(now) - Date.parse(owner.beganAt) > CLOSE_STALE_MS
  );
}

export function beginOnClosing(
  sql: SqlStorage,
  month: string,
  closeId: string,
  now: string,
): Outcome<"repeat" | "take_over"> {
  const owner = ownerOf(sql, month);
  if (owner.closeId === closeId) return { ok: true, value: "repeat" };
  if (closeIsStale(sql, month, now)) return { ok: true, value: "take_over" };
  return refusal(
    "close_running",
    `Another close of ${month} runs since ${owner.beganAt}`,
  );
}

export function closeEndRefusal(
  sql: SqlStorage,
  month: string,
  closeId: string,
  end: "finish" | "stop",
): Outcome<never> | undefined {
  const owner = ownerOf(sql, month).closeId;
  if (owner !== null && owner !== closeId)
    return refusal("close_running", `Another close of ${month} holds it`);
  if (end === "stop") return undefined;
  const waiting = sqlNumber(
    sqlRows(
      sql,
      "SELECT COUNT(*) AS waiting FROM ledger_draft WHERE state = 'waiting' AND period = ?",
      month,
    )[0]!,
    "waiting",
  );
  return waiting === 0
    ? undefined
    : refusal(
        "close_rows_waiting",
        `${waiting} draft${waiting === 1 ? "" : "s"} of ${month} wait`,
      );
}
