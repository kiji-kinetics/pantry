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
const LEDGER_CODE_PATTERN = "^[a-z0-9][a-z0-9_.-]{0,63}$";

export const ledgerDateSchema = Type.String({ pattern: LEDGER_DATE_PATTERN });
export const ledgerMonthSchema = Type.String({ pattern: LEDGER_MONTH_PATTERN });
export const ledgerCodeSchema = Type.String({ pattern: LEDGER_CODE_PATTERN });
const nameSchema = textLimit(Type.String({ minLength: 1, maxLength: 80 }));

const memoSchema = textLimit(Type.String({ maxLength: 200 }));
export const ledgerCounterpartySchema = textLimit(
  Type.String({ maxLength: 120 }),
);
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

const LEDGER_TAX_METHODS = ["standard", "simplified", "exempt"] as const;
export const ledgerTaxMethodSchema = literalUnion(LEDGER_TAX_METHODS);

const LEDGER_PACKS = ["jp", "plain"] as const;
export type LedgerPack = (typeof LEDGER_PACKS)[number];
export const ledgerPackSchema = literalUnion(LEDGER_PACKS);

const LEDGER_CURRENCIES = ["JPY", "AUD", "NZD", "SGD", "USD"] as const;
export const ledgerCurrencySchema = literalUnion(LEDGER_CURRENCIES);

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
  kind: ledgerCodeSchema,
  id: textLimit(Type.String({ minLength: 1, maxLength: 128 })),
});

const ledgerSubAccountSchema = StrictObject({
  code: ledgerCodeSchema,
  nameJa: nameSchema,
  nameEn: nameSchema,
  role: ledgerSubAccountRoleSchema,
  defaultTaxCategory: Type.Union([ledgerCodeSchema, Type.Null()]),
});

const ledgerAccountSchema = StrictObject({
  code: ledgerCodeSchema,
  nameJa: nameSchema,
  nameEn: nameSchema,
  kind: ledgerAccountKindSchema,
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
  ratePercent: NonNegativeInteger,
});
export type LedgerTaxCategory = Static<typeof ledgerTaxCategorySchema>;

const ledgerInvoiceStateSchema = StrictObject({
  code: ledgerCodeSchema,
  nameJa: nameSchema,
  nameEn: nameSchema,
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
  businessYearStartMonth: Type.Integer({ minimum: 1, maximum: 12 }),
  firstMonth: ledgerMonthSchema,
  businessStartMonth: Type.Optional(ledgerMonthSchema),
  currency: ledgerCurrencySchema,
  taxMethod: ledgerTaxMethodSchema,
  pack: ledgerPackSchema,
  packVersion: Type.Integer({ minimum: 1 }),
  retainedEarningsAccountCode: ledgerCodeSchema,
  openingEntryId: Type.Union([Type.String(), Type.Null()]),
  setUpAt: Type.String(),
});
export type LedgerBooks = Static<typeof ledgerBooksSchema>;

export const LEDGER_SET_UP_FIELDS = {
  state: Type.Literal("set_up"),
  books: ledgerBooksSchema,
  accounts: Type.Array(ledgerAccountSchema),
  taxCategories: Type.Array(ledgerTaxCategorySchema),
  invoiceStates: Type.Array(ledgerInvoiceStateSchema),
  timeZone: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
  officeRule: Type.Union([
    StrictObject({ fromDate: ledgerDateSchema, documentId: Type.String() }),
    Type.Null(),
  ]),
};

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
  amount: PositiveInteger,
  taxCategory: ledgerCodeSchema,
  taxAmount: NonNegativeInteger,
  invoiceState: Type.Union([ledgerCodeSchema, Type.Null()]),
  memo: memoSchema,
});
export type LedgerLine = Static<typeof ledgerLineSchema>;

const ENTRY_FACTS = {
  entryId: Type.String(),
  bookDate: ledgerDateSchema,
  period: ledgerMonthSchema,
  source: ledgerSourceSchema,
  memo: memoSchema,
  counterparty: ledgerCounterpartySchema,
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
  reversedByEntryId: Type.Union([Type.String(), Type.Null()]),
  replacedByEntryId: Type.Union([Type.String(), Type.Null()]),
  documentIds: Type.Array(Type.String()),
});
export type LedgerEntry = Static<typeof ledgerEntrySchema>;
export const parseLedgerEntry = recordParser(ledgerEntrySchema, "ledger.entry");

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

