// The records of the ledger engine (Plan 110). The engine knows accounts,
// entries, lines, periods and documents. It knows no shop: a source is a kind
// and an id that the app gives, and a country is a pack.
import { Type, type Static } from "typebox";

import {
  NonNegativeInteger,
  PositiveInteger,
  StrictObject,
  literalUnion,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";

const LEDGER_DATE_PATTERN =
  "^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$";
const LEDGER_MONTH_PATTERN = "^[0-9]{4}-(0[1-9]|1[0-2])$";
/** A books id, an account code, a source kind: lower case, digits, `_`, `-` and `.`. */
const LEDGER_CODE_PATTERN = "^[a-z0-9][a-z0-9_.-]{0,63}$";

export const ledgerDateSchema = Type.String({ pattern: LEDGER_DATE_PATTERN });
export const ledgerMonthSchema = Type.String({ pattern: LEDGER_MONTH_PATTERN });
export const ledgerCodeSchema = Type.String({ pattern: LEDGER_CODE_PATTERN });
const nameSchema = textLimit(Type.String({ minLength: 1, maxLength: 80 }));

const memoSchema = textLimit(Type.String({ maxLength: 200 }));
/** The other party of an entry: the shop, the supplier or the person. */
export const ledgerCounterpartySchema = textLimit(
  Type.String({ maxLength: 120 }),
);
/**
 * The tax registration number of the counterparty, as its document prints
 * it: a T-number in Japan. The engine checks no country's form; a pack's app
 * does.
 */
export const ledgerRegistrationNumberSchema = Type.String({
  pattern: "^[A-Za-z0-9-]{1,32}$",
});

const LEDGER_ACCOUNT_KINDS = [
  "asset",
  "liability",
  "equity",
  "revenue",
  "expense",
] as const;
export type LedgerAccountKind = (typeof LEDGER_ACCOUNT_KINDS)[number];
export const ledgerAccountKindSchema = literalUnion(LEDGER_ACCOUNT_KINDS);

const LEDGER_SIDES = ["debit", "credit"] as const;
export type LedgerSide = (typeof LEDGER_SIDES)[number];
export const ledgerSideSchema = literalUnion(LEDGER_SIDES);

/** What a sub-account (補助科目) stands for. */
const LEDGER_SUB_ACCOUNT_ROLES = [
  "bank_account",
  "card",
  "payment_provider",
  "supplier",
  "person",
  "cash_place",
  "channel",
  "other",
] as const;
export const ledgerSubAccountRoleSchema = literalUnion(
  LEDGER_SUB_ACCOUNT_ROLES,
);

const LEDGER_BOOKS_FORMS = ["company", "sole_proprietor"] as const;
export type LedgerBooksForm = (typeof LEDGER_BOOKS_FORMS)[number];
export const ledgerBooksFormSchema = literalUnion(LEDGER_BOOKS_FORMS);

/** 本則課税, 簡易課税 and 免税事業者. The ledger stores the same lines for each. */
const LEDGER_TAX_METHODS = ["standard", "simplified", "exempt"] as const;
export const ledgerTaxMethodSchema = literalUnion(LEDGER_TAX_METHODS);

/**
 * A country pack. `jp` has the charts, the tax categories and the invoice
 * states of Japan. `plain` has no tax: the app gives its own chart.
 */
const LEDGER_PACKS = ["jp", "plain"] as const;
export type LedgerPack = (typeof LEDGER_PACKS)[number];
export const ledgerPackSchema = literalUnion(LEDGER_PACKS);

const LEDGER_CURRENCIES = ["JPY", "AUD", "NZD", "SGD", "USD"] as const;
export const ledgerCurrencySchema = literalUnion(LEDGER_CURRENCIES);

/** Who did a thing: a person or an agent of the app, or the app itself. */
export const ledgerActorSchema = StrictObject({
  kind: Type.Union([
    Type.Literal("person"),
    Type.Literal("agent"),
    Type.Literal("app"),
  ]),
  id: textLimit(Type.String({ minLength: 1, maxLength: 128 })),
});
export type LedgerActor = Static<typeof ledgerActorSchema>;

export const ledgerSourceSchema = StrictObject({
  /** For example `opening`, `manual` or `pantry.day_close`. */
  kind: ledgerCodeSchema,
  id: textLimit(Type.String({ minLength: 1, maxLength: 128 })),
});

const ledgerSubAccountSchema = StrictObject({
  code: ledgerCodeSchema,
  nameJa: nameSchema,
  nameEn: nameSchema,
  role: ledgerSubAccountRoleSchema,
  /** A tax category of the sub-account, when it differs from its account's. */
  defaultTaxCategory: Type.Union([ledgerCodeSchema, Type.Null()]),
});

const ledgerAccountSchema = StrictObject({
  code: ledgerCodeSchema,
  nameJa: nameSchema,
  nameEn: nameSchema,
  kind: ledgerAccountKindSchema,
  /** The side where the balance grows: debit for an asset, credit for a debt. */
  normalSide: ledgerSideSchema,
  defaultTaxCategory: ledgerCodeSchema,
  subAccounts: Type.Array(ledgerSubAccountSchema),
});
export type LedgerAccount = Static<typeof ledgerAccountSchema>;

const LEDGER_TAX_GROUPS = [
  "sales",
  "sales_return",
  "purchase",
  "purchase_return",
  "outside",
] as const;

const ledgerTaxCategorySchema = StrictObject({
  code: ledgerCodeSchema,
  nameJa: nameSchema,
  nameEn: nameSchema,
  group: literalUnion(LEDGER_TAX_GROUPS),
  /** The rate in percent; 0 for a category with no tax. */
  ratePercent: NonNegativeInteger,
});
export type LedgerTaxCategory = Static<typeof ledgerTaxCategorySchema>;

const ledgerInvoiceStateSchema = StrictObject({
  code: ledgerCodeSchema,
  nameJa: nameSchema,
  nameEn: nameSchema,
  /**
   * The part of the input tax that is credited, by the date of the purchase.
   * Each step is valid to its date (inclusive); after the last step, 0.
   */
  creditSteps: Type.Array(
    StrictObject({
      until: ledgerDateSchema,
      creditPercent: NonNegativeInteger,
    }),
  ),
});
export type LedgerInvoiceState = Static<typeof ledgerInvoiceStateSchema>;

const ledgerBooksSchema = StrictObject({
  booksId: ledgerCodeSchema,
  form: ledgerBooksFormSchema,
  /** The first month of the business year (事業年度), 1 to 12. */
  businessYearStartMonth: Type.Integer({ minimum: 1, maximum: 12 }),
  /** The first month of the books. */
  firstMonth: ledgerMonthSchema,
  /**
   * The month that the business began, when it is before the books: a
   * business year counts its months from it, not from the first month of
   * the books. Absent: the business began with the books.
   */
  businessStartMonth: Type.Optional(ledgerMonthSchema),
  currency: ledgerCurrencySchema,
  taxMethod: ledgerTaxMethodSchema,
  pack: ledgerPackSchema,
  /** The version of the pack at the setup. A pack only adds a code later. */
  packVersion: Type.Integer({ minimum: 1 }),
  /** The equity account that takes the profit of earlier business years. */
  retainedEarningsAccountCode: ledgerCodeSchema,
  /**
   * The live opening entry, read by its source (`opening`/`opening`). It is
   * null while a reversed opening waits for its replacement.
   */
  openingEntryId: Type.Union([Type.String(), Type.Null()]),
  setUpAt: Type.String(),
});
export type LedgerBooks = Static<typeof ledgerBooksSchema>;

/**
 * The fields of books that are set up: the books, the chart and the data of
 * the pack. An app's view of the books adds its own fields to them.
 */
export const LEDGER_SET_UP_FIELDS = {
  state: Type.Literal("set_up"),
  books: ledgerBooksSchema,
  accounts: Type.Array(ledgerAccountSchema),
  taxCategories: Type.Array(ledgerTaxCategorySchema),
  invoiceStates: Type.Array(ledgerInvoiceStateSchema),
  /** The time zone of the pack: today and a month are dates on its clock. */
  timeZone: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
  /**
   * The office rule of the books (事務処理規程 of the scanner rule), or null.
   * The books adopt it with a document of the kind `office_rule`; each later
   * one is a new version. `fromDate` is the first day of the first version
   * on the clock of the books, and `documentId` is the version now.
   */
  officeRule: Type.Union([
    StrictObject({ fromDate: ledgerDateSchema, documentId: Type.String() }),
    Type.Null(),
  ]),
};

/** The state of a set of books, with its chart and the data of its pack. */
const ledgerBooksStateSchema = Type.Union([
  StrictObject({ state: Type.Literal("not_set_up") }),
  StrictObject(LEDGER_SET_UP_FIELDS),
]);
export type LedgerBooksState = Static<typeof ledgerBooksStateSchema>;
export const parseLedgerBooksState = recordParser(
  ledgerBooksStateSchema,
  "ledger.books",
);

const ledgerLineSchema = StrictObject({
  lineNo: PositiveInteger,
  accountCode: ledgerCodeSchema,
  subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
  side: ledgerSideSchema,
  /** With tax, in the minor unit of the books currency. */
  amount: PositiveInteger,
  taxCategory: ledgerCodeSchema,
  taxAmount: NonNegativeInteger,
  invoiceState: Type.Union([ledgerCodeSchema, Type.Null()]),
  memo: memoSchema,
});
export type LedgerLine = Static<typeof ledgerLineSchema>;

/** The stored facts of an entry: the read and the export share them. */
const ENTRY_FACTS = {
  entryId: Type.String(),
  bookDate: ledgerDateSchema,
  period: ledgerMonthSchema,
  source: ledgerSourceSchema,
  memo: memoSchema,
  /** "" when the entry names no other party. */
  counterparty: ledgerCounterpartySchema,
  /** The registration number of the counterparty, or null (step 5). */
  registrationNumber: Type.Union([ledgerRegistrationNumberSchema, Type.Null()]),
  actor: ledgerActorSchema,
  confirmer: Type.Union([ledgerActorSchema, Type.Null()]),
  reversesEntryId: Type.Union([Type.String(), Type.Null()]),
  replacesEntryId: Type.Union([Type.String(), Type.Null()]),
  postedAt: Type.String(),
  lines: Type.Array(ledgerLineSchema),
};

export const ledgerEntrySchema = StrictObject({
  ...ENTRY_FACTS,
  /** The entry that reverses this one, when there is one. */
  reversedByEntryId: Type.Union([Type.String(), Type.Null()]),
  /** The entry that replaces this one, when there is one. */
  replacedByEntryId: Type.Union([Type.String(), Type.Null()]),
  documentIds: Type.Array(Type.String()),
});
export type LedgerEntry = Static<typeof ledgerEntrySchema>;
export const parseLedgerEntry = recordParser(ledgerEntrySchema, "ledger.entry");

/**
 * The status of an entry. No row stores it: the entries that name an entry
 * give it. `reversal` is the counter-entry of another one. A `live` entry
 * counts and can be reversed; a `reversed` entry can be replaced; a
 * `replaced` entry is done. A replacement is a live entry, so it can be
 * reversed and replaced in its turn.
 */
type LedgerEntryStatus = "live" | "reversal" | "reversed" | "replaced";

export function ledgerEntryStatus(
  entry: Pick<
    LedgerEntry,
    "reversesEntryId" | "reversedByEntryId" | "replacedByEntryId"
  >,
): LedgerEntryStatus {
  if (entry.reversesEntryId !== null) return "reversal";
  if (entry.replacedByEntryId !== null) return "replaced";
  return entry.reversedByEntryId === null ? "live" : "reversed";
}

/** One page of at most 500 entries in book order. */
const ledgerEntryListSchema = StrictObject({
  entries: Type.Array(ledgerEntrySchema),
  /** The cursor of the next page, or null after the last page. */
  nextCursor: Type.Union([
    textLimit(Type.String({ maxLength: 40 })),
    Type.Null(),
  ]),
});
export type LedgerEntryList = Static<typeof ledgerEntryListSchema>;
export const parseLedgerEntryList = recordParser(
  ledgerEntryListSchema,
  "ledger.entries",
);

const LEDGER_PERIOD_STATES = ["open", "closing", "closed"] as const;

export const ledgerPeriodSchema = StrictObject({
  month: ledgerMonthSchema,
  state: literalUnion(LEDGER_PERIOD_STATES),
  entryCount: NonNegativeInteger,
  closedAt: Type.Union([Type.String(), Type.Null()]),
});

const ledgerPeriodListSchema = StrictObject({
  periods: Type.Array(ledgerPeriodSchema),
});
export type LedgerPeriodList = Static<typeof ledgerPeriodListSchema>;
export const parseLedgerPeriodList = recordParser(
  ledgerPeriodListSchema,
  "ledger.periods",
);

/**
 * The proof of a month close (Plan 110 phase 7): the figures that the app
 * checked, such as the cash in the drawer and the count of the safe, and
 * its checks. `finish_close` posts nothing when a balance differs from the
 * books, and the month keeps the proof after its close.
 */
export const ledgerCloseProofSchema = StrictObject({
  balances: Type.Array(
    StrictObject({
      accountCode: ledgerCodeSchema,
      /** Null for the whole account, with each of its sub-accounts. */
      subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
      /** The signed balance on the debit side at the end of the month. */
      balance: Type.Integer(),
      /** Where the figure comes from, such as `next_float` or `counted`. */
      basis: ledgerCodeSchema,
      /**
       * The day of the balance when it is not the end of the month, such as
       * the closing day of a card's statement (v7).
       */
      date: Type.Optional(ledgerDateSchema),
    }),
    { maxItems: 50 },
  ),
  /** The app's checks: each passed (`ok`) or is not checked yet (`todo`). */
  checks: Type.Array(
    StrictObject({
      code: ledgerCodeSchema,
      state: literalUnion(["ok", "todo"] as const),
      detail: textLimit(Type.String({ maxLength: 500 })),
    }),
    { maxItems: 50 },
  ),
});
export type LedgerCloseProof = Static<typeof ledgerCloseProofSchema>;

/**
 * One month with its close: the source kinds that a closing month takes,
 * and the proof of a closed month. A month with no row is open.
 */
const ledgerPeriodDetailSchema = StrictObject({
  month: ledgerMonthSchema,
  state: literalUnion(LEDGER_PERIOD_STATES),
  closedAt: Type.Union([Type.String(), Type.Null()]),
  closedBy: Type.Union([ledgerActorSchema, Type.Null()]),
  /** The source kinds of the close while the month is `closing`; else none. */
  closeSourceKinds: Type.Array(ledgerCodeSchema),
  proof: Type.Union([ledgerCloseProofSchema, Type.Null()]),
});
export type LedgerPeriodDetail = Static<typeof ledgerPeriodDetailSchema>;
export const parseLedgerPeriodDetail = recordParser(
  ledgerPeriodDetailSchema,
  "ledger.period",
);

/**
 * The read of one month: its close, and the balance of each account and
 * sub-account at its end that is not zero, signed on the debit side. An app
 * checks its counts against them before a close.
 */
const ledgerPeriodReadSchema = StrictObject({
  ...ledgerPeriodDetailSchema.properties,
  balances: Type.Array(
    StrictObject({
      accountCode: ledgerCodeSchema,
      /** Null for the lines of the account with no sub-account. */
      subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
      balance: Type.Integer(),
    }),
  ),
});
export type LedgerPeriodRead = Static<typeof ledgerPeriodReadSchema>;
export const parseLedgerPeriodRead = recordParser(
  ledgerPeriodReadSchema,
  "ledger.period_read",
);

const ledgerTrialBalanceRowSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  /** A signed balance on the normal side of the account. */
  opening: Type.Integer(),
  debit: NonNegativeInteger,
  credit: NonNegativeInteger,
  closing: Type.Integer(),
});

