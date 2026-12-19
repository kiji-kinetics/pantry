import { isRecord } from "@kiji-kinetics/std";

/**
 * The shop's discounts as the Discounts page and the chat agent show them
 * (Plan 190 phase 3). Commerce owns the rule; this is its short form: one code
 * or none, and one offer. Money is in the shop currency.
 */
export type ShopDiscountOffer =
  | Readonly<{ kind: "percent"; percent: number }>
  | Readonly<{ kind: "amount"; amountMinor: number }>
  /** The shop pays the carrier for an order inside Japan. */
  | Readonly<{ kind: "free_shipping" }>;

export type ShopDiscountDraft = Readonly<{
  title: string;
  /** Null: the discount applies by itself. */
  code: string | null;
  offer: ShopDiscountOffer;
  /** Null: the whole order. Free shipping is always for the whole order. */
  productIds: readonly string[] | null;
  minimumSubtotalMinor: number | null;
  /** Null: from now. */
  startsAt: string | null;
  endsAt: string | null;
  usageLimit: number | null;
  oncePerCustomer: boolean;
}>;

export type ShopDiscount = Omit<ShopDiscountDraft, "startsAt"> &
  Readonly<{
    discountId: string;
    revision: number;
    startsAt: string;
    /** Turned off, or past its end, is not `active`. */
    state: "active" | "scheduled" | "ended" | "off";
    redeemed: number;
  }>;

export const DISCOUNT_TITLE_LIMIT = 200;
const CODE = /^[A-Z0-9_-]{3,40}$/u;

/** A code as the shop saves it, or null when it is no code. */
export function normalizeDiscountCode(value: string): string | null {
  const code = value.trim().toUpperCase();
  return CODE.test(code) ? code : null;
}

/** The body of a create request, or null when a field has the wrong form. */
export function parseShopDiscountDraft(
  value: unknown,
): ShopDiscountDraft | null {
  if (!isRecord(value)) return null;
  const offer = parseOffer(value.offer);
  const title = typeof value.title === "string" ? value.title.trim() : "";
  const code =
    typeof value.code === "string" ? normalizeDiscountCode(value.code) : null;
  if (
    offer === null ||
    title === "" ||
    title.length > DISCOUNT_TITLE_LIMIT ||
    (value.code !== null && code === null) ||
    !isProductIds(value.productIds) ||
    (offer.kind === "free_shipping" && value.productIds !== null) ||
    !isPositiveOrNull(value.minimumSubtotalMinor) ||
    !isInstantOrNull(value.startsAt) ||
    !isInstantOrNull(value.endsAt) ||
    !isPositiveOrNull(value.usageLimit) ||
    typeof value.oncePerCustomer !== "boolean" ||
    (value.startsAt !== null &&
      value.endsAt !== null &&
      Date.parse(value.endsAt) <= Date.parse(value.startsAt))
  )
    return null;
  return {
    title,
    code,
    offer,
    productIds: value.productIds,
    minimumSubtotalMinor: value.minimumSubtotalMinor,
    startsAt: value.startsAt,
    endsAt: value.endsAt,
    usageLimit: value.usageLimit,
    oncePerCustomer: value.oncePerCustomer,
  };
}

export function parseShopDiscounts(value: unknown): readonly ShopDiscount[] {
  if (
    !isRecord(value) ||
    !Array.isArray(value.discounts) ||
    !value.discounts.every(isShopDiscount)
  )
    throw new Error("The discounts response is not valid.");
  return value.discounts;
}

function isShopDiscount(value: unknown): value is ShopDiscount {
  return (
    parseShopDiscountDraft(value) !== null &&
    isRecord(value) &&
    typeof value.discountId === "string" &&
    Number.isSafeInteger(value.revision) &&
    typeof value.startsAt === "string" &&
    (value.state === "active" ||
      value.state === "scheduled" ||
      value.state === "ended" ||
      value.state === "off") &&
    Number.isSafeInteger(value.redeemed)
  );
}

function parseOffer(value: unknown): ShopDiscountOffer | null {
  if (!isRecord(value)) return null;
  switch (value.kind) {
    case "percent":
      return isPositive(value.percent) && value.percent <= 100
        ? { kind: "percent", percent: value.percent }
        : null;
    case "amount":
      return isPositive(value.amountMinor)
        ? { kind: "amount", amountMinor: value.amountMinor }
        : null;
    case "free_shipping":
      return { kind: "free_shipping" };
    default:
      return null;
  }
}

function isPositive(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) > 0;
}

function isPositiveOrNull(value: unknown): value is number | null {
  return value === null || isPositive(value);
}

function isInstantOrNull(value: unknown): value is string | null {
  return (
    value === null ||
    (typeof value === "string" &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString() === value)
  );
}

function isProductIds(value: unknown): value is readonly string[] | null {
  return (
    value === null ||
    (Array.isArray(value) &&
      value.length > 0 &&
      value.every((id) => typeof id === "string" && id !== ""))
  );
}
