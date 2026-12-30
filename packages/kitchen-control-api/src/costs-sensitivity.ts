export const PRICE_SENSITIVITIES = ["little", "normal", "a_lot"] as const;

export type PriceSensitivity = (typeof PRICE_SENSITIVITIES)[number];

export const PRICE_SENSITIVITY_ELASTICITY: Readonly<
  Record<PriceSensitivity, number>
> = {
  little: -0.8,
  normal: -1.2,
  a_lot: -2,
};

export function priceSensitivityOrDefault(
  value: PriceSensitivity | null | undefined,
): PriceSensitivity {
  return value ?? "normal";
}

export function isPriceSensitivity(value: unknown): value is PriceSensitivity {
  return (PRICE_SENSITIVITIES as readonly unknown[]).includes(value);
}
