import { Type, type Static } from "typebox";
import { OpenObject, SafeInteger } from "@kiji-kinetics/contract-schema";

export const currencyCodeSchema = Type.String();
export type CurrencyCode = Static<typeof currencyCodeSchema>;

export const moneySchema = OpenObject({
  amountMinor: SafeInteger,
  currency: currencyCodeSchema,
});
export type Money = Static<typeof moneySchema>;