/** 残高試算表 of one month: the balance before it, the month, the balance after. */
export const ledgerTrialBalanceSchema = StrictObject({
  month: ledgerMonthSchema,
  rows: Type.Array(ledgerTrialBalanceRowSchema),
  debitTotal: NonNegativeInteger,
  creditTotal: NonNegativeInteger,
});
export type LedgerTrialBalance = Static<typeof ledgerTrialBalanceSchema>;
export const parseLedgerTrialBalance = recordParser(
  ledgerTrialBalanceSchema,
  "ledger.trial_balance",
);

const ledgerAccountLedgerRowSchema = StrictObject({
  entryId: Type.String(),
  bookDate: ledgerDateSchema,
  memo: memoSchema,
  subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
  /** The other accounts of the entry. */
  counterAccountCodes: Type.Array(ledgerCodeSchema),
  side: ledgerSideSchema,
  amount: PositiveInteger,
  balance: Type.Integer(),
});

/** 総勘定元帳 of one account in one month. */
export const ledgerAccountLedgerSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  month: ledgerMonthSchema,
  opening: Type.Integer(),
  rows: Type.Array(ledgerAccountLedgerRowSchema),
  closing: Type.Integer(),
});
export type LedgerAccountLedger = Static<typeof ledgerAccountLedgerSchema>;
export const parseLedgerAccountLedger = recordParser(
  ledgerAccountLedgerSchema,
  "ledger.account_ledger",
);

