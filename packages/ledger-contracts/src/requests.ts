// The request bodies of the ledger engine's routes (Plan 110).
import { Type, type Static } from "typebox";

import {
  NonNegativeInteger,
  PositiveInteger,
  StrictObject,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";

import {
  ledgerAccountKindSchema,
  ledgerActorSchema,
  ledgerBooksFormSchema,
  ledgerCloseProofSchema,
  ledgerCodeSchema,
  ledgerCounterpartySchema,
  ledgerCurrencySchema,
  ledgerDateSchema,
  ledgerMonthSchema,
  ledgerPackSchema,
  ledgerRegistrationNumberSchema,
  ledgerSideSchema,
  ledgerSourceSchema,
  ledgerSubAccountRoleSchema,
  ledgerTaxMethodSchema,
} from "./records.ts";

const nameSchema = textLimit(Type.String({ minLength: 1, maxLength: 80 }));
const memoSchema = textLimit(Type.String({ maxLength: 200 }));
/** An entry has at most this many lines. */
const LEDGER_ENTRY_LINE_LIMIT = 200;

const provisionLedgerBooksSchema = StrictObject({
  /** The app that uses these books, such as `pantry`. */
  appId: ledgerCodeSchema,
  /** The app's own name for the owner of the books, such as its Organisation id. */
  externalReference: textLimit(Type.String({ minLength: 1, maxLength: 128 })),
});
export type ProvisionLedgerBooks = Static<typeof provisionLedgerBooksSchema>;
export const parseProvisionLedgerBooks = recordParser(
  provisionLedgerBooksSchema,
  "ledger.provision",
);

export const ledgerLineInputSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  subAccountCode: Type.Optional(ledgerCodeSchema),
  side: ledgerSideSchema,
  amount: PositiveInteger,
  /** The default is the category of the sub-account, then of the account. */
  taxCategory: Type.Optional(ledgerCodeSchema),
  /** The default is the tax in the amount at the rate of the category, rounded down. */
  taxAmount: Type.Optional(NonNegativeInteger),
  invoiceState: Type.Optional(ledgerCodeSchema),
  memo: Type.Optional(memoSchema),
});
export type LedgerLineInput = Static<typeof ledgerLineInputSchema>;

const linesSchema = Type.Array(ledgerLineInputSchema, {
  minItems: 2,
  maxItems: LEDGER_ENTRY_LINE_LIMIT,
});

const documentIdsSchema = Type.Array(
  textLimit(Type.String({ minLength: 1, maxLength: 64 })),
  { maxItems: 20 },
);

/**
 * The registration number of a confirm or a correction: absent keeps the
 * number that the draft or the entry has, null clears it (a misread number).
 */
const clearableRegistrationNumberSchema = Type.Optional(
  Type.Union([ledgerRegistrationNumberSchema, Type.Null()]),
);

const postLedgerEntrySchema = StrictObject({
  bookDate: ledgerDateSchema,
  source: ledgerSourceSchema,
  memo: memoSchema,
  counterparty: Type.Optional(ledgerCounterpartySchema),
  registrationNumber: Type.Optional(ledgerRegistrationNumberSchema),
  actor: ledgerActorSchema,
  confirmer: Type.Optional(ledgerActorSchema),
  /** The entry that this one corrects. That entry must be reversed first. */
  replacesEntryId: Type.Optional(
    textLimit(Type.String({ minLength: 1, maxLength: 64 })),
  ),
  lines: linesSchema,
  documentIds: Type.Optional(documentIdsSchema),
});
export type PostLedgerEntry = Static<typeof postLedgerEntrySchema>;
export const parsePostLedgerEntry = recordParser(
  postLedgerEntrySchema,
  "ledger.post",
);

/**
 * The key of a reversal or a correction: the card or the form of the person.
 * A repeat with the same key answers what it posted.
 */
const requestKeySchema = textLimit(
  Type.String({
    minLength: 8,
    maxLength: 128,
    pattern: "^[A-Za-z0-9_.:-]+$",
  }),
);

