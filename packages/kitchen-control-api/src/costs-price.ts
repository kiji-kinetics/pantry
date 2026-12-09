// The parts of a gross price that a shop does not keep: the included tax and
// the channel fee. The product margin and the price change of an option
// (Plan 108 phase 3) use the same rules.

/** The tax that a gross price includes, rounded to the minor unit. */
export function includedTaxOfGrossMinor(
  grossMinor: number,
  includedTaxBps: number,
): number {
  return includedTaxBps > 0
    ? Math.round((grossMinor * includedTaxBps) / (10_000 + includedTaxBps))
    : 0;
}

/** The channel fee of a gross price, not rounded. */
export function channelFeeOfGrossMinor(
  grossMinor: number,
  channelFeeBps: number,
): number {
  return (grossMinor * channelFeeBps) / 10_000;
}

const ZERO_DECIMAL_CURRENCY_CODES: ReadonlySet<string> = new Set([
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "ISK",
  "JPY",
  "KMF",
  "KRW",
  "MGA",
  "PYG",
  "RWF",
  "UGX",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
]);

/** The digits of a currency's minor unit: 0 for JPY, 2 for EUR. */
export function currencyMinorDigits(currency: string): number {
  return ZERO_DECIMAL_CURRENCY_CODES.has(currency.toUpperCase()) ? 0 : 2;
}
