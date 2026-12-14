// The statements of the books (Plan 110 phase 7; migration step 9). An
// account with statements is a sub-account of the chart: a bank account or a
// card, with the closing day of a card and the column map of its file. A
// statement line is kept one time: the unique index holds its account, its
// date, its amount, its text, the balance after it and its place among equal
// lines, so a second file over the same dates adds only the new lines. A
// line's balance follows from the line before it in its statement period (a
// bank's never ends; a card's is its cycle), and a file whose first new line
// does not continue from the kept line before it is refused.
//
// A match links a line to an entry that it proves, with a part of the line's
// amount; one line can match many entries. A match counts while its entry is
// live, so a reversal opens the line again, and no row changes. The lines,
// the files and the matches never change: the triggers refuse it. Only the
// column map and the time of its change change on an account.
import {
  LEDGER_STATEMENT_LINE_SOURCE,
  ledgerStatementMonthOf,
  ledgerStatementPeriod,
  type AddLedgerStatementLines,
  type LedgerStatementAccount,
  type LedgerStatementAddResult,
  type LedgerStatementImport,
  type LedgerStatementLineQuery,
  type LedgerStatementLineView,
  type LedgerStatementList,
  type LedgerStatementMatch,
  type LinkLedgerStatementMatch,
  type SetLedgerStatementAccount,
} from "@kiji-kinetics/ledger-contracts";

import type { LedgerOutcome } from "./books.ts";
import { immutableTriggers } from "./schema.ts";
import {
  type SqlRow,
  sqlActor,
  sqlNumber,
  sqlOptionalText,
  sqlRows,
  sqlText,
} from "./sql.ts";

/** The tables of step 9. */
export const LEDGER_STATEMENT_TABLES = `
CREATE TABLE ledger_statement_account (
  account_code TEXT NOT NULL,
  sub_account_code TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('bank', 'card')),
  closing_day INTEGER CHECK (closing_day IS NULL OR closing_day BETWEEN 1 AND 31),
  columns TEXT,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  added_at TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  PRIMARY KEY (account_code, sub_account_code)
);
CREATE TRIGGER ledger_statement_account_no_delete
BEFORE DELETE ON ledger_statement_account
BEGIN SELECT RAISE(ABORT, 'ledger_row_immutable'); END;
CREATE TABLE ledger_statement_line (
  line_id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL UNIQUE,
  account_code TEXT NOT NULL,
  sub_account_code TEXT NOT NULL,
  line_date TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount != 0),
  text TEXT NOT NULL,
  balance INTEGER NOT NULL,
  place INTEGER NOT NULL CHECK (place >= 1),
  document_id TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  added_at TEXT NOT NULL,
  UNIQUE (account_code, sub_account_code, line_date, amount, text, balance, place)
);
CREATE INDEX ledger_statement_line_date ON ledger_statement_line (account_code, sub_account_code, line_date, seq);
CREATE TABLE ledger_statement_import (
  document_id TEXT NOT NULL,
  account_code TEXT NOT NULL,
  sub_account_code TEXT NOT NULL,
  month TEXT NOT NULL,
  line_count INTEGER NOT NULL,
  added_count INTEGER NOT NULL,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  PRIMARY KEY (document_id, account_code, sub_account_code, month)
);
CREATE INDEX ledger_statement_import_month ON ledger_statement_import (account_code, sub_account_code, month);
CREATE TABLE ledger_statement_match (
  match_id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL UNIQUE,
  line_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  request_key TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  matched_at TEXT NOT NULL
);
CREATE INDEX ledger_statement_match_line ON ledger_statement_match (line_id);
CREATE INDEX ledger_statement_match_entry ON ledger_statement_match (entry_id);
CREATE INDEX ledger_statement_match_request ON ledger_statement_match (request_key);
${immutableTriggers("ledger_statement_line")}
${immutableTriggers("ledger_statement_import")}
${immutableTriggers("ledger_statement_match")}
`;

/** At most this many open lines in one answer, the oldest first. */
const OPEN_LINE_LIMIT = 500;

/** A match counts while its entry is live: nothing reverses it. */
const LIVE_MATCH = `NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = m.entry_id)`;

type Clock = Readonly<{ now(): string; newId(prefix: string): string }>;

type Refusal =
  | "statement_account_unknown"
  | "statement_account_has_lines"
  | "statement_lines_invalid"
  | "statement_line_not_found"
  | "statement_entry_invalid"
  | "statement_match_exceeds_line"
  | "statement_match_key_conflict"
  | "sub_account_unknown"
  | "request_invalid"
  | "document_not_found";

