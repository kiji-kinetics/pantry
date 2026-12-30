export type CheckoutTheme = {
  readonly accent?: string;
  readonly radius?: number;
  readonly buttonHeight?: number;
  readonly fontFamily?: string;
};

function between(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && value >= min && value <= max;
}

export function parseTheme(input: unknown): CheckoutTheme {
  if (typeof input !== "object" || input === null) return {};
  const { accent, radius, buttonHeight, fontFamily } = input as Record<
    string,
    unknown
  >;
  return {
    ...(typeof accent === "string" &&
    /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/iu.test(accent)
      ? { accent }
      : {}),
    ...(between(radius, 0, 32) ? { radius: Math.round(radius) } : {}),
    ...(between(buttonHeight, 36, 64)
      ? { buttonHeight: Math.round(buttonHeight) }
      : {}),
    ...(typeof fontFamily === "string" &&
    /^[\p{L}\p{N} ,_-]{1,100}$/u.test(fontFamily)
      ? { fontFamily }
      : {}),
  };
}