/**
 * A draft is an entry that waits for a person (Plan 110): a receipt that a
 * person added, later a bill or a day that could not post. It can lack an
 * account or an amount. A person confirms it, and it posts as an entry, or
 * sets it aside. The machine is `ledger_draft` of the engine.
 */
const ledgerDraftLineSchema = StrictObject({
  accountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
  subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
  side: ledgerSideSchema,
  amount: Type.Union([PositiveInteger, Type.Null()]),
  taxCategory: Type.Union([ledgerCodeSchema, Type.Null()]),
  /** The tax that the source gave; null for the default of the category. */
  taxAmount: Type.Union([NonNegativeInteger, Type.Null()]),
  memo: memoSchema,
});
export type LedgerDraftLine = Static<typeof ledgerDraftLineSchema>;

const ledgerDraftFacts = {
  draftId: Type.String(),
  /** The version that a person saw; a confirm with an older one is stale. */
  version: PositiveInteger,
  bookDate: ledgerDateSchema,
  /** The source of the entry that the draft posts. */
  source: ledgerSourceSchema,
  memo: memoSchema,
  /** Who the money went to or came from, as the document names it. */
  counterparty: ledgerCounterpartySchema,
  /** The registration number of the counterparty on its document, or null. */
  registrationNumber: Type.Union([ledgerRegistrationNumberSchema, Type.Null()]),
  /** Why the draft waits, for the person who confirms it. */
  reason: memoSchema,
  lines: Type.Array(ledgerDraftLineSchema),
  documentIds: Type.Array(Type.String()),
  actor: ledgerActorSchema,
  createdAt: Type.String(),
};

