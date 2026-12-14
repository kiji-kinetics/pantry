// The open items of the books (Plan 110, 1A point 1; migration step 6). A
// link joins a clearing line to the line that it clears, with an amount, a
// date and the actor; no link ever changes. The open amount of a line is its
// amount less its links whose two entries are both live, so the reversal of
// a payment opens the bill again. No row stores an open amount.
import type {
  LedgerClearing,
  LedgerOpenItem,
  LedgerOpenItemList,
  LedgerOpenItemQuery,
  LinkLedgerClearing,
} from "@kiji-kinetics/ledger-contracts";

import {
  type SqlRow,
  sqlActor,
  sqlNumber,
  sqlOptionalText,
  sqlRows,
  sqlText,
} from "./sql.ts";

export const LEDGER_CLEARING_TABLE = `
CREATE TABLE ledger_clearing (
  clearing_id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL UNIQUE,
  clearing_entry_id TEXT NOT NULL,
  clearing_line_no INTEGER NOT NULL,
  cleared_entry_id TEXT NOT NULL,
  cleared_line_no INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  cleared_on TEXT NOT NULL,
  request_key TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  linked_at TEXT NOT NULL
);
CREATE INDEX ledger_clearing_clearing_line ON ledger_clearing (clearing_entry_id, clearing_line_no);
CREATE INDEX ledger_clearing_cleared_line ON ledger_clearing (cleared_entry_id, cleared_line_no);
CREATE INDEX ledger_clearing_request ON ledger_clearing (request_key);
`;

/** At most this many open lines in one page, the oldest first. */
const OPEN_ITEM_LIMIT = 500;

/** A link counts while neither of its two entries is reversed. */
const LIVE_LINK = `NOT EXISTS (SELECT 1 FROM ledger_entry r
  WHERE r.reverses_entry_id IN (c.clearing_entry_id, c.cleared_entry_id))`;

type ClearingRefusal = Readonly<{
  code:
    | "clearing_line_not_found"
    | "clearing_lines_mismatch"
    | "clearing_entry_not_live"
    | "clearing_exceeds_line"
    | "clearing_key_conflict";
  message: string;
}>;

type ClearingOutcome =
  | Readonly<{ ok: true; value: readonly LedgerClearing[] }>
  | Readonly<{ ok: false; refusal: ClearingRefusal }>;

type LineFacts = Readonly<{
  key: string;
  entryId: string;
  lineNo: number;
  accountCode: string;
  subAccountCode: string | null;
  side: string;
  amount: number;
  bookDate: string;
}>;

/**
 * Adds the links of one call, inside the transaction of its caller. A repeat
 * of the same call answers its links; a different call under its key is
 * refused. Both lines of a link have one account and sub-account and
 * opposite sides, both entries are live, and the live links of each line
 * never exceed its amount.
 */
