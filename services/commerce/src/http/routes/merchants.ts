import type { BuyerRoute, CommerceRoute } from "../../http-routes.ts";
import { parseSetCommerceStorefrontShopNameV1 } from "@kiji-kinetics/commerce-contracts/records/api-shop-names";
import { parseSetCommerceStorefrontSiteOriginsV1 } from "@kiji-kinetics/commerce-contracts/records/api-site-origins";
import { parseSetCommerceStorefrontPickupAheadV1 } from "@kiji-kinetics/commerce-contracts/records/api-pickup-ahead";
import { errorMessage } from "@kiji-kinetics/std";
import { refusePantryWrite } from "../admission.ts";
import { frameAncestors } from "../buyer-origin.ts";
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

/** The sites that may embed a storefront's payment frame: read or set them. */
export async function handleSiteOrigins(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<
    CommerceRoute,
    | "read_storefront_site_origins"
    | "set_storefront_site_origins"
    | "read_frame_ancestors"
  >,
): Promise<Response> {
  if (
    ctx.authority.readStorefront(route.merchantId, route.storefrontId) ===
    undefined
  )
    return jsonResponse(404, { message: "Storefront not found" });
  if (route.kind === "read_frame_ancestors")
    return jsonResponse(200, { origins: frameAncestors(ctx, route) });
  if (route.kind === "read_storefront_site_origins")
    return jsonResponse(
      200,
      ctx.authority.readSiteOrigins(route.merchantId, route.storefrontId),
    );
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const input = parseSetCommerceStorefrontSiteOriginsV1(body.value);
  if (!input.ok)
    return jsonResponse(400, {
      message:
        "Each site must be an https origin, such as https://shop.example",
      code: "site_origins_invalid",
    });
  // A stale list is an answer for the caller to show, not an error.
  return jsonResponse(
    200,
    ctx.authority.setSiteOrigins(
      route.merchantId,
      route.storefrontId,
      input.value,
    ),
  );
}

/** The order-ahead policy of a pickup storefront: read or set it (Plan 104). */
export async function handlePickupAhead(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<
    CommerceRoute,
    "read_storefront_pickup_ahead" | "set_storefront_pickup_ahead"
  >,
): Promise<Response> {
  const storefront = ctx.authority.readStorefront(
    route.merchantId,
    route.storefrontId,
  );
  if (storefront === undefined)
    return jsonResponse(404, { message: "Storefront not found" });
  if (route.kind === "read_storefront_pickup_ahead")
    return jsonResponse(
      200,
      ctx.authority.readPickupAhead(route.merchantId, route.storefrontId),
    );
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const input = parseSetCommerceStorefrontPickupAheadV1(body.value);
  if (!input.ok || storefront.fulfillment.kind !== "pickup")
    return jsonResponse(400, {
      message: "The order-ahead policy is not valid for this storefront",
      code: "pickup_ahead_invalid",
    });
  // A stale policy is an answer for the caller to show, not an error.
  return jsonResponse(
    200,
    ctx.authority.setPickupAhead(
      route.merchantId,
      route.storefrontId,
      input.value,
    ),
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
