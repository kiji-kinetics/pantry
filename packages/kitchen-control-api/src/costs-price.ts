export function includedTaxOfGrossMinor(
  grossMinor: number,
  includedTaxBps: number,
): number {
  return includedTaxBps > 0
    ? Math.round((grossMinor * includedTaxBps) / (10_000 + includedTaxBps))
    : 0;
}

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

export function currencyMinorDigits(currency: string): number {
  return ZERO_DECIMAL_CURRENCY_CODES.has(currency.toUpperCase()) ? 0 : 2;
}
