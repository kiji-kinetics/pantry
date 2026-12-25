import type { BuyerRoute, CommerceRoute } from "../../http-routes.ts";
import { ORDER_LIST_LIMIT } from "../../commerce-authority/order-list.ts";
import { parseProductSalesWindow } from "../../commerce-authority/product-sales.ts";
import { parseSkuDemandTimelineQuery } from "../../commerce-authority/sku-demand-timeline.ts";
import { parseSellOutQuery } from "../../plugins/food-service/index.ts";
import { parseBankPayoutWindow } from "../../payments/bank-payouts.ts";
import { normalizeCommercePickupCode } from "@kiji-kinetics/commerce-client";
import { errorMessage } from "@kiji-kinetics/std";
import type { HttpRouteContext } from "../context.ts";
import { jsonResponse } from "../responses.ts";
import type { Variant } from "@kiji-kinetics/type-utils";

export async function readProductSalesRoute(
  ctx: HttpRouteContext,
  url: URL,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_product_sales">,
): Promise<Response> {
  const window = parseProductSalesWindow(
    url.searchParams.get("start"),
    url.searchParams.get("end"),
  );
  if (window === null)
    return jsonResponse(422, {
      message: "A valid half-open UTC start/end window is required",
    });
  const report = ctx.authority.readProductSales(route.merchantId, window);
  return report === undefined
    ? jsonResponse(404, { message: "Merchant not found" })
    : jsonResponse(200, report);
}

export async function readFailedPaymentsRoute(
  ctx: HttpRouteContext,
  url: URL,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_failed_payments">,
): Promise<Response> {
  const window = parseProductSalesWindow(
    url.searchParams.get("start"),
    url.searchParams.get("end"),
  );
  if (window === null)
    return jsonResponse(422, {
      message: "A valid half-open UTC start/end window is required",
    });
  const failed = ctx.authority.readFailedPayments(route.merchantId, window);
  return failed === undefined
    ? jsonResponse(404, { message: "Merchant not found" })
    : jsonResponse(200, failed);
}

export async function readPaymentsRoute(
  ctx: HttpRouteContext,
  url: URL,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_payments">,
): Promise<Response> {
  const window = parseProductSalesWindow(
    url.searchParams.get("start"),
    url.searchParams.get("end"),
  );
  if (window === null)
    return jsonResponse(422, {
      message: "A valid half-open UTC start/end window is required",
    });
  const payments = ctx.authority.readPayments(route.merchantId, window);
  return payments === undefined
    ? jsonResponse(404, { message: "Merchant not found" })
    : jsonResponse(200, payments);
}

export async function readOrderTimesRoute(
  ctx: HttpRouteContext,
  url: URL,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_order_times">,
): Promise<Response> {
  const window = parseProductSalesWindow(
    url.searchParams.get("start"),
    url.searchParams.get("end"),
  );
  if (window === null)
    return jsonResponse(422, {
      message: "A valid half-open UTC start/end window is required",
    });
  const times = ctx.authority.readOrderTimes(
    route.merchantId,
    window,
    url.searchParams.get("channels") === "1",
  );
  return times === undefined
    ? jsonResponse(404, { message: "Merchant not found" })
    : jsonResponse(200, times);
}

export async function readSalesTimelineRoute(
  ctx: HttpRouteContext,
  url: URL,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_sales_timeline">,
): Promise<Response> {
  const window = parseProductSalesWindow(
    url.searchParams.get("start"),
    url.searchParams.get("end"),
  );
  if (window === null)
    return jsonResponse(422, {
      message: "A valid half-open UTC start/end window is required",
    });
  const timeline = ctx.authority.readSalesTimeline(
    route.merchantId,
    window,
    url.searchParams.get("channels") === "1",
  );
  return timeline === undefined
    ? jsonResponse(404, { message: "Merchant not found" })
    : jsonResponse(200, timeline);
}

export async function readSkuDemandTimelineRoute(
  ctx: HttpRouteContext,
  url: URL,
  route: Variant<
    Exclude<CommerceRoute, BuyerRoute>,
    "read_sku_demand_timeline"
  >,
): Promise<Response> {
  const query = parseSkuDemandTimelineQuery(url.searchParams);
  if (query === null)
    return jsonResponse(422, {
      message:
        "locationId, a known IANA timeZone and a valid UTC start/end window (<= 57 days for buckets with 15/30/60 minute buckets, <= 48 hours for exact) are required",
    });
  const timeline = ctx.authority.readSkuDemandTimeline(route.merchantId, query);
  return timeline === undefined
    ? jsonResponse(404, { message: "Merchant or location not found" })
    : jsonResponse(200, timeline);
}