const waitingLedgerDraftSchema = StrictObject({
  ...ledgerDraftFacts,
  state: Type.Literal("waiting"),
  entryId: Type.Null(),
  decidedBy: Type.Null(),
  decidedAt: Type.Null(),
  dismissReason: Type.Null(),
});
export type WaitingLedgerDraft = Static<typeof waitingLedgerDraftSchema>;

const postedLedgerDraftSchema = StrictObject({
  ...ledgerDraftFacts,
  state: Type.Literal("posted"),
  /** The posted entry, once a person confirmed the draft. */
  entryId: Type.String(),
  decidedBy: ledgerActorSchema,
  decidedAt: Type.String(),
  dismissReason: Type.Null(),
});
export type PostedLedgerDraft = Static<typeof postedLedgerDraftSchema>;
export const parsePostedLedgerDraft = recordParser(
  postedLedgerDraftSchema,
  "ledger.draft",
);

const dismissedLedgerDraftSchema = StrictObject({
  ...ledgerDraftFacts,
  state: Type.Literal("dismissed"),
  entryId: Type.Null(),
  decidedBy: ledgerActorSchema,
  decidedAt: Type.String(),
  /** Why a person set the draft aside. */
  dismissReason: memoSchema,
});

export const ledgerDraftSchema = Type.Union([
  waitingLedgerDraftSchema,
  postedLedgerDraftSchema,
  dismissedLedgerDraftSchema,
]);
export type LedgerDraft = Static<typeof ledgerDraftSchema>;
export const parseLedgerDraft = recordParser(ledgerDraftSchema, "ledger.draft");

const ledgerDraftListSchema = StrictObject({
  drafts: Type.Array(ledgerDraftSchema),
});
export type LedgerDraftList = Static<typeof ledgerDraftListSchema>;
export const parseLedgerDraftList = recordParser(
  ledgerDraftListSchema,
  "ledger.drafts",
);

export const LEDGER_DOCUMENT_KINDS = [
  "bill",
  "receipt_photo",
  "bank_file",
  "payroll_file",
  "office_rule",
  "stock_list",
  "contract",
  "other",
] as const;
export type LedgerDocumentKind = (typeof LEDGER_DOCUMENT_KINDS)[number];

