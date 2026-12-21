// The design of the checkout page (Plan 170 phase 3): a small set of options
// in the checkout profile. A profile without it has the default design.
import { isRecord } from "@kiji-kinetics/std";
import { Value } from "typebox/value";

import {
  checkoutDesignSchema,
  type CheckoutDesign,
} from "./records/checkout-profile.ts";

export type { CheckoutDesign };

export const DEFAULT_CHECKOUT_DESIGN: CheckoutDesign = {
  accentColor: null,
  corners: "soft",
  font: "sans",
  orderPictures: true,
  postalCodeFill: true,
  addressProblem: "warn",
  trackButton: true,
  discountCode: false,
  gift: "off",
};

/**
 * The fields that came after the first design. A design that a profile
 * stored before a field has no such key, and reads as the default.
 */
const LATER_FIELDS = {
  discountCode: DEFAULT_CHECKOUT_DESIGN.discountCode,
  gift: DEFAULT_CHECKOUT_DESIGN.gift,
} satisfies Partial<CheckoutDesign>;

/** The contrast that white text needs on the accent (WCAG 2.2, 1.4.3). */
const ACCENT_CONTRAST = 4.5;

/**
 * Whether the page can use this accent: `#rrggbb`, dark enough for the white
 * text of a button and for the edge of a field in focus.
 */
export function isCheckoutAccent(value: string): boolean {
  if (!/^#[0-9a-f]{6}$/u.test(value)) return false;
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => {
    const part = Number.parseInt(value.slice(start, start + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  return 1.05 / (luminance + 0.05) >= ACCENT_CONTRAST;
}

/** The fields that differ between two designs, in the order of the builder. */
export function changedDesignFields(
  before: CheckoutDesign,
  after: CheckoutDesign,
): readonly (keyof CheckoutDesign)[] {
  return (
    Object.keys(DEFAULT_CHECKOUT_DESIGN) as (keyof CheckoutDesign)[]
  ).filter((field) => before[field] !== after[field]);
}

/**
 * A design, or the field that is wrong. A field of `LATER_FIELDS` that the
 * design does not have takes its default.
 */
export function parseCheckoutDesign(
  raw: unknown,
):
  | Readonly<{ ok: true; value: CheckoutDesign }>
  | Readonly<{ ok: false; field: string }> {
  if (!isRecord(raw)) return { ok: false, field: "design" };
  const fields = Object.keys(DEFAULT_CHECKOUT_DESIGN);
  const unknown = Object.keys(raw).find((key) => !fields.includes(key));
  if (unknown !== undefined) return { ok: false, field: `design.${unknown}` };
  const design: Record<string, unknown> = { ...raw };
  for (const [field, value] of Object.entries(LATER_FIELDS))
    if (!(field in design)) design[field] = value;
  if (!Value.Check(checkoutDesignSchema, design)) {
    const { properties } = checkoutDesignSchema;
    const wrong = fields.find(
      (key) =>
        !Value.Check(properties[key as keyof typeof properties], design[key]),
    );
    return { ok: false, field: `design.${wrong ?? ""}` };
  }
  return design.accentColor === null || isCheckoutAccent(design.accentColor)
    ? { ok: true, value: design }
    : { ok: false, field: "design.accentColor" };
}
