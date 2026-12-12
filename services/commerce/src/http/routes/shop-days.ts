import { isShopDate } from "@kiji-kinetics/contract-schema/shop-hours";
import type { Variant } from "@kiji-kinetics/type-utils";

import type { BuyerRoute, CommerceRoute } from "../../http-routes.ts";
import type { HttpRouteContext } from "../context.ts";
import { jsonResponse } from "../responses.ts";

/**
 * The shop days (Plan 110 phase 2): the day that is open now, one close, or
 * the closes of a range of local dates. The reads write nothing.
 */
export function shopDayReadRoute(
  ctx: HttpRouteContext,
  url: URL,
  route: Variant<
    Exclude<CommerceRoute, BuyerRoute>,
    "read_shop_day" | "read_shop_day_close" | "list_shop_day_closes"
  >,
): Response {
  if (!ctx.authority.hasFoodService)
    return jsonResponse(404, {
      message: "The food service extension is not installed",
    });
  if (!ctx.authority.hasMerchant(route.merchantId))
    return jsonResponse(404, { message: "Merchant not found" });
  switch (route.kind) {
    case "read_shop_day": {
      const day = ctx.authority.readShopDay(route.merchantId);
      if (!("kind" in day)) return jsonResponse(200, day);
      if (day.kind === "shop_hours_not_set")
        return jsonResponse(409, {
          message: "The shop has no opening hours, so it has no time zone",
          code: "shop_hours_not_set",
        });
      return jsonResponse(409, {
        message: "The shop sells nothing yet, so its day has no currency",
        code: "shop_currency_unknown",
      });
    }
    case "read_shop_day_close": {
      const close = ctx.authority.readShopDayClose(
        route.merchantId,
        route.closeId,
      );
      return close === undefined
        ? jsonResponse(404, { message: "Shop day close not found" })
        : jsonResponse(200, close);
    }
    case "list_shop_day_closes": {
      const from = url.searchParams.get("from");
      const to = url.searchParams.get("to");
      if (
        from === null ||
        to === null ||
        !isShopDate(from) ||
        !isShopDate(to) ||
        from > to
      )
        return jsonResponse(422, {
          message:
            "from and to must be local dates YYYY-MM-DD, from not after to",
        });
      return jsonResponse(200, {
        schemaVersion: "commerce.shop-day-closes.v1",
        merchantId: route.merchantId,
        from,
        to,
        closes: ctx.authority.listShopDayCloses(route.merchantId, from, to),
      });
    }
  }
}
