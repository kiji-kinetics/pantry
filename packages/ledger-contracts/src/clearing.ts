// The open items of the books (Plan 110, 1A point 1; migration step 6). A
// clearing link joins a line to a line that it clears, such as a payment to a
// supplier's bill, with an amount. No row stores an open amount: it is the
// amount of a line less its links whose two entries are both live, so the
// reversal of a payment opens the bill again.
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
  /** The line that clears, such as the debit of 買掛金 in a payment. */
  clearing: ledgerLineRefSchema,
  /** The line that it clears, such as the credit of 買掛金 in a bill. */
  cleared: ledgerLineRefSchema,
  amount: PositiveInteger,
});

/**
 * One call links one line or more. The key makes a repeat of the same call
 * add nothing; a different call under the same key is refused.
 */
const linkLedgerClearingSchema = StrictObject({
  requestKey: textLimit(
    Type.String({
      minLength: 8,
      maxLength: 128,
      pattern: "^[A-Za-z0-9_.:-]+$",
    }),
  ),
  /** The date of the links; the default is the book date of each clearing line. */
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

/** The query of the open items: an account, a sub-account and a date. */
export type LedgerOpenItemQuery = Readonly<{
  accountCode: string;
  subAccountCode?: string;
  /** The default is today on the clock of the books. */
  date?: string;
  /**
   * The next page: the lines after this one (`<entry id>:<line no>`, the
   * last item of the page before).
   */
  after?: string;
}>;

/** One line with an open amount above 0. */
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
  /**
   * True when more lines follow this page of at most 500, the oldest first:
   * `after` with the last item reads the next page.
   */
  truncated: Type.Boolean(),
});
export type LedgerOpenItemList = Static<typeof ledgerOpenItemListSchema>;
export const parseLedgerOpenItemList = recordParser(
  ledgerOpenItemListSchema,
  "ledger.open_items",
);
