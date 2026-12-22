import type { BuyerRoute, CommerceRoute } from "../../http-routes.ts";
import { parseSetCommerceStorefrontShopNameV1 } from "@kiji-kinetics/commerce-contracts/records/api-shop-names";
import { parseSetCommerceStorefrontDeliveryScheduleV1 } from "@kiji-kinetics/commerce-contracts/records/api-delivery-schedule";
import { parseSetCommerceStorefrontPickupAheadV1 } from "@kiji-kinetics/commerce-contracts/records/api-pickup-ahead";
import {
  SHOP_ADDRESS_MAX_CHARACTERS,
  SHOP_ADDRESS_MAX_LINES,
  parseSetCommerceShopLocationV1,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-location";
import { errorMessage } from "@kiji-kinetics/std";
import { refusePantryWrite } from "../admission.ts";
import type { HttpRouteContext } from "../context.ts";
import {
  hasDeliveryId,
  hasDemoProfile,
  hasMerchantId,
  readJsonBody,
} from "../request-body.ts";
import { jsonResponse } from "../responses.ts";
import type { Variant } from "@kiji-kinetics/type-utils";

/** A storefront's shop name: read it, or take a new one. */
export async function handleShopName(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<
    CommerceRoute,
    "read_storefront_shop_name" | "set_storefront_shop_name"
  >,
): Promise<Response> {
  if (ctx.shopNames === undefined)
    return jsonResponse(503, { message: "Shop names are unavailable" });
  if (
    ctx.authority.readStorefront(route.merchantId, route.storefrontId) ===
    undefined
  )
    return jsonResponse(404, { message: "Storefront not found" });
  if (route.kind === "read_storefront_shop_name")
    return jsonResponse(
      200,
      await ctx.shopNames.read(route.merchantId, route.storefrontId),
    );
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const input = parseSetCommerceStorefrontShopNameV1(body.value);
  if (!input.ok)
    return jsonResponse(400, { message: "Shop name body is invalid" });
  const change = await ctx.shopNames.set(
    route.merchantId,
    route.storefrontId,
    input.value.name,
  );
  // A refused name is an answer for the caller to show, not an error.
  return jsonResponse(200, change);
}

/** The pages that may embed a storefront's payment frame: Kiji's own. */
export async function handleFrameAncestors(
  ctx: HttpRouteContext,
  route: Variant<CommerceRoute, "read_frame_ancestors">,
): Promise<Response> {
  if (
    ctx.authority.readStorefront(route.merchantId, route.storefrontId) ===
    undefined
  )
    return jsonResponse(404, { message: "Storefront not found" });
  return jsonResponse(200, { origins: ctx.firstPartyOrigins });
}

/** The order-ahead policy of a pickup storefront: read or set it (Plan 104). */
export function handlePickupAhead(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<
    CommerceRoute,
    "read_storefront_pickup_ahead" | "set_storefront_pickup_ahead"
  >,
): Promise<Response> {
  const { merchantId, storefrontId } = route;
  return handleStorefrontPolicy(ctx, request, route, {
    sets: route.kind === "set_storefront_pickup_ahead",
    fulfillment: "pickup",
    invalid: {
      message: "The order-ahead policy is not valid for this storefront",
      code: "pickup_ahead_invalid",
    },
    read: () => ctx.authority.readPickupAhead(merchantId, storefrontId),
    parse: parseSetCommerceStorefrontPickupAheadV1,
    set: (input) =>
      ctx.authority.setPickupAhead(merchantId, storefrontId, input),
  });
}

/** The delivery schedule of a shipping storefront: read or set it (Plan 190). */
export function handleDeliverySchedule(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<
    CommerceRoute,
    "read_storefront_delivery_schedule" | "set_storefront_delivery_schedule"
  >,
): Promise<Response> {
  const { merchantId, storefrontId } = route;
  return handleStorefrontPolicy(ctx, request, route, {
    sets: route.kind === "set_storefront_delivery_schedule",
    fulfillment: "shipping",
    invalid: {
      message: "The delivery schedule is not valid for this storefront",
      code: "delivery_schedule_invalid",
    },
    read: () => ctx.authority.readDeliverySchedule(merchantId, storefrontId),
    parse: parseSetCommerceStorefrontDeliveryScheduleV1,
    set: (input) =>
      ctx.authority.setDeliverySchedule(merchantId, storefrontId, input),
  });
}

/** A policy beside the storefront record: read it, or take a new one. */
async function handleStorefrontPolicy<Input>(
  ctx: HttpRouteContext,
  request: Request,
  route: Readonly<{ merchantId: string; storefrontId: string }>,
  policy: Readonly<{
    sets: boolean;
    fulfillment: "pickup" | "shipping";
    invalid: Readonly<{ message: string; code: string }>;
    read: () => unknown;
    parse: (
      body: unknown,
    ) => Readonly<{ ok: true; value: Input }> | Readonly<{ ok: false }>;
    set: (input: Input) => unknown;
  }>,
): Promise<Response> {
  const storefront = ctx.authority.readStorefront(
    route.merchantId,
    route.storefrontId,
  );
  if (storefront === undefined)
    return jsonResponse(404, { message: "Storefront not found" });
  if (!policy.sets) return jsonResponse(200, policy.read());
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const input = policy.parse(body.value);
  if (!input.ok || storefront.fulfillment.kind !== policy.fulfillment)
    return jsonResponse(400, policy.invalid);
  // A stale policy is an answer for the caller to show, not an error.
  return jsonResponse(200, policy.set(input.value));
}

/**
 * The location of a shop, where a buyer picks an order up (Plan 170 phase 4):
 * read it, or take a new one. A body of the wrong form names its wrong field.
 */
export async function handleShopLocation(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<CommerceRoute, "read_shop_location" | "set_shop_location">,
): Promise<Response> {
  if (!ctx.authority.hasMerchant(route.merchantId))
    return jsonResponse(404, { message: "Merchant not found" });
  if (route.kind === "read_shop_location")
    return jsonResponse(200, ctx.authority.readShopLocation(route.merchantId));
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const input = parseSetCommerceShopLocationV1(body.value);
  if (!input.ok)
    return jsonResponse(400, {
      message: `The shop location needs an address of 1 to ${SHOP_ADDRESS_MAX_CHARACTERS} characters on at most ${SHOP_ADDRESS_MAX_LINES} lines, and no position or one with a latitude and a longitude`,
      code: "shop_location_invalid",
      ...input.error,
    });
  // A stale location is an answer for the caller to show, not an error.
  return jsonResponse(
    200,
    ctx.authority.setShopLocation(route.merchantId, input.value),
  );
}

export async function closeMerchantRoute(
  ctx: HttpRouteContext,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "close_merchant">,
): Promise<Response> {
  if (ctx.access === undefined)
    return jsonResponse(409, {
      message: "API credentials are not available",
    });
  const result = await ctx.authority.closeMerchant(
    route.merchantId,
    ctx.access,
    ctx.squareAccounts?.connections,
  );
  return result.kind === "closed"
    ? jsonResponse(200, result.closure)
    : jsonResponse(404, { message: "Merchant not found" });
}

export async function provisionMerchantRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "provision_merchant">,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  if (!hasMerchantId(body.value, route.merchantId)) {
    return jsonResponse(400, {
      message: "Merchant path and command must match",
    });
  }
  try {
    return jsonResponse(200, ctx.authority.provisionMerchant(body.value));
  } catch (error) {
    return jsonResponse(409, { message: errorMessage(error) });
  }
}