function refusal(code: Refusal, message: string): LedgerOutcome<never> {
  return { ok: false, refusal: { code, message } };
}

export function listStatementAccounts(
  sql: SqlStorage,
): LedgerStatementAccount[] {
  return sqlRows(
    sql,
    "SELECT * FROM ledger_statement_account ORDER BY added_at, account_code, sub_account_code",
  ).map(accountOf);
}

function readStatementAccount(
  sql: SqlStorage,
  accountCode: string,
  subAccountCode: string,
): LedgerStatementAccount | undefined {
  const row = sqlRows(
    sql,
    "SELECT * FROM ledger_statement_account WHERE account_code = ? AND sub_account_code = ?",
    accountCode,
    subAccountCode,
  )[0];
  return row === undefined ? undefined : accountOf(row);
}

/**
 * Names an account with statements, or changes its column map, inside the
 * transaction of its caller. The same request again writes nothing; the
 * kind and the closing day stay once the account has a line.
 */
export function setStatementAccount(
  sql: SqlStorage,
  input: SetLedgerStatementAccount,
  at: string,
): LedgerOutcome<
  Readonly<{ account: LedgerStatementAccount; changed: boolean }>
> {
  const sub = sqlRows(
    sql,
    "SELECT role FROM ledger_sub_account WHERE account_code = ? AND code = ?",
    input.accountCode,
    input.subAccountCode,
  )[0];
  if (sub === undefined)
    return refusal(
      "sub_account_unknown",
      `No sub-account ${input.accountCode}/${input.subAccountCode}`,
    );
  const closingDay = input.closingDay ?? null;
  if ((input.kind === "card") !== (closingDay !== null))
    return refusal(
      "request_invalid",
      "A card has its closing day, and a bank account has none",
    );
  const columns =
    input.columns === undefined ? undefined : JSON.stringify(input.columns);
  const earlier = readStatementAccount(
    sql,
    input.accountCode,
    input.subAccountCode,
  );
  if (earlier === undefined) {
    sql.exec(
      "INSERT INTO ledger_statement_account (account_code, sub_account_code, kind, closing_day, columns, actor_kind, actor_id, added_at, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      input.accountCode,
      input.subAccountCode,
      input.kind,
      closingDay,
      columns ?? null,
      input.actor.kind,
      input.actor.id,
      at,
      at,
    );
    return {
      ok: true,
      value: {
        account: readStatementAccount(
          sql,
          input.accountCode,
          input.subAccountCode,
        )!,
        changed: true,
      },
    };
  }
  const sameTerms =
    earlier.kind === input.kind && earlier.closingDay === closingDay;
  if (!sameTerms && hasLines(sql, input.accountCode, input.subAccountCode))
    return refusal(
      "statement_account_has_lines",
      "The account has statement lines: its kind and its closing day stay",
    );
  const sameColumns =
    columns === undefined ||
    columns === JSON.stringify(earlier.columns ?? null);
  if (sameTerms && sameColumns)
    return { ok: true, value: { account: earlier, changed: false } };
  sql.exec(
    "UPDATE ledger_statement_account SET kind = ?, closing_day = ?, columns = COALESCE(?, columns), changed_at = ? WHERE account_code = ? AND sub_account_code = ?",
    input.kind,
    closingDay,
    columns ?? null,
    at,
    input.accountCode,
    input.subAccountCode,
  );
  return {
    ok: true,
    value: {
      account: readStatementAccount(
        sql,
        input.accountCode,
        input.subAccountCode,
      )!,
      changed: true,
    },
  };
}

function hasLines(sql: SqlStorage, accountCode: string, sub: string): boolean {
  return (
    sqlRows(
      sql,
      "SELECT 1 AS one FROM ledger_statement_line WHERE account_code = ? AND sub_account_code = ? LIMIT 1",
      accountCode,
      sub,
    ).length > 0
  );
}

/**
 * Keeps the lines of one statement file, inside the transaction of its
 * caller: each line one time, in the order of the file. A line whose
 * balance does not follow from the line before it in its period refuses
 * the whole file. The file of the month is kept as an import, one time.
 */
export function addStatementLines(
  sql: SqlStorage,
  input: AddLedgerStatementLines,
  clock: Clock,
): LedgerOutcome<
  Readonly<{ result: LedgerStatementAddResult; wrote: boolean }>
