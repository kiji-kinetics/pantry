import { Type, type Static } from "typebox";

import {
  NonNegativeInteger,
  PositiveInteger,
  StrictObject,
  literalUnion,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import {
  ledgerCodeSchema,
  ledgerDateSchema,
  ledgerMonthSchema,
  ledgerStatementColumnsSchema,
} from "@kiji-kinetics/ledger-contracts";

export const BOOKS_STATEMENT_ACCOUNT = {
  bank: "ordinary_deposits",
  card: "other_payables",
} as const;

const kindSchema = literalUnion(["bank", "card"] as const);

export function booksStatementSubAccountCode(
  kind: Static<typeof kindSchema>,
  number: number,
): string {
  return `${kind}-${number}`;
}

const booksStatementAccountSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  subAccountCode: ledgerCodeSchema,
  kind: kindSchema,
  nameJa: Type.String(),
  nameEn: Type.String(),
  closingDay: Type.Union([
    Type.Integer({ minimum: 1, maximum: 31 }),
    Type.Null(),
  ]),
  hasColumns: Type.Boolean(),
  holder: Type.Union([
    StrictObject({ userId: Type.String(), name: Type.String() }),
    Type.Null(),
  ]),
});
export type BooksStatementAccount = Static<typeof booksStatementAccountSchema>;

export const BOOKS_PAYOUT_PROVIDERS = ["square"] as const;
export type BooksPayoutProvider = (typeof BOOKS_PAYOUT_PROVIDERS)[number];

const booksStatementAccountsSchema = StrictObject({
  accounts: Type.Array(booksStatementAccountSchema),
  members: Type.Array(
    StrictObject({ userId: Type.String(), name: Type.String() }),
  ),
  payoutBanks: Type.Array(
    StrictObject({
      provider: literalUnion(BOOKS_PAYOUT_PROVIDERS),
      subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
    }),
  ),
});
export type BooksStatementAccounts = Static<
  typeof booksStatementAccountsSchema
>;
export const parseBooksStatementAccounts = recordParser(
  booksStatementAccountsSchema,
  "books.statement_accounts",
);

const booksStatementAccountRequestSchema = StrictObject({
  kind: kindSchema,
  name: textLimit(Type.String({ minLength: 1, maxLength: 80 })),
  closingDay: Type.Optional(Type.Integer({ minimum: 1, maximum: 31 })),
});
export type BooksStatementAccountRequest = Static<
  typeof booksStatementAccountRequestSchema
>;

const booksPayoutBankRequestSchema = StrictObject({
  subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
});
export type BooksPayoutBankRequest = Static<
  typeof booksPayoutBankRequestSchema
>;

const booksCardHolderRequestSchema = StrictObject({
  userId: Type.Union([
    textLimit(Type.String({ minLength: 1, maxLength: 128 })),
    Type.Null(),
  ]),
});
export type BooksCardHolderRequest = Static<
  typeof booksCardHolderRequestSchema
>;

const booksReceiptAskSchema = Type.Union([
  StrictObject({
    kind: Type.Literal("asked"),
    name: Type.Union([Type.String(), Type.Null()]),
    askedAt: Type.String(),
    channel: literalUnion(["direct_message", "operations"] as const),
  }),
  StrictObject({
    kind: Type.Literal("not_asked"),
    reason: literalUnion(["no_channel", "not_sent"] as const),
    name: Type.Union([Type.String(), Type.Null()]),
  }),
]);
export type BooksReceiptAsk = Static<typeof booksReceiptAskSchema>;

const BOOKS_STATEMENT_LINE_STATES = [
  "matched",
  "at_close",
  "waiting",
  "fee",
  "open",
] as const;

const booksStatementLineSchema = StrictObject({
  lineId: Type.String(),
  date: ledgerDateSchema,
  text: Type.String(),
  amount: Type.Integer(),
  balance: Type.Integer(),
  state: literalUnion(BOOKS_STATEMENT_LINE_STATES),
  entries: Type.Array(
    StrictObject({ entryId: Type.String(), memo: Type.String() }),
  ),
  draftId: Type.Union([Type.String(), Type.Null()]),
  draftVersion: Type.Union([PositiveInteger, Type.Null()]),
  ask: Type.Union([booksReceiptAskSchema, Type.Null()]),
});
export type BooksStatementLine = Static<typeof booksStatementLineSchema>;

