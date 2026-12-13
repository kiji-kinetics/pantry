// The fixed entries of the books (Plan 110 phase 6; migration step 7). A
// fixed entry is a contract that posts the same entry each month, such as
// rent, or a loan whose repayment schedule splits each payment into its
// principal and its interest. The engine knows no contract: a fixed entry
// names its accounts, its amount and its days. This module is the owner of
// the state of a fixed entry (fixed-entry.machine.ts): `active`, then
// `ended` when a person ends it. A fixed entry never goes away, and its
// terms and its schedule never change: the triggers refuse it.
import {
  LEDGER_FIXED_ENTRY_SOURCE,
  ledgerPreviousMonth,
  type AddLedgerFixedEntry,
  type EndLedgerFixedEntry,
  type LedgerFixedEntry,
  type LedgerLineInput,
  type LedgerScheduleRow,
} from "@kiji-kinetics/ledger-contracts";
import { machineTransition } from "@kiji-kinetics/std/state-machine";

import type { LedgerOutcome } from "./books.ts";
import { LEDGER_FIXED_ENTRY_MACHINE } from "./fixed-entry.machine.ts";
import { immutableTriggers } from "./schema.ts";
import {
  type SqlRow,
  sqlActor,
  sqlNumber,
  sqlOptionalText,
  sqlRows,
  sqlText,
} from "./sql.ts";

/** The columns of a fixed entry that never change after the add. */
const TERMS = [
  "fixed_entry_id",
  "seq",
  "memo",
  "counterparty",
  "registration_number",
  "debit_account_code",
  "debit_sub_account_code",
  "debit_tax_category",
  "debit_invoice_state",
  "credit_account_code",
  "credit_sub_account_code",
  "amount",
  "interest_account_code",
  "interest_sub_account_code",
  "day_of_month",
  "first_month",
  "document_ids",
  "request_key",
  "request_digest",
  "actor_kind",
  "actor_id",
  "added_at",
] as const;

/**
 * The tables of step 7. A fixed entry keeps its terms; only its end
 * (`fixed-entry.machine.ts`) writes the state, the end month and who ended
 * it, one time. The rows of a schedule only come with their fixed entry.
 */
export const LEDGER_FIXED_ENTRY_TABLES = `
CREATE TABLE ledger_fixed_entry (
  fixed_entry_id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL UNIQUE,
  memo TEXT NOT NULL,
  counterparty TEXT NOT NULL,
  registration_number TEXT,
  debit_account_code TEXT NOT NULL,
  debit_sub_account_code TEXT,
  debit_tax_category TEXT,
  debit_invoice_state TEXT,
  credit_account_code TEXT NOT NULL,
  credit_sub_account_code TEXT,
  amount INTEGER CHECK (amount IS NULL OR amount > 0),
  interest_account_code TEXT,
  interest_sub_account_code TEXT,
  day_of_month INTEGER NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
  first_month TEXT NOT NULL,
  end_month TEXT,
  document_ids TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('active', 'ended')),
  request_key TEXT NOT NULL UNIQUE,
  request_digest TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  added_at TEXT NOT NULL,
  ended_at TEXT,
  ended_by_kind TEXT,
  ended_by_id TEXT
);
CREATE TABLE ledger_fixed_entry_schedule (
  fixed_entry_id TEXT NOT NULL,
  row_no INTEGER NOT NULL,
  due_date TEXT NOT NULL,
  month TEXT NOT NULL,
  principal INTEGER NOT NULL CHECK (principal >= 0),
  interest INTEGER NOT NULL CHECK (interest >= 0),
  balance INTEGER NOT NULL CHECK (balance >= 0),
  PRIMARY KEY (fixed_entry_id, row_no),
  UNIQUE (fixed_entry_id, month)
);
CREATE TRIGGER ledger_fixed_entry_terms_fixed
BEFORE UPDATE OF ${TERMS.join(", ")} ON ledger_fixed_entry
BEGIN SELECT RAISE(ABORT, 'ledger_row_immutable'); END;
CREATE TRIGGER ledger_fixed_entry_ended_once
BEFORE UPDATE ON ledger_fixed_entry WHEN OLD.state = 'ended'
BEGIN SELECT RAISE(ABORT, 'ledger_row_immutable'); END;
CREATE TRIGGER ledger_fixed_entry_no_delete
BEFORE DELETE ON ledger_fixed_entry
BEGIN SELECT RAISE(ABORT, 'ledger_row_immutable'); END;
${immutableTriggers("ledger_fixed_entry_schedule")}
`;

