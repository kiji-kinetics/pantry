// The price sensitivity of a product (Plan 109): how much its sales fall when
// its price rises. The plan row keeps it; the price test uses it.

/** How much the sales of a product fall when its price rises. */
export const PRICE_SENSITIVITIES = ["little", "normal", "a_lot"] as const;

export type PriceSensitivity = (typeof PRICE_SENSITIVITIES)[number];

/** The price elasticity of each level: the % change of units for a 1% price change. */
export const PRICE_SENSITIVITY_ELASTICITY: Readonly<
  Record<PriceSensitivity, number>
> = {
  little: -0.8,
  normal: -1.2,
  a_lot: -2,
};

/** A saved level, or `normal` when the plan has none. */
export function priceSensitivityOrDefault(
  value: PriceSensitivity | null | undefined,
): PriceSensitivity {
  return value ?? "normal";
}

export function isPriceSensitivity(value: unknown): value is PriceSensitivity {
  return (PRICE_SENSITIVITIES as readonly unknown[]).includes(value);
}