const reverseLedgerEntrySchema = StrictObject({
  requestKey: requestKeySchema,
  /** The default is the book date of the entry, or today when its month is closed. */
  bookDate: Type.Optional(ledgerDateSchema),
  memo: Type.Optional(memoSchema),
  actor: ledgerActorSchema,
  confirmer: Type.Optional(ledgerActorSchema),
});
export type ReverseLedgerEntry = Static<typeof reverseLedgerEntrySchema>;
export const parseReverseLedgerEntry = recordParser(
  reverseLedgerEntrySchema,
  "ledger.reverse",
);

/**
 * The correction of an entry: its reversal and the entry that replaces it, in
 * one transaction. The replacement keeps the source, the counterparty (unless
 * given) and the documents of the entry.
 */
const correctLedgerEntrySchema = StrictObject({
  requestKey: requestKeySchema,
  /** Why the entry changes: the memo of its reversal. */
  reason: memoSchema,
  bookDate: ledgerDateSchema,
  memo: memoSchema,
  counterparty: Type.Optional(ledgerCounterpartySchema),
  /** The default is the registration number of the entry; null clears it. */
  registrationNumber: clearableRegistrationNumberSchema,
  lines: linesSchema,
  /** More documents that the corrected entry proves. */
  documentIds: Type.Optional(documentIdsSchema),
  actor: ledgerActorSchema,
  confirmer: Type.Optional(ledgerActorSchema),
});
export type CorrectLedgerEntry = Static<typeof correctLedgerEntrySchema>;
export const parseCorrectLedgerEntry = recordParser(
  correctLedgerEntrySchema,
  "ledger.correct",
);

const addLedgerSubAccountSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  code: ledgerCodeSchema,
  nameJa: nameSchema,
  nameEn: nameSchema,
  role: ledgerSubAccountRoleSchema,
  defaultTaxCategory: Type.Optional(ledgerCodeSchema),
});
export type AddLedgerSubAccount = Static<typeof addLedgerSubAccountSchema>;
export const parseAddLedgerSubAccount = recordParser(
  addLedgerSubAccountSchema,
  "ledger.sub_account",
);

const addLedgerAccountSchema = StrictObject({
  code: ledgerCodeSchema,
  nameJa: nameSchema,
  nameEn: nameSchema,
  kind: ledgerAccountKindSchema,
  normalSide: Type.Optional(ledgerSideSchema),
  defaultTaxCategory: Type.Optional(ledgerCodeSchema),
});
export type AddLedgerAccount = Static<typeof addLedgerAccountSchema>;
export const parseAddLedgerAccount = recordParser(
  addLedgerAccountSchema,
  "ledger.account",
);

const renameLedgerAccountSchema = StrictObject({
  nameJa: nameSchema,
  nameEn: nameSchema,
});
export type RenameLedgerAccount = Static<typeof renameLedgerAccountSchema>;
export const parseRenameLedgerAccount = recordParser(
  renameLedgerAccountSchema,
  "ledger.rename",
);

const setUpLedgerBooksSchema = StrictObject({
  form: ledgerBooksFormSchema,
  businessYearStartMonth: Type.Integer({ minimum: 1, maximum: 12 }),
  firstMonth: ledgerMonthSchema,
  /** The month that the business began, when it is before `firstMonth`. */
  businessStartMonth: Type.Optional(ledgerMonthSchema),
  currency: ledgerCurrencySchema,
  taxMethod: ledgerTaxMethodSchema,
  pack: ledgerPackSchema,
  /** The chart of a `plain` pack. A `jp` pack takes the template of the form. */
  accounts: Type.Optional(
    Type.Array(addLedgerAccountSchema, { minItems: 2, maxItems: 300 }),
  ),
  /**
   * The equity account that takes the profit of earlier business years in
   * the trial balance, for a `plain` pack. A `jp` pack names its own.
   */
  retainedEarningsAccountCode: Type.Optional(ledgerCodeSchema),
  /** Sub-accounts to add before the opening entry, such as a bank account. */
  subAccounts: Type.Optional(
    Type.Array(addLedgerSubAccountSchema, { maxItems: 100 }),
  ),
  /** 開始残高: the balances at the start of the books, on the first day. */
  opening: StrictObject({
    memo: memoSchema,
    lines: linesSchema,
  }),
  actor: ledgerActorSchema,
});
export type SetUpLedgerBooks = Static<typeof setUpLedgerBooksSchema>;
export const parseSetUpLedgerBooks = recordParser(
  setUpLedgerBooksSchema,
  "ledger.setup",
);

