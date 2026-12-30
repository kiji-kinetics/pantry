import { Type, type Static } from "typebox";

import {
  NonNegativeInteger,
  PositiveInteger,
  StrictObject,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import {
  ledgerAccountLedgerSchema,
  ledgerBooksFormSchema,
  ledgerCodeSchema,
  ledgerCounterpartySchema,
  ledgerDateSchema,
  ledgerDocumentListSchema,
  ledgerDocumentSchema,
  ledgerDraftSchema,
  ledgerEntrySchema,
  ledgerLineInputSchema,
  ledgerMonthSchema,
  ledgerPeriodSchema,
  ledgerTrialBalanceSchema,
  LEDGER_SET_UP_FIELDS,
  LEDGER_SMALL_AMOUNT_LIMIT,
} from "@kiji-kinetics/ledger-contracts";

export const BOOKS_SMALL_AMOUNT_LIMIT = LEDGER_SMALL_AMOUNT_LIMIT;

export const BOOKS_T_NUMBER_PATTERN = "^T[0-9]{13}$";
export const booksRegistrationNumberSchema = Type.String({
  pattern: BOOKS_T_NUMBER_PATTERN,
});
const clearableRegistrationNumberSchema = Type.Optional(
  Type.Union([booksRegistrationNumberSchema, Type.Null()]),
);

const BOOKS_REASONS = {
  receipt: {
    lead: "Sous Chef read the receipt.",
    checks: [
      "tax",
      "amounts",
      "date",
      "before_books",
      "duplicate",
      "lookup",
      "registration_digit",
      "registration_new",
      "registration_changed",
      "registration_missing",
      "registration_shop",
      "registration_supplier",
    ],
  },
  day_close: {
    lead: "Pantry did not post the closed day.",
    checks: [
      "rate",
      "refund_rate",
      "charge",
      "capture_time",
      "payment_kind",
      "paid_across_days",
      "order_totals",
      "currency",
      "dispute_lost",
      "capture_placed",
      "opening_float",
      "balance",
      "month_closed",
      "posting",
    ],
  },
  payout: {
    lead: "Pantry did not post the payout.",
    checks: [
      "payout_type",
      "bank",
      "balance",
      "currency",
      "month_closed",
      "posting",
    ],
  },
  statement: {
    lead: "The statement line has no entry.",
    checks: ["provider_fee"],
  },
} as const;

type BooksReasonKind = keyof typeof BOOKS_REASONS;
type BooksReasonCheck<Kind extends BooksReasonKind> =
  (typeof BOOKS_REASONS)[Kind]["checks"][number];
export type BooksReceiptCheck = BooksReasonCheck<"receipt">;
export type BooksDayCloseCheck = BooksReasonCheck<"day_close">;
export type BooksPayoutCheck = BooksReasonCheck<"payout">;
export type BooksStatementCheck = BooksReasonCheck<"statement">;

type BooksReason = {
  [Kind in BooksReasonKind]: Readonly<{
    kind: Kind;
    checks: readonly BooksReasonCheck<Kind>[];
  }>;
}[BooksReasonKind];

const CHECK_LIST = /^(?: Check: ([a-z_, ]+)\.)?$/u;

export function booksReason<Kind extends BooksReasonKind>(
  kind: Kind,
  failed: readonly BooksReasonCheck<Kind>[],
): string {
  const { lead } = BOOKS_REASONS[kind];
  return failed.length === 0 ? lead : `${lead} Check: ${failed.join(", ")}.`;
}

export function readBooksReason(reason: string): BooksReason | null {
  for (const kind of ["receipt", "day_close", "payout", "statement"] as const) {
    const { lead, checks } = BOOKS_REASONS[kind];
    if (!reason.startsWith(lead)) continue;
    const match = CHECK_LIST.exec(reason.slice(lead.length));
    if (match === null) return null;
    const known: readonly string[] = checks;
    const failed = (match[1] ?? "")
      .split(", ")
      .filter((code) => known.includes(code));
    return { kind, checks: failed } as BooksReason;
  }
  return null;
}

const UNLINKED_SENDER =
  /^The sender (\S{1,80}) is not linked to the supplier\.(?: (.*))?$/su;
const UNLINKED_SENDER_ADDRESS_LIMIT = 80;
const BOOKS_REASON_LIMIT = 200;

export function unlinkedSenderReason(address: string, reason = ""): string {
  const clause = (shown: string) =>
    `The sender ${shown} is not linked to the supplier.`;
  const rest = reason === "" ? "" : ` ${reason}`;
  const room = Math.max(
    1,
    Math.min(
      UNLINKED_SENDER_ADDRESS_LIMIT,
      BOOKS_REASON_LIMIT - clause("").length - rest.length,
    ),
  );
  const shown =
    address.length > room ? `${address.slice(0, room - 1)}…` : address;
  return `${clause(shown)}${rest}`;
}

export function readUnlinkedSender(
  reason: string,
): Readonly<{ sender: string; rest: string }> | null {
  const match = UNLINKED_SENDER.exec(reason);
  return match === null ? null : { sender: match[1]!, rest: match[2] ?? "" };
}

export function keepUnlinkedSender(previous: string, reason: string): string {
  const unlinked = readUnlinkedSender(previous);
  return unlinked === null
    ? reason
    : unlinkedSenderReason(unlinked.sender, reason);
}

const receiptPostLimitSchema = Type.Integer({
  minimum: 0,
  maximum: BOOKS_SMALL_AMOUNT_LIMIT,
});

const booksViewSchema = Type.Union([
  StrictObject({ state: Type.Literal("not_set_up") }),
  StrictObject({
    ...LEDGER_SET_UP_FIELDS,
    periods: Type.Array(ledgerPeriodSchema),
    receiptPostLimit: receiptPostLimitSchema,
  }),
]);
export type BooksView = Static<typeof booksViewSchema>;
export const parseBooksView = recordParser(booksViewSchema, "books.view");

const booksMonthViewSchema = StrictObject({
  month: ledgerMonthSchema,
  trialBalance: ledgerTrialBalanceSchema,
  entries: Type.Array(ledgerEntrySchema),
  entriesTruncated: Type.Boolean(),
  drafts: Type.Array(ledgerDraftSchema),
});
export type BooksMonthView = Static<typeof booksMonthViewSchema>;
export const parseBooksMonthView = recordParser(
  booksMonthViewSchema,
  "books.month",
);

const booksMonthStockViewSchema = StrictObject({
  month: ledgerMonthSchema,
  documentId: Type.String(),
  closingValue: Type.Integer({ minimum: 0 }),
  entries: Type.Array(ledgerEntrySchema),
});
export type BooksMonthStockView = Static<typeof booksMonthStockViewSchema>;

export type BooksAccountLedgerView = Static<typeof ledgerAccountLedgerSchema>;
export const parseBooksAccountLedgerView = recordParser(
  ledgerAccountLedgerSchema,
  "books.account_ledger",
);

const linesSchema = Type.Array(ledgerLineInputSchema, {
  minItems: 2,
  maxItems: 40,
});

const booksSetupRequestSchema = StrictObject({
  form: ledgerBooksFormSchema,
  businessYearStartMonth: Type.Integer({ minimum: 1, maximum: 12 }),
  firstMonth: ledgerMonthSchema,
  businessStartMonth: Type.Optional(ledgerMonthSchema),
  taxMethod: Type.Union([
    Type.Literal("standard"),
    Type.Literal("simplified"),
    Type.Literal("exempt"),
  ]),
  openingMemo: textLimit(Type.String({ maxLength: 200 })),
  banks: Type.Optional(
    Type.Array(textLimit(Type.String({ minLength: 1, maxLength: 80 })), {
      maxItems: 10,
    }),
  ),
  openingLines: linesSchema,
});
export type BooksSetupRequest = Static<typeof booksSetupRequestSchema>;
export const parseBooksSetupRequest = recordParser(
  booksSetupRequestSchema,
  "books.setup",
);

const booksArchiveReleaseSchema = Type.Union([
  Type.Literal("downloaded"),
  Type.Literal("kept_elsewhere"),
]);
export type BooksArchiveRelease = Static<typeof booksArchiveReleaseSchema>;

const booksArchiveViewSchema = Type.Union([
  StrictObject({ state: Type.Literal("not_set_up") }),
  StrictObject({
    state: Type.Literal("set_up"),
    periods: Type.Array(ledgerPeriodSchema),
    release: Type.Union([
      StrictObject({
        release: booksArchiveReleaseSchema,
        releasedAt: PositiveInteger,
      }),
      Type.Null(),
    ]),
  }),
]);
export type BooksArchiveView = Static<typeof booksArchiveViewSchema>;
export const parseBooksArchiveView = recordParser(
  booksArchiveViewSchema,
  "books.archive",
);

const booksArchiveReleaseRequestSchema = StrictObject({
  release: booksArchiveReleaseSchema,
});
export const parseBooksArchiveReleaseRequest = recordParser(
  booksArchiveReleaseRequestSchema,
  "books.archive_release",
);

const payoutCountSchema = Type.Integer({ minimum: 0 });

const booksPayoutsResultSchema = StrictObject({
  month: ledgerMonthSchema,
  posted: payoutCountSchema,
  waiting: payoutCountSchema,
  inBooks: payoutCountSchema,
  unread: payoutCountSchema,
});
export type BooksPayoutsResult = Static<typeof booksPayoutsResultSchema>;
export const parseBooksPayoutsResult = recordParser(
  booksPayoutsResultSchema,
  "books.payouts_result",
);

const booksManualEntryRequestSchema = StrictObject({
  bookDate: ledgerDateSchema,
  memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  registrationNumber: Type.Optional(booksRegistrationNumberSchema),
  lines: linesSchema,
  clears: Type.Optional(
    Type.Array(
      StrictObject({
        entryId: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
        lineNo: PositiveInteger,
        amount: PositiveInteger,
      }),
      { minItems: 1, maxItems: 20 },
    ),
  ),
});
export type BooksManualEntryRequest = Static<
  typeof booksManualEntryRequestSchema
>;

export const BOOKS_BILL_PAY_LIMIT = 20;
export const BOOKS_TRANSFER_FEE_LIMIT = 1_000;

const booksPaidFromSchema = Type.Union([
  StrictObject({ kind: Type.Literal("drawer") }),
  StrictObject({ kind: Type.Literal("safe") }),
  StrictObject({
    kind: Type.Literal("bank"),
    subAccountCode: Type.Optional(ledgerCodeSchema),
  }),
]);
export type BooksPaidFrom = Static<typeof booksPaidFromSchema>;

const booksBillPayRequestSchema = StrictObject({
  bookDate: ledgerDateSchema,
  subAccountCode: ledgerCodeSchema,
  bills: Type.Array(
    StrictObject({
      entryId: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
      lineNo: PositiveInteger,
    }),
    { minItems: 1, maxItems: BOOKS_BILL_PAY_LIMIT },
  ),
  paidFrom: booksPaidFromSchema,
  fee: NonNegativeInteger,
});
export type BooksBillPayRequest = Static<typeof booksBillPayRequestSchema>;
export const parseBooksBillPayRequest = recordParser(
  booksBillPayRequestSchema,
  "books.bill_pay",
);

const booksCorrectionRequestSchema = StrictObject({
  reason: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  bookDate: ledgerDateSchema,
  memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  registrationNumber: clearableRegistrationNumberSchema,
  lines: linesSchema,
});
export type BooksCorrectionRequest = Static<
  typeof booksCorrectionRequestSchema
>;

export const parseBooksDraftView = recordParser(
  ledgerDraftSchema,
  "books.draft",
);

export type BooksDocumentView = Static<typeof ledgerDocumentSchema>;
export const parseBooksDocumentView = recordParser(
  ledgerDocumentSchema,
  "books.document",
);

export type BooksDocumentListView = Static<typeof ledgerDocumentListSchema>;
export const parseBooksDocumentListView = recordParser(
  ledgerDocumentListSchema,
  "books.document_list",
);

const supplierIdSchema = textLimit(
  Type.String({ minLength: 1, maxLength: 256 }),
);

const booksBillLotsSchema = Type.Array(
  StrictObject({
    lotId: textLimit(Type.String({ minLength: 1, maxLength: 256 })),
    invoiceTotalMinor: PositiveInteger,
  }),
  { minItems: 1, maxItems: 20 },
);
export type BooksBillLots = Static<typeof booksBillLotsSchema>;

const booksDraftConfirmRequestSchema = StrictObject({
  version: Type.Integer({ minimum: 1 }),
  bookDate: ledgerDateSchema,
  memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  counterparty: Type.Optional(ledgerCounterpartySchema),
  registrationNumber: clearableRegistrationNumberSchema,
  lines: linesSchema,
  lots: Type.Optional(booksBillLotsSchema),
  supplierChecked: Type.Optional(Type.Literal(true)),
});
export type BooksDraftConfirmRequest = Static<
  typeof booksDraftConfirmRequestSchema
>;
export const parseBooksDraftConfirmRequest = recordParser(
  booksDraftConfirmRequestSchema,
  "books.draft_confirm",
);

const booksDraftDismissRequestSchema = StrictObject({
  version: Type.Integer({ minimum: 1 }),
  reason: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
});
export type BooksDraftDismissRequest = Static<
  typeof booksDraftDismissRequestSchema
>;
export const parseBooksDraftDismissRequest = recordParser(
  booksDraftDismissRequestSchema,
  "books.draft_dismiss",
);

export const BOOKS_PAID_BY = ["drawer", "card", "me", "on_account"] as const;
export type BooksPaidBy = (typeof BOOKS_PAID_BY)[number];
const booksPaidBySchema = Type.Union([
  Type.Literal("drawer"),
  Type.Literal("card"),
  Type.Literal("me"),
]);

export type BooksPayer =
  | Readonly<{ paidBy: "drawer" | "me" }>
  | Readonly<{ paidBy: "card"; cardCode?: string }>
  | Readonly<{ paidBy: "on_account"; supplierId: string }>;

const booksBillRequestSchema = StrictObject({
  bookDate: ledgerDateSchema,
  supplierId: supplierIdSchema,
  memo: textLimit(Type.String({ maxLength: 200 })),
  lines: Type.Array(
    StrictObject({
      accountCode: ledgerCodeSchema,
      taxCategory: ledgerCodeSchema,
      amount: PositiveInteger,
    }),
    { minItems: 1, maxItems: 20 },
  ),
  lots: Type.Optional(booksBillLotsSchema),
});
export type BooksBillRequest = Static<typeof booksBillRequestSchema>;

export const BOOKS_PAYABLES_ACCOUNT = "accounts_payable";
export const BOOKS_SUPPLIER_PREFIX = "supplier";

export function booksBillSubAccount(
  lines: readonly Readonly<{
    side: string;
    accountCode?: string | null;
    subAccountCode?: string | null;
  }>[],
): string | null {
  const credit = lines.find(
    (line) =>
      line.side === "credit" &&
      line.accountCode === BOOKS_PAYABLES_ACCOUNT &&
      (line.subAccountCode ?? "").startsWith(`${BOOKS_SUPPLIER_PREFIX}-`),
  );
  return credit?.subAccountCode ?? null;
}

const booksSupplierSchema = StrictObject({
  supplierId: supplierIdSchema,
  displayName: textLimit(Type.String({ maxLength: 200 })),
  invoiceRegistrationNumber: Type.Union([
    booksRegistrationNumberSchema,
    Type.Null(),
  ]),
});
export type BooksSupplier = Static<typeof booksSupplierSchema>;

const booksBillLotSchema = StrictObject({
  lotId: Type.String(),
  lotCode: Type.String(),
  itemName: Type.String(),
  receivedAt: Type.String(),
  receivedQuantity: Type.Number({ minimum: 0 }),
  baseUnit: Type.String(),
});
export type BooksBillLot = Static<typeof booksBillLotSchema>;

const booksSupplierListSchema = StrictObject({
  suppliers: Type.Array(
    StrictObject({
      ...booksSupplierSchema.properties,
      subAccountCode: ledgerCodeSchema,
      lots: Type.Array(booksBillLotSchema),
    }),
  ),
});
export type BooksSupplierList = Static<typeof booksSupplierListSchema>;
export const parseBooksSupplierList = recordParser(
  booksSupplierListSchema,
  "books.suppliers",
);

const booksNoReceiptRequestSchema = StrictObject({
  bookDate: ledgerDateSchema,
  payee: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  purpose: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  amount: PositiveInteger,
  accountCode: ledgerCodeSchema,
  taxCategory: Type.Optional(ledgerCodeSchema),
  paidBy: booksPaidBySchema,
  cardCode: Type.Optional(ledgerCodeSchema),
  statementLineId: Type.Optional(
    textLimit(Type.String({ minLength: 1, maxLength: 64 })),
  ),
});
export type BooksNoReceiptRequest = Static<typeof booksNoReceiptRequestSchema>;

export const BOOKS_RECEIPT_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;