export async function readBankPayoutsRoute(
  ctx: HttpRouteContext,
  url: URL,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_bank_payouts">,
): Promise<Response> {
  const window = parseBankPayoutWindow(
    url.searchParams.get("start"),
    url.searchParams.get("end"),
  );
  if (window === null)
    return jsonResponse(422, {
      message: "A valid half-open window of calendar days is required",
    });
  return jsonResponse(
    200,
    ctx.bankPayouts === undefined
      ? {
          schemaVersion: "commerce.bank-payouts.v1",
          merchantId: route.merchantId,
          sources: [],
          truncated: false,
          payouts: [],
        }
      : await ctx.bankPayouts.read(route.merchantId, window, {
          entries: url.searchParams.get("entries") === "1",
        }),
  );
}

export async function readSnapshotRoute(
  ctx: HttpRouteContext,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_snapshot">,
): Promise<Response> {
  const snapshot = ctx.authority.readSnapshot(route.merchantId);
  return snapshot === undefined
    ? jsonResponse(404, { message: "Merchant not found" })
    : jsonResponse(200, snapshot);
}

/** The merchant revision that a command names, without any record. */
export async function readMerchantRevisionRoute(
  ctx: HttpRouteContext,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_merchant_revision">,
): Promise<Response> {
  const revision = ctx.authority.readMerchantRevision(route.merchantId);
  return revision === undefined
    ? jsonResponse(404, { message: "Merchant not found" })
    : jsonResponse(200, revision);
}

/** The catalog of the merchant snapshot, without the order history. */
export async function readMerchantCatalogRoute(
  ctx: HttpRouteContext,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_merchant_catalog">,
): Promise<Response> {
  const catalog = ctx.authority.readMerchantCatalog(route.merchantId);
  return catalog === undefined
    ? jsonResponse(404, { message: "Merchant not found" })
    : jsonResponse(200, catalog);
}

export async function readMigrationInventoryRoute(
  ctx: HttpRouteContext,
  route: Variant<
    Exclude<CommerceRoute, BuyerRoute>,
    "read_migration_inventory"
  >,
): Promise<Response> {
  const inventory = ctx.authority.readMigrationInventory(route.merchantId);
  return inventory === undefined
    ? jsonResponse(404, { message: "Merchant not found" })
    : jsonResponse(200, inventory);
}

export async function readFoodServiceSnapshotRoute(
  ctx: HttpRouteContext,
  route: Variant<
    Exclude<CommerceRoute, BuyerRoute>,
    "read_food_service_snapshot"
  >,
): Promise<Response> {
  const snapshot = ctx.authority.readFoodServiceSnapshot(route.merchantId);
  return snapshot === undefined
    ? jsonResponse(404, { message: "Merchant not found" })
    : jsonResponse(200, snapshot);
}

export async function readStockSnapshotRoute(
  ctx: HttpRouteContext,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_stock_snapshot">,
): Promise<Response> {
  const snapshot = ctx.authority.readStockSnapshot(route.merchantId);
  return snapshot === undefined
    ? jsonResponse(404, { message: "Merchant not found" })
    : jsonResponse(200, snapshot);
}

export async function readPickupQueueRoute(
  ctx: HttpRouteContext,
  url: URL,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_pickup_queue">,
): Promise<Response> {
  const queue = ctx.authority.readPickupQueue(
    route.merchantId,
    url.searchParams.get("channels") === "1",
  );
  return queue === undefined
    ? jsonResponse(404, { message: "Merchant not found" })
    : jsonResponse(200, queue);
}

export async function readSoldOutMarksRoute(
  ctx: HttpRouteContext,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_sold_out_marks">,
): Promise<Response> {
  const marks = ctx.authority.readSoldOutMarks(route.merchantId);
  return marks === undefined
    ? jsonResponse(404, { message: "Merchant not found" })
    : jsonResponse(200, marks);
}