export function linkClearings(
  sql: SqlStorage,
  input: LinkLedgerClearing,
  digest: string,
  clock: Readonly<{ now(): string; newId(prefix: string): string }>,
): ClearingOutcome {
  const earlier = sqlRows(
    sql,
    "SELECT * FROM ledger_clearing WHERE request_key = ? ORDER BY seq",
    input.requestKey,
  );
  if (earlier.length > 0)
    return earlier.every((row) => sqlText(row, "request_digest") === digest)
      ? { ok: true, value: earlier.map(clearingOf) }
      : refusal(
          "clearing_key_conflict",
          `The key ${input.requestKey} has the links of a different call`,
        );
  const added = new Map<string, number>();
  const rows: {
    clearing: LineFacts;
    cleared: LineFacts;
    amount: number;
  }[] = [];
  for (const [index, link] of input.links.entries()) {
    const clearing = lineFacts(
      sql,
      link.clearing.entryId,
      link.clearing.lineNo,
    );
    const cleared = lineFacts(sql, link.cleared.entryId, link.cleared.lineNo);
    if (clearing === undefined || cleared === undefined)
      return refusal(
        "clearing_line_not_found",
        `Link ${index + 1}: no such line`,
      );
    for (const entryId of [link.clearing.entryId, link.cleared.entryId])
      if (!entryIsLive(sql, entryId))
        return refusal(
          "clearing_entry_not_live",
          `Link ${index + 1}: the entry ${entryId} is not live`,
        );
    if (
      clearing.accountCode !== cleared.accountCode ||
      clearing.subAccountCode !== cleared.subAccountCode ||
      clearing.side === cleared.side
    )
      return refusal(
        "clearing_lines_mismatch",
        `Link ${index + 1}: the lines need one account and sub-account and opposite sides`,
      );
    for (const line of [clearing, cleared]) {
      const total =
        (added.get(line.key) ??
          liveLinkedAmount(sql, line.entryId, line.lineNo)) + link.amount;
      if (total > line.amount)
        return refusal(
          "clearing_exceeds_line",
          `Link ${index + 1}: the links of line ${line.key} would be ${total}, more than its ${line.amount}`,
        );
      added.set(line.key, total);
    }
    rows.push({ clearing, cleared, amount: link.amount });
  }
  let seq = sqlNumber(
    sqlRows(
      sql,
      "SELECT COALESCE(MAX(seq), 0) AS seq FROM ledger_clearing",
    )[0]!,
    "seq",
  );
  const linkedAt = clock.now();
  for (const [index, row] of rows.entries()) {
    seq += 1;
    const clearingId = clock.newId("clr");
    const link = input.links[index]!;
    sql.exec(
      "INSERT INTO ledger_clearing (clearing_id, seq, clearing_entry_id, clearing_line_no, cleared_entry_id, cleared_line_no, amount, cleared_on, request_key, request_digest, actor_kind, actor_id, linked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      clearingId,
      seq,
      link.clearing.entryId,
      link.clearing.lineNo,
      link.cleared.entryId,
      link.cleared.lineNo,
      row.amount,
      input.date ?? row.clearing.bookDate,
      input.requestKey,
      digest,
      input.actor.kind,
      input.actor.id,
      linkedAt,
    );
  }
  return {
    ok: true,
    value: sqlRows(
      sql,
      "SELECT * FROM ledger_clearing WHERE request_key = ? ORDER BY seq",
      input.requestKey,
    ).map(clearingOf),
  };
}

/** The links whose clearing line is a line of the entry, for the export. */
export function entryClearings(
  sql: SqlStorage,
  entryId: string,
): LedgerClearing[] {
  return sqlRows(
    sql,
    "SELECT * FROM ledger_clearing WHERE clearing_entry_id = ? ORDER BY seq",
    entryId,
  ).map(clearingOf);
}

/**
 * Each line of an account (and a sub-account) of a live entry on or before
 * the date, with its open amount above 0: its amount less its live links of
 * that date or before. The oldest come first; `after` (`<entry id>:<line
 * no>`) starts the page after that line. Undefined when `after` names no
 * line.
 */
export function openItems(
  sql: SqlStorage,
  query: LedgerOpenItemQuery & Readonly<{ date: string }>,
): LedgerOpenItemList | undefined {
  const linked = (end: "clearing" | "cleared") =>
    `COALESCE((SELECT SUM(c.amount) FROM ledger_clearing c
      WHERE c.${end}_entry_id = l.entry_id AND c.${end}_line_no = l.line_no
        AND c.cleared_on <= ? AND ${LIVE_LINK}), 0)`;
  const sub =
    query.subAccountCode === undefined ? "" : "AND l.sub_account_code = ?";
  let start: readonly [string, number, number] | undefined;
  if (query.after !== undefined) {
    const [entryId, lineNo] = query.after.split(":");
    const row = sqlRows(
      sql,
      "SELECT book_date, seq FROM ledger_entry WHERE entry_id = ?",
      entryId!,
    )[0];
    if (row === undefined) return undefined;
    start = [sqlText(row, "book_date"), sqlNumber(row, "seq"), Number(lineNo)];
  }
  const rows = sqlRows(
    sql,
    `SELECT * FROM (
      SELECT l.entry_id, l.line_no, l.sub_account_code, l.side, l.amount,
        l.memo AS line_memo, e.memo AS entry_memo, e.book_date, e.seq,
        e.source_kind, e.source_id, e.counterparty, e.registration_number,
        l.amount - ${linked("clearing")} - ${linked("cleared")} AS open_amount
      FROM ledger_line l JOIN ledger_entry e ON e.entry_id = l.entry_id
      WHERE l.account_code = ? ${sub} AND e.book_date <= ?
        AND e.reverses_entry_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.entry_id)
    ) WHERE open_amount > 0
      ${start === undefined ? "" : "AND (book_date, seq, line_no) > (?, ?, ?)"}
    ORDER BY book_date, seq, line_no LIMIT ?`,
    query.date,
    query.date,
    query.accountCode,
    ...(query.subAccountCode === undefined ? [] : [query.subAccountCode]),
    query.date,
    ...(start ?? []),
    OPEN_ITEM_LIMIT + 1,
  );
  return {
    accountCode: query.accountCode,
    subAccountCode: query.subAccountCode ?? null,
    date: query.date,
    items: rows.slice(0, OPEN_ITEM_LIMIT).map((row): LedgerOpenItem => ({
      entryId: sqlText(row, "entry_id"),
      lineNo: sqlNumber(row, "line_no"),
      bookDate: sqlText(row, "book_date"),
      source: {
        kind: sqlText(row, "source_kind"),
        id: sqlText(row, "source_id"),
      },
      subAccountCode: sqlOptionalText(row, "sub_account_code"),
      side: sqlText(row, "side") === "credit" ? "credit" : "debit",
      amount: sqlNumber(row, "amount"),
      openAmount: sqlNumber(row, "open_amount"),
      counterparty: sqlText(row, "counterparty"),
      registrationNumber: sqlOptionalText(row, "registration_number"),
      memo: sqlText(row, "line_memo") || sqlText(row, "entry_memo"),
      documentIds: sqlRows(
        sql,
        "SELECT document_id FROM ledger_entry_document WHERE entry_id = ? ORDER BY linked_at, document_id",
        sqlText(row, "entry_id"),
      ).map((link) => sqlText(link, "document_id")),
    })),
    truncated: rows.length > OPEN_ITEM_LIMIT,
  };
}

