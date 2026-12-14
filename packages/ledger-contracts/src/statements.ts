// The statements of the books (Plan 110 phase 7; migration step 9). An app
// names the accounts that have statements (a bank account, a card), reads a
// statement file into lines, and links each line to the entries that it
// proves. The engine keeps each line one time: a line is its account, its
// date, its amount, its text, the balance after it and its place among
// equal lines, so a second file over the same dates adds only the new lines.
// A match is a link of a line to an entry with a part of the line's amount;
// it counts while its entry is live, so a reversal opens the line again.
import { Type, type Static } from "typebox";

import {
  PositiveInteger,
  StrictObject,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";

import {
  ledgerLastDay,
  ledgerNextMonth,
  ledgerPreviousMonth,
} from "./local-date.ts";
import {
  ledgerActorSchema,
  ledgerCodeSchema,
  ledgerDateSchema,
  ledgerMonthSchema,
  ledgerStatementAccountSchema,
  ledgerStatementColumnsSchema,
  ledgerStatementImportSchema,
  ledgerStatementKindSchema,
  ledgerStatementLineSchema,
  ledgerStatementMatchSchema,
  type LedgerStatementKind,
} from "./records.ts";

/** The source kind of an entry or a draft whose source is a statement line. */
export const LEDGER_STATEMENT_LINE_SOURCE = "statement_line";

/** One statement file has at most this many lines. */
const LEDGER_STATEMENT_LINE_LIMIT = 2_000;

const requestKeySchema = textLimit(
  Type.String({
    minLength: 8,
    maxLength: 128,
    pattern: "^[A-Za-z0-9_.:-]+$",
  }),
);
const idSchema = textLimit(Type.String({ minLength: 1, maxLength: 64 }));

export type LedgerStatementAccount = Static<
  typeof ledgerStatementAccountSchema
>;
export type LedgerStatementImport = Static<typeof ledgerStatementImportSchema>;
export type LedgerStatementMatch = Static<typeof ledgerStatementMatchSchema>;

/**
 * Names an account with statements, or changes its column map. The
 * sub-account exists; a card has its closing day. The kind and the closing
 * day stay once the account has a line.
 */
const setLedgerStatementAccountSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  subAccountCode: ledgerCodeSchema,
  kind: ledgerStatementKindSchema,
  closingDay: Type.Optional(Type.Integer({ minimum: 1, maximum: 31 })),
  columns: Type.Optional(ledgerStatementColumnsSchema),
  actor: ledgerActorSchema,
});
export type SetLedgerStatementAccount = Static<
  typeof setLedgerStatementAccountSchema
>;
export const parseSetLedgerStatementAccount = recordParser(
  setLedgerStatementAccountSchema,
  "ledger.set_statement_account",
);

export const parseLedgerStatementAccount = recordParser(
  ledgerStatementAccountSchema,
  "ledger.statement_account",
);

const ledgerStatementAccountListSchema = StrictObject({
  statementAccounts: Type.Array(ledgerStatementAccountSchema),
});
export type LedgerStatementAccountList = Static<
  typeof ledgerStatementAccountListSchema
>;
export const parseLedgerStatementAccountList = recordParser(
  ledgerStatementAccountListSchema,
  "ledger.statement_accounts",
);

/**
 * The lines of one statement file for an account and the month that it
 * stands for, in the order of the file. The amount is above 0 when the
 * balance grows. The balance of a card is the sum of the lines of its cycle.
 */
const addLedgerStatementLinesSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  subAccountCode: ledgerCodeSchema,
  month: ledgerMonthSchema,
  documentId: idSchema,
  actor: ledgerActorSchema,
  lines: Type.Array(
    StrictObject({
      date: ledgerDateSchema,
      text: textLimit(Type.String({ maxLength: 200 })),
      amount: Type.Integer({
        minimum: -100_000_000_000,
        maximum: 100_000_000_000,
      }),
      balance: Type.Integer({
        minimum: -100_000_000_000_000,
        maximum: 100_000_000_000_000,
      }),
    }),
    { minItems: 1, maxItems: LEDGER_STATEMENT_LINE_LIMIT },
  ),
});
export type AddLedgerStatementLines = Static<
  typeof addLedgerStatementLinesSchema
>;
export const parseAddLedgerStatementLines = recordParser(
  addLedgerStatementLinesSchema,
  "ledger.add_statement_lines",
);

/**
 * A line as a read gives it: its live matches, the sum of their amounts,
 * and the waiting draft whose source is the line, if any.
 */
const ledgerStatementLineViewSchema = StrictObject({
  ...ledgerStatementLineSchema.properties,
  matches: Type.Array(ledgerStatementMatchSchema),
  matchedAmount: Type.Integer({ minimum: 0 }),
  draftId: Type.Union([Type.String(), Type.Null()]),
});
export type LedgerStatementLineView = Static<
  typeof ledgerStatementLineViewSchema
