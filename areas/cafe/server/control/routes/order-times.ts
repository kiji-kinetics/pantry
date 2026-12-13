import { readCafeVariantPhotos } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import type { OrderTimesWindow } from "@kiji-kinetics/control-api";

import type { Env } from "@kiji-kinetics/kernel/env";
import { resolveMerchantControlContext } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { readShopSalesTimeline } from "../../shop-sales-timeline";

/**
 * The orders of a window, in two reads. `order-times` is how long each order
 * took, with its lines. `sales-timeline` is what the orders took for each half
 * hour, with no order in it, so it reads a window of weeks, and the time zone
 * of the shop hours, whose midnight starts the shop's day. Commerce holds the
 * orders and their promised times; this route adds only who may read. Staff
 * who work the order queue may read both, and a viewer may not.
 */
export type OrderTimesControlRoute = Readonly<{
  kind: "orderTimes" | "salesTimeline";
  organisationIdRaw: string;
}>;

/** A local month is at most 31 days and one hour. */
const MAX_WINDOW_MS = 32 * 24 * 60 * 60 * 1000;

export function matchOrderTimesControlRoute(
  pathname: string,
): OrderTimesControlRoute | null {
  const route =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/(order-times|sales-timeline)$/u.exec(
      pathname,
    );
  return route === null
    ? null
    : {
        kind: route[2] === "order-times" ? "orderTimes" : "salesTimeline",
        organisationIdRaw: route[1] ?? "",
      };
}

export async function handleOrderTimesControlRoute(
  request: Request,
  env: Env,
  route: OrderTimesControlRoute,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "operator",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const query = new URL(request.url).searchParams;
  const from = Number(query.get("from"));
  const to = Number(query.get("to"));
  if (
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(to) ||
    from < 0 ||
    from >= to ||
    to - from > MAX_WINDOW_MS
  )
    return controlError("order_times_window_invalid", 422);
  const context = await resolveMerchantControlContext(env, authorized);
  if (context instanceof Response) return context;
  const window = {
    start: new Date(from).toISOString(),
    end: new Date(to).toISOString(),
  };
  if (route.kind === "salesTimeline") {
    const timeline = await readShopSalesTimeline({
      client: context.client,
      merchantId: context.merchantId,
      db: authorized.executionScope.database,
      organisationId: authorized.organisationId,
      window,
    });
    if (!timeline.ok) return controlError(timeline.error, 503);
    return controlJson({ ok: true, ...timeline.value });
  }
  const [times, photos] = await Promise.all([
    context.client.readOrderTimes(context.merchantId, window),
    readCafeVariantPhotos(
      context.client,
      context.merchantId,
      env.COMMERCE_BASE_URL,
    ),
  ]);
  if (!times.ok) return controlError("commerce_unavailable", 503);
  const orders: OrderTimesWindow = {
    truncated: times.value.truncated,
    orders: times.value.orders.map((order) => ({
      ...order,
      lines: order.lines.map((line) => ({
        title: line.title,
        quantity: line.quantity,
        image:
          line.variantId === undefined
            ? null
            : (photos.get(line.variantId) ?? null),
      })),
    })),
  };
  return controlJson({ ok: true, ...orders });
}
