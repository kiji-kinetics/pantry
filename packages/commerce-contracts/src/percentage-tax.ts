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