const linkLedgerDocumentSchema = StrictObject({
  documentId: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
  actor: ledgerActorSchema,
});
export type LinkLedgerDocument = Static<typeof linkLedgerDocumentSchema>;
export const parseLinkLedgerDocument = recordParser(
  linkLedgerDocumentSchema,
  "ledger.link_document",
);

const draftLineInputSchema = StrictObject({
  accountCode: Type.Optional(ledgerCodeSchema),
  subAccountCode: Type.Optional(ledgerCodeSchema),
  side: ledgerSideSchema,
  amount: Type.Optional(PositiveInteger),
  taxCategory: Type.Optional(ledgerCodeSchema),
  /**
   * The tax that the source gives for the line, such as the sum of the tax
   * of each receipt of a day (積上げ). It needs an amount and a category.
   */
  taxAmount: Type.Optional(NonNegativeInteger),
  memo: Type.Optional(memoSchema),
});

const draftLinesSchema = Type.Array(draftLineInputSchema, {
  minItems: 1,
  maxItems: LEDGER_ENTRY_LINE_LIMIT,
});

const createLedgerDraftSchema = StrictObject({
  bookDate: ledgerDateSchema,
  /** The key of the draft, and the source of the entry that it posts. */
  source: ledgerSourceSchema,
  memo: memoSchema,
  counterparty: Type.Optional(ledgerCounterpartySchema),
  registrationNumber: Type.Optional(ledgerRegistrationNumberSchema),
  reason: Type.Optional(memoSchema),
  /** A line may lack its account or its amount; the confirm completes it. */
  lines: draftLinesSchema,
  documentIds: Type.Optional(documentIdsSchema),
  actor: ledgerActorSchema,
});
export type CreateLedgerDraft = Static<typeof createLedgerDraftSchema>;
export const parseCreateLedgerDraft = recordParser(
  createLedgerDraftSchema,
  "ledger.create_draft",
);

const confirmLedgerDraftSchema = StrictObject({
  /** The version of the draft that the person saw. */
  version: PositiveInteger,
  /** The entry as the person confirms it: the draft's values or their edit. */
  bookDate: ledgerDateSchema,
  memo: memoSchema,
  /** The default is the draft's counterparty. */
  counterparty: Type.Optional(ledgerCounterpartySchema),
  /** The default is the draft's registration number; null clears it. */
  registrationNumber: clearableRegistrationNumberSchema,
  lines: linesSchema,
  /**
   * Who confirms: a person, or the app when its rule posts the draft with no
   * person (a receipt under the limit). The entry keeps the draft's actor.
   */
  actor: ledgerActorSchema,
});
export type ConfirmLedgerDraft = Static<typeof confirmLedgerDraftSchema>;
export const parseConfirmLedgerDraft = recordParser(
  confirmLedgerDraftSchema,
  "ledger.confirm_draft",
);

/**
 * New values of a waiting draft, such as the fields that a model read from
 * its receipt. The draft gets the next version, so a person who saw the
 * version before gets `decision_stale` and sees the new values.
 */
