// The wire of the Books page (Plan 110): what the control routes answer and
// what the Portal sends. The records are the ledger engine's own.
import { Type, type Static } from "typebox";

import {
  StrictObject,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import {
  ledgerAccountLedgerSchema,
  ledgerAccountSchema,
  ledgerBooksFormSchema,
  ledgerBooksSchema,
  ledgerDateSchema,
  ledgerEntrySchema,
  ledgerInvoiceStateSchema,
  ledgerLineInputSchema,
  ledgerMonthSchema,
  ledgerPeriodSchema,
  ledgerTaxCategorySchema,
  ledgerTrialBalanceSchema,
} from "@kiji-kinetics/ledger-contracts";

const booksViewSchema = Type.Union([
  StrictObject({ state: Type.Literal("not_set_up") }),
  StrictObject({
    state: Type.Literal("set_up"),
    books: ledgerBooksSchema,
    accounts: Type.Array(ledgerAccountSchema),
    taxCategories: Type.Array(ledgerTaxCategorySchema),
    invoiceStates: Type.Array(ledgerInvoiceStateSchema),
    periods: Type.Array(ledgerPeriodSchema),
  }),
]);
export type BooksView = Static<typeof booksViewSchema>;
export const parseBooksView = recordParser(booksViewSchema, "books.view");

const booksMonthViewSchema = StrictObject({
  month: ledgerMonthSchema,
  trialBalance: ledgerTrialBalanceSchema,
  entries: Type.Array(ledgerEntrySchema),
});
export type BooksMonthView = Static<typeof booksMonthViewSchema>;
export const parseBooksMonthView = recordParser(
  booksMonthViewSchema,
  "books.month",
);

export type BooksAccountLedgerView = Static<typeof ledgerAccountLedgerSchema>;
export const parseBooksAccountLedgerView = recordParser(
  ledgerAccountLedgerSchema,
  "books.account_ledger",
);

export const parseBooksEntryView = recordParser(
  ledgerEntrySchema,
  "books.entry",
);

const linesSchema = Type.Array(ledgerLineInputSchema, {
  minItems: 2,
  maxItems: 40,
});

/** The setup of the books from the Portal. Pantry's books use the Japan pack. */
const booksSetupRequestSchema = StrictObject({
  form: ledgerBooksFormSchema,
  businessYearStartMonth: Type.Integer({ minimum: 1, maximum: 12 }),
  firstMonth: ledgerMonthSchema,
  taxMethod: Type.Union([
    Type.Literal("standard"),
    Type.Literal("simplified"),
    Type.Literal("exempt"),
  ]),
  openingMemo: textLimit(Type.String({ maxLength: 200 })),
  openingLines: linesSchema,
});
export type BooksSetupRequest = Static<typeof booksSetupRequestSchema>;
export const parseBooksSetupRequest = recordParser(
  booksSetupRequestSchema,
  "books.setup",
);

/** A manual entry (振替伝票) of an admin. */
const booksManualEntryRequestSchema = StrictObject({
  bookDate: ledgerDateSchema,
  memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  lines: linesSchema,
});
export type BooksManualEntryRequest = Static<
  typeof booksManualEntryRequestSchema
>;
export const parseBooksManualEntryRequest = recordParser(
  booksManualEntryRequestSchema,
  "books.manual_entry",
);

const booksReverseRequestSchema = StrictObject({
  memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
});
export const parseBooksReverseRequest = recordParser(
  booksReverseRequestSchema,
  "books.reverse",
);

/**
 * An entry edited in place: why it changes, and the corrected entry. The
 * books get the reversal of the entry and the corrected entry that replaces it.
 */
const booksCorrectionRequestSchema = StrictObject({
  reason: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  bookDate: ledgerDateSchema,
  memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  lines: linesSchema,
});
export type BooksCorrectionRequest = Static<
  typeof booksCorrectionRequestSchema
>;
export const parseBooksCorrectionRequest = recordParser(
  booksCorrectionRequestSchema,
  "books.correction",
);
