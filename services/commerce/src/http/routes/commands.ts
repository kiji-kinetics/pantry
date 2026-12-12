import { parsePurchasingPresetPublishRequest } from "@kiji-kinetics/commerce-client";
import type { BuyerRoute, CommerceRoute } from "../../http-routes.ts";
import { errorMessage } from "@kiji-kinetics/std";
import { FOOD_SERVICE_ROUTES } from "../admission.ts";
import type { HttpRouteContext } from "../context.ts";
import {
  hasCheckoutId,
  hasFulfillmentId,
  hasMerchantId,
  hasOrderId,
  hasPaymentAttemptId,
  hasProductId,
  hasShipmentId,
  readJsonBody,
} from "../request-body.ts";
import { entityPlaneErrorResponse, jsonResponse } from "../responses.ts";
import type { Variant } from "@kiji-kinetics/type-utils";

export async function merchantCommandRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<
    Exclude<CommerceRoute, BuyerRoute>,
    | "create_location"
    | "prepare_catalog_listing"
    | "update_product_description"
    | "place_channel_listing"
    | "configure_pickup_storefront"
    | "configure_shipping_storefront"
    | "create_in_person_checkout"
    | "create_pickup_checkout"
    | "begin_checkout_payment"
    | "collect_in_person_checkout_payment"
    | "record_counter_cash_payment"
    | "record_checkout_payment_capture"
    | "observe_payment_dispute"
    | "place_paid_checkout"
    | "mark_pickup_ready"
    | "complete_pickup"
    | "cancel_order"
    | "refund_order"
    | "record_counter_manual_cash_refund"
    | "record_provider_refund"
    | "resolve_checkout_payment"
    | "expire_checkout"
    | "create_preparation_station"
    | "create_modifier_group_revision"
    | "create_recipe_revision"
    | "configure_stock_policy"
    | "publish_menu"
    | "mark_sold_out"
    | "record_sell_out_ask"
    | "close_shop_day"
    | "manage_preparation_ticket"
    | "complete_production_batch"
    | "purchase_shipping_label"
    | "attach_fulfillment_tracking"
    | "record_shipping_tracking"
    | "publish_catalog_listing"
    | "create_inventory_item"
    | "open_inventory_position"
    | "receive_inventory"
  >,
): Promise<Response> {
  if (FOOD_SERVICE_ROUTES.has(route.kind) && !ctx.authority.hasFoodService)
    return jsonResponse(404, {
      message: "The food service extension is not installed",
    });
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  if (
    !hasMerchantId(body.value, route.merchantId) ||
    (route.kind === "update_product_description" &&
      !hasProductId(body.value, route.productId)) ||
    ((route.kind === "begin_checkout_payment" ||
      route.kind === "collect_in_person_checkout_payment" ||
      route.kind === "record_counter_cash_payment") &&
      !hasCheckoutId(body.value, route.checkoutId)) ||
    ((route.kind === "record_checkout_payment_capture" ||
      route.kind === "place_paid_checkout") &&
      (!hasCheckoutId(body.value, route.checkoutId) ||
        !hasPaymentAttemptId(body.value, route.paymentAttemptId))) ||
    (route.kind === "mark_pickup_ready" &&
      (!hasOrderId(body.value, route.orderId) ||
        !hasFulfillmentId(body.value, route.fulfillmentId))) ||
    (route.kind === "complete_pickup" &&
      (!hasOrderId(body.value, route.orderId) ||
        !hasFulfillmentId(body.value, route.fulfillmentId))) ||
    (route.kind === "cancel_order" && !hasOrderId(body.value, route.orderId)) ||
    ((route.kind === "refund_order" ||
      route.kind === "record_counter_manual_cash_refund" ||
      route.kind === "record_provider_refund") &&
      !hasOrderId(body.value, route.orderId)) ||
    (route.kind === "resolve_checkout_payment" &&
      (!hasCheckoutId(body.value, route.checkoutId) ||
        !hasPaymentAttemptId(body.value, route.paymentAttemptId))) ||
    (route.kind === "expire_checkout" &&
      !hasCheckoutId(body.value, route.checkoutId)) ||
    ((route.kind === "purchase_shipping_label" ||
      route.kind === "attach_fulfillment_tracking" ||
      route.kind === "record_shipping_tracking") &&
      !hasShipmentId(body.value, route.shipmentId))
  ) {
    return jsonResponse(400, {
      message: "Merchant path and command must match",
    });
  }
  return jsonResponse(
    200,
    await runMerchantCommand(ctx.authority, route.kind, body.value),
  );
}

