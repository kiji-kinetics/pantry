// The wire of the Books page (Plan 110): what the control routes answer and
// what the Portal sends. The records are the ledger engine's own.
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

/**
 * The limit of the small-amount rule (少額特例): a purchase under ¥10,000
 * with tax keeps its input tax with no qualified invoice, for a shop with
 * sales of ¥100M or less, until 30 September 2029 (the pack's date). It is
 * also the highest limit under which a receipt posts by itself (D4).
 */
export const BOOKS_SMALL_AMOUNT_LIMIT = LEDGER_SMALL_AMOUNT_LIMIT;

/** A T-number of Japan: `T` and the 13 digits of the registration. */
export const BOOKS_T_NUMBER_PATTERN = "^T[0-9]{13}$";
export const booksRegistrationNumberSchema = Type.String({
  pattern: BOOKS_T_NUMBER_PATTERN,
});
/** Absent keeps the T-number of the row or the entry; null clears it. */
const clearableRegistrationNumberSchema = Type.Optional(
  Type.Union([booksRegistrationNumberSchema, Type.Null()]),
);

/**
 * The reason of a row that Pantry made and a person checks: a lead sentence
 * and the codes of the checks that failed. It is English for the agent and
 * the engine; the page shows each check in the person's language.
 *
 * - `receipt`, a receipt that Sous Chef read (phase 5): `tax`, a rate whose
 *   printed tax was not read; `amounts`, a printed tax that does not fit the
 *   amount of its rate, or lines that do not sum to the total; `date`, a date
 *   after today or more than 60 days before it; `before_books`, a date
 *   before the first month of the books (the row keeps its own date);
 *   `duplicate`, another live entry or row that waits with the same shop,
 *   date and total; `lookup`, the earlier entries could not be read, so the
 *   shop and the duplicate are not checked; `registration_digit`, a T-number
 *   that no earlier entry has and that fails the check digit of a corporate
 *   number; `registration_new`, a T-number that no earlier entry of the shop
 *   has; `registration_changed`, a T-number of a shop whose earlier entries
 *   have another one; `registration_missing`, no T-number for a shop whose
 *   earlier entries have one; `registration_shop`, a T-number whose earlier
 *   entries name another shop; `registration_supplier`, a supplier's bill
 *   that prints another T-number than the Supplier Directory (the bill keeps
 *   the directory's).
 * - `day_close`, a closed day of the shop that Books does not post by itself
 *   (phase 2): `rate`, a sale that is not at 8% or 10%; `refund_rate`, a
 *   refund of an order with several rates; `charge`, a service fee, a tip or
 *   a rounding; `capture_time`, a payment with no capture time;
 *   `payment_kind`, a payment of an unknown kind; `paid_across_days`, an
 *   order that was paid on two days; `order_totals`, an order whose lines do
 *   not add up to its total; `currency`, a currency that is not the one of
 *   the books; `dispute_lost`, a chargeback that the shop lost, whose loss
 *   account a person chooses; `capture_placed`, a payment with no order that
 *   staff made into an order by hand, whose money a person places;
 *   `opening_float`, the first day in the books, whose drawer started with
 *   a float that is not the 現金 (レジ) of the books; `balance`, debits that do not equal the credits; `month_closed`, a month
 *   that is closed; `posting`, another refusal of the ledger engine.
 * - `payout`, a payout of a payment provider (phase 3): `payout_type`, an
 *   entry type that Books does not know, whose account a person chooses;
 *   `bank`, a shop with two or more bank accounts that chose none for the
 *   provider, so a person chooses the bank account of the line;
 *   `balance`, sums of the entries that do not add up to the payout;
 *   `currency`, `month_closed` and `posting` as for a day.
 * - `statement`, a line of a bank or card statement that no entry proves
 *   (phase 7): a person adds its receipt or answers "No receipt";
 *   `provider_fee`, a payout of KOMOJU or GMO, whose fee the admin enters
 *   from the provider's statement.
 */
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

