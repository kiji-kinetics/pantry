/** One theme for Purin's screens and for the card fields of both providers. */
export type CheckoutTheme = {
  /** The colour of the pay button and of the chosen method: `#rgb` or `#rrggbb`. */
  readonly accent?: string;
  /** The corner radius of buttons and fields, 0 to 32 CSS pixels. */
  readonly radius?: number;
  /** The height of the pay button, 36 to 64 CSS pixels. */
  readonly buttonHeight?: number;
  /** A font family that the buyer's device has. The frame loads no font file. */
  readonly fontFamily?: string;
};

function between(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && value >= min && value <= max;
}

/**
 * Keeps only the values that are safe to put into CSS. A value of another form
 * is dropped, so a page cannot put its own CSS or a URL into the frame.
 */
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
