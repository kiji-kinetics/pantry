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

export const LEDGER_STATEMENT_LINE_SOURCE = "statement_line";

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

const ledgerStatementLineViewSchema = StrictObject({
  ...ledgerStatementLineSchema.properties,
  matches: Type.Array(ledgerStatementMatchSchema),
  matchedAmount: Type.Integer({ minimum: 0 }),
  draftId: Type.Union([Type.String(), Type.Null()]),
});
export type LedgerStatementLineView = Static<
  typeof ledgerStatementLineViewSchema
>;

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

export type LedgerStatementLineQuery = Readonly<
  | { accountCode: string; subAccountCode: string; month: string }
  | {
      accountCode?: string;
      subAccountCode?: string;
      lineId?: string;
      unmatched: true;
    }
>;

const ledgerStatementListSchema = StrictObject({
  account: Type.Union([ledgerStatementAccountSchema, Type.Null()]),
  month: Type.Union([ledgerMonthSchema, Type.Null()]),
  from: Type.Union([ledgerDateSchema, Type.Null()]),
  to: Type.Union([ledgerDateSchema, Type.Null()]),
  imports: Type.Array(ledgerStatementImportSchema),
  openingBalance: Type.Union([Type.Integer(), Type.Null()]),
  closingBalance: Type.Union([Type.Integer(), Type.Null()]),
  lines: Type.Array(ledgerStatementLineViewSchema),
  truncated: Type.Boolean(),
});
export type LedgerStatementList = Static<typeof ledgerStatementListSchema>;
export const parseLedgerStatementList = recordParser(
  ledgerStatementListSchema,
  "ledger.statement_lines",
);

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

export function ledgerCardClosingDate(
  month: string,
  closingDay: number,
): string {
  const last = ledgerLastDay(month);
  return Number(last.slice(8)) <= closingDay
    ? last
    : `${month}-${String(closingDay).padStart(2, "0")}`;
}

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

export function ledgerStatementMonthOf(
  account: Readonly<{ kind: LedgerStatementKind; closingDay: number | null }>,
  date: string,
): string {
  const month = date.slice(0, 7);
  return date <= ledgerStatementPeriod(account, month).to
    ? month
    : ledgerNextMonth(month);
}
