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
const LEDGER_ENTRY_LINE_LIMIT = 200;

const provisionLedgerBooksSchema = StrictObject({
  appId: ledgerCodeSchema,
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
  taxCategory: Type.Optional(ledgerCodeSchema),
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

const requestKeySchema = textLimit(
  Type.String({
    minLength: 8,
    maxLength: 128,
    pattern: "^[A-Za-z0-9_.:-]+$",
  }),
);

const reverseLedgerEntrySchema = StrictObject({
  requestKey: requestKeySchema,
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

const correctLedgerEntrySchema = StrictObject({
  requestKey: requestKeySchema,
  reason: memoSchema,
  bookDate: ledgerDateSchema,
  memo: memoSchema,
  counterparty: Type.Optional(ledgerCounterpartySchema),
  registrationNumber: clearableRegistrationNumberSchema,
  lines: linesSchema,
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
  businessStartMonth: Type.Optional(ledgerMonthSchema),
  currency: ledgerCurrencySchema,
  taxMethod: ledgerTaxMethodSchema,
  pack: ledgerPackSchema,
  accounts: Type.Optional(
    Type.Array(addLedgerAccountSchema, { minItems: 2, maxItems: 300 }),
  ),
  retainedEarningsAccountCode: Type.Optional(ledgerCodeSchema),
  subAccounts: Type.Optional(
    Type.Array(addLedgerSubAccountSchema, { maxItems: 100 }),
  ),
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
  taxAmount: Type.Optional(NonNegativeInteger),
  memo: Type.Optional(memoSchema),
});

const draftLinesSchema = Type.Array(draftLineInputSchema, {
  minItems: 1,
  maxItems: LEDGER_ENTRY_LINE_LIMIT,
});

const createLedgerDraftSchema = StrictObject({
  bookDate: ledgerDateSchema,
  source: ledgerSourceSchema,
  memo: memoSchema,
  counterparty: Type.Optional(ledgerCounterpartySchema),
  registrationNumber: Type.Optional(ledgerRegistrationNumberSchema),
  reason: Type.Optional(memoSchema),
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
  version: PositiveInteger,
  bookDate: ledgerDateSchema,
  memo: memoSchema,
  counterparty: Type.Optional(ledgerCounterpartySchema),
  registrationNumber: clearableRegistrationNumberSchema,
  lines: linesSchema,
  actor: ledgerActorSchema,
});
export type ConfirmLedgerDraft = Static<typeof confirmLedgerDraftSchema>;
export const parseConfirmLedgerDraft = recordParser(
  confirmLedgerDraftSchema,
  "ledger.confirm_draft",
);

const reviseLedgerDraftSchema = StrictObject({
  version: PositiveInteger,
  bookDate: ledgerDateSchema,
  memo: memoSchema,
  counterparty: ledgerCounterpartySchema,
  registrationNumber: Type.Optional(ledgerRegistrationNumberSchema),
  reason: memoSchema,
  lines: draftLinesSchema,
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

const closeIdSchema = requestKeySchema;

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

const stopLedgerCloseSchema = StrictObject({
  closeId: closeIdSchema,
  actor: ledgerActorSchema,
});
export type StopLedgerClose = Static<typeof stopLedgerCloseSchema>;
export const parseStopLedgerClose = recordParser(
  stopLedgerCloseSchema,
  "ledger.stop_close",
);

export type LedgerDraftQuery = Readonly<{ month?: string }>;

export type LedgerEntryQuery = Readonly<{
  month?: string;
  accountCode?: string;
  sourceKind?: string;
  sourceId?: string;
  counterparty?: string;
  registrationNumber?: string;
  cursor?: string;
}>;

export type LedgerDocumentQuery = Readonly<{
  from?: string;
  to?: string;
  minAmount?: number;
  maxAmount?: number;
  counterparty?: string;
}>;
