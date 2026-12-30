import { Type, type TSchema } from "typebox";
import { NonNegativeInteger, OpenObject } from "@kiji-kinetics/contract-schema";
import {
  boundedTextSchema,
  currencyCodeTextSchema,
  normalizedTextSchema,
} from "./fields.ts";

export const identityTextSchema = boundedTextSchema(255);

export const nonNegativeMoneySchema = OpenObject({
  amountMinor: NonNegativeInteger,
  currency: currencyCodeTextSchema,
});

export function quantityRecordSchema<Unit extends TSchema>(unit: Unit) {
  return Type.Refine(
    OpenObject({
      amount: NonNegativeInteger,
      scale: Type.Integer({ minimum: 0, maximum: 6 }),
      unit,
    }),
    eachHasNoScale,
    eachScaleError,
  );
}

export function hasUniqueValues(values: readonly unknown[]): boolean {
  return new Set(values).size === values.length;
}

export function uniqueValuesError(): string {
  return "must not repeat a value";
}

export const CURRENCY_MINOR_UNITS: Readonly<Record<string, number>> = {
  AUD: 2,
  CAD: 2,
  CHF: 2,
  CNY: 2,
  EUR: 2,
  GBP: 2,
  HKD: 2,
  IDR: 2,
  INR: 2,
  JPY: 0,
  KRW: 0,
  KWD: 3,
  MYR: 2,
  NZD: 2,
  PHP: 2,
  SGD: 2,
  THB: 2,
  TWD: 2,
  USD: 2,
  VND: 0,
};

export function convertMarketAmount(
  shopMinor: number,
  shopCurrency: string,
  marketCurrency: string,
  rate: string,
  roundingIncrement: number,
): number {
  const shopDigits = CURRENCY_MINOR_UNITS[shopCurrency];
  const marketDigits = CURRENCY_MINOR_UNITS[marketCurrency];
  if (shopDigits === undefined || marketDigits === undefined)
    throw new Error("The currency is not supported");
  const [whole = "0", fraction = ""] = rate.split(".");
  const numerator = BigInt(`${whole}${fraction}`);
  const scale = 10n ** BigInt(fraction.length);
  const increment = BigInt(roundingIncrement);
  const top = BigInt(shopMinor) * numerator * 10n ** BigInt(marketDigits);
  const bottom = scale * 10n ** BigInt(shopDigits) * increment;
  const result = ((top * 2n + bottom) / (bottom * 2n)) * increment;
  if (result > BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error("Converted price is too large");
  return Number(result);
}

export const marketCurrencySchema = Type.Refine(
  normalizedTextSchema,
  isMarketCurrency,
  marketCurrencyError,
);

export const marketRateSchema = Type.Refine(
  Type.String({ pattern: "^\\d{1,9}(\\.\\d{1,12})?$" }),
  isNonZeroRate,
  marketRateError,
);

function eachHasNoScale(
  quantity: Readonly<{ scale: number; unit: unknown }>,
): boolean {
  return quantity.unit !== "each" || quantity.scale === 0;
}

function eachScaleError(): string {
  return "an each quantity has no scale";
}

function isMarketCurrency(value: string): boolean {
  return CURRENCY_MINOR_UNITS[value] !== undefined;
}

function marketCurrencyError(): string {
  return "must be a supported currency";
}

function isNonZeroRate(value: string): boolean {
  return !/^0+(\.0+)?$/.test(value);
}

function marketRateError(): string {
  return "must be a positive decimal";
}
