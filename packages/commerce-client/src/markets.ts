import type { CommerceEngineTimestamp } from "./commerce-resources.ts";
import {
  requireText,
} from "./wire-readers.ts";
import { parseCreateCommerceMarketV1 as parseCreateCommerceMarketV1Record, parseCommerceMarketV1 as parseCommerceMarketV1Record, parseUpdateCommerceMarketV1 as parseUpdateCommerceMarketV1Record, parseCommerceMarketsV1 as parseCommerceMarketsV1Record } from "@kiji-kinetics/commerce-contracts/records/api-markets";
import { decodeRecord } from "./entity-plane/record-decoding.ts";
import {
  CURRENCY_MINOR_UNITS,
  convertMarketAmount,
} from "@kiji-kinetics/commerce-contracts/records/commerce-fields";

export { CURRENCY_MINOR_UNITS };

function currencyMinorUnits(currency: string): number {
  const units = CURRENCY_MINOR_UNITS[currency];
  if (units === undefined) throw new Error(`${currency} is not a supported currency`);
  return units;
}

export type CommerceMarketRateV1 = Readonly<{
  value: string;
  setAt: CommerceEngineTimestamp;
  source: string;
}>;

export type CommerceMarketPricingV1 =
  | Readonly<{
      kind: "price_list";
      prices: readonly Readonly<{ variantId: string; amountMinor: number }>[];
    }>
  | Readonly<{
      kind: "converted";
      rate: CommerceMarketRateV1;
      roundingIncrement: number;
    }>;

export type CommerceMarketV1 = Readonly<{
  id: string;
  revision: number;
  name: string;
  countries: readonly string[];
  currency: string;
  storefrontIds: readonly string[];
  pricing: CommerceMarketPricingV1;
  status: "active" | "inactive";
  occurredAt: CommerceEngineTimestamp;
}>;

type MarketCommandBase = Readonly<{
  merchantId: string;
  idempotencyKey: string;
  requestedAt: CommerceEngineTimestamp;
  marketId: string;
}>;

export type CreateCommerceMarketV1 = MarketCommandBase &
  Readonly<{
    schemaVersion: "commerce.create-market.v1";
    name: string;
    countries: readonly string[];
    currency: string;
    storefrontIds: readonly string[];
    pricing: CommerceMarketPricingV1;
  }>;

export type UpdateCommerceMarketV1 = MarketCommandBase &
  Readonly<{
    schemaVersion: "commerce.update-market.v1";
    expectedRevision: number;
    changes: Readonly<{
      name?: string;
      countries?: readonly string[];
      storefrontIds?: readonly string[];
      pricing?: CommerceMarketPricingV1;
      status?: "active" | "inactive";
    }>;
  }>;

export type CommerceMarketCommandV1 =
  | CreateCommerceMarketV1
  | UpdateCommerceMarketV1;

export type CommerceOrderMarketV1 = Readonly<{
  marketId: string;
  marketRevision: number;
  shopCurrency: string;
  rate: string | null;
  shopSubtotal: Readonly<{ amountMinor: number; currency: string }>;
  roundingIncrement?: number;
}>;

export function parseCreateMarketCommand(value: unknown): CreateCommerceMarketV1 {
  return decodeRecord(parseCreateCommerceMarketV1Record, value);
}

export function parseUpdateMarketCommand(value: unknown): UpdateCommerceMarketV1 {
  return decodeRecord(parseUpdateCommerceMarketV1Record, value);
}

export function parseMarket(value: unknown): CommerceMarketV1 {
  return decodeRecord(parseCommerceMarketV1Record, value);
}

export function parseMarkets(value: unknown): readonly CommerceMarketV1[] {
  return decodeRecord(parseCommerceMarketsV1Record, value);
}

export function convertPrice(
  shopMinor: number,
  shopCurrency: string,
  marketCurrency: string,
  rate: string,
  roundingIncrement: number,
): number {
  currencyMinorUnits(shopCurrency);
  currencyMinorUnits(marketCurrency);
  return convertMarketAmount(
    shopMinor,
    shopCurrency,
    marketCurrency,
    requireRate(rate, "rate"),
    roundingIncrement,
  );
}

function requireRate(value: unknown, field: string): string {
  const rate = requireText(value, field);
  if (!/^\d{1,9}(\.\d{1,12})?$/.test(rate) || /^0+(\.0+)?$/.test(rate))
    throw new Error(`${field} must be a positive decimal`);
  return rate;
}