>;

/** What a file added: the lines of the request in order, each new or known. */
const ledgerStatementAddResultSchema = StrictObject({
  import: ledgerStatementImportSchema,
  added: Type.Integer({ minimum: 0 }),
  known: Type.Integer({ minimum: 0 }),
  lines: Type.Array(
    StrictObject({
      ...ledgerStatementLineViewSchema.properties,
      added: Type.Boolean(),
    }),
  ),
});
export type LedgerStatementAddResult = Static<
  typeof ledgerStatementAddResultSchema
>;
export const parseLedgerStatementAddResult = recordParser(
  ledgerStatementAddResultSchema,
  "ledger.statement_lines_added",
);

/**
 * The query of the statement lines: one account and month, or each open
 * line (of an account, or the one line `lineId` when it is open).
 */
export type LedgerStatementLineQuery = Readonly<
  | { accountCode: string; subAccountCode: string; month: string }
  | {
      accountCode?: string;
      subAccountCode?: string;
      lineId?: string;
      unmatched: true;
    }
>;

/**
 * The statement of an account for a month: its period (a calendar month
 * for a bank; for a card, from the day after the last closing day to the
 * closing day in the month), the files of the month, the balance before
 * and after the period, and its lines. A list of the open lines has no
 * account and no period; its lines are those whose matches do not cover
 * their amount, the oldest first.
 */
const ledgerStatementListSchema = StrictObject({
  account: Type.Union([ledgerStatementAccountSchema, Type.Null()]),
  month: Type.Union([ledgerMonthSchema, Type.Null()]),
  from: Type.Union([ledgerDateSchema, Type.Null()]),
  to: Type.Union([ledgerDateSchema, Type.Null()]),
  imports: Type.Array(ledgerStatementImportSchema),
  openingBalance: Type.Union([Type.Integer(), Type.Null()]),
  closingBalance: Type.Union([Type.Integer(), Type.Null()]),
  lines: Type.Array(ledgerStatementLineViewSchema),
  /** True when more than 500 lines are open. */
  truncated: Type.Boolean(),
});
export type LedgerStatementList = Static<typeof ledgerStatementListSchema>;
export const parseLedgerStatementList = recordParser(
  ledgerStatementListSchema,
  "ledger.statement_lines",
);

/**
 * Links statement lines to the entries that they prove. The entry is live
 * and has a line of the statement's account (and its sub-account, or none),
 * and the live matches of a line never exceed its amount. One call, one key.
 */
const linkLedgerStatementMatchSchema = StrictObject({
  requestKey: requestKeySchema,
  actor: ledgerActorSchema,
  links: Type.Array(
    StrictObject({
      lineId: idSchema,
      entryId: idSchema,
      amount: PositiveInteger,
    }),
    { minItems: 1, maxItems: 50 },
  ),
});
export type LinkLedgerStatementMatch = Static<
  typeof linkLedgerStatementMatchSchema
>;
export const parseLinkLedgerStatementMatch = recordParser(
  linkLedgerStatementMatchSchema,
  "ledger.link_statement_match",
);

const ledgerStatementMatchResultSchema = StrictObject({
  matches: Type.Array(ledgerStatementMatchSchema),
});
export type LedgerStatementMatchResult = Static<
  typeof ledgerStatementMatchResultSchema
>;
export const parseLedgerStatementMatchResult = recordParser(
  ledgerStatementMatchResultSchema,
  "ledger.statement_matches",
);

/** The closing date of a card in a month: its closing day, or the last day. */
export function ledgerCardClosingDate(
  month: string,
  closingDay: number,
): string {
  const last = ledgerLastDay(month);
  return Number(last.slice(8)) <= closingDay
    ? last
    : `${month}-${String(closingDay).padStart(2, "0")}`;
}

/**
 * The days of the statement of a month: the calendar month for a bank; for
 * a card, the day after the closing date of the month before to the
 * closing date of the month.
 */
export function ledgerStatementPeriod(
  account: Readonly<{ kind: LedgerStatementKind; closingDay: number | null }>,
  month: string,
): Readonly<{ from: string; to: string }> {
  if (account.kind === "bank" || account.closingDay === null)
    return { from: `${month}-01`, to: ledgerLastDay(month) };
  const before = ledgerCardClosingDate(
    ledgerPreviousMonth(month),
    account.closingDay,
  );
  const next = new Date(`${before}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return {
    from: next.toISOString().slice(0, 10),
    to: ledgerCardClosingDate(month, account.closingDay),
  };
}

/** The month whose statement period holds a date (a card's cycle). */
export function ledgerStatementMonthOf(
  account: Readonly<{ kind: LedgerStatementKind; closingDay: number | null }>,
  date: string,
): string {
  const month = date.slice(0, 7);
  return date <= ledgerStatementPeriod(account, month).to
    ? month
    : ledgerNextMonth(month);
}
