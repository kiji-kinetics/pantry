import { parseSetCommerceShopHoursV1 } from "@kiji-kinetics/commerce-contracts/records/api-shop-hours";
import type { Variant } from "@kiji-kinetics/type-utils";

import type { BuyerRoute, CommerceRoute } from "../../http-routes.ts";
import type { HttpRouteContext } from "../context.ts";
import { readJsonBody } from "../request-body.ts";
import { jsonResponse } from "../responses.ts";

/**
 * The shop's opening hours (Plan 102): read them, or replace them. The same
 * hours again write nothing and answer `unchanged`.
 */
export async function shopHoursRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<
    Exclude<CommerceRoute, BuyerRoute>,
    "read_shop_hours" | "set_shop_hours"
  >,
): Promise<Response> {
  if (!ctx.authority.hasFoodService)
    return jsonResponse(404, {
      message: "The food service extension is not installed",
    });
  if (!ctx.authority.hasMerchant(route.merchantId))
    return jsonResponse(404, { message: "Merchant not found" });
  if (route.kind === "read_shop_hours")
    return jsonResponse(200, ctx.authority.readShopHours(route.merchantId));
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const input = parseSetCommerceShopHoursV1(body.value);
  if (!input.ok)
    return jsonResponse(400, {
      message:
        "The hours must be seven days with an opening before each closing, a known time zone and special days in date order",
      code: "shop_hours_invalid",
    });
  return jsonResponse(
    200,
    ctx.authority.setShopHours(route.merchantId, input.value),
  );
}