const ledgerEntryListSchema = StrictObject({
  entries: Type.Array(ledgerEntrySchema),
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

export const ledgerCloseProofSchema = StrictObject({
  balances: Type.Array(
    StrictObject({
      accountCode: ledgerCodeSchema,
      subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
      balance: Type.Integer(),
      basis: ledgerCodeSchema,
      date: Type.Optional(ledgerDateSchema),
    }),
    { maxItems: 50 },
  ),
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

const ledgerPeriodDetailSchema = StrictObject({
  month: ledgerMonthSchema,
  state: literalUnion(LEDGER_PERIOD_STATES),
  closedAt: Type.Union([Type.String(), Type.Null()]),
  closedBy: Type.Union([ledgerActorSchema, Type.Null()]),
  closeSourceKinds: Type.Array(ledgerCodeSchema),
  proof: Type.Union([ledgerCloseProofSchema, Type.Null()]),
});
export type LedgerPeriodDetail = Static<typeof ledgerPeriodDetailSchema>;
export const parseLedgerPeriodDetail = recordParser(
  ledgerPeriodDetailSchema,
  "ledger.period",
);

const ledgerPeriodReadSchema = StrictObject({
  ...ledgerPeriodDetailSchema.properties,
  balances: Type.Array(
    StrictObject({
      accountCode: ledgerCodeSchema,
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
  opening: Type.Integer(),
  debit: NonNegativeInteger,
  credit: NonNegativeInteger,
  closing: Type.Integer(),
});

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
  counterAccountCodes: Type.Array(ledgerCodeSchema),
  side: ledgerSideSchema,
  amount: PositiveInteger,
  balance: Type.Integer(),
});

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

const ledgerDraftLineSchema = StrictObject({
  accountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
  subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
  side: ledgerSideSchema,
  amount: Type.Union([PositiveInteger, Type.Null()]),
  taxCategory: Type.Union([ledgerCodeSchema, Type.Null()]),
  taxAmount: Type.Union([NonNegativeInteger, Type.Null()]),
  memo: memoSchema,
});
export type LedgerDraftLine = Static<typeof ledgerDraftLineSchema>;

const ledgerDraftFacts = {
  draftId: Type.String(),
  version: PositiveInteger,
  bookDate: ledgerDateSchema,
  source: ledgerSourceSchema,
  memo: memoSchema,
  counterparty: ledgerCounterpartySchema,
  registrationNumber: Type.Union([ledgerRegistrationNumberSchema, Type.Null()]),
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
  pixelCount: Type.Union([NonNegativeInteger, Type.Null()]),
  mark: literalUnion(LEDGER_DOCUMENT_MARKS),
  copyReasons: Type.Array(literalUnion(LEDGER_COPY_REASONS)),
  entryIds: Type.Array(Type.String()),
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

const ledgerDocumentFoundSchema = StrictObject({
  document: ledgerDocumentSchema,
  bookDate: Type.Union([ledgerDateSchema, Type.Null()]),
  amount: Type.Union([PositiveInteger, Type.Null()]),
  counterparty: Type.Union([ledgerCounterpartySchema, Type.Null()]),
});
export type LedgerDocumentFound = Static<typeof ledgerDocumentFoundSchema>;

export const ledgerDocumentListSchema = StrictObject({
  documents: Type.Array(ledgerDocumentFoundSchema),
  truncated: Type.Boolean(),
});
export type LedgerDocumentList = Static<typeof ledgerDocumentListSchema>;
export const parseLedgerDocumentList = recordParser(
  ledgerDocumentListSchema,
  "ledger.document_list",
);

const LEDGER_PACK_LANGUAGES = ["ja", "en"] as const;
export type LedgerPackLanguage = (typeof LEDGER_PACK_LANGUAGES)[number];

const ledgerPackFileSchema = StrictObject({
  path: Type.String({ pattern: "^[a-z0-9-]+\\.csv$" }),
  text: Type.String(),
});

const ledgerPackDocumentSchema = StrictObject({
  documentId: Type.String(),
  path: Type.String({ pattern: "^documents/[0-9a-z.-]+$" }),
  sha256: Type.String({ pattern: "^[0-9a-f]{64}$" }),
  byteSize: NonNegativeInteger,
  receivedLocal: Type.String(),
});

const ledgerMonthPackSchema = StrictObject({
  month: ledgerMonthSchema,
  state: literalUnion(LEDGER_PERIOD_STATES),
  closedAt: Type.Union([Type.String(), Type.Null()]),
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

export const ledgerLineRefSchema = StrictObject({
  entryId: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
  lineNo: PositiveInteger,
});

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

const ledgerFixedAccountSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
});

const ledgerFixedDebitSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
  taxCategory: Type.Union([ledgerCodeSchema, Type.Null()]),
  invoiceState: Type.Union([ledgerCodeSchema, Type.Null()]),
});

export const ledgerScheduleRowSchema = StrictObject({
  date: ledgerDateSchema,
  principal: NonNegativeInteger,
  interest: NonNegativeInteger,
  balance: NonNegativeInteger,
});
export type LedgerScheduleRow = Static<typeof ledgerScheduleRowSchema>;

const LEDGER_FIXED_ENTRY_STATES = ["active", "ended"] as const;

export const ledgerFixedEntrySchema = StrictObject({
  fixedEntryId: Type.String(),
  seq: PositiveInteger,
  memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  counterparty: ledgerCounterpartySchema,
  registrationNumber: Type.Union([ledgerRegistrationNumberSchema, Type.Null()]),
  debit: ledgerFixedDebitSchema,
  credit: ledgerFixedAccountSchema,
  amount: Type.Union([PositiveInteger, Type.Null()]),
  interest: Type.Union([ledgerFixedAccountSchema, Type.Null()]),
  schedule: Type.Array(ledgerScheduleRowSchema),
  dayOfMonth: Type.Integer({ minimum: 1, maximum: 31 }),
  firstMonth: ledgerMonthSchema,
  endMonth: Type.Union([ledgerMonthSchema, Type.Null()]),
  documentIds: Type.Array(Type.String()),
  state: literalUnion(LEDGER_FIXED_ENTRY_STATES),
  actor: ledgerActorSchema,
  addedAt: Type.String(),
  endedAt: Type.Union([Type.String(), Type.Null()]),
  endedBy: Type.Union([ledgerActorSchema, Type.Null()]),
  requestKey: Type.String(),
  requestDigest: Type.String({ pattern: "^[0-9a-f]{64}$" }),
});

const LEDGER_STATEMENT_KINDS = ["bank", "card"] as const;
export type LedgerStatementKind = (typeof LEDGER_STATEMENT_KINDS)[number];
export const ledgerStatementKindSchema = literalUnion(LEDGER_STATEMENT_KINDS);

const columnNameSchema = textLimit(
  Type.String({ minLength: 1, maxLength: 80 }),
);

export const ledgerStatementColumnsSchema = StrictObject({
  date: columnNameSchema,
  text: columnNameSchema,
  moneyOut: Type.Union([columnNameSchema, Type.Null()]),
  moneyIn: Type.Union([columnNameSchema, Type.Null()]),
  amount: Type.Union([columnNameSchema, Type.Null()]),
  balance: Type.Union([columnNameSchema, Type.Null()]),
});

export const ledgerStatementAccountSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  subAccountCode: ledgerCodeSchema,
  kind: ledgerStatementKindSchema,
  closingDay: Type.Union([
    Type.Integer({ minimum: 1, maximum: 31 }),
    Type.Null(),
  ]),
  columns: Type.Union([ledgerStatementColumnsSchema, Type.Null()]),
  actor: ledgerActorSchema,
  addedAt: Type.String(),
  changedAt: Type.String(),
});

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

export const ledgerStatementMatchSchema = StrictObject({
  matchId: Type.String(),
  lineId: Type.String(),
  entryId: Type.String(),
  amount: PositiveInteger,
  requestKey: Type.String(),
  actor: ledgerActorSchema,
  matchedAt: Type.String(),
});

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

const ledgerExportStatementLineSchema = StrictObject({
  ...ledgerStatementLineSchema.properties,
  matches: Type.Array(ledgerStatementMatchSchema),
});

export const LEDGER_DEPRECIATION_METHODS = [
  "straight_line",
  "declining_balance",
  "equal_months",
  "immediate",
] as const;

const LEDGER_FIXED_ASSET_STATES = ["in_use", "retired"] as const;

const ledgerDepreciationTermsSchema = StrictObject({
  method: literalUnion(LEDGER_DEPRECIATION_METHODS),
  cost: PositiveInteger,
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
  openingAccumulated: NonNegativeInteger,
  openingRevisedBase: Type.Optional(PositiveInteger),
});
export type LedgerDepreciationTerms = Static<
  typeof ledgerDepreciationTermsSchema
>;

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

export const ledgerYearProofSchema = StrictObject({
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

const ledgerExportLinkSchema = StrictObject({
  documentId: Type.String(),
  linkedAt: Type.String(),
  actor: ledgerActorSchema,
});

const ledgerExportEntrySchema = StrictObject({
  seq: PositiveInteger,
  ...ENTRY_FACTS,
  requestKey: Type.Union([Type.String(), Type.Null()]),
  requestDigest: Type.String({ pattern: "^[0-9a-f]{64}$" }),
  links: Type.Array(ledgerExportLinkSchema),
  clearings: Type.Array(ledgerClearingSchema),
});

const ledgerExportPageSchema = StrictObject({
  head: Type.Union([
    StrictObject({
      books: ledgerBooksSchema,
      accounts: Type.Array(ledgerAccountSchema),
      periods: Type.Array(ledgerPeriodDetailSchema),
      fixedEntries: Type.Array(ledgerFixedEntrySchema),
      statementAccounts: Type.Array(ledgerStatementAccountSchema),
      statementImports: Type.Array(ledgerStatementImportSchema),
      fixedAssets: Type.Array(ledgerFixedAssetSchema),
      years: Type.Array(ledgerYearSchema),
    }),
    Type.Null(),
  ]),
  entries: Type.Array(ledgerExportEntrySchema),
  documents: Type.Array(ledgerDocumentSchema),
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
