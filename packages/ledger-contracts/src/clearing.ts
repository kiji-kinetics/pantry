import { Type, type Static } from "typebox";

import {
  PositiveInteger,
  StrictObject,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";

import {
  ledgerActorSchema,
  ledgerClearingSchema,
  ledgerCodeSchema,
  ledgerCounterpartySchema,
  ledgerDateSchema,
  ledgerLineRefSchema,
  ledgerRegistrationNumberSchema,
  ledgerSideSchema,
  ledgerSourceSchema,
} from "./records.ts";

const ledgerClearingLinkInputSchema = StrictObject({
  clearing: ledgerLineRefSchema,
  cleared: ledgerLineRefSchema,
  amount: PositiveInteger,
});

const linkLedgerClearingSchema = StrictObject({
  requestKey: textLimit(
    Type.String({
      minLength: 8,
      maxLength: 128,
      pattern: "^[A-Za-z0-9_.:-]+$",
    }),
  ),
  date: Type.Optional(ledgerDateSchema),
  actor: ledgerActorSchema,
  links: Type.Array(ledgerClearingLinkInputSchema, {
    minItems: 1,
    maxItems: 50,
  }),
});
export type LinkLedgerClearing = Static<typeof linkLedgerClearingSchema>;
export const parseLinkLedgerClearing = recordParser(
  linkLedgerClearingSchema,
  "ledger.link_clearing",
);

export type LedgerClearing = Static<typeof ledgerClearingSchema>;

const ledgerClearingResultSchema = StrictObject({
  links: Type.Array(ledgerClearingSchema),
});
export type LedgerClearingResult = Static<typeof ledgerClearingResultSchema>;
export const parseLedgerClearingResult = recordParser(
  ledgerClearingResultSchema,
  "ledger.clearings",
);

export type LedgerOpenItemQuery = Readonly<{
  accountCode: string;
  subAccountCode?: string;
  date?: string;
  after?: string;
}>;

const ledgerOpenItemSchema = StrictObject({
  entryId: Type.String(),
  lineNo: PositiveInteger,
  bookDate: ledgerDateSchema,
  source: ledgerSourceSchema,
  subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
  side: ledgerSideSchema,
  amount: PositiveInteger,
  openAmount: PositiveInteger,
  counterparty: ledgerCounterpartySchema,
  registrationNumber: Type.Union([ledgerRegistrationNumberSchema, Type.Null()]),
  memo: Type.String(),
  documentIds: Type.Array(Type.String()),
});
export type LedgerOpenItem = Static<typeof ledgerOpenItemSchema>;

const ledgerOpenItemListSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
  date: ledgerDateSchema,
  items: Type.Array(ledgerOpenItemSchema),
  truncated: Type.Boolean(),
});
export type LedgerOpenItemList = Static<typeof ledgerOpenItemListSchema>;
export const parseLedgerOpenItemList = recordParser(
  ledgerOpenItemListSchema,
  "ledger.open_items",
);