const booksStatementViewSchema = StrictObject({
  account: booksStatementAccountSchema,
  month: ledgerMonthSchema,
  from: ledgerDateSchema,
  to: ledgerDateSchema,
  files: Type.Array(
    StrictObject({
      documentId: Type.String(),
      lineCount: NonNegativeInteger,
      addedCount: NonNegativeInteger,
      importedAt: Type.String(),
    }),
  ),
  openingBalance: Type.Union([Type.Integer(), Type.Null()]),
  closingBalance: Type.Union([Type.Integer(), Type.Null()]),
  lines: Type.Array(booksStatementLineSchema),
});
export type BooksStatementView = Static<typeof booksStatementViewSchema>;
export const parseBooksStatementView = recordParser(
  booksStatementViewSchema,
  "books.statement",
);

const booksStatementUploadResultSchema = Type.Union([
  StrictObject({
    outcome: Type.Literal("columns_needed"),
    fileName: Type.String(),
    headers: Type.Array(Type.String(), { maxItems: 40 }),
    sample: Type.Array(Type.Array(Type.String(), { maxItems: 40 }), {
      maxItems: 5,
    }),
  }),
  StrictObject({
    outcome: Type.Literal("read"),
    added: NonNegativeInteger,
    known: NonNegativeInteger,
    matched: NonNegativeInteger,
    waiting: NonNegativeInteger,
    statement: booksStatementViewSchema,
  }),
]);
export type BooksStatementUploadResult = Static<
  typeof booksStatementUploadResultSchema
>;
export const parseBooksStatementUploadResult = recordParser(
  booksStatementUploadResultSchema,
  "books.statement_upload",
);

export type BooksStatementColumns = Static<typeof ledgerStatementColumnsSchema>;
export const parseBooksStatementColumns = recordParser(
  ledgerStatementColumnsSchema,
  "books.statement_columns",
);

export const BOOKS_STATEMENT_HEADERS: Readonly<
  Record<keyof BooksStatementColumns, readonly string[]>
> = {
  date: [
    "日付",
    "年月日",
    "取引日",
    "お取引日",
    "取扱日付",
    "取引日付",
    "利用日",
    "ご利用日",
    "ご利用年月日",
    "利用年月日",
    "date",
  ],
  text: [
    "摘要",
    "内容",
    "お取引内容",
    "取引内容",
    "お取扱内容",
    "入出金内容",
    "利用店名",
    "ご利用店名",
    "利用店名・商品名",
    "ご利用店名・商品名",
    "ご利用先など",
    "description",
    "text",
  ],
  moneyOut: [
    "お引出し",
    "お引出",
    "お支払金額",
    "支払金額",
    "出金",
    "出金金額",
    "出金額",
    "引出額",
    "払出金額",
    "withdrawal",
    "money out",
  ],
  moneyIn: [
    "お預入れ",
    "お預入",
    "お預り金額",
    "預入金額",
    "入金",
    "入金金額",
    "入金額",
    "預入額",
    "deposit",
    "money in",
  ],
  amount: [
    "利用金額",
    "ご利用金額",
    "ご利用金額（円）",
    "利用金額（円）",
    "金額",
    "amount",
  ],
  balance: ["残高", "差引残高", "現在高", "残高（円）", "balance"],
};

const booksProviderFeeRequestSchema = StrictObject({
  fee: Type.Integer({ minimum: 0, maximum: 100_000_000 }),
  version: PositiveInteger,
});
export type BooksProviderFeeRequest = Static<
  typeof booksProviderFeeRequestSchema
>;

const booksPayrollRequestSchema = StrictObject({
  paidFrom: Type.Union([
    StrictObject({
      kind: Type.Literal("bank"),
      subAccountCode: ledgerCodeSchema,
    }),
    StrictObject({ kind: Type.Literal("unpaid") }),
  ]),
});
export type BooksPayrollRequest = Static<typeof booksPayrollRequestSchema>;
export const parseBooksPayrollRequest = recordParser(
  booksPayrollRequestSchema,
  "books.payroll_request",
);

const booksPayrollResultSchema = StrictObject({
  documentId: Type.String(),
  posted: NonNegativeInteger,
  inBooks: NonNegativeInteger,
  runs: Type.Array(
    StrictObject({
      runId: Type.String(),
      payDate: ledgerDateSchema,
      gross: NonNegativeInteger,
      withheldTax: NonNegativeInteger,
      socialInsurance: NonNegativeInteger,
      residentTax: NonNegativeInteger,
      net: NonNegativeInteger,
      entryId: Type.String(),
    }),
  ),
});
export type BooksPayrollResult = Static<typeof booksPayrollResultSchema>;
export const parseBooksPayrollResult = recordParser(
  booksPayrollResultSchema,
  "books.payroll",
);