/** A fixed entry with the digest of the request that added it. */
export function fixedEntryOfKey(
  sql: SqlStorage,
  requestKey: string,
): LedgerFixedEntry | undefined {
  const row = sqlRows(
    sql,
    "SELECT * FROM ledger_fixed_entry WHERE request_key = ?",
    requestKey,
  )[0];
  return row === undefined ? undefined : fixedEntryOf(sql, row);
}

export function readFixedEntry(
  sql: SqlStorage,
  fixedEntryId: string,
): LedgerFixedEntry | undefined {
  const row = sqlRows(
    sql,
    "SELECT * FROM ledger_fixed_entry WHERE fixed_entry_id = ?",
    fixedEntryId,
  )[0];
  return row === undefined ? undefined : fixedEntryOf(sql, row);
}

/** Each fixed entry in the order of its add, ended ones too. */
export function listFixedEntries(sql: SqlStorage): LedgerFixedEntry[] {
  return sqlRows(sql, "SELECT * FROM ledger_fixed_entry ORDER BY seq").map(
    (row) => fixedEntryOf(sql, row),
  );
}

/**
 * Inserts a new fixed entry and its schedule, inside the transaction of its
 * caller, after the caller checked its accounts and its documents. A
 * schedule ends in the month of its last row unless the request ends it
 * earlier.
 */
