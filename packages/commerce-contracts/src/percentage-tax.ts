/**
 * The tax in a subtotal under a storefront percentage, and what the buyer
 * pays. An added rate goes on top of the subtotal; an included rate is
 * already in the listed prices, so the buyer pays the subtotal and the tax
 * is the part of it above the net amount. The engine quotes with this rule,
 * and a counter shows the same figures before the engine answers.
 */
export function storefrontPercentageTax(
  subtotal: number,
  rule: Readonly<{ basisPoints: number; inclusion?: "added" | "included" }>,
): Readonly<{ tax: number; total: number }> | undefined {
  if (rule.inclusion === "included") {
    const denominator = 10_000n + BigInt(rule.basisPoints);
    const numerator = BigInt(subtotal) * BigInt(rule.basisPoints);
    const tax = (numerator * 2n + denominator) / (denominator * 2n);
    return { tax: Number(tax), total: subtotal };
  }
  const tax = percentageOfMinorUnits(subtotal, rule.basisPoints);
  if (tax === undefined) return undefined;
  const total = BigInt(subtotal) + BigInt(tax);
  return total > BigInt(Number.MAX_SAFE_INTEGER)
    ? undefined
    : { tax, total: Number(total) };
}

function percentageOfMinorUnits(
  amountMinor: number,
  basisPoints: number,
): number | undefined {
  const numerator = BigInt(amountMinor) * BigInt(basisPoints);
  const roundedHalfUp = (numerator + 5_000n) / 10_000n;
  return roundedHalfUp > BigInt(Number.MAX_SAFE_INTEGER)
    ? undefined
    : Number(roundedHalfUp);
}

/** The reduced consumption tax rate of Japan (food, takeaway drinks). */
export const REDUCED_RATE_BASIS_POINTS = 800;
const KNOWN_RATES_BASIS_POINTS = [REDUCED_RATE_BASIS_POINTS, 1_000] as const;
/** Yen rounding moves a small line's implied rate by up to this much. */
const RATE_TOLERANCE_BASIS_POINTS = 150;

/**
 * The tax rate of one order line in basis points, from its own tax and price
 * (Plan 110 phase 2). The counter receipt and the day close of the engine
 * both read the rate here, so they give the same rate for the same line. A
 * line with no tax is at 0. A rate near a known rate (or the `configured`
 * rate of the counter) is that rate; any other rate is rounded to a whole
 * percent, and a reader treats it as unknown.
 */
export function lineTaxRateBasisPoints(
  line: Readonly<{ lineTotalMinor: number; taxMinor: number }>,
  taxIncluded: boolean,
  configured: number | null,
): number {
  const net = taxIncluded
    ? line.lineTotalMinor - line.taxMinor
    : line.lineTotalMinor;
  if (line.taxMinor <= 0 || net <= 0) return 0;
  const implied = (line.taxMinor * 10_000) / net;
  const candidates =
    configured === null
      ? KNOWN_RATES_BASIS_POINTS
      : [configured, ...KNOWN_RATES_BASIS_POINTS];
  let best = candidates[0] ?? REDUCED_RATE_BASIS_POINTS;
  for (const candidate of candidates)
    if (Math.abs(candidate - implied) < Math.abs(best - implied))
      best = candidate;
  return Math.abs(best - implied) <= RATE_TOLERANCE_BASIS_POINTS
    ? best
    : Math.round(implied / 100) * 100;
}
