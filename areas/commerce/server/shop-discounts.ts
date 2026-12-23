import type {
  CommerceAdminClient,
  CommerceDiscountV1,
  CreateCommerceDiscountV1,
} from "@kiji-kinetics/commerce-client";
import type {
  ShopDiscount,
  ShopDiscountDraft,
  ShopDiscountOffer,
} from "@kiji-kinetics/control-api";
import { assertNever, canonicalJson, sha256Hex } from "@kiji-kinetics/std";

/**
 * The shop's discounts (Plan 190 phase 3). The Discounts page and the Portal
 * chat agent run these commands, so the two cannot differ. Commerce owns the
 * rule, the uses and the refusals.
 */
type ShopDiscountContext = Readonly<{
  client: CommerceAdminClient;
  merchantId: string;
}>;

export type ShopDiscountChange<Refusal extends string> =
  | Readonly<{ ok: true; discountId: string }>
  | Readonly<{
      ok: false;
      code:
        | Refusal
        /** Commerce did not answer a read: nothing changed. */
        | "commerce_unavailable"
        /** Commerce did not answer the write: it possibly happened. */
        | "commerce_unconfirmed";
    }>;

/** Built-in commerce sells in yen; a fixed amount is in that currency. */
const CURRENCY = "JPY";

/** The newest first. Null: Commerce gave no answer. */
export async function readShopDiscounts(
  context: ShopDiscountContext,
  now: number,
): Promise<readonly ShopDiscount[] | null> {
  const listed = await context.client.listDiscounts(context.merchantId);
  if (!listed.ok) return null;
  return [...listed.value]
    .sort(
      (left, right) =>
        Date.parse(right.conditions.startsAt) -
          Date.parse(left.conditions.startsAt) || (left.id < right.id ? -1 : 1),
    )
    .map((discount) => shopDiscount(discount, now));
}

export async function createShopDiscount(
  context: ShopDiscountContext,
  draft: ShopDiscountDraft,
  idempotencyKey: string,
  now: number,
): Promise<ShopDiscountChange<"discount_code_taken" | "discount_invalid">> {
  // The key names the discount, so a repeated request makes no second one. A
  // discount "from now" has a new start in each request, so the engine can
  // call the repeat a conflict: the stored discount then says what it is.
  const discountId = `discount_${(await sha256Hex(idempotencyKey)).slice(0, 32)}`;
  const created = await context.client.createDiscount({
    merchantId: context.merchantId,
    idempotencyKey,
    discountId,
    title: draft.title,
    method:
      draft.code === null
        ? { kind: "automatic" }
        : { kind: "code", codes: [draft.code] },
    rule: discountRule(draft.offer, draft.productIds),
    conditions: {
      minimumSubtotal:
        draft.minimumSubtotalMinor === null
          ? null
          : { amountMinor: draft.minimumSubtotalMinor, currency: CURRENCY },
      startsAt: draft.startsAt ?? new Date(now).toISOString(),
      endsAt: draft.endsAt,
      usageLimit: draft.usageLimit,
      oncePerCustomer: draft.oncePerCustomer,
    },
  });
  if (!created.ok) return { ok: false, code: "commerce_unconfirmed" };
  if (created.value.outcome !== "rejected") return { ok: true, discountId };
  const { error } = created.value;
  if (
    error.code === "resource_already_exists" ||
    error.code === "idempotency_conflict"
  ) {
    const stored = await readShopDiscounts(context, now);
    if (stored === null) return { ok: false, code: "commerce_unconfirmed" };
    if (
      stored.some(
        (each) => each.discountId === discountId && holds(each, draft),
      )
    )
      return { ok: true, discountId };
  }
  return {
    ok: false,
    code:
      "field" in error && error.field === "discount.code.taken"
        ? "discount_code_taken"
        : "discount_invalid",
  };
}

/** Whether a discount of the shop is what the draft asks for. */
function holds(stored: ShopDiscount, draft: ShopDiscountDraft): boolean {
  const { discountId, revision, state, redeemed, startsAt, ...fields } = stored;
  return (
    canonicalJson({
      ...fields,
      startsAt: draft.startsAt === null ? null : startsAt,
    }) === canonicalJson(draft)
  );
}

/** A discount that is off already stays off, so a repeat is no failure. */
export async function turnOffShopDiscount(
  context: ShopDiscountContext,
  discountId: string,
  idempotencyKey: string,
): Promise<ShopDiscountChange<"discount_not_found" | "discount_changed">> {
  const listed = await context.client.listDiscounts(context.merchantId);
  if (!listed.ok) return { ok: false, code: "commerce_unavailable" };
  const current = listed.value.find((discount) => discount.id === discountId);
  if (current === undefined) return { ok: false, code: "discount_not_found" };
  if (current.status === "inactive") return { ok: true, discountId };
  const changed = await context.client.deactivateDiscount({
    merchantId: context.merchantId,
    idempotencyKey,
    discountId,
    expectedRevision: current.revision,
  });
  if (!changed.ok) return { ok: false, code: "commerce_unconfirmed" };
  return changed.value.outcome === "rejected"
    ? { ok: false, code: "discount_changed" }
    : { ok: true, discountId };
}

function discountRule(
  offer: ShopDiscountOffer,
  productIds: readonly string[] | null,
): CreateCommerceDiscountV1["rule"] {
  if (offer.kind === "free_shipping")
    return { kind: "free_shipping", countryCodes: ["JP"] };
  const value =
    offer.kind === "percent"
      ? ({ kind: "percentage", basisPoints: offer.percent * 100 } as const)
      : ({
          kind: "fixed_amount",
          amount: { amountMinor: offer.amountMinor, currency: CURRENCY },
        } as const);
  return productIds === null
    ? { kind: "amount_off_order", value }
    : { kind: "amount_off_products", value, productIds };
}

function shopDiscount(
  {
    id,
    revision,
    title,
    method,
    rule,
    conditions,
    ...rest
  }: CommerceDiscountV1,
  now: number,
): ShopDiscount {
  return {
    discountId: id,
    revision,
    title,
    code: method.kind === "code" ? (method.codes[0] ?? null) : null,
    offer: offerOf(rule),
    productIds: rule.kind === "amount_off_products" ? rule.productIds : null,
    minimumSubtotalMinor: conditions.minimumSubtotal?.amountMinor ?? null,
    startsAt: conditions.startsAt,
    endsAt: conditions.endsAt,
    usageLimit: conditions.usageLimit,
    oncePerCustomer: conditions.oncePerCustomer,
    state:
      rest.status === "inactive"
        ? "off"
        : conditions.endsAt !== null && Date.parse(conditions.endsAt) <= now
          ? "ended"
          : Date.parse(conditions.startsAt) > now
            ? "scheduled"
            : "active",
    redeemed: rest.redeemed,
  };
}

function offerOf(rule: CommerceDiscountV1["rule"]): ShopDiscountOffer {
  if (rule.kind === "free_shipping") return { kind: "free_shipping" };
  switch (rule.value.kind) {
    case "percentage":
      return { kind: "percent", percent: rule.value.basisPoints / 100 };
    case "fixed_amount":
      return { kind: "amount", amountMinor: rule.value.amount.amountMinor };
    default:
      return assertNever(rule.value, "Unsupported discount value");
  }
}
