// The owner of a month close (Plan 110 phase 7): the attempt whose key the
// closing month holds (`close_id`). A begin of another attempt is refused
// while the first runs, so two people never run one close, and only the
// attempt that holds the month finishes or stops it. An attempt that began
// more than CLOSE_STALE_MS ago (its Worker stopped between its calls) gives
// the month to the next begin, which goes on from the entries that posted:
// each has its source. Such an attempt also no longer holds the other
// entries of the month: a post of another kind stops it and opens the
// month. A finish is refused while a draft of the month waits,
// because a draft can start while the month is closing.
import type {
  LedgerErrorCode,
  LedgerRefusal,
} from "@kiji-kinetics/ledger-contracts";

import { sqlNumber, sqlOptionalText, sqlRows } from "./sql.ts";

/**
 * An attempt that began this long ago no longer holds its month. A close
 * takes seconds; a person whose close stopped half way waits no longer than
 * this before the next close takes the month, and the entries of the month
 * wait no longer.
 */
const CLOSE_STALE_MS = 3 * 60_000;

/** The columns of the owner: migration step 11 (migrations.ts). */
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

/**
 * Whether no live attempt holds a closing month: none holds it (a close
 * from before the owner), or its attempt is stale.
 */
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

/**
 * What a begin does on a closing month: `repeat` for the attempt that holds
 * it; `take_over` when no live attempt holds it; else `close_running`.
 */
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

/**
 * The refusal of a finish or a stop of a closing month, else undefined: an
 * attempt that does not hold the month, or, for a finish, a draft of the
 * month that waits. A month that no attempt holds takes each attempt.
 */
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