function lineFacts(
  sql: SqlStorage,
  entryId: string,
  lineNo: number,
): LineFacts | undefined {
  const row = sqlRows(
    sql,
    "SELECT l.account_code, l.sub_account_code, l.side, l.amount, e.book_date FROM ledger_line l JOIN ledger_entry e ON e.entry_id = l.entry_id WHERE l.entry_id = ? AND l.line_no = ?",
    entryId,
    lineNo,
  )[0];
  return row === undefined
    ? undefined
    : {
        key: `${entryId}:${lineNo}`,
        entryId,
        lineNo,
        accountCode: sqlText(row, "account_code"),
        subAccountCode: sqlOptionalText(row, "sub_account_code"),
        side: sqlText(row, "side"),
        amount: sqlNumber(row, "amount"),
        bookDate: sqlText(row, "book_date"),
      };
}

/** A live entry: it reverses nothing, and nothing reverses it. */
function entryIsLive(sql: SqlStorage, entryId: string): boolean {
  return (
    sqlRows(
      sql,
      "SELECT 1 AS live FROM ledger_entry e WHERE e.entry_id = ? AND e.reverses_entry_id IS NULL AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.entry_id)",
      entryId,
    ).length > 0
  );
}

/** The sum of the live links of a line, at either end. */
function liveLinkedAmount(
  sql: SqlStorage,
  entryId: string,
  lineNo: number,
): number {
  return sqlNumber(
    sqlRows(
      sql,
      `SELECT COALESCE(SUM(c.amount), 0) AS linked FROM ledger_clearing c
        WHERE ((c.clearing_entry_id = ? AND c.clearing_line_no = ?)
          OR (c.cleared_entry_id = ? AND c.cleared_line_no = ?))
          AND ${LIVE_LINK}`,
      entryId,
      lineNo,
      entryId,
      lineNo,
    )[0]!,
    "linked",
  );
}

function clearingOf(row: SqlRow): LedgerClearing {
  return {
    clearingId: sqlText(row, "clearing_id"),
    clearing: {
      entryId: sqlText(row, "clearing_entry_id"),
      lineNo: sqlNumber(row, "clearing_line_no"),
    },
    cleared: {
      entryId: sqlText(row, "cleared_entry_id"),
      lineNo: sqlNumber(row, "cleared_line_no"),
    },
    amount: sqlNumber(row, "amount"),
    date: sqlText(row, "cleared_on"),
    requestKey: sqlText(row, "request_key"),
    actor: sqlActor(row, "actor")!,
    linkedAt: sqlText(row, "linked_at"),
  };
}

function refusal(
  code: ClearingRefusal["code"],
  message: string,
): ClearingOutcome {
  return { ok: false, refusal: { code, message } };
}