> {
  const account = readStatementAccount(
    sql,
    input.accountCode,
    input.subAccountCode,
  );
  if (account === undefined)
    return refusal(
      "statement_account_unknown",
      `${input.accountCode}/${input.subAccountCode} has no statements`,
    );
  if (
    sqlRows(
      sql,
      "SELECT 1 AS one FROM ledger_document WHERE document_id = ?",
      input.documentId,
    ).length === 0
  )
    return refusal("document_not_found", `No document ${input.documentId}`);
  const periodStart = (date: string) =>
    account.kind === "bank"
      ? null
      : ledgerStatementPeriod(account, ledgerStatementMonthOf(account, date))
          .from;
  // The place of each line among the equal lines before it in the file.
  const seen = new Map<string, number>();
  const lines = input.lines.map((line) => {
    const key = JSON.stringify([
      line.date,
      line.amount,
      line.text,
      line.balance,
    ]);
    const place = (seen.get(key) ?? 0) + 1;
    seen.set(key, place);
    return { ...line, place, kept: keptLine(sql, input, { ...line, place }) };
  });
  for (const [index, line] of lines.entries()) {
    if (line.amount === 0)
      return refusal(
        "statement_lines_invalid",
        `Line ${index + 1} has no amount`,
      );
    const before = lines[index - 1];
    const start = periodStart(line.date);
    if (before !== undefined && before.date > line.date)
      return refusal(
        "statement_lines_invalid",
        `Line ${index + 1} comes before the line above it`,
      );
    if (before !== undefined && (start === null || before.date >= start)) {
      if (before.balance + line.amount !== line.balance)
        return refusal(
          "statement_lines_invalid",
          `Line ${index + 1}: ${before.balance} and ${line.amount} do not give ${line.balance}`,
        );
      continue;
    }
    // The first line of the file, or of a card's cycle: it is kept, or it
    // continues from the kept line before it in its period.
    if (line.kept !== undefined) continue;
    const previous = sqlRows(
      sql,
      `SELECT balance FROM ledger_statement_line
        WHERE account_code = ? AND sub_account_code = ? AND line_date <= ?
          ${start === null ? "" : "AND line_date >= ?"}
        ORDER BY line_date DESC, seq DESC LIMIT 1`,
      input.accountCode,
      input.subAccountCode,
      line.date,
      ...(start === null ? [] : [start]),
    )[0];
    const opening =
      previous === undefined
        ? account.kind === "bank"
          ? null
          : 0
        : sqlNumber(previous, "balance");
    if (opening !== null && opening + line.amount !== line.balance)
      return refusal(
        "statement_lines_invalid",
        `Line ${index + 1} does not continue from the balance ${opening}`,
      );
  }
  let seq = sqlNumber(
    sqlRows(
      sql,
      "SELECT COALESCE(MAX(seq), 0) AS seq FROM ledger_statement_line",
    )[0]!,
    "seq",
  );
  const addedAt = clock.now();
  const ids: { lineId: string; added: boolean }[] = [];
  for (const line of lines) {
    if (line.kept !== undefined) {
      ids.push({ lineId: line.kept, added: false });
      continue;
    }
    // Two equal lines of one file have their places; a line that came in
    // this same file above is kept already by its insert.
    const again = keptLine(sql, input, line);
    if (again !== undefined) {
      ids.push({ lineId: again, added: false });
      continue;
    }
    seq += 1;
    const lineId = clock.newId("stl");
    sql.exec(
      "INSERT INTO ledger_statement_line (line_id, seq, account_code, sub_account_code, line_date, amount, text, balance, place, document_id, actor_kind, actor_id, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      lineId,
      seq,
      input.accountCode,
      input.subAccountCode,
      line.date,
      line.amount,
      line.text,
      line.balance,
      line.place,
      input.documentId,
      input.actor.kind,
      input.actor.id,
      addedAt,
    );
    ids.push({ lineId, added: true });
  }
  const added = ids.filter((each) => each.added).length;
  const importKey = [
    input.documentId,
    input.accountCode,
    input.subAccountCode,
    input.month,
  ] as const;
  const newImport = readImport(sql, importKey) === undefined;
  if (newImport)
    sql.exec(
      "INSERT INTO ledger_statement_import (document_id, account_code, sub_account_code, month, line_count, added_count, actor_kind, actor_id, imported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      ...importKey,
      lines.length,
      added,
      input.actor.kind,
      input.actor.id,
      addedAt,
    );
  return {
    ok: true,
    value: {
      result: {
        import: readImport(sql, importKey)!,
        added,
        known: ids.length - added,
        lines: ids.map(({ lineId, added: isNew }) => ({
          ...lineView(sql, readLineRow(sql, lineId)!),
          added: isNew,
        })),
      },
      wrote: newImport || added > 0,
    },
  };
}

