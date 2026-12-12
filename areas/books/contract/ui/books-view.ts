// The wire of the Books page (Plan 110): what the control routes answer and
// what the Portal sends. The records are the ledger engine's own.
import { Type, type Static } from "typebox";

import {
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
} from "@kiji-kinetics/ledger-contracts";

/**
 * The limit of the small-amount rule (少額特例): a purchase under ¥10,000
 * with tax keeps its input tax with no qualified invoice, for a shop with
 * sales of ¥100M or less, until 30 September 2029 (the pack's date). It is
 * also the highest limit under which a receipt posts by itself (D4).
 */
export const BOOKS_SMALL_AMOUNT_LIMIT = 10_000;

/**
 * The checks of a receipt that Sous Chef read (Plan 110, phase 5). A row
 * waits for a person when one fails: `tax`, a rate whose printed tax was not
 * read; `amounts`, a printed tax that does not fit the amount of its rate, or
 * lines that do not sum to the total; `date`, a date after today or more
 * than 60 days before it; `duplicate`, another live entry or row that waits
 * with the same shop, date and total.
 */
const BOOKS_RECEIPT_CHECKS = ["tax", "amounts", "date", "duplicate"] as const;
export type BooksReceiptCheck = (typeof BOOKS_RECEIPT_CHECKS)[number];

const RECEIPT_READ_REASON = "Sous Chef read the receipt.";
const RECEIPT_CHECK_PATTERN =
  /^Sous Chef read the receipt\.(?: Check: ([a-z, ]+)\.)?$/u;

/**
 * The reason of a row that Sous Chef read: English for the agent and the
 * engine, with the failed checks as their codes, so the page shows each one
 * in the person's language.
 */
export function receiptReadReason(
  failed: readonly BooksReceiptCheck[],
): string {
  return failed.length === 0
    ? RECEIPT_READ_REASON
    : `${RECEIPT_READ_REASON} Check: ${failed.join(", ")}.`;
}

/** The failed checks of a row that Sous Chef read, or null for another row. */
export function receiptReadChecks(
  reason: string,
): readonly BooksReceiptCheck[] | null {
  const match = RECEIPT_CHECK_PATTERN.exec(reason);
  if (match === null) return null;
  return (match[1] ?? "")
    .split(", ")
    .filter((code): code is BooksReceiptCheck =>
      BOOKS_RECEIPT_CHECKS.some((each) => each === code),
    );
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
    /**
     * D4: a receipt that a member adds posts by itself under this total, in
     * yen with tax, when its shop is known and the member said who paid. 0
     * posts none.
     */
    receiptPostLimit: receiptPostLimitSchema,
  }),
]);
export type BooksView = Static<typeof booksViewSchema>;
export const parseBooksView = recordParser(booksViewSchema, "books.view");

const booksMonthViewSchema = StrictObject({
  month: ledgerMonthSchema,
  trialBalance: ledgerTrialBalanceSchema,
  entries: Type.Array(ledgerEntrySchema),
  /**
   * True when the month has more entries than the page reads (5,000): the
   * journal then shows the first 5,000 in book order.
   */
  entriesTruncated: Type.Boolean(),
  /** The drafts of the month that wait for a person, on top of the journal. */
  drafts: Type.Array(ledgerDraftSchema),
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

/** A new limit of D4 from an admin on the Books page. */
const booksReceiptPostLimitRequestSchema = StrictObject({
  receiptPostLimit: receiptPostLimitSchema,
});
export const parseBooksReceiptPostLimitRequest = recordParser(
  booksReceiptPostLimitRequestSchema,
  "books.receipt_post_limit",
);

/**
 * The owner's answer after the archive (Plan 110 phase 4): the archive is
 * downloaded, or the shop keeps its records elsewhere. Either one lets the
 * purge of the archived Organisation erase its books.
 */
const booksArchiveReleaseSchema = Type.Union([
  Type.Literal("downloaded"),
  Type.Literal("kept_elsewhere"),
]);
export type BooksArchiveRelease = Static<typeof booksArchiveReleaseSchema>;

/**
 * The archive of the books for the owner of an archived Organisation: a
 * month pack for each month, and the owner's answer, which counts only in
 * the archive where it was given.
 */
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

export const parseBooksDraftView = recordParser(
  ledgerDraftSchema,
  "books.draft",
);

export type BooksDocumentView = Static<typeof ledgerDocumentSchema>;
export const parseBooksDocumentView = recordParser(
  ledgerDocumentSchema,
  "books.document",
);

/** The documents of a search, with the facts of the entries they prove. */
export type BooksDocumentListView = Static<typeof ledgerDocumentListSchema>;
export const parseBooksDocumentListView = recordParser(
  ledgerDocumentListSchema,
  "books.document_list",
);

/**
 * A waiting row as the person confirms it: the version of the draft that
 * the page showed, and the entry with the person's changes.
 */
const booksDraftConfirmRequestSchema = StrictObject({
  version: Type.Integer({ minimum: 1 }),
  bookDate: ledgerDateSchema,
  memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  /** The draft's counterparty when the page sends none. */
  counterparty: Type.Optional(ledgerCounterpartySchema),
  lines: linesSchema,
});
export type BooksDraftConfirmRequest = Static<
  typeof booksDraftConfirmRequestSchema
>;
export const parseBooksDraftConfirmRequest = recordParser(
  booksDraftConfirmRequestSchema,
  "books.draft_confirm",
);

/** A waiting row that is not for the shop. Its file stays in the books. */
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

/**
 * Who paid an expense: the cash drawer, a card of the shop, or the member
 * with their own money. It names the credit line of the entry.
 */
export const BOOKS_PAID_BY = ["drawer", "card", "me"] as const;
export type BooksPaidBy = (typeof BOOKS_PAID_BY)[number];
const booksPaidBySchema = Type.Union([
  Type.Literal("drawer"),
  Type.Literal("card"),
  Type.Literal("me"),
]);

/**
 * "No receipt": an expense whose receipt is lost. The member gives the payee
 * and the purpose, and the expense posts with no document.
 */
const booksNoReceiptRequestSchema = StrictObject({
  bookDate: ledgerDateSchema,
  payee: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  purpose: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  /** With tax, in yen. */
  amount: PositiveInteger,
  /** The expense account; the tax category is its own when none is given. */
  accountCode: ledgerCodeSchema,
  taxCategory: Type.Optional(ledgerCodeSchema),
  paidBy: booksPaidBySchema,
});
export type BooksNoReceiptRequest = Static<typeof booksNoReceiptRequestSchema>;
export const parseBooksNoReceiptRequest = recordParser(
  booksNoReceiptRequestSchema,
  "books.no_receipt",
);

/** The files that Add a receipt takes: a photo or a PDF, at most 10 MB. */
export const BOOKS_RECEIPT_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;