const LEDGER_DOCUMENT_MARKS = ["original", "copy"] as const;
const LEDGER_COPY_REASONS = ["pixels", "late"] as const;
export type LedgerCopyReason = (typeof LEDGER_COPY_REASONS)[number];

export const ledgerDocumentSchema = StrictObject({
  documentId: Type.String(),
  kind: literalUnion(LEDGER_DOCUMENT_KINDS),
  sha256: Type.String({ pattern: "^[0-9a-f]{64}$" }),
  contentType: Type.String(),
  byteSize: NonNegativeInteger,
  fileName: textLimit(Type.String({ maxLength: 200 })),
  receivedAt: Type.String(),
  actor: ledgerActorSchema,
  /** The pixels of a photo, read at the upload; null for a PDF or a file. */
  pixelCount: Type.Union([NonNegativeInteger, Type.Null()]),
  /**
   * `copy` when a photo misses a scanner rule of the pack: too few pixels,
   * or added after the input period of its entry. The input period is about
   * 7 business days; for an entry from the first day of the office rule, it
   * is the business cycle and then those days. The entry posts all the
   * same; the paper stays the original.
   */
  mark: literalUnion(LEDGER_DOCUMENT_MARKS),
  copyReasons: Type.Array(literalUnion(LEDGER_COPY_REASONS)),
  entryIds: Type.Array(Type.String()),
  /**
   * The document that this version replaces (a new scan, a copy with a part
   * hidden), or null (migration step 6). One document has at most one
   * replacement.
   */
  replacesDocumentId: Type.Union([Type.String(), Type.Null()]),
});
export type LedgerDocument = Static<typeof ledgerDocumentSchema>;
export const parseLedgerDocument = recordParser(
  ledgerDocumentSchema,
  "ledger.document",
);

export function ledgerDocumentId(sha256: string): string {
  return `doc_${sha256.slice(0, 32)}`;
}

/**
 * A document with the facts of the live entry that it proves, for the
 * search by date, amount and counterparty. The facts are null while no live
 * entry has the document.
 */
const ledgerDocumentFoundSchema = StrictObject({
  document: ledgerDocumentSchema,
  bookDate: Type.Union([ledgerDateSchema, Type.Null()]),
  amount: Type.Union([PositiveInteger, Type.Null()]),
  counterparty: Type.Union([ledgerCounterpartySchema, Type.Null()]),
});
export type LedgerDocumentFound = Static<typeof ledgerDocumentFoundSchema>;

export const ledgerDocumentListSchema = StrictObject({
  documents: Type.Array(ledgerDocumentFoundSchema),
  /** True when the list stopped at its limit. */
  truncated: Type.Boolean(),
});
export type LedgerDocumentList = Static<typeof ledgerDocumentListSchema>;
export const parseLedgerDocumentList = recordParser(
  ledgerDocumentListSchema,
  "ledger.document_list",
);

const LEDGER_PACK_LANGUAGES = ["ja", "en"] as const;
export type LedgerPackLanguage = (typeof LEDGER_PACK_LANGUAGES)[number];

/** One CSV file of a month pack: its path in the pack and its text. */
const ledgerPackFileSchema = StrictObject({
  path: Type.String({ pattern: "^[a-z0-9-]+\\.csv$" }),
  text: Type.String(),
});

/** One document of a month pack. Its bytes come from the document file route. */
const ledgerPackDocumentSchema = StrictObject({
  documentId: Type.String(),
  /** `documents/<date>-<first 12 of the SHA-256>.<ext>`. */
  path: Type.String({ pattern: "^documents/[0-9a-z.-]+$" }),
  sha256: Type.String({ pattern: "^[0-9a-f]{64}$" }),
  byteSize: NonNegativeInteger,
  /** The arrival on the clock of the books, `YYYY-MM-DDTHH:MM:SS`. */
  receivedLocal: Type.String(),
});

/**
 * The ledger part of the pack of one month (Plan 110 phase 4): the journal
 * with one row for each line, the trial balance and the list of documents,
 * as CSV, and the documents that the month's entries name. The app adds its
 * own files, such as the waste list, and builds the ZIP file.
 */
const ledgerMonthPackSchema = StrictObject({
  month: ledgerMonthSchema,
  state: literalUnion(LEDGER_PERIOD_STATES),
  closedAt: Type.Union([Type.String(), Type.Null()]),
  /** The language of the CSV headers and names, from the pack. */
  language: literalUnion(LEDGER_PACK_LANGUAGES),
  timeZone: Type.String(),
  entryCount: NonNegativeInteger,
  lineCount: NonNegativeInteger,
  debitTotal: NonNegativeInteger,
  creditTotal: NonNegativeInteger,
  files: Type.Array(ledgerPackFileSchema),
  documents: Type.Array(ledgerPackDocumentSchema),
});
export type LedgerMonthPack = Static<typeof ledgerMonthPackSchema>;
export const parseLedgerMonthPack = recordParser(
  ledgerMonthPackSchema,
  "ledger.month_pack",
);

const ledgerErasureSchema = StrictObject({
  booksId: ledgerCodeSchema,
  erasedFiles: NonNegativeInteger,
  erasedAt: Type.String(),
});
export const parseLedgerErasure = recordParser(
  ledgerErasureSchema,
  "ledger.erasure",
);

/** One line of an entry. */
export const ledgerLineRefSchema = StrictObject({
  entryId: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
  lineNo: PositiveInteger,
});