/** The id of a kept line equal to `line`, or undefined. */
function keptLine(
  sql: SqlStorage,
  account: Readonly<{ accountCode: string; subAccountCode: string }>,
  line: Readonly<{
    date: string;
    amount: number;
    text: string;
    balance: number;
    place: number;
  }>,
): string | undefined {
  const row = sqlRows(
    sql,
    "SELECT line_id FROM ledger_statement_line WHERE account_code = ? AND sub_account_code = ? AND line_date = ? AND amount = ? AND text = ? AND balance = ? AND place = ?",
    account.accountCode,
    account.subAccountCode,
    line.date,
    line.amount,
    line.text,
    line.balance,
    line.place,
  )[0];
  return row === undefined ? undefined : sqlText(row, "line_id");
}

/**
 * The statement of an account for a month (its period, its files, the
 * balances before and after it and its lines), or each line whose live
 * matches do not cover its amount.
 */
export function statementLines(
  sql: SqlStorage,
  query: LedgerStatementLineQuery,
): LedgerOutcome<LedgerStatementList> {
  if (!("month" in query)) {
    const filters = [
      ...(query.accountCode === undefined ? [] : ["l.account_code = ?"]),
      ...(query.subAccountCode === undefined ? [] : ["l.sub_account_code = ?"]),
      ...(query.lineId === undefined ? [] : ["l.line_id = ?"]),
    ];
    const rows = sqlRows(
      sql,
      `SELECT l.* FROM ledger_statement_line l
        WHERE ABS(l.amount) > COALESCE((SELECT SUM(m.amount) FROM ledger_statement_match m
          WHERE m.line_id = l.line_id AND ${LIVE_MATCH}), 0)
          ${filters.map((each) => `AND ${each}`).join(" ")}
        ORDER BY l.line_date, l.seq LIMIT ?`,
      ...(query.accountCode === undefined ? [] : [query.accountCode]),
      ...(query.subAccountCode === undefined ? [] : [query.subAccountCode]),
      ...(query.lineId === undefined ? [] : [query.lineId]),
      OPEN_LINE_LIMIT + 1,
    );
    return {
      ok: true,
      value: {
        account: null,
        month: null,
        from: null,
        to: null,
        imports: [],
        openingBalance: null,
        closingBalance: null,
        lines: rows.slice(0, OPEN_LINE_LIMIT).map((row) => lineView(sql, row)),
        truncated: rows.length > OPEN_LINE_LIMIT,
      },
    };
  }
  const account = readStatementAccount(
    sql,
    query.accountCode,
    query.subAccountCode,
  );
  if (account === undefined)
    return refusal(
      "statement_account_unknown",
      `${query.accountCode}/${query.subAccountCode} has no statements`,
    );
  const { from, to } = ledgerStatementPeriod(account, query.month);
  const keys = [query.accountCode, query.subAccountCode] as const;
  const balanceAt = (operator: "<" | "<=", date: string) => {
    const row = sqlRows(
      sql,
      `SELECT balance FROM ledger_statement_line
        WHERE account_code = ? AND sub_account_code = ? AND line_date ${operator} ?
          ${account.kind === "card" && operator === "<=" ? "AND line_date >= ?" : ""}
        ORDER BY line_date DESC, seq DESC LIMIT 1`,
      ...keys,
      date,
      ...(account.kind === "card" && operator === "<=" ? [from] : []),
    )[0];
    return row === undefined ? null : sqlNumber(row, "balance");
  };
  const imports = sqlRows(
    sql,
    "SELECT * FROM ledger_statement_import WHERE account_code = ? AND sub_account_code = ? AND month = ? ORDER BY imported_at, document_id",
    ...keys,
    query.month,
  ).map(importOf);
  const opening = account.kind === "card" ? 0 : balanceAt("<", from);
  const closing = balanceAt("<=", to);
  return {
    ok: true,
    value: {
      account,
      month: query.month,
      from,
      to,
      imports,
      openingBalance: opening,
      // A card's period with no line owes nothing; a bank's keeps its
      // balance from before.
      closingBalance: closing ?? (account.kind === "card" ? 0 : opening),
      lines: sqlRows(
        sql,
        "SELECT * FROM ledger_statement_line WHERE account_code = ? AND sub_account_code = ? AND line_date >= ? AND line_date <= ? ORDER BY line_date, seq",
        ...keys,
        from,
        to,
      ).map((row) => lineView(sql, row)),
      truncated: false,
    },
  };
}