export async function provisionDemoRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "provision_demo">,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  if (
    !hasMerchantId(body.value, route.merchantId) ||
    !hasDemoProfile(body.value, route.profile)
  ) {
    return jsonResponse(400, {
      message: "Demo profile path and command must match",
    });
  }
  try {
    return jsonResponse(200, ctx.authority.provisionDemo(body.value));
  } catch (error) {
    return jsonResponse(409, { message: errorMessage(error) });
  }
}

export async function acknowledgeDeliveryRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "acknowledge_delivery">,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const refused = refusePantryWrite(ctx, request, route, body.value);
  if (refused !== undefined) return refused;
  if (
    !hasMerchantId(body.value, route.merchantId) ||
    !hasDeliveryId(body.value, route.deliveryId)
  ) {
    return jsonResponse(400, {
      message: "Delivery path and command must match",
    });
  }
  try {
    return jsonResponse(200, ctx.authority.acknowledgeDelivery(body.value));
  } catch (error) {
    return jsonResponse(409, { message: errorMessage(error) });
  }
}

export async function runArchiveRoute(
  ctx: HttpRouteContext,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "run_archive">,
): Promise<Response> {
  if (ctx.archive === undefined)
    return jsonResponse(409, {
      message: "No archive store is configured",
    });
  return jsonResponse(
    200,
    await ctx.authority.runArchive(route.merchantId, ctx.archive),
  );
}
