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

export const REDUCED_RATE_BASIS_POINTS = 800;
const KNOWN_RATES_BASIS_POINTS = [REDUCED_RATE_BASIS_POINTS, 1_000] as const;
const RATE_TOLERANCE_BASIS_POINTS = 150;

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