/**
 * Adds the matches of one call, inside the transaction of its caller. A
 * repeat of the same call answers its matches; a different call under its
 * key is refused. Each entry is live and has a line of the line's account
 * (of its sub-account, or with none), and the live matches of a line never
 * exceed its amount.
 */
export function linkStatementMatches(
  sql: SqlStorage,
  input: LinkLedgerStatementMatch,
  digest: string,
  clock: Clock,
): LedgerOutcome<
  Readonly<{ matches: readonly LedgerStatementMatch[]; wrote: boolean }>
> {
  const earlier = sqlRows(
    sql,
    "SELECT * FROM ledger_statement_match WHERE request_key = ? ORDER BY seq",
    input.requestKey,
  );
  if (earlier.length > 0)
    return earlier.every((row) => sqlText(row, "request_digest") === digest)
      ? { ok: true, value: { matches: earlier.map(matchOf), wrote: false } }
      : refusal(
          "statement_match_key_conflict",
          `The key ${input.requestKey} has the matches of a different call`,
        );
  const used = new Map<string, number>();
  for (const [index, link] of input.links.entries()) {
    const line = readLineRow(sql, link.lineId);
    if (line === undefined)
      return refusal(
        "statement_line_not_found",
        `Match ${index + 1}: no line ${link.lineId}`,
      );
    const touches = sqlRows(
      sql,
      `SELECT 1 AS one FROM ledger_line l JOIN ledger_entry e ON e.entry_id = l.entry_id
        WHERE l.entry_id = ? AND l.account_code = ?
          AND (l.sub_account_code = ? OR l.sub_account_code IS NULL)
          AND e.reverses_entry_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.entry_id)
        LIMIT 1`,
      link.entryId,
      sqlText(line, "account_code"),
      sqlText(line, "sub_account_code"),
    );
    if (touches.length === 0)
      return refusal(
        "statement_entry_invalid",
        `Match ${index + 1}: the entry ${link.entryId} is not live or has no line of the account`,
      );
    const total =
      (used.get(link.lineId) ?? matchedAmount(sql, link.lineId)) + link.amount;
    const limit = Math.abs(sqlNumber(line, "amount"));
    if (total > limit)
      return refusal(
        "statement_match_exceeds_line",
        `Match ${index + 1}: the matches of the line would be ${total}, more than its ${limit}`,
      );
    used.set(link.lineId, total);
  }
  let seq = sqlNumber(
    sqlRows(
      sql,
      "SELECT COALESCE(MAX(seq), 0) AS seq FROM ledger_statement_match",
    )[0]!,
    "seq",
  );
  const matchedAt = clock.now();
  for (const link of input.links) {
    seq += 1;
    sql.exec(
      "INSERT INTO ledger_statement_match (match_id, seq, line_id, entry_id, amount, request_key, request_digest, actor_kind, actor_id, matched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      clock.newId("stm"),
      seq,
      link.lineId,
      link.entryId,
      link.amount,
      input.requestKey,
      digest,
      input.actor.kind,
      input.actor.id,
      matchedAt,
    );
  }
  return {
    ok: true,
    value: {
      matches: sqlRows(
        sql,
        "SELECT * FROM ledger_statement_match WHERE request_key = ? ORDER BY seq",
        input.requestKey,
      ).map(matchOf),
      wrote: true,
    },
  };
}

/** The imports of each account, for the head of the export. */
export function listStatementImports(sql: SqlStorage): LedgerStatementImport[] {
  return sqlRows(
    sql,
    "SELECT * FROM ledger_statement_import ORDER BY imported_at, document_id, account_code, sub_account_code, month",
  ).map(importOf);
}