export function insertFixedEntry(
  sql: SqlStorage,
  record: Readonly<{
    fixedEntryId: string;
    input: AddLedgerFixedEntry;
    digest: string;
    addedAt: string;
  }>,
): LedgerFixedEntry {
  const { input } = record;
  const seq =
    sqlNumber(
      sqlRows(
        sql,
        "SELECT COALESCE(MAX(seq), 0) AS seq FROM ledger_fixed_entry",
      )[0]!,
      "seq",
    ) + 1;
  const lastRowMonth = input.schedule?.at(-1)?.date.slice(0, 7);
  const endMonth =
    [input.endMonth, lastRowMonth]
      .filter((each): each is string => each !== undefined)
      .sort()[0] ?? null;
  sql.exec(
    `INSERT INTO ledger_fixed_entry (fixed_entry_id, seq, memo, counterparty, registration_number, debit_account_code, debit_sub_account_code, debit_tax_category, debit_invoice_state, credit_account_code, credit_sub_account_code, amount, interest_account_code, interest_sub_account_code, day_of_month, first_month, end_month, document_ids, state, request_key, request_digest, actor_kind, actor_id, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
    record.fixedEntryId,
    seq,
    input.memo,
    input.counterparty ?? "",
    input.registrationNumber ?? null,
    input.debit.accountCode,
    input.debit.subAccountCode ?? null,
    input.debit.taxCategory ?? null,
    input.debit.invoiceState ?? null,
    input.credit.accountCode,
    input.credit.subAccountCode ?? null,
    input.amount ?? null,
    input.interest?.accountCode ?? null,
    input.interest?.subAccountCode ?? null,
    input.dayOfMonth,
    input.firstMonth,
    endMonth,
    JSON.stringify([...new Set(input.documentIds ?? [])]),
    input.requestKey,
    record.digest,
    input.actor.kind,
    input.actor.id,
    record.addedAt,
  );
  for (const [index, row] of (input.schedule ?? []).entries())
    sql.exec(
      "INSERT INTO ledger_fixed_entry_schedule (fixed_entry_id, row_no, due_date, month, principal, interest, balance) VALUES (?, ?, ?, ?, ?, ?, ?)",
      record.fixedEntryId,
      index + 1,
      row.date,
      row.date.slice(0, 7),
      row.principal,
      row.interest,
      row.balance,
    );
  return readFixedEntry(sql, record.fixedEntryId)!;
}

/** The source of the entry of a fixed entry in a month. */
export function fixedEntrySource(fixedEntryId: string, month: string) {
  return { kind: LEDGER_FIXED_ENTRY_SOURCE, id: `${fixedEntryId}.${month}` };
}

/**
 * The date and the lines of the entry of a fixed entry in a month, or
 * undefined when it posts nothing in that month: before its first month,
 * after its end month, or in a month with no row of its schedule. A loan's
 * payment is the principal on the loan account and the interest on the
 * interest account, against the account that pays both.
 */
export function fixedEntryPlan(
  fixed: LedgerFixedEntry,
  month: string,
  lastDayOf: (month: string) => string,
):
  | Readonly<{ bookDate: string; lines: readonly LedgerLineInput[] }>
  | undefined {
  if (month < fixed.firstMonth) return undefined;
  if (fixed.endMonth !== null && month > fixed.endMonth) return undefined;
  if (fixed.amount !== null) {
    const lastDay = lastDayOf(month);
    const day = Math.min(fixed.dayOfMonth, Number(lastDay.slice(8)));
    return {
      bookDate: `${month}-${String(day).padStart(2, "0")}`,
      lines: fixedLines(fixed, { principal: fixed.amount, interest: 0 }),
    };
  }
  const row = fixed.schedule.find((each) => each.date.slice(0, 7) === month);
  return row === undefined
    ? undefined
    : { bookDate: row.date, lines: fixedLines(fixed, row) };
}

/**
 * The lines of one payment: the debit (the expense, or the principal of a
 * loan), the interest when there is some, and the credit of the total. The
 * add checks the accounts with the lines of a payment of 1 and 1.
 */
export function fixedLines(
  fixed: Pick<LedgerFixedEntry, "debit" | "credit" | "interest">,
  payment: Pick<LedgerScheduleRow, "principal" | "interest">,
): LedgerLineInput[] {
  const sub = (code: string | null) =>
    code === null ? {} : { subAccountCode: code };
  const lines: LedgerLineInput[] = [];
  if (payment.principal > 0)
    lines.push({
      accountCode: fixed.debit.accountCode,
      ...sub(fixed.debit.subAccountCode),
      side: "debit",
      amount: payment.principal,
      ...(fixed.debit.taxCategory === null
        ? {}
        : { taxCategory: fixed.debit.taxCategory }),
      ...(fixed.debit.invoiceState === null
        ? {}
        : { invoiceState: fixed.debit.invoiceState }),
    });
  if (payment.interest > 0 && fixed.interest !== null)
    lines.push({
      accountCode: fixed.interest.accountCode,
      ...sub(fixed.interest.subAccountCode),
      side: "debit",
      amount: payment.interest,
    });
  lines.push({
    accountCode: fixed.credit.accountCode,
    ...sub(fixed.credit.subAccountCode),
    side: "credit",
    amount: payment.principal + payment.interest,
  });
  return lines;
}

/**
 * Ends a fixed entry from a month on, inside the transaction of its caller:
 * the end month is the month before. A repeat of the same end answers the
 * fixed entry and writes nothing. The end leaves no live entry of the fixed
 * entry in a month from the end on (`fixed_entry_posted`), and it never
 * moves a later end month: a fixed entry only ends earlier.
 */
export function endFixedEntry(
  sql: SqlStorage,
  fixed: LedgerFixedEntry,
  input: EndLedgerFixedEntry,
  at: string,
): LedgerOutcome<Readonly<{ fixedEntry: LedgerFixedEntry; changed: boolean }>> {
  const endMonth = ledgerPreviousMonth(input.fromMonth);
  if (fixed.state === "ended")
    return fixed.endMonth === endMonth
      ? { ok: true, value: { fixedEntry: fixed, changed: false } }
      : refusal(
          "fixed_entry_ended",
          `The fixed entry ended after ${fixed.endMonth ?? "its start"}`,
        );
  if (fixed.endMonth !== null && endMonth > fixed.endMonth)
    return refusal(
      "request_invalid",
      `The fixed entry ends after ${fixed.endMonth} already`,
    );
  const posted = liveMonths(sql, fixed.fixedEntryId).filter(
    (month) => month >= input.fromMonth,
  );
  const move = machineTransition(LEDGER_FIXED_ENTRY_MACHINE, "active", "end", {
    no_post_from_end: () => posted.length === 0,
  });
  if (!move.allowed)
    return refusal(
      "fixed_entry_posted",
      `The entry of ${posted[0] ?? input.fromMonth} is posted; reverse it first`,
    );
  sql.exec(
    "UPDATE ledger_fixed_entry SET state = ?, end_month = ?, ended_at = ?, ended_by_kind = ?, ended_by_id = ? WHERE fixed_entry_id = ?",
    move.to,
    endMonth,
    at,
    input.actor.kind,
    input.actor.id,
    fixed.fixedEntryId,
  );
  return {
    ok: true,
    value: {
      fixedEntry: readFixedEntry(sql, fixed.fixedEntryId)!,
      changed: true,
    },
  };
}

/** The months with a live entry of the fixed entry, the oldest first. */
function liveMonths(sql: SqlStorage, fixedEntryId: string): string[] {
  const prefix = `${fixedEntryId}.`;
  return sqlRows(
    sql,
    `SELECT e.source_id FROM ledger_entry e
      WHERE e.source_kind = ? AND substr(e.source_id, 1, ?) = ?
        AND e.reverses_entry_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.entry_id)
      ORDER BY e.source_id`,
    LEDGER_FIXED_ENTRY_SOURCE,
    prefix.length,
    prefix,
  ).map((row) => sqlText(row, "source_id").slice(prefix.length));
}

function fixedEntryOf(sql: SqlStorage, row: SqlRow): LedgerFixedEntry {
  const fixedEntryId = sqlText(row, "fixed_entry_id");
  const interestAccount = sqlOptionalText(row, "interest_account_code");
  const amount = row.amount;
  const state = sqlText(row, "state") === "ended" ? "ended" : "active";
  return {
    fixedEntryId,
    seq: sqlNumber(row, "seq"),
    memo: sqlText(row, "memo"),
    counterparty: sqlText(row, "counterparty"),
    registrationNumber: sqlOptionalText(row, "registration_number"),
    debit: {
      accountCode: sqlText(row, "debit_account_code"),
      subAccountCode: sqlOptionalText(row, "debit_sub_account_code"),
      taxCategory: sqlOptionalText(row, "debit_tax_category"),
      invoiceState: sqlOptionalText(row, "debit_invoice_state"),
    },
    credit: {
      accountCode: sqlText(row, "credit_account_code"),
      subAccountCode: sqlOptionalText(row, "credit_sub_account_code"),
    },
    amount: typeof amount === "number" ? amount : null,
    interest:
      interestAccount === null
        ? null
        : {
            accountCode: interestAccount,
            subAccountCode: sqlOptionalText(row, "interest_sub_account_code"),
          },
    schedule: sqlRows(
      sql,
      "SELECT due_date, principal, interest, balance FROM ledger_fixed_entry_schedule WHERE fixed_entry_id = ? ORDER BY row_no",
      fixedEntryId,
    ).map((each) => ({
      date: sqlText(each, "due_date"),
      principal: sqlNumber(each, "principal"),
      interest: sqlNumber(each, "interest"),
      balance: sqlNumber(each, "balance"),
    })),
    dayOfMonth: sqlNumber(row, "day_of_month"),
    firstMonth: sqlText(row, "first_month"),
    endMonth: sqlOptionalText(row, "end_month"),
    documentIds: JSON.parse(sqlText(row, "document_ids")) as string[],
    state,
    actor: sqlActor(row, "actor")!,
    addedAt: sqlText(row, "added_at"),
    endedAt: sqlOptionalText(row, "ended_at"),
    endedBy: sqlActor(row, "ended_by"),
    requestKey: sqlText(row, "request_key"),
    requestDigest: sqlText(row, "request_digest"),
  };
}

function refusal(
  code: "fixed_entry_ended" | "fixed_entry_posted" | "request_invalid",
  message: string,
): LedgerOutcome<never> {
  return { ok: false, refusal: { code, message } };
}