/**
 * One clearing link as the books store it (migration step 6): the line that
 * clears, the line that it clears, the amount, the date and the actor.
 */
export const ledgerClearingSchema = StrictObject({
  clearingId: Type.String(),
  clearing: ledgerLineRefSchema,
  cleared: ledgerLineRefSchema,
  amount: PositiveInteger,
  date: ledgerDateSchema,
  requestKey: Type.String(),
  actor: ledgerActorSchema,
  linkedAt: Type.String(),
});

// The fixed entries of the books (Plan 110 phase 6; migration step 7):
// fixed-entries.ts gives their requests.

/** One side of the entry of a fixed entry: an account and its sub-account. */
const ledgerFixedAccountSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
});

/**
 * The debit of a fixed entry: the expense (地代家賃, 保険料), or the loan
 * (借入金) for a schedule. A null tax category takes the default of the
 * sub-account, then of the account; an invoice state goes only on a
 * purchase line.
 */
const ledgerFixedDebitSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
  taxCategory: Type.Union([ledgerCodeSchema, Type.Null()]),
  invoiceState: Type.Union([ledgerCodeSchema, Type.Null()]),
});

/** One row of a loan's repayment schedule (返済予定表), in its currency. */
export const ledgerScheduleRowSchema = StrictObject({
  date: ledgerDateSchema,
  principal: NonNegativeInteger,
  interest: NonNegativeInteger,
  /** The balance of the loan after this payment. */
  balance: NonNegativeInteger,
});
export type LedgerScheduleRow = Static<typeof ledgerScheduleRowSchema>;

const LEDGER_FIXED_ENTRY_STATES = ["active", "ended"] as const;

/**
 * A fixed entry as the books store it. It posts in each month from
 * `firstMonth` to `endMonth` (none: for ever), on `dayOfMonth` (the last day
 * of a shorter month), or for a schedule on the date of the row of the
 * month. `ended` means that a person ended it; its end month stays.
 */
export const ledgerFixedEntrySchema = StrictObject({
  fixedEntryId: Type.String(),
  seq: PositiveInteger,
  memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  counterparty: ledgerCounterpartySchema,
  registrationNumber: Type.Union([ledgerRegistrationNumberSchema, Type.Null()]),
  debit: ledgerFixedDebitSchema,
  credit: ledgerFixedAccountSchema,
  /** The amount with tax of each month; null for a schedule. */
  amount: Type.Union([PositiveInteger, Type.Null()]),
  /** The account of the interest of a schedule (支払利息); null without one. */
  interest: Type.Union([ledgerFixedAccountSchema, Type.Null()]),
  schedule: Type.Array(ledgerScheduleRowSchema),
  dayOfMonth: Type.Integer({ minimum: 1, maximum: 31 }),
  firstMonth: ledgerMonthSchema,
  endMonth: Type.Union([ledgerMonthSchema, Type.Null()]),
  /** The contract file, a document of the books. */
  documentIds: Type.Array(Type.String()),
  state: literalUnion(LEDGER_FIXED_ENTRY_STATES),
  actor: ledgerActorSchema,
  addedAt: Type.String(),
  endedAt: Type.Union([Type.String(), Type.Null()]),
  endedBy: Type.Union([ledgerActorSchema, Type.Null()]),
  requestKey: Type.String(),
  requestDigest: Type.String({ pattern: "^[0-9a-f]{64}$" }),
});
// The statements of the books (Plan 110 phase 7; migration step 9):
// statements.ts gives their requests and their reads.

const LEDGER_STATEMENT_KINDS = ["bank", "card"] as const;
export type LedgerStatementKind = (typeof LEDGER_STATEMENT_KINDS)[number];
export const ledgerStatementKindSchema = literalUnion(LEDGER_STATEMENT_KINDS);

const columnNameSchema = textLimit(
  Type.String({ minLength: 1, maxLength: 80 }),
);

/**
 * The columns of an account's statement file, by the names of its header:
 * the date, the text, the money out and in (or one signed amount), and the
 * balance after each line. A card statement may have no balance: its
 * balance is the sum of the lines of its cycle.
 */
export const ledgerStatementColumnsSchema = StrictObject({
  date: columnNameSchema,
  text: columnNameSchema,
  moneyOut: Type.Union([columnNameSchema, Type.Null()]),
  moneyIn: Type.Union([columnNameSchema, Type.Null()]),
  amount: Type.Union([columnNameSchema, Type.Null()]),
  balance: Type.Union([columnNameSchema, Type.Null()]),
});

/**
 * An account with statements: a bank account (a sub-account of a deposit
 * account) or a card (a sub-account of a payable), with the closing day of
 * a card's statement and the column map of its file.
 */
export const ledgerStatementAccountSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  subAccountCode: ledgerCodeSchema,
  kind: ledgerStatementKindSchema,
  /** The day that a card's statement closes (31: the last day); null for a bank. */
  closingDay: Type.Union([
    Type.Integer({ minimum: 1, maximum: 31 }),
    Type.Null(),
  ]),
  columns: Type.Union([ledgerStatementColumnsSchema, Type.Null()]),
  actor: ledgerActorSchema,
  addedAt: Type.String(),
  changedAt: Type.String(),
});

