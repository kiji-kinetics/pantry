import type { BuyerRoute, CommerceRoute } from "../../http-routes.ts";
import { isRecord } from "@kiji-kinetics/std";
import type { HttpRouteContext } from "../context.ts";
import {
  hasMerchantId,
  hasOrderId,
  hasShipmentId,
  readJsonBody,
} from "../request-body.ts";
import { jsonResponse } from "../responses.ts";
import type { Variant } from "@kiji-kinetics/type-utils";

export async function readOrderChangesRoute(
  ctx: HttpRouteContext,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "read_order_changes">,
): Promise<Response> {
  const changes = ctx.authority.readOrderChanges(
    route.merchantId,
    route.orderId,
  );
  return changes === undefined
    ? jsonResponse(404, { message: "Order not found" })
    : jsonResponse(200, changes);
}

export async function orderEditRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "edit_order" | "record_order_manual_payment" | "exchange_order_lines">,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  if (
    !hasMerchantId(body.value, route.merchantId) ||
    !isRecord(body.value) ||
    body.value.orderId !== route.orderId
  ) {
    return jsonResponse(400, {
      message: "Merchant path and command must match",
    });
  }
  return jsonResponse(
    200,
    route.kind === "edit_order"
      ? ctx.authority.editOrder(body.value)
      : route.kind === "record_order_manual_payment"
        ? ctx.authority.recordOrderManualPayment(body.value)
        : ctx.authority.exchangeOrderLines(body.value),
  );
}

export async function listOrderReturnsRoute(
  ctx: HttpRouteContext,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "list_order_returns">,
): Promise<Response> {
  return jsonResponse(200, {
    schemaVersion: "commerce.returns.v1",
    returns: ctx.authority.listOrderReturns(route.merchantId, route.orderId),
  });
}

export async function returnCommandRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, | "request_return"
        | "authorize_return"
        | "receive_return"
        | "close_return">,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  if (
    !hasMerchantId(body.value, route.merchantId) ||
    !isRecord(body.value) ||
    (route.kind === "request_return"
      ? body.value.orderId !== route.orderId
      : body.value.returnId !== route.returnId)
  ) {
    return jsonResponse(400, {
      message: "Merchant path and command must match",
    });
  }
  return jsonResponse(
    200,
    route.kind === "request_return"
      ? ctx.authority.requestReturn(body.value)
      : route.kind === "authorize_return"
        ? ctx.authority.authorizeReturn(body.value)
        : route.kind === "receive_return"
          ? ctx.authority.receiveReturn(body.value)
          : ctx.authority.closeReturn(body.value),
  );
}

export async function refundOrderTendersRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "refund_order_tenders">,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  if (
    !hasMerchantId(body.value, route.merchantId) ||
    !hasOrderId(body.value, route.orderId)
  )
    return jsonResponse(400, {
      message: "Merchant and order path and command must match",
    });
  return jsonResponse(200, await ctx.authority.refundOrderTenders(body.value));
}

export async function quoteShipmentLabelRateRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "quote_shipment_label_rate">,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  if (
    !hasMerchantId(body.value, route.merchantId) ||
    !hasShipmentId(body.value, route.shipmentId)
  ) {
    return jsonResponse(400, {
      message: "Merchant path and command must match",
    });
  }
  const result = ctx.authority.quoteShipmentLabelRate(body.value);
  return result.outcome === "rejected"
    ? jsonResponse(409, result)
    : jsonResponse(200, result);
}