/** A reason as the page reads it: its kind and its failed checks. */
type BooksReason = {
  [Kind in BooksReasonKind]: Readonly<{
    kind: Kind;
    checks: readonly BooksReasonCheck<Kind>[];
  }>;
}[BooksReasonKind];

const CHECK_LIST = /^(?: Check: ([a-z_, ]+)\.)?$/u;

/** The reason of a row that Pantry made, with the codes of its failed checks. */
export function booksReason<Kind extends BooksReasonKind>(
  kind: Kind,
  failed: readonly BooksReasonCheck<Kind>[],
): string {
  const { lead } = BOOKS_REASONS[kind];
  return failed.length === 0 ? lead : `${lead} Check: ${failed.join(", ")}.`;
}

/** The kind and the failed checks of a reason, or null for a person's words. */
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

/**
 * A bill from the Inbox whose mail sender no person linked to the supplier
 * that the bill names (Plan 110 phase 3): the reason of its row starts with
 * this clause and the sender's address, and a later reason of the row, such
 * as the one of the read, comes after it. The confirm of such a row needs
 * the person's check of the supplier (`supplierChecked`).
 */
const UNLINKED_SENDER =
  /^The sender (\S{1,80}) is not linked to the supplier\.(?: (.*))?$/su;
/** The longest address that the clause keeps; a longer one ends in "…". */
const UNLINKED_SENDER_ADDRESS_LIMIT = 80;
/** The longest reason of a row: the memo limit of the engine. */
const BOOKS_REASON_LIMIT = 200;

/**
 * The reason of a row whose mail sender is not linked to its supplier. The
 * address gets shorter, down to one character and "…", so that the clause
 * and the later reason fit in the engine's limit of a reason.
 */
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

/** The unlinked sender of a reason and the rest of the reason, or null. */
export function readUnlinkedSender(
  reason: string,
): Readonly<{ sender: string; rest: string }> | null {
  const match = UNLINKED_SENDER.exec(reason);
  return match === null ? null : { sender: match[1]!, rest: match[2] ?? "" };
}

/** A new reason of a row that keeps the unlinked sender of its old reason. */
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

/**
 * The stock of a month end in the books (phase 3): the kept stock list (a
 * document of the kind `stock_list`), the value of the closing stock in yen,
 * and the stock entries of the month.
 */