/** The lines after `afterSeq` with each of their matches, for the export. */
export function exportStatementLines(
  sql: SqlStorage,
  afterSeq: number,
  limit: number,
) {
  return sqlRows(
    sql,
    "SELECT * FROM ledger_statement_line WHERE seq > ? ORDER BY seq LIMIT ?",
    afterSeq,
    limit,
  ).map((row) => ({
    ...lineOf(row),
    matches: sqlRows(
      sql,
      "SELECT * FROM ledger_statement_match WHERE line_id = ? ORDER BY seq",
      sqlText(row, "line_id"),
    ).map(matchOf),
  }));
}

function readLineRow(sql: SqlStorage, lineId: string): SqlRow | undefined {
  return sqlRows(
    sql,
    "SELECT * FROM ledger_statement_line WHERE line_id = ?",
    lineId,
  )[0];
}

function matchedAmount(sql: SqlStorage, lineId: string): number {
  return sqlNumber(
    sqlRows(
      sql,
      `SELECT COALESCE(SUM(m.amount), 0) AS matched FROM ledger_statement_match m WHERE m.line_id = ? AND ${LIVE_MATCH}`,
      lineId,
    )[0]!,
    "matched",
  );
}

function readImport(
  sql: SqlStorage,
  key: readonly [string, string, string, string],
): LedgerStatementImport | undefined {
  const row = sqlRows(
    sql,
    "SELECT * FROM ledger_statement_import WHERE document_id = ? AND account_code = ? AND sub_account_code = ? AND month = ?",
    ...key,
  )[0];
  return row === undefined ? undefined : importOf(row);
}

function lineView(sql: SqlStorage, row: SqlRow): LedgerStatementLineView {
  const lineId = sqlText(row, "line_id");
  const matches = sqlRows(
    sql,
    `SELECT * FROM ledger_statement_match m WHERE m.line_id = ? AND ${LIVE_MATCH} ORDER BY m.seq`,
    lineId,
  ).map(matchOf);
  const draft = sqlRows(
    sql,
    "SELECT draft_id FROM ledger_draft WHERE source_kind = ? AND source_id = ? AND state = 'waiting'",
    LEDGER_STATEMENT_LINE_SOURCE,
    lineId,
  )[0];
  return {
    ...lineOf(row),
    matches,
    matchedAmount: matches.reduce((sum, each) => sum + each.amount, 0),
    draftId: draft === undefined ? null : sqlText(draft, "draft_id"),
  };
}

function lineOf(row: SqlRow) {
  return {
    lineId: sqlText(row, "line_id"),
    seq: sqlNumber(row, "seq"),
    accountCode: sqlText(row, "account_code"),
    subAccountCode: sqlText(row, "sub_account_code"),
    date: sqlText(row, "line_date"),
    amount: sqlNumber(row, "amount"),
    text: sqlText(row, "text"),
    balance: sqlNumber(row, "balance"),
    place: sqlNumber(row, "place"),
    documentId: sqlText(row, "document_id"),
    actor: sqlActor(row, "actor")!,
    addedAt: sqlText(row, "added_at"),
  };
}

function accountOf(row: SqlRow): LedgerStatementAccount {
  const columns = sqlOptionalText(row, "columns");
  const closingDay = row.closing_day;
  return {
    accountCode: sqlText(row, "account_code"),
    subAccountCode: sqlText(row, "sub_account_code"),
    kind: sqlText(row, "kind") === "card" ? "card" : "bank",
    closingDay: typeof closingDay === "number" ? closingDay : null,
    columns:
      columns === null
        ? null
        : (JSON.parse(columns) as LedgerStatementAccount["columns"]),
    actor: sqlActor(row, "actor")!,
    addedAt: sqlText(row, "added_at"),
    changedAt: sqlText(row, "changed_at"),
  };
}

function importOf(row: SqlRow): LedgerStatementImport {
  return {
    documentId: sqlText(row, "document_id"),
    accountCode: sqlText(row, "account_code"),
    subAccountCode: sqlText(row, "sub_account_code"),
    month: sqlText(row, "month"),
    lineCount: sqlNumber(row, "line_count"),
    addedCount: sqlNumber(row, "added_count"),
    actor: sqlActor(row, "actor")!,
    importedAt: sqlText(row, "imported_at"),
  };
}

function matchOf(row: SqlRow): LedgerStatementMatch {
  return {
    matchId: sqlText(row, "match_id"),
    lineId: sqlText(row, "line_id"),
    entryId: sqlText(row, "entry_id"),
    amount: sqlNumber(row, "amount"),
    requestKey: sqlText(row, "request_key"),
    actor: sqlActor(row, "actor")!,
    matchedAt: sqlText(row, "matched_at"),
  };
}