/** One file of a statement that the books read for an account and a month. */
export const ledgerStatementImportSchema = StrictObject({
  documentId: Type.String(),
  accountCode: ledgerCodeSchema,
  subAccountCode: ledgerCodeSchema,
  month: ledgerMonthSchema,
  lineCount: NonNegativeInteger,
  addedCount: NonNegativeInteger,
  actor: ledgerActorSchema,
  importedAt: Type.String(),
});

/**
 * One link of a statement line to an entry that it proves, with the part of
 * the line's amount. A link counts while its entry is live.
 */
export const ledgerStatementMatchSchema = StrictObject({
  matchId: Type.String(),
  lineId: Type.String(),
  entryId: Type.String(),
  amount: PositiveInteger,
  requestKey: Type.String(),
  actor: ledgerActorSchema,
  matchedAt: Type.String(),
});

/**
 * One line of a statement as the books keep it, one time: the account, the
 * date, the amount (above 0 when the balance grows: money in for a bank, a
 * charge for a card), the text, the balance after it and its place among
 * equal lines.
 */
export const ledgerStatementLineSchema = StrictObject({
  lineId: Type.String(),
  seq: PositiveInteger,
  accountCode: ledgerCodeSchema,
  subAccountCode: ledgerCodeSchema,
  date: ledgerDateSchema,
  amount: Type.Integer(),
  text: textLimit(Type.String({ maxLength: 200 })),
  balance: Type.Integer(),
  place: PositiveInteger,
  documentId: Type.String(),
  actor: ledgerActorSchema,
  addedAt: Type.String(),
});

/** One statement line with each of its matches, live or not, for the export. */
const ledgerExportStatementLineSchema = StrictObject({
  ...ledgerStatementLineSchema.properties,
  matches: Type.Array(ledgerStatementMatchSchema),
});

// The year end of the books (Plan 113 phase 2; migration step 10):
// fixed-assets.ts and years.ts give the requests and the calculations.

export const LEDGER_DEPRECIATION_METHODS = [
  "straight_line",
  "declining_balance",
  "equal_months",
  "immediate",
] as const;

const LEDGER_FIXED_ASSET_STATES = ["in_use", "retired"] as const;

/**
 * The terms of the write-off of a fixed asset. The engine knows no tax rule:
 * the app gives the method and each rate as data.
 *
 * - `straight_line`: the cost times `ratePerMille` in each year.
 * - `declining_balance`: the book value at the start of the year times
 *   `ratePerMille`. When that amount falls under the cost times
 *   `guaranteePer100k`, each later year takes the book value of that year
 *   times `revisedRatePerMille`.
 * - `equal_months`: the cost in `months` equal months, from the first month
 *   of the year of use, whatever the day of use.
 * - `immediate`: the whole book value, in any year.
 *
 * `residual` is the book value that stays for ever (a memo value). A
 * business year under 12 months takes the rate times its months over 12,
 * rounded up at `shortYearRateDecimals` decimals (null: not rounded).
 */
const ledgerDepreciationTermsSchema = StrictObject({
  method: literalUnion(LEDGER_DEPRECIATION_METHODS),
  cost: PositiveInteger,
  /** The first day of use: the write-off starts in its month. */
  inUseOn: ledgerDateSchema,
  ratePerMille: Type.Union([
    Type.Integer({ minimum: 1, maximum: 1000 }),
    Type.Null(),
  ]),
  revisedRatePerMille: Type.Union([
    Type.Integer({ minimum: 1, maximum: 1000 }),
    Type.Null(),
  ]),
  guaranteePer100k: Type.Union([
    Type.Integer({ minimum: 0, maximum: 100_000 }),
    Type.Null(),
  ]),
  months: Type.Union([Type.Integer({ minimum: 1, maximum: 600 }), Type.Null()]),
  residual: NonNegativeInteger,
  shortYearRateDecimals: Type.Union([
    Type.Integer({ minimum: 3, maximum: 6 }),
    Type.Null(),
  ]),
  /** The write-off before the books: an asset that the shop brought in. */
  openingAccumulated: NonNegativeInteger,
  /**
   * The 改定取得価額 of a declining balance that took the revised rate
   * before the books: the later years take the revised rate of it.
   */
  openingRevisedBase: Type.Optional(PositiveInteger),
});
export type LedgerDepreciationTerms = Static<
  typeof ledgerDepreciationTermsSchema
>;

/**
 * A fixed asset as the books store it. Its terms never change. The
 * write-off of a year debits `expense` and credits `credit`: the asset
 * account itself, or an account of accumulated depreciation. `classCode`
 * and `ruleCode` are codes of the app: the class of the asset and the rule
 * that the app applied. `retired` means that a person took the asset out of
 * use; its entry moved the rest of the book value to a loss account.
 */
export const ledgerFixedAssetSchema = StrictObject({
  assetId: Type.String(),
  seq: PositiveInteger,
  name: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  classCode: Type.Union([ledgerCodeSchema, Type.Null()]),
  ruleCode: Type.Union([ledgerCodeSchema, Type.Null()]),
  acquiredOn: ledgerDateSchema,
  lifeYears: Type.Union([
    Type.Integer({ minimum: 1, maximum: 100 }),
    Type.Null(),
  ]),
  terms: ledgerDepreciationTermsSchema,
  asset: ledgerFixedAccountSchema,
  expense: ledgerFixedAccountSchema,
  credit: ledgerFixedAccountSchema,
  /** The entry that bought the asset, or null for an asset from before. */
  sourceEntryId: Type.Union([Type.String(), Type.Null()]),
  documentIds: Type.Array(Type.String()),
  state: literalUnion(LEDGER_FIXED_ASSET_STATES),
  retiredOn: Type.Union([ledgerDateSchema, Type.Null()]),
  retireEntryId: Type.Union([Type.String(), Type.Null()]),
  actor: ledgerActorSchema,
  addedAt: Type.String(),
  retiredAt: Type.Union([Type.String(), Type.Null()]),
  retiredBy: Type.Union([ledgerActorSchema, Type.Null()]),
  requestKey: Type.String(),
  requestDigest: Type.String({ pattern: "^[0-9a-f]{64}$" }),
});