const booksMonthStockViewSchema = StrictObject({
  month: ledgerMonthSchema,
  documentId: Type.String(),
  closingValue: Type.Integer({ minimum: 0 }),
  entries: Type.Array(ledgerEntrySchema),
});
export type BooksMonthStockView = Static<typeof booksMonthStockViewSchema>;
export const parseBooksMonthStockView = recordParser(
  booksMonthStockViewSchema,
  "books.month_stock",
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
  /**
   * The month that the business began, when it is before the books: the
   * business years count their months from it. Absent: the business began
   * with the books.
   */
  businessStartMonth: Type.Optional(ledgerMonthSchema),
  taxMethod: Type.Union([
    Type.Literal("standard"),
    Type.Literal("simplified"),
    Type.Literal("exempt"),
  ]),
  openingMemo: textLimit(Type.String({ maxLength: 200 })),
  /**
   * The shop's bank accounts on the first day. Each name becomes a
   * sub-account of 普通預金, `bank-1`, `bank-2`, … in this order, and a bank
   * account of the Close sheet. An opening line of 普通預金 names its bank
   * by that code. Two banks with one name are refused.
   */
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

/** The payouts of a month to post (phase 3): an admin on the Books page. */
const booksPayoutsRequestSchema = StrictObject({ month: ledgerMonthSchema });
export const parseBooksPayoutsRequest = recordParser(
  booksPayoutsRequestSchema,
  "books.payouts",
);

const payoutCountSchema = Type.Integer({ minimum: 0 });

/**
 * What the post of a month's payouts did: each payout that arrived in the
 * month is posted now, waits as a row for a person, was in the books
 * already (posted, or a row that a person decided), or is not read yet: the
 * engine reads the entries of 32 payouts in one read, so a post again reads
 * the rest.
 */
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

/**
 * A manual entry (振替伝票) of an admin. A payment can name the lines that it
 * clears, such as the 買掛金 of a supplier's bill, each with the amount that
 * it pays (the open items, Plan 110 phase 3).
 */
const booksManualEntryRequestSchema = StrictObject({
  bookDate: ledgerDateSchema,
  memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  /** The T-number of the seller of a purchase, from its paper. */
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
export const parseBooksManualEntryRequest = recordParser(
  booksManualEntryRequestSchema,
  "books.manual_entry",
);

/** The most bills that one payment clears: the clears of a manual entry. */
export const BOOKS_BILL_PAY_LIMIT = 20;
/** A transfer fee (振込手数料) is at most this much. */
export const BOOKS_TRANSFER_FEE_LIMIT = 1_000;

/**
 * Where the money of a payment came from: the drawer (現金 (レジ)), the safe
 * (現金 (金庫)) or a bank account (普通預金 and its sub-account; none for the
 * shop's one account).
 */
const booksPaidFromSchema = Type.Union([
  StrictObject({ kind: Type.Literal("drawer") }),
  StrictObject({ kind: Type.Literal("safe") }),
  StrictObject({
    kind: Type.Literal("bank"),
    subAccountCode: Type.Optional(ledgerCodeSchema),
  }),
]);
export type BooksPaidFrom = Static<typeof booksPaidFromSchema>;

/**
 * **Pay** on the Accounts sheet (Plan 110 phase 3): the payment of open bills
 * of one supplier, each in full, with the date and a transfer fee of a bank
 * payment. It posts one entry whose 買掛金 line clears each bill.
 */
const booksBillPayRequestSchema = StrictObject({
  bookDate: ledgerDateSchema,
  /** The supplier's sub-account of 買掛金 (`supplier-<id>`). */
  subAccountCode: ledgerCodeSchema,
  bills: Type.Array(
    StrictObject({
      entryId: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
      lineNo: PositiveInteger,
    }),
    { minItems: 1, maxItems: BOOKS_BILL_PAY_LIMIT },
  ),
  paidFrom: booksPaidFromSchema,
  /** The transfer fee (振込手数料) in yen; only from a bank account. */
  fee: NonNegativeInteger,
});
export type BooksBillPayRequest = Static<typeof booksBillPayRequestSchema>;
export const parseBooksBillPayRequest = recordParser(
  booksBillPayRequestSchema,
  "books.bill_pay",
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
  /** A corrected T-number, or null for a misread one; absent keeps it. */
  registrationNumber: clearableRegistrationNumberSchema,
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

/** The id of a supplier of the shop's Supplier Directory. */
const supplierIdSchema = textLimit(
  Type.String({ minLength: 1, maxLength: 256 }),
);

/**
 * The lots of a supplier that a bill pays for (Plan 110 phase 3): each lot
 * that has no invoice cost yet, with its part of the bill in yen. The confirm
 * of the bill writes the invoice cost of each lot in Kitchen, so a person
 * enters a bill one time.
 */
const booksBillLotsSchema = Type.Array(
  StrictObject({
    lotId: textLimit(Type.String({ minLength: 1, maxLength: 256 })),
    invoiceTotalMinor: PositiveInteger,
  }),
  { minItems: 1, maxItems: 20 },
);
export type BooksBillLots = Static<typeof booksBillLotsSchema>;

/**
 * A waiting row as the person confirms it: the version of the draft that
 * the page showed, and the entry with the person's changes. A supplier's
 * bill can name the lots that it pays for.
 */
const booksDraftConfirmRequestSchema = StrictObject({
  version: Type.Integer({ minimum: 1 }),
  bookDate: ledgerDateSchema,
  memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  /** The draft's counterparty when the page sends none. */
  counterparty: Type.Optional(ledgerCounterpartySchema),
  /**
   * A corrected T-number, or null for a misread one; absent keeps the row's.
   * A supplier's bill takes the T-number of the Supplier Directory, so its
   * confirm sends none.
   */
  registrationNumber: clearableRegistrationNumberSchema,
  lines: linesSchema,
  lots: Type.Optional(booksBillLotsSchema),
  /**
   * The person checked the supplier of a bill whose mail sender is not
   * linked to it (`readUnlinkedSender` of the row's reason). Such a row
   * posts only with it.
   */
  supplierChecked: Type.Optional(Type.Literal(true)),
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
 * Who paid an expense: the cash drawer, a card of the shop, the member with
 * their own money, or nobody yet: a supplier's bill, paid later on account
 * (掛け). It names the credit line of the entry; a bill on account credits
 * 買掛金 of the supplier that the person chooses.
 */
export const BOOKS_PAID_BY = ["drawer", "card", "me", "on_account"] as const;
export type BooksPaidBy = (typeof BOOKS_PAID_BY)[number];
const booksPaidBySchema = Type.Union([
  Type.Literal("drawer"),
  Type.Literal("card"),
  Type.Literal("me"),
]);

/**
 * Who paid, with the supplier of a bill on account, and the card when the
 * shop has more than one (its sub-account of 未払金).
 */
export type BooksPayer =
  | Readonly<{ paidBy: "drawer" | "me" }>
  | Readonly<{ paidBy: "card"; cardCode?: string }>
  | Readonly<{ paidBy: "on_account"; supplierId: string }>;

/**
 * A supplier's bill with no file (the paper is the original): the date, the
 * supplier, a line for each account and tax rate with its amount with tax,
 * and the lots that it pays for. It posts at once, keyed by the request.
 */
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
export const parseBooksBillRequest = recordParser(
  booksBillRequestSchema,
  "books.bill",
);

/** The account of the suppliers' bills: 買掛金. */
export const BOOKS_PAYABLES_ACCOUNT = "accounts_payable";
/** The prefix of a supplier's sub-account under 買掛金: `supplier-<id>`. */
export const BOOKS_SUPPLIER_PREFIX = "supplier";

/**
 * The supplier's sub-account when the lines are a bill on account: a credit
 * of 買掛金 with a supplier's sub-account. Null for any other row.
 */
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

/** A supplier as the band of a bill lists it, with its T-number or null. */
const booksSupplierSchema = StrictObject({
  supplierId: supplierIdSchema,
  displayName: textLimit(Type.String({ maxLength: 200 })),
  invoiceRegistrationNumber: Type.Union([
    booksRegistrationNumberSchema,
    Type.Null(),
  ]),
});
export type BooksSupplier = Static<typeof booksSupplierSchema>;

/** A lot of a supplier with no invoice cost, which a bill can pay for. */
const booksBillLotSchema = StrictObject({
  lotId: Type.String(),
  lotCode: Type.String(),
  itemName: Type.String(),
  receivedAt: Type.String(),
  receivedQuantity: Type.Number({ minimum: 0 }),
  baseUnit: Type.String(),
});
export type BooksBillLot = Static<typeof booksBillLotSchema>;

/** The suppliers of the shop, and the open lots of each, for the bill band. */
const booksSupplierListSchema = StrictObject({
  suppliers: Type.Array(
    StrictObject({
      ...booksSupplierSchema.properties,
      /** The sub-account of the supplier under 買掛金. */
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
  /** The card of the shop when it has more than one (its sub-account of 未払金). */
  cardCode: Type.Optional(ledgerCodeSchema),
  /**
   * The bank or card line that the expense pays (phase 7): the expense
   * posts as the line's row, with the line's amount, and matches it.
   */
  statementLineId: Type.Optional(
    textLimit(Type.String({ minLength: 1, maxLength: 64 })),
  ),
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
