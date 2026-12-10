// The records of the ledger engine (Plan 110). The engine knows accounts,
// entries, lines, periods and documents. It knows no shop: a source is a kind
// and an id that the app gives, and a country is a pack.
import { Type, type Static } from "typebox";

import {
  NonNegativeInteger,
  PositiveInteger,
  StrictObject,
  recordParser,
} from "@kiji-kinetics/contract-schema";

export const LEDGER_DATE_PATTERN =
  "^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$";
export const LEDGER_MONTH_PATTERN = "^[0-9]{4}-(0[1-9]|1[0-2])$";
/** A books id, an account code, a source kind: lower case, digits, `_`, `-` and `.`. */
export const LEDGER_CODE_PATTERN = "^[a-z0-9][a-z0-9_.-]{0,63}$";

export const ledgerDateSchema = Type.String({ pattern: LEDGER_DATE_PATTERN });
export const ledgerMonthSchema = Type.String({ pattern: LEDGER_MONTH_PATTERN });
export const ledgerCodeSchema = Type.String({ pattern: LEDGER_CODE_PATTERN });
const nameSchema = Type.String({ minLength: 1, maxLength: 80 });

/** A union of string literals from a constant list. */
export function literalUnion<const Values extends readonly string[]>(
  values: Values,
) {
  return Type.Unsafe<Values[number]>(
    Type.Union(values.map((value) => Type.Literal(value))),
  );
}
const memoSchema = Type.String({ maxLength: 200 });

export const LEDGER_ACCOUNT_KINDS = [
  "asset",
  "liability",
  "equity",
  "revenue",
  "expense",
] as const;
export type LedgerAccountKind = (typeof LEDGER_ACCOUNT_KINDS)[number];
export const ledgerAccountKindSchema = literalUnion(LEDGER_ACCOUNT_KINDS);

export const LEDGER_SIDES = ["debit", "credit"] as const;
export type LedgerSide = (typeof LEDGER_SIDES)[number];
export const ledgerSideSchema = literalUnion(LEDGER_SIDES);

/** What a sub-account (補助科目) stands for. */
export const LEDGER_SUB_ACCOUNT_ROLES = [
  "bank_account",
  "card",
  "payment_provider",
  "supplier",
  "person",
  "cash_place",
  "channel",
  "other",
] as const;
export type LedgerSubAccountRole = (typeof LEDGER_SUB_ACCOUNT_ROLES)[number];
export const ledgerSubAccountRoleSchema = literalUnion(
  LEDGER_SUB_ACCOUNT_ROLES,
);

export const LEDGER_BOOKS_FORMS = ["company", "sole_proprietor"] as const;
export type LedgerBooksForm = (typeof LEDGER_BOOKS_FORMS)[number];
export const ledgerBooksFormSchema = literalUnion(LEDGER_BOOKS_FORMS);

/** 本則課税, 簡易課税 and 免税事業者. The ledger stores the same lines for each. */
export const LEDGER_TAX_METHODS = ["standard", "simplified", "exempt"] as const;
export type LedgerTaxMethod = (typeof LEDGER_TAX_METHODS)[number];
export const ledgerTaxMethodSchema = literalUnion(LEDGER_TAX_METHODS);

/**
 * A country pack. `jp` has the charts, the tax categories and the invoice
 * states of Japan. `plain` has no tax: the app gives its own chart.
 */
export const LEDGER_PACKS = ["jp", "plain"] as const;
export type LedgerPack = (typeof LEDGER_PACKS)[number];
export const ledgerPackSchema = literalUnion(LEDGER_PACKS);

export const LEDGER_CURRENCIES = ["JPY", "AUD", "NZD", "SGD", "USD"] as const;
export type LedgerCurrency = (typeof LEDGER_CURRENCIES)[number];
export const ledgerCurrencySchema = literalUnion(LEDGER_CURRENCIES);

/** Who did a thing: a person or an agent of the app, or the app itself. */
export const ledgerActorSchema = StrictObject({
  kind: Type.Union([
    Type.Literal("person"),
    Type.Literal("agent"),
    Type.Literal("app"),
  ]),
  id: Type.String({ minLength: 1, maxLength: 128 }),
});
export type LedgerActor = Static<typeof ledgerActorSchema>;

export const ledgerSourceSchema = StrictObject({
  /** For example `opening`, `manual` or `pantry.day_close`. */
  kind: ledgerCodeSchema,
  id: Type.String({ minLength: 1, maxLength: 128 }),
});
export type LedgerSource = Static<typeof ledgerSourceSchema>;

export const ledgerSubAccountSchema = StrictObject({
  code: ledgerCodeSchema,
  nameJa: nameSchema,
  nameEn: nameSchema,
  role: ledgerSubAccountRoleSchema,
  /** A tax category of the sub-account, when it differs from its account's. */
  defaultTaxCategory: Type.Union([ledgerCodeSchema, Type.Null()]),
});
export type LedgerSubAccount = Static<typeof ledgerSubAccountSchema>;

