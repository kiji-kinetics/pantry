// The money that Square sends to the merchant's bank: how much, the
// day that it arrives, the sales that it pays out and, when the reader asks,
// the sums of its entries. It names no bank account.
import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
  SafeInteger,
} from "@kiji-kinetics/contract-schema";
import {
  currencyCodeTextSchema,
  normalizedTextSchema,
  utcTimestampSchema,
} from "./fields.ts";
import {
  ImmutableArray,
  ReadonlyStrictObject,
  wireRecordParser,
} from "./wire-objects.ts";

const provider = Type.Literal("square");

/**
 * The entries of one type in one payout, in the minor unit of the payout.
 * For each entry the provider gives the gross, its fee and the net (the
 * gross less the fee); the payout's amount is the sum of the nets. A refund
 * or a hold has a gross below zero.
 */
const commerceBankPayoutEntrySumV1Schema = ReadonlyStrictObject({
  /**
   * The kind that a reader of the books knows: a sale, a refund, a fee of the
   * provider, a chargeback that the provider holds or gives back (`dispute`),
   * and money that the provider holds on a payment for another reason and
   * releases (`hold`). Each other entry type is `other`.
   */
  kind: Type.Union([
    Type.Literal("charge"),
    Type.Literal("refund"),
    Type.Literal("fee"),
    Type.Literal("dispute"),
    Type.Literal("hold"),
    Type.Literal("other"),
  ]),
  /** The provider's own name of the entry type, such as `CHARGE`. */
  type: normalizedTextSchema,
  count: PositiveInteger,
  grossMinor: SafeInteger,
  feeMinor: SafeInteger,
  netMinor: SafeInteger,
});
export type CommerceBankPayoutEntrySumV1 = Static<
  typeof commerceBankPayoutEntrySumV1Schema
>;
export type CommerceBankPayoutEntryKind = CommerceBankPayoutEntrySumV1["kind"];

const commerceBankPayoutV1Schema = ReadonlyStrictObject({
  provider,
  /** The provider's own id for this payout. */
  payoutId: normalizedTextSchema,
  amount: ReadonlyStrictObject({
    /** Negative when the provider takes money back from the bank account. */
    amountMinor: SafeInteger,
    currency: currencyCodeTextSchema,
  }),
  status: Type.Union([
    Type.Literal("on_its_way"),
    Type.Literal("arrived"),
    Type.Literal("failed"),
    Type.Literal("cancelled"),
  ]),
  /** The calendar day at the bank, as the provider gives it. */
  arrivalDate: Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
  sentAt: utcTimestampSchema,
  /** The first and the last sale that it pays out; null when not known. */
  sales: Type.Union([
    ReadonlyStrictObject({
      from: utcTimestampSchema,
      to: utcTimestampSchema,
    }),
    Type.Null(),
  ]),
  /**
   * The sums of its entries, one for each entry type, when the reader asked
   * for them (`entries=1`) and the engine read every entry of the payout.
   * Absent when the reader did not ask or the entries are not read yet.
   */
  entries: Type.Optional(ImmutableArray(commerceBankPayoutEntrySumV1Schema)),
});
export type CommerceBankPayoutV1 = Static<typeof commerceBankPayoutV1Schema>;

const commerceBankPayoutSourceV1Schema = ReadonlyStrictObject({
  provider,
  /**
   * How this read went for the provider: `read`, a key or a token that the
   * provider refused (`needs_permission`), a provider that did not answer, or
   * for Square the connection's cause: a missing scope such as PAYOUTS_READ,
   * a token that Square refused to refresh, or the application removed in
   * Square. The payouts of an earlier read stay in the answer in each case.
   */
  state: Type.Union([
    Type.Literal("read"),
    Type.Literal("needs_permission"),
    Type.Literal("scope_missing"),
    Type.Literal("refresh_failed"),
    Type.Literal("revoked"),
    Type.Literal("unavailable"),
  ]),
});
export type CommerceBankPayoutSourceV1 = Static<
  typeof commerceBankPayoutSourceV1Schema
>;

const commerceBankPayoutsV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.bank-payouts.v1"),
  merchantId: normalizedTextSchema,
  /**
   * The revision of the merchant at the read, for a reader that records what
   * it saw. Absent when the engine has no payment provider.
   */
  merchantRevision: Type.Optional(NonNegativeInteger),
  /** The providers that this merchant connected. */
  sources: ImmutableArray(commerceBankPayoutSourceV1Schema),
  /** True when the window held more payouts than this read returns. */
  truncated: Type.Boolean(),
  payouts: ImmutableArray(commerceBankPayoutV1Schema),
});
export type CommerceBankPayoutsV1 = Static<typeof commerceBankPayoutsV1Schema>;

export const parseCommerceBankPayoutsV1 = wireRecordParser(
  commerceBankPayoutsV1Schema,
);
