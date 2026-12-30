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

const commerceBankPayoutEntrySumV1Schema = ReadonlyStrictObject({
  kind: Type.Union([
    Type.Literal("charge"),
    Type.Literal("refund"),
    Type.Literal("fee"),
    Type.Literal("dispute"),
    Type.Literal("hold"),
    Type.Literal("other"),
  ]),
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
  payoutId: normalizedTextSchema,
  amount: ReadonlyStrictObject({
    amountMinor: SafeInteger,
    currency: currencyCodeTextSchema,
  }),
  status: Type.Union([
    Type.Literal("on_its_way"),
    Type.Literal("arrived"),
    Type.Literal("failed"),
    Type.Literal("cancelled"),
  ]),
  arrivalDate: Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
  sentAt: utcTimestampSchema,
  sales: Type.Union([
    ReadonlyStrictObject({
      from: utcTimestampSchema,
      to: utcTimestampSchema,
    }),
    Type.Null(),
  ]),
  entries: Type.Optional(ImmutableArray(commerceBankPayoutEntrySumV1Schema)),
});
export type CommerceBankPayoutV1 = Static<typeof commerceBankPayoutV1Schema>;

const commerceBankPayoutSourceV1Schema = ReadonlyStrictObject({
  provider,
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
  merchantRevision: Type.Optional(NonNegativeInteger),
  sources: ImmutableArray(commerceBankPayoutSourceV1Schema),
  truncated: Type.Boolean(),
  payouts: ImmutableArray(commerceBankPayoutV1Schema),
});
export type CommerceBankPayoutsV1 = Static<typeof commerceBankPayoutsV1Schema>;

export const parseCommerceBankPayoutsV1 = wireRecordParser(
  commerceBankPayoutsV1Schema,
);
