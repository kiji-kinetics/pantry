// The day of the shop on the Close the day sheet (Plan 110 phase 2, KIT-05):
// the day that is open now with the cash that the drawer should hold, and its
// close with the cash count. The engine computes the day and keeps the close;
// this module reads it with the shop's merchant binding and sends the close
// that the person counted. The reads write nothing; a close writes what the
// engine's close writes (one row and one feed event).
import type {
  CommerceAdminClient,
  CommerceShopDayV1,
} from "@kiji-kinetics/commerce-client";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import { resolveCurrentOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import type { Result } from "@kiji-kinetics/kernel/result";
import type {
  ShopDayCloseInput,
  ShopDayView,
} from "@kiji-kinetics/kitchen-control-api";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type {
  ShopDayEnv,
  ShopDayErrorCode,
} from "@kiji-kinetics/area-kitchen-contract/server/shop-day-close";

export type { ShopDayErrorCode };

/** A refusal with the English sentence; the page shows it in its language. */
export type ShopDayError = Readonly<{
  code: ShopDayErrorCode;
  message: string;
}>;

type ShopDayCaller = Readonly<{
  env: ShopDayEnv;
  scope: Pick<OrganisationExecutionScope, "database" | "organisationId">;
  /** The person whom the engine records as the caller. */
  actor: string;
  /** The fetch of a step that a lost turn must stop (FND-12). */
  fetcher?: typeof fetch;
}>;

const text = BAKE_TEXTS.text;

const REFUSALS: Readonly<Record<ShopDayErrorCode, () => string>> = {
  shop_day_changed: () =>
    text(
      "The cash of the day changed since you looked. Nothing was closed. Count again.",
    ),
  shop_day_float_fixed: () =>
    text(
      "The day opens with the float that the last close left. Nothing was closed.",
    ),
  shop_currency_unknown: () =>
    text("The shop sells nothing yet, so its day has no currency."),
  shop_hours_not_set: () =>
    text(
      "The shop has no opening hours, so its day has no time zone. Set the hours first.",
    ),
  day_already_closed: () => text("The shop closed this day already."),
  commerce_not_connected: () =>
    text("The shop has no commerce connection for its sales."),
  commerce_unavailable: () =>
    text(
      "Commerce did not answer, so Pantry does not know yet if the day closed. Try again: it closes one time.",
    ),
};

function refused(code: ShopDayErrorCode): Result<never, ShopDayError> {
  return { ok: false, error: { code, message: REFUSALS[code]() } };
}

/** The day of the shop that the sheet shows. */
export async function readShopDayView(
  caller: ShopDayCaller,
): Promise<Result<ShopDayView, ShopDayError>> {
  const shop = await shopClient(caller);
  if (!shop.ok)
    return shop.error === "commerce_not_connected"
      ? { ok: true, value: { state: "not_connected" } }
      : refused(shop.error);
  const day = await readDay(shop.value);
  if (!day.ok)
    return day.error === "shop_hours_not_set"
      ? { ok: true, value: { state: "shop_hours_not_set" } }
      : refused(day.error);
  return day.value.kind === "closed"
    ? { ok: true, value: day.value.view }
    : { ok: true, value: openView(day.value.day) };
}

/**
 * Closes the open day with the person's cash count. The expected cash that
 * the person saw must still hold: a sale or a refund since then refuses the
 * close and closes nothing. Only the first close gives the opening float.
 * The engine's idempotency key comes from the request's key, so a repeat
 * answers the same close. A sale in the moment between the read and the
 * engine's close goes into the closed day; the close keeps the figures that
 * the engine computed. A card of the chat agent also gives the date of the
 * day that the person saw: another open day refuses the close in the same way.
 */
export async function closeShopDayFromSheet(
  caller: ShopDayCaller,
  input: ShopDayCloseInput,
  idempotencyKey: string,
  businessDate?: string,
): Promise<Result<Extract<ShopDayView, { state: "closed" }>, ShopDayError>> {
  const shop = await shopClient(caller);
  if (!shop.ok) return refused(shop.error);
  const day = await readDay(shop.value);
  if (!day.ok) return refused(day.error);
  // When the day is closed, the engine answers: a repeat of the close with
  // its key, or `day_already_closed`.
  if (day.value.kind === "open") {
    const { day: open } = day.value;
    if (
      open.expectedCashBeforePaidOut.amountMinor !==
        input.expectedBeforePaidOutMinor ||
      (businessDate !== undefined && open.summary.businessDate !== businessDate)
    )
      return refused("shop_day_changed");
    if (input.openingFloatMinor !== undefined && open.newestCloseId !== null)
      return refused("shop_day_float_fixed");
  }
  const currency = day.value.currency;
  const money = (amountMinor: number) => ({ amountMinor, currency });
  const closed = await shop.value.client.closeShopDay({
    merchantId: shop.value.merchantId,
    idempotencyKey,
    countedCash: money(input.countedCashMinor),
    cashPaidOut: money(input.cashPaidOutMinor),
    nextFloat: money(input.nextFloatMinor),
    ...(input.openingFloatMinor === undefined
      ? {}
      : { openingFloat: money(input.openingFloatMinor) }),
  });
  if (!closed.ok)
    return refused(
      closed.error.kind === "rejected"
        ? closeRefusal(closed.error.error.code)
        : "commerce_unavailable",
    );
  if (closed.value.outcome === "rejected")
    return refused(closeRefusal(closed.value.error.code));
  const close = await shop.value.client.readShopDayClose(
    shop.value.merchantId,
    closed.value.receipt.resource.id,
  );
  return close.ok
    ? { ok: true, value: { state: "closed", close: close.value } }
    : refused("commerce_unavailable");
}

type ShopClient = Readonly<{
  client: CommerceAdminClient;
  merchantId: string;
}>;

async function shopClient(
  caller: ShopDayCaller,
): Promise<
  Result<ShopClient, "commerce_not_connected" | "commerce_unavailable">
> {
  const binding = await resolveCurrentOrganisationCommerceMerchantBinding({
    db: caller.scope.database,
    organisationId: caller.scope.organisationId,
  });
  if (!binding.ok)
    return {
      ok: false,
      error:
        binding.error.code === "commerce_binding_not_found"
          ? "commerce_not_connected"
          : "commerce_unavailable",
    };
  const client = createCommerceClient(caller.env, caller.fetcher, {
    kind: "organisation",
    organisationId: caller.scope.organisationId,
    actor: caller.actor,
  });
  return client === null
    ? { ok: false, error: "commerce_unavailable" }
    : { ok: true, value: { client, merchantId: binding.value.merchantId } };
}

/** The open day, or the close of today when the shop closed it already. */
type Day = Readonly<{ currency: string }> &
  (
    | Readonly<{ kind: "open"; day: CommerceShopDayV1 }>
    | Readonly<{
        kind: "closed";
        view: Extract<ShopDayView, { state: "closed" }>;
      }>
  );

async function readDay(
  shop: ShopClient,
): Promise<
  Result<
    Day,
    "shop_hours_not_set" | "shop_currency_unknown" | "commerce_unavailable"
  >
> {
  const read = await shop.client.readShopDay(shop.merchantId);
  if (!read.ok) {
    const code = read.error.kind === "http" ? read.error.code : undefined;
    return {
      ok: false,
      error:
        code === "shop_hours_not_set" || code === "shop_currency_unknown"
          ? code
          : "commerce_unavailable",
    };
  }
  const day = read.value;
  const currency = day.summary.currency;
  if (day.newestCloseId === null)
    return { ok: true, value: { kind: "open", day, currency } };
  const newest = await shop.client.readShopDayClose(
    shop.merchantId,
    day.newestCloseId,
  );
  if (!newest.ok) return { ok: false, error: "commerce_unavailable" };
  // After a close the open day starts at that close; it is the same local
  // date until midnight, and the shop closes a date one time.
  return newest.value.businessDate === day.summary.businessDate
    ? {
        ok: true,
        value: {
          kind: "closed",
          view: { state: "closed", close: newest.value },
          currency,
        },
      }
    : { ok: true, value: { kind: "open", day, currency } };
}

function openView(day: CommerceShopDayV1): ShopDayView {
  return {
    state: "open",
    summary: day.summary,
    expectedBeforePaidOutMinor: day.expectedCashBeforePaidOut.amountMinor,
    firstClose: day.newestCloseId === null,
  };
}

/**
 * The refusal of an engine close. The sheet sends the day's currency and the
 * float only on the first close, so another code is not the person's fault.
 */
function closeRefusal(code: string): ShopDayErrorCode {
  return code === "shop_hours_not_set" || code === "day_already_closed"
    ? code
    : "commerce_unavailable";
}