type MerchantCommandKind = Parameters<typeof merchantCommandRoute>[2]["kind"];

/** Runs one merchant command of the route's kind. */
async function runMerchantCommand(
  authority: HttpRouteContext["authority"],
  kind: MerchantCommandKind,
  body: unknown,
): Promise<unknown> {
  switch (kind) {
    case "create_location":
      return authority.createLocation(body);
    case "prepare_catalog_listing":
      return authority.prepareCatalogListing(body);
    case "update_product_description":
      return authority.updateProductDescription(body);
    case "place_channel_listing":
      return authority.placeChannelListing(body);
    case "configure_pickup_storefront":
      return authority.configurePickupStorefront(body);
    case "configure_shipping_storefront":
      return authority.configureShippingStorefront(body);
    case "create_in_person_checkout":
      return authority.createInPersonCheckout(body);
    case "create_pickup_checkout":
      return authority.createPickupCheckout(body);
    case "begin_checkout_payment":
      return authority.beginCheckoutPayment(body);
    case "collect_in_person_checkout_payment":
      return await authority.collectInPersonCheckoutPayment(body);
    case "record_counter_cash_payment":
      return authority.recordCounterCashPayment(body);
    case "record_checkout_payment_capture":
      return authority.recordCheckoutPaymentCapture(body);
    case "observe_payment_dispute":
      return authority.observePaymentDispute(body);
    case "place_paid_checkout":
      return authority.placePaidCheckout(body);
    case "mark_pickup_ready":
      return authority.markPickupReady(body);
    case "complete_pickup":
      return authority.completePickup(body);
    case "cancel_order":
      return await authority.cancelOrder(body);
    case "refund_order":
      return await authority.refundOrder(body);
    case "record_counter_manual_cash_refund":
      return authority.recordCounterManualCashRefund(body);
    case "record_provider_refund":
      return authority.recordProviderRefund(body);
    case "resolve_checkout_payment":
      return authority.resolveCheckoutPayment(body);
    case "expire_checkout":
      return authority.expireCheckout(body);
    case "create_preparation_station":
      return authority.createPreparationStation(body);
    case "create_modifier_group_revision":
      return authority.createModifierGroupRevision(body);
    case "create_recipe_revision":
      return authority.createRecipeRevision(body);
    case "configure_stock_policy":
      return authority.configureStockPolicy(body);
    case "publish_menu":
      return authority.publishMenu(body);
    case "mark_sold_out":
      return authority.markSoldOut(body);
    case "record_sell_out_ask":
      return authority.recordSellOutAsk(body);
    case "close_shop_day":
      return authority.closeShopDay(body);
    case "manage_preparation_ticket":
      return authority.managePreparationTicket(body);
    case "complete_production_batch":
      return authority.completeProductionBatch(body);
    case "purchase_shipping_label":
      return authority.purchaseShippingLabel(body);
    case "attach_fulfillment_tracking":
      return authority.attachFulfillmentTracking(body);
    case "record_shipping_tracking":
      return authority.recordShippingTracking(body);
    case "publish_catalog_listing":
      return authority.publishCatalogListing(body);
    case "create_inventory_item":
      return authority.createInventoryItem(body);
    case "open_inventory_position":
      return authority.openInventoryPosition(body);
    case "receive_inventory":
      return authority.receiveInventory(body);
  }
}

export async function publishProductionDemandPresetRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<
    Exclude<CommerceRoute, BuyerRoute>,
    "publish_production_demand_preset"
  >,
): Promise<Response> {
  if (ctx.entityPlane === undefined)
    return jsonResponse(503, { message: "Entity plane unavailable" });
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  try {
    const command = parsePurchasingPresetPublishRequest(body.value);
    if (command.merchantId !== route.merchantId)
      return jsonResponse(400, { message: "Merchant scope mismatch" });
    return jsonResponse(
      200,
      ctx.entityPlane.publishProductionDemandPreset(command),
    );
  } catch (error) {
    return (
      entityPlaneErrorResponse(error) ??
      jsonResponse(400, { message: errorMessage(error) })
    );
  }
}

export async function reconcileInventoryRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<Exclude<CommerceRoute, BuyerRoute>, "reconcile_inventory">,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  if (!hasMerchantId(body.value, route.merchantId))
    return jsonResponse(400, { error: "merchant_scope_mismatch" });
  return jsonResponse(200, ctx.authority.reconcileInventory(body.value));
}