/**
 * The proof of a year close: the app's checks, and the two figures of the
 * statements that the person saw. `close_year` closes nothing when a check
 * is open or a figure differs from the books.
 */
export const ledgerYearProofSchema = StrictObject({
  /** The profit of the year after tax, negative for a loss. */
  netIncome: Type.Integer(),
  totalAssets: Type.Integer(),
  checks: Type.Array(
    StrictObject({
      code: ledgerCodeSchema,
      state: literalUnion(["ok", "todo"] as const),
      detail: textLimit(Type.String({ maxLength: 500 })),
    }),
    { maxItems: 50 },
  ),
});
export type LedgerYearProof = Static<typeof ledgerYearProofSchema>;

const LEDGER_YEAR_STATES = ["open", "closed"] as const;

/**
 * A business year of the books. `year` is its first month on the calendar
 * of the business year (`2026-04`); `firstMonth` is later in the first year
 * of books that start inside it. A year with no row is open.
 */
export const ledgerYearSchema = StrictObject({
  year: ledgerMonthSchema,
  firstMonth: ledgerMonthSchema,
  lastMonth: ledgerMonthSchema,
  months: Type.Integer({ minimum: 1, maximum: 12 }),
  state: literalUnion(LEDGER_YEAR_STATES),
  closedAt: Type.Union([Type.String(), Type.Null()]),
  closedBy: Type.Union([ledgerActorSchema, Type.Null()]),
  proof: Type.Union([ledgerYearProofSchema, Type.Null()]),
});

/** One link of an entry to a document, as the export gives it. */
const ledgerExportLinkSchema = StrictObject({
  documentId: Type.String(),
  linkedAt: Type.String(),
  actor: ledgerActorSchema,
});

/**
 * One entry as the books store it, for the export: no derived field, so a
 * later entry changes only its own form.
 */
const ledgerExportEntrySchema = StrictObject({
  seq: PositiveInteger,
  ...ENTRY_FACTS,
  requestKey: Type.Union([Type.String(), Type.Null()]),
  requestDigest: Type.String({ pattern: "^[0-9a-f]{64}$" }),
  links: Type.Array(ledgerExportLinkSchema),
  /** The clearing links whose clearing line is a line of this entry (v4). */
  clearings: Type.Array(ledgerClearingSchema),
});

/**
 * One page of the export of a set of books (Plan 110). The first page has
 * the books, the chart and the months. Then come the entries in the order
 * of `seq`, then the document rows in the order of their id, at most 500 on
 * a page. Each page belongs to the books as they were at the first page: a
 * change between two pages refuses the next page (`export_stale`). The last
 * page has the counts and the export digest.
 */
const ledgerExportPageSchema = StrictObject({
  head: Type.Union([
    StrictObject({
      books: ledgerBooksSchema,
      accounts: Type.Array(ledgerAccountSchema),
      /** Each month with a row, with its close and its proof (v6). */
      periods: Type.Array(ledgerPeriodDetailSchema),
      /** The fixed entries in the order of `seq`, with their schedules (v5). */
      fixedEntries: Type.Array(ledgerFixedEntrySchema),
      /** The accounts with statements and the files that they read (v7). */
      statementAccounts: Type.Array(ledgerStatementAccountSchema),
      statementImports: Type.Array(ledgerStatementImportSchema),
      /** The fixed assets in the order of `seq` (v8). */
      fixedAssets: Type.Array(ledgerFixedAssetSchema),
      /** Each closed business year with its proof (v8). */
      years: Type.Array(ledgerYearSchema),
    }),
    Type.Null(),
  ]),
  entries: Type.Array(ledgerExportEntrySchema),
  documents: Type.Array(ledgerDocumentSchema),
  /** The statement lines in the order of `seq`, each with its matches (v7). */
  statementLines: Type.Array(ledgerExportStatementLineSchema),
  nextCursor: Type.Union([
    textLimit(Type.String({ maxLength: 100 })),
    Type.Null(),
  ]),
  end: Type.Union([
    StrictObject({
      entryCount: NonNegativeInteger,
      documentCount: NonNegativeInteger,
      statementLineCount: NonNegativeInteger,
      /**
       * SHA-256, chained from the head over the canonical form of each entry
       * in `seq` order, then of each document in the order of its id, then
       * of each statement line in `seq` order.
       */
      digest: Type.String({ pattern: "^[0-9a-f]{64}$" }),
    }),
    Type.Null(),
  ]),
});
export type LedgerExportPage = Static<typeof ledgerExportPageSchema>;
export type LedgerExportEntry = Static<typeof ledgerExportEntrySchema>;
export const parseLedgerExportPage = recordParser(
  ledgerExportPageSchema,
  "ledger.export",
);