export async function readSellOutReportRoute(
  ctx: HttpRouteContext,
  url: URL,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_sell_out_report">,
): Promise<Response> {
  const query = parseSellOutQuery(url.searchParams);
  if (query === null)
    return jsonResponse(422, {
      message:
        "locationId, a known IANA timeZone and a UTC start/end window of at most 57 days are required",
    });
  const report = ctx.authority.readSellOutReport(route.merchantId, query);
  return report === undefined
    ? jsonResponse(404, { message: "Merchant or location not found" })
    : jsonResponse(200, report);
}

export async function readPreparationTicketRoute(
  ctx: HttpRouteContext,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_preparation_ticket">,
): Promise<Response> {
  const ticket = ctx.authority.readPreparationTicket(
    route.merchantId,
    route.ticketId,
  );
  return ticket === undefined
    ? jsonResponse(404, { message: "Preparation ticket not found" })
    : jsonResponse(200, ticket);
}

export async function readEventsRoute(
  ctx: HttpRouteContext,
  url: URL,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_events">,
): Promise<Response> {
  const after = url.searchParams.get("after") ?? undefined;
  const limit = Number(url.searchParams.get("limit") ?? "100");
  if (!Number.isSafeInteger(limit) || limit < 1)
    return jsonResponse(400, {
      message: "limit must be a positive integer",
    });
  try {
    return jsonResponse(200, {
      schemaVersion: "commerce.events.v1",
      ...(await ctx.authority.readEvents(
        route.merchantId,
        after,
        limit,
        ctx.archive,
      )),
    });
  } catch (error) {
    return jsonResponse(400, { message: errorMessage(error) });
  }
}

/** The live events of one record, newest first (Refactor 19 step 4). */
export function readResourceEventsRoute(
  ctx: HttpRouteContext,
  url: URL,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_resource_events">,
): Response {
  const limit = Number(url.searchParams.get("limit") ?? "100");
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)
    return jsonResponse(400, {
      message: "limit must be an integer from 1 to 100",
    });
  const resource = { kind: route.resourceKind, id: route.resourceId };
  return jsonResponse(200, {
    schemaVersion: "commerce.resource-events.v1",
    resource,
    events: ctx.authority.readResourceEvents(route.merchantId, resource, limit),
  });
}

/** What people and apps changed in a window, newest first. */
export function readChangesRoute(
  ctx: HttpRouteContext,
  url: URL,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_changes">,
): Response {
  const query = url.searchParams;
  const limit = Number(query.get("limit") ?? "50");
  const from = Date.parse(query.get("from") ?? "");
  const to = Date.parse(query.get("to") ?? "");
  const resourceKind = query.get("resourceKind");
  const resourceId = query.get("resourceId");
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)
    return jsonResponse(400, {
      message: "limit must be an integer from 1 to 100",
    });
  if (!(from < to))
    return jsonResponse(400, {
      message: "from and to must be times, and to must be after from",
    });
  if (resourceKind === null && resourceId !== null)
    return jsonResponse(400, { message: "resourceId needs a resourceKind" });
  return jsonResponse(200, {
    schemaVersion: "commerce.changes.v1",
    ...ctx.authority.readChanges(route.merchantId, {
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
      limit,
      resource:
        resourceKind === null ? null : { kind: resourceKind, id: resourceId },
      person: query.get("person"),
    }),
  });
}

export async function readOrderRecordRoute(
  ctx: HttpRouteContext,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_order_record">,
): Promise<Response> {
  const record = await ctx.authority.readOrderRecord(
    route.merchantId,
    route.orderId,
    ctx.archive,
  );
  return record === undefined
    ? jsonResponse(404, { message: "Order not found" })
    : jsonResponse(200, record);
}

/** The live orders of one code, or the newest live orders. */
export async function listOrdersRoute(
  ctx: HttpRouteContext,
  url: URL,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "list_orders">,
): Promise<Response> {
  const limit = Number(url.searchParams.get("limit") ?? "10");
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > ORDER_LIST_LIMIT)
    return jsonResponse(422, {
      message: `limit must be an integer from 1 to ${String(ORDER_LIST_LIMIT)}`,
    });
  const asked = url.searchParams.get("code");
  const code = asked === null ? null : normalizeCommercePickupCode(asked);
  if (asked !== null && code === null)
    return jsonResponse(422, {
      message: "code must be the code of an order, such as F-062",
    });
  return jsonResponse(
    200,
    await ctx.authority.listOrders(route.merchantId, { code, limit }),
  );
}