const reviseLedgerDraftSchema = StrictObject({
  version: PositiveInteger,
  bookDate: ledgerDateSchema,
  memo: memoSchema,
  counterparty: ledgerCounterpartySchema,
  /** None when absent. */
  registrationNumber: Type.Optional(ledgerRegistrationNumberSchema),
  reason: memoSchema,
  lines: draftLinesSchema,
  /** Documents that the draft gets beside its own, such as a receipt of a bank line. */
  documentIds: Type.Optional(documentIdsSchema),
  actor: ledgerActorSchema,
});
export type ReviseLedgerDraft = Static<typeof reviseLedgerDraftSchema>;
export const parseReviseLedgerDraft = recordParser(
  reviseLedgerDraftSchema,
  "ledger.revise_draft",
);

const dismissLedgerDraftSchema = StrictObject({
  version: PositiveInteger,
  reason: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  actor: ledgerActorSchema,
});
export type DismissLedgerDraft = Static<typeof dismissLedgerDraftSchema>;
export const parseDismissLedgerDraft = recordParser(
  dismissLedgerDraftSchema,
  "ledger.dismiss_draft",
);

const closeLedgerPeriodSchema = StrictObject({
  actor: ledgerActorSchema,
});
export type CloseLedgerPeriod = Static<typeof closeLedgerPeriodSchema>;
export const parseCloseLedgerPeriod = recordParser(
  closeLedgerPeriodSchema,
  "ledger.close_period",
);

/**
 * The key of one close attempt: the begin, the finish and the stop of the
 * attempt carry it, and the closing month holds it.
 */
const closeIdSchema = requestKeySchema;

/**
 * The start of a month close (Plan 110 phase 7): the month becomes
 * `closing` and takes only the entries of these source kinds until the
 * close finishes or stops. A repeat with the same `closeId` answers the
 * month; another attempt is refused while this one runs.
 */
const beginLedgerCloseSchema = StrictObject({
  sourceKinds: Type.Array(ledgerCodeSchema, { minItems: 1, maxItems: 20 }),
  closeId: closeIdSchema,
  actor: ledgerActorSchema,
});
export type BeginLedgerClose = Static<typeof beginLedgerCloseSchema>;
export const parseBeginLedgerClose = recordParser(
  beginLedgerCloseSchema,
  "ledger.begin_close",
);

/** The end of a month close, with the proof of the figures that the app checked. */
const finishLedgerCloseSchema = StrictObject({
  proof: ledgerCloseProofSchema,
  closeId: closeIdSchema,
  actor: ledgerActorSchema,
});
export type FinishLedgerClose = Static<typeof finishLedgerCloseSchema>;
export const parseFinishLedgerClose = recordParser(
  finishLedgerCloseSchema,
  "ledger.finish_close",
);

/** A close that a check stopped, or that a person stops: the month opens again. */
const stopLedgerCloseSchema = StrictObject({
  closeId: closeIdSchema,
  actor: ledgerActorSchema,
});
export type StopLedgerClose = Static<typeof stopLedgerCloseSchema>;
export const parseStopLedgerClose = recordParser(
  stopLedgerCloseSchema,
  "ledger.stop_close",
);

/** The query of the draft list: the waiting drafts, of one month or of all. */
export type LedgerDraftQuery = Readonly<{ month?: string }>;

/** The query of the entry list. One filter or more. */
export type LedgerEntryQuery = Readonly<{
  month?: string;
  accountCode?: string;
  sourceKind?: string;
  sourceId?: string;
  /** The exact counterparty of the entry. */
  counterparty?: string;
  /** The exact registration number of the counterparty. */
  registrationNumber?: string;
  /** The `nextCursor` of the page before. */
  cursor?: string;
}>;

/**
 * The search of the documents (電子帳簿保存法): by the date, the amount and
 * the counterparty of the entry that a document proves, each with a range,
 * alone or together. No filter lists each document.
 */
export type LedgerDocumentQuery = Readonly<{
  from?: string;
  to?: string;
  minAmount?: number;
  maxAmount?: number;
  /** Part of the counterparty. */
  counterparty?: string;
}>;