export const ledgerAccountSchema = StrictObject({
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

export const LEDGER_TAX_GROUPS = [
  "sales",
  "sales_return",
  "purchase",
  "purchase_return",
  "outside",
] as const;
export type LedgerTaxGroup = (typeof LEDGER_TAX_GROUPS)[number];

export const ledgerTaxCategorySchema = StrictObject({
  code: ledgerCodeSchema,
  nameJa: nameSchema,
  nameEn: nameSchema,
  group: literalUnion(LEDGER_TAX_GROUPS),
  /** The rate in percent; 0 for a category with no tax. */
  ratePercent: NonNegativeInteger,
});
export type LedgerTaxCategory = Static<typeof ledgerTaxCategorySchema>;

export const ledgerInvoiceStateSchema = StrictObject({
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

export const ledgerBooksSchema = StrictObject({
  booksId: ledgerCodeSchema,
  form: ledgerBooksFormSchema,
  /** The first month of the business year (事業年度), 1 to 12. */
  businessYearStartMonth: Type.Integer({ minimum: 1, maximum: 12 }),
  /** The first month of the books. */
  firstMonth: ledgerMonthSchema,
  currency: ledgerCurrencySchema,
  taxMethod: ledgerTaxMethodSchema,
  pack: ledgerPackSchema,
  openingEntryId: Type.String(),
  setUpAt: Type.String(),
});
export type LedgerBooks = Static<typeof ledgerBooksSchema>;

/** The state of a set of books, with its chart and the data of its pack. */
export const ledgerBooksStateSchema = Type.Union([
  StrictObject({ state: Type.Literal("not_set_up") }),
  StrictObject({
    state: Type.Literal("set_up"),
    books: ledgerBooksSchema,
    accounts: Type.Array(ledgerAccountSchema),
    taxCategories: Type.Array(ledgerTaxCategorySchema),
    invoiceStates: Type.Array(ledgerInvoiceStateSchema),
  }),
]);
export type LedgerBooksState = Static<typeof ledgerBooksStateSchema>;
export const parseLedgerBooksState = recordParser(
  ledgerBooksStateSchema,
  "ledger.books",
);

export const ledgerLineSchema = StrictObject({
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

export const ledgerEntrySchema = StrictObject({
  entryId: Type.String(),
  bookDate: ledgerDateSchema,
  period: ledgerMonthSchema,
  source: ledgerSourceSchema,
  memo: memoSchema,
  actor: ledgerActorSchema,
  confirmer: Type.Union([ledgerActorSchema, Type.Null()]),
  reversesEntryId: Type.Union([Type.String(), Type.Null()]),
  replacesEntryId: Type.Union([Type.String(), Type.Null()]),
  /** The entry that reverses this one, when there is one. */
  reversedByEntryId: Type.Union([Type.String(), Type.Null()]),
  postedAt: Type.String(),
  lines: Type.Array(ledgerLineSchema),
  documentIds: Type.Array(Type.String()),
});
export type LedgerEntry = Static<typeof ledgerEntrySchema>;
export const parseLedgerEntry = recordParser(ledgerEntrySchema, "ledger.entry");

export const ledgerEntryListSchema = StrictObject({
  entries: Type.Array(ledgerEntrySchema),
});
export type LedgerEntryList = Static<typeof ledgerEntryListSchema>;
export const parseLedgerEntryList = recordParser(
  ledgerEntryListSchema,
  "ledger.entries",
);

export const LEDGER_PERIOD_STATES = ["open", "closing", "closed"] as const;
export type LedgerPeriodState = (typeof LEDGER_PERIOD_STATES)[number];

export const ledgerPeriodSchema = StrictObject({
  month: ledgerMonthSchema,
  state: literalUnion(LEDGER_PERIOD_STATES),
  entryCount: NonNegativeInteger,
  closedAt: Type.Union([Type.String(), Type.Null()]),
});
export type LedgerPeriod = Static<typeof ledgerPeriodSchema>;

export const ledgerPeriodListSchema = StrictObject({
  periods: Type.Array(ledgerPeriodSchema),
});
export type LedgerPeriodList = Static<typeof ledgerPeriodListSchema>;
export const parseLedgerPeriodList = recordParser(
  ledgerPeriodListSchema,
  "ledger.periods",
);

export const ledgerTrialBalanceRowSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  /** A signed balance on the normal side of the account. */
  opening: Type.Integer(),
  debit: NonNegativeInteger,
  credit: NonNegativeInteger,
  closing: Type.Integer(),
});
export type LedgerTrialBalanceRow = Static<typeof ledgerTrialBalanceRowSchema>;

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

export const ledgerAccountLedgerRowSchema = StrictObject({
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
export type LedgerAccountLedgerRow = Static<
  typeof ledgerAccountLedgerRowSchema
>;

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

export const LEDGER_DOCUMENT_KINDS = [
  "bill",
  "receipt_photo",
  "bank_file",
  "payroll_file",
  "other",
] as const;
export type LedgerDocumentKind = (typeof LEDGER_DOCUMENT_KINDS)[number];

export const ledgerDocumentSchema = StrictObject({
  documentId: Type.String(),
  kind: literalUnion(LEDGER_DOCUMENT_KINDS),
  sha256: Type.String({ pattern: "^[0-9a-f]{64}$" }),
  contentType: Type.String(),
  byteSize: NonNegativeInteger,
  fileName: Type.String({ maxLength: 200 }),
  receivedAt: Type.String(),
  actor: ledgerActorSchema,
  entryIds: Type.Array(Type.String()),
});
export type LedgerDocument = Static<typeof ledgerDocumentSchema>;
export const parseLedgerDocument = recordParser(
  ledgerDocumentSchema,
  "ledger.document",
);

export const ledgerErasureSchema = StrictObject({
  booksId: ledgerCodeSchema,
  erasedFiles: NonNegativeInteger,
});
export type LedgerErasure = Static<typeof ledgerErasureSchema>;
export const parseLedgerErasure = recordParser(
  ledgerErasureSchema,
  "ledger.erasure",
);
