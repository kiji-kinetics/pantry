import { buyerDeliveryPlan, namedOrderDetails } from "./quote-views.ts";
import {
  checkoutProfileOf,
  requireCheckoutProfile,
  type CommerceBuyerOrderSummaryV1,
  type CommerceBuyerOrderV1,
  type CommerceBuyerPaymentResultV1,
  checkoutOnlineSource,
  type PlaceCommerceBuyerStoredValueCheckoutV1,
} from "@kiji-kinetics/commerce-client";
import type {
  CheckoutProfile,
  CheckoutProfileReference,
  PaymentDispute,
} from "@kiji-kinetics/commerce-contracts";
import { buyerSessionDigest } from "../../buyer-session.ts";
import {
  readCheckout,
  readCheckoutPaymentAttempt,
} from "../../checkout-persistence.ts";
import {
  listPaymentDisputesForOrder,
  listRefundAttemptsForOrder,
} from "../../payments/payment-records.ts";
import { readHistory } from "../command-history.ts";
import {
  checkoutOrderProfileMatches,
  findResource,
  sameMoney,
} from "../checkout-shared.ts";
import { listVariants } from "../../commerce-persistence.ts";
import { buyerVariantMedia } from "./variant-media.ts";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import { balanceCheckoutOrder, readPaymentChange } from "../order-changes.ts";
import { storedValuePaymentId } from "../../plugins/stored-value/index.ts";
import {
  buyerPaymentDisputeStatuses,
  buyerPaymentIdentityDigest,
  buyerPaymentMatchesAcceptedTender,
} from "./payments.ts";
import {
  buyerCancellationRefundStatus,
  buyerPlacementFulfillmentState,
  buyerOrderOf,
  onlyFulfillmentForOrder,
  orderBuyer,
  placedOrderPayments,
  placedPaymentMatches,
} from "./placements.ts";
import type {
  BuyerCheckoutProfileClaims,
  BuyerPaymentResult,
  WithoutOrderRecovery,
} from "./types.ts";
import { BuyerPaymentStage } from "./payment-stage.ts";

/**
 * Stage 7 of a buyer checkout: the placed order, the balance and the stored-value checkout.
 */
export abstract class BuyerPlacementStage extends BuyerPaymentStage {
  /**
   * Places a quoted checkout that gift cards and store credit pay in full.
   * A repeated request answers with the same placement.
   */
  placeBuyerStoredValueCheckout(
    input: Readonly<{
      claims: BuyerCheckoutProfileClaims;
      checkoutId: string;
      command: PlaceCommerceBuyerStoredValueCheckoutV1;
    }>,
  ): BuyerPaymentResult {
    const merchant = this.options.readMerchant(input.claims.merchantId);
    if (merchant === undefined)
      throw new Error("Verified buyer session lost its merchant");
    const identityDigest = buyerPaymentIdentityDigest(input);
    const orderId = `order_${identityDigest}`;
    const fulfillmentId = `fulfillment_${identityDigest}`;
    const checkout = readCheckout(
      this.options.database,
      input.claims.merchantId,
      input.checkoutId,
    );
    const tender = checkout?.lifecycle.quote.storedValue?.tenders[0];
    if (
      checkout === undefined ||
      tender === undefined ||
      checkoutOnlineSource(checkout)?.buyerSessionDigest !==
        buyerSessionDigest(input.claims.sessionId) ||
      checkoutOnlineSource(checkout)?.storefrontId !== input.claims.storefrontId
    )
      return {
        kind: "rejected",
        error: {
          code: "resource_not_found",
          kind: "checkout",
          id: input.checkoutId,
        },
      };
    const paymentId = storedValuePaymentId(orderId, tender.accountId);
    const readPlacement = () =>
      this.readBuyerOrderPlacement(
        input.claims.merchantId,
        input.checkoutId,
        input.claims.sessionId,
        input.claims.storefrontId,
        orderId,
        paymentId,
        fulfillmentId,
      );
    const existing = readPlacement();
    if (existing !== undefined) return { kind: "resolved", result: existing };
    const placed = this.options.checkoutCommands.placeStoredValueCheckout({
      schemaVersion: "commerce.place-stored-value-checkout.v1",
      merchantId: input.claims.merchantId,
      expectedMerchantRevision: merchant.revision,
      idempotencyKey: `buyer_stored_value_place_${identityDigest}`,
      requestedAt: this.options.now(),
      checkoutId: input.checkoutId,
      checkoutRevision: input.command.checkoutRevision,
      quoteDigest: input.command.quoteDigest,
      orderId,
      paymentId,
      fulfillmentId,
      buyer: orderBuyer(input.claims),
      placement:
        checkout.lifecycle.quote.fulfillment.kind === "pickup"
          ? { kind: "pickup" }
          : { kind: "shipping", shipmentId: `shipment_${identityDigest}` },
    });
    if (placed.outcome === "rejected")
      return { kind: "rejected", error: placed.error };
    const placement = readPlacement();
    if (placement === undefined)
      throw new Error("Applied buyer placement is unavailable");
    return { kind: "resolved", result: placement };
  }

  /** The result of a paid balance checkout: its payment joined the order. */
  readBuyerBalancePlacement(
    merchantId: string,
    checkoutId: string,
    sessionId: string,
    storefrontId: string,
    paymentId: string,
  ):
    | WithoutOrderRecovery<
        VariantBy<CommerceBuyerPaymentResultV1, "state", "placed">
      >
    | undefined {
    const checkout = readCheckout(
      this.options.database,
      merchantId,
      checkoutId,
    );
    const balance =
      checkout === undefined ? undefined : balanceCheckoutOrder(checkout);
    if (
      checkout === undefined ||
      balance === undefined ||
      checkoutOnlineSource(checkout)?.buyerSessionDigest !==
        buyerSessionDigest(sessionId) ||
      checkoutOnlineSource(checkout)?.storefrontId !== storefrontId ||
      checkout.lifecycle.state !== "accepted" ||
      checkout.lifecycle.orderId !== balance.orderId ||
      checkout.lifecycle.quote.fulfillment.kind !== "pickup"
    )
      return undefined;
    const change = readPaymentChange(
      this.options.database,
      merchantId,
      paymentId,
    );
    const history = readHistory(this.options.database, merchantId);
    const payment = history.payment(paymentId);
    const fulfillment = history
      .fulfillmentsOf(balance.orderId)
      .find((candidate) => candidate.lifecycle.state !== "cancelled");
    if (
      change?.checkoutId !== checkoutId ||
      change.orderId !== balance.orderId ||
      payment?.orderId !== balance.orderId ||
      fulfillment === undefined
    )
      return undefined;
    return {
      schemaVersion: "commerce.buyer-payment-result.v1",
      state: "placed",
      checkoutId,
      checkoutRevision: checkout.revision,
      orderId: balance.orderId,
      paymentId,
      fulfillmentId: fulfillment.id,
      placedAt: checkout.lifecycle.acceptedAt,
      total: checkout.lifecycle.quote.totals.total,
      pickup: {
        locationId: checkout.lifecycle.quote.fulfillment.promise.locationId,
        expectedBy: checkout.lifecycle.quote.fulfillment.promise.readyAt,
      },
    };
  }

  readBuyerOrderPlacement(
    merchantId: string,
    checkoutId: string,
    sessionId: string,
    storefrontId: string,
    orderId: string,
    paymentId: string,
    fulfillmentId: string,
  ):
    | WithoutOrderRecovery<
        VariantBy<CommerceBuyerPaymentResultV1, "state", "placed">
      >
    | undefined {
    const checkout = readCheckout(
      this.options.database,
      merchantId,
      checkoutId,
    );
    if (
      checkout === undefined ||
      checkoutOnlineSource(checkout)?.buyerSessionDigest !==
        buyerSessionDigest(sessionId) ||
      checkoutOnlineSource(checkout)?.storefrontId !== storefrontId ||
      checkout.lifecycle.state !== "accepted" ||
      checkout.lifecycle.orderId !== orderId
    ) {
      return undefined;
    }
    const history = readHistory(this.options.database, merchantId);
    const order = history.order(orderId);
    const payment = history.payment(paymentId);
    const fulfillment = history.fulfillment(fulfillmentId);
    const paymentAttempt =
      checkout.lifecycle.paymentAttemptId === undefined
        ? undefined
        : readCheckoutPaymentAttempt(
            this.options.database,
            merchantId,
            checkout.lifecycle.paymentAttemptId,
          );
    if (
      order === undefined ||
      !checkoutOrderProfileMatches(order.origin, checkoutProfileOf(checkout)) ||
      order.origin.checkoutId !== checkoutId ||
      (order.lifecycle.state !== "fulfillment_pending" &&
        order.lifecycle.state !== "fulfilled") ||
      payment?.orderId !== orderId ||
      payment.lifecycle.state !== "captured" ||
      !placedPaymentMatches(payment, paymentAttempt, checkout) ||
      fulfillment?.orderId !== orderId
    ) {
      return undefined;
    }
    const common = {
      schemaVersion: "commerce.buyer-payment-result.v1",
      state: "placed",
      checkoutId,
      checkoutRevision: checkout.revision,
      orderId,
      paymentId,
      fulfillmentId,
      placedAt: checkout.lifecycle.acceptedAt,
      total: checkout.lifecycle.quote.totals.total,
      ...namedOrderDetails(order),
    } as const;
    if (checkout.lifecycle.quote.fulfillment.kind === "pickup") {
      if (
        fulfillment.kind !== "pickup" ||
        !buyerPlacementFulfillmentState(
          fulfillment.lifecycle.state,
          order.lifecycle.state,
        )
      ) {
        return undefined;
      }
      return {
        ...common,
        pickup: {
          locationId: checkout.lifecycle.quote.fulfillment.promise.locationId,
          expectedBy: checkout.lifecycle.quote.fulfillment.promise.readyAt,
        },
      };
    }
    const shipments = history
      .shipmentsOf(orderId)
      .filter((candidate) => candidate.fulfillmentId === fulfillmentId);
    const shipment = shipments.length === 1 ? shipments[0] : undefined;
    if (
      fulfillment.kind !== "shipping" ||
      shipment?.kind !== "first_party" ||
      shipment.orderId !== orderId ||
      shipment.fulfillmentId !== fulfillmentId ||
      !["ready", "label_purchased", "in_transit", "delivered"].includes(
        shipment.lifecycle.state,
      ) ||
      (shipment.lifecycle.state === "ready" &&
        fulfillment.lifecycle.state !== "requested") ||
      (shipment.lifecycle.state === "label_purchased" &&
        fulfillment.lifecycle.state !== "requested") ||
      (shipment.lifecycle.state === "in_transit" &&
        fulfillment.lifecycle.state !== "handed_to_carrier") ||
      (shipment.lifecycle.state === "delivered" &&
        order.lifecycle.state !== "fulfilled")
    ) {
      return undefined;
    }
    return {
      ...common,
      shipmentId: shipment.id,
      shipping: {
        destinationCountry:
          checkout.lifecycle.quote.fulfillment.quote.address.destinationCountry,
        estimatedDelivery:
          checkout.lifecycle.quote.fulfillment.quote.estimatedDelivery,
        ...buyerDeliveryPlan(checkout.lifecycle.quote.fulfillment.quote),
      },
    };
  }

  /** The lines and totals of the quote that the order accepted. */
  readBuyerOrderSummary(
    merchantId: string,
    checkoutId: string,
    mediaBaseUrl: string | undefined,
    readProfile: (
      reference: CheckoutProfileReference,
    ) => CheckoutProfile | undefined,
  ): CommerceBuyerOrderSummaryV1 | undefined {
    const { database } = this.options;
    const checkout = readCheckout(database, merchantId, checkoutId);
    if (checkout?.lifecycle.state !== "accepted") return undefined;
    const { lines, totals, fulfillment } = checkout.lifecycle.quote;
    const variants = listVariants(database, merchantId);
    const profile = checkoutProfileOf(checkout);
    return {
      design:
        (profile === undefined ? undefined : readProfile(profile))
          ?.configuration.presentationPolicy.design ?? null,
      lines: lines.map(({ source, title, quantity, lineTotal, discount }) => {
        const variant =
          source.kind === "order_balance"
            ? undefined
            : findResource(variants, source.variantId);
        return {
          title: title ?? null,
          modifiers:
            source.kind === "food_service"
              ? source.modifiers.map(({ name }) => name)
              : [],
          quantity: quantity.amount,
          total: {
            ...lineTotal,
            amountMinor: lineTotal.amountMinor + (discount?.amountMinor ?? 0),
          },
          imageUrl:
            variant === undefined
              ? null
              : (buyerVariantMedia(
                  database,
                  merchantId,
                  variant,
                  mediaBaseUrl,
                ).find(({ kind }) => kind === "image")?.url ?? null),
        };
      }),
      totals,
      deliveryService:
        fulfillment.kind === "shipping"
          ? fulfillment.quote.carrierRate.service
          : null,
    };
  }

  readBuyerOrder(
    merchantId: string,
    storefrontId: string,
    checkoutId: string,
    sessionId: string,
  ): CommerceBuyerOrderV1 | undefined {
    const checkout = readCheckout(
      this.options.database,
      merchantId,
      checkoutId,
    );
    if (
      checkout === undefined ||
      checkoutOnlineSource(checkout)?.buyerSessionDigest !==
        buyerSessionDigest(sessionId) ||
      checkoutOnlineSource(checkout)?.storefrontId !== storefrontId ||
      checkout.lifecycle.state !== "accepted"
    ) {
      return undefined;
    }
    const history = readHistory(this.options.database, merchantId);
    const order = buyerOrderOf(
      history.order(checkout.lifecycle.orderId),
      storefrontId,
      checkoutId,
      requireCheckoutProfile(checkout),
    );
    if (order === undefined) return undefined;
    const payments = placedOrderPayments(
      history.paymentsOf(order.id),
      order.id,
      checkout,
    );
    const payment = payments?.primary;
    const paymentAttempt =
      checkout.lifecycle.paymentAttemptId === undefined
        ? undefined
        : readCheckoutPaymentAttempt(
            this.options.database,
            merchantId,
            checkout.lifecycle.paymentAttemptId,
          );
    const fulfillment = onlyFulfillmentForOrder(
      history.fulfillmentsOf(order.id),
      order.id,
    );
    if (
      payment === undefined ||
      (payment.lifecycle.state !== "captured" &&
        payment.lifecycle.state !== "partially_refunded" &&
        payment.lifecycle.state !== "refunded") ||
      !buyerPaymentMatchesAcceptedTender(
        payment,
        paymentAttempt,
        order,
        checkout,
      ) ||
      !sameMoney(order.totals.total, checkout.lifecycle.quote.totals.total) ||
      fulfillment?.orderId !== order.id
    ) {
      return undefined;
    }
    let disputes: readonly PaymentDispute[];
    try {
      disputes = listPaymentDisputesForOrder(
        this.options.database,
        merchantId,
        order.id,
      );
    } catch {
      return undefined;
    }
    const paymentDisputes = buyerPaymentDisputeStatuses(
      order,
      payment,
      disputes,
    );
    if (paymentDisputes === undefined) return undefined;
    const base = {
      schemaVersion: "commerce.buyer-order.v1" as const,
      checkoutId,
      orderId: order.id,
      paymentId: payment.id,
      fulfillmentId: fulfillment.id,
      placedAt: checkout.lifecycle.acceptedAt,
      total: order.totals.total,
      paymentDisputes,
      ...namedOrderDetails(order),
    };
    if (checkout.lifecycle.quote.fulfillment.kind === "pickup") {
      if (
        fulfillment.kind !== "pickup" ||
        fulfillment.locationId !==
          checkout.lifecycle.quote.fulfillment.promise.locationId ||
        fulfillment.expectedBy !==
          checkout.lifecycle.quote.fulfillment.promise.readyAt
      ) {
        return undefined;
      }
      const pickup = {
        locationId: fulfillment.locationId,
        expectedBy: fulfillment.expectedBy,
      };
      switch (fulfillment.lifecycle.state) {
        case "requested":
          return order.lifecycle.state === "fulfillment_pending" &&
            payment.lifecycle.state === "captured"
            ? { ...base, fulfillment: "pickup", pickup, state: "placed" }
            : undefined;
        case "ready_for_pickup":
          return order.lifecycle.state === "fulfillment_pending" &&
            payment.lifecycle.state === "captured"
            ? {
                ...base,
                fulfillment: "pickup",
                pickup,
                state: "ready_for_pickup",
                readyAt: fulfillment.lifecycle.readyAt,
              }
            : undefined;
        case "completed": {
          if (order.lifecycle.state !== "fulfilled") return undefined;
          return {
            ...base,
            fulfillment: "pickup",
            pickup,
            state: "completed",
            completedAt: fulfillment.lifecycle.completedAt,
          };
        }
        case "preparing":
        case "blocked":
          return undefined;
        case "cancelled":
          if (
            order.lifecycle.state !== "cancelled" ||
            fulfillment.lifecycle.cancelledAt !== order.lifecycle.cancelledAt
          ) {
            return undefined;
          }
          const refund = buyerCancellationRefundStatus(
            order,
            payment,
            payments?.storedValue ?? [],
            listRefundAttemptsForOrder(
              this.options.database,
              merchantId,
              order.id,
            ),
          );
          return refund === undefined
            ? undefined
            : {
                ...base,
                fulfillment: "pickup",
                pickup,
                state: "cancelled",
                cancelledAt: order.lifecycle.cancelledAt,
                refund,
              };
      }
    }
    if (
      fulfillment.kind !== "shipping" ||
      payment.lifecycle.state !== "captured"
    )
      return undefined;
    const shipments = history
      .shipmentsOf(order.id)
      .filter((candidate) => candidate.fulfillmentId === fulfillment.id);
    const shipment = shipments.length === 1 ? shipments[0] : undefined;
    if (
      shipment?.kind !== "first_party" ||
      shipment.orderId !== order.id ||
      shipment.fulfillmentId !== fulfillment.id
    )
      return undefined;
    const shipping = checkout.lifecycle.quote.fulfillment.quote;
    if (shipping.estimatedDelivery.kind !== "window") return undefined;
    const commonShipping = {
      ...base,
      fulfillment: "shipping" as const,
      shipmentId: shipment.id,
      shipping: {
        destinationCountry: shipping.address.destinationCountry,
        estimatedDelivery: shipping.estimatedDelivery,
        ...buyerDeliveryPlan(shipping),
      },
    };
    switch (shipment.lifecycle.state) {
      case "ready":
        return fulfillment.lifecycle.state === "requested" &&
          order.lifecycle.state === "fulfillment_pending"
          ? { ...commonShipping, state: "ready" }
          : undefined;
      case "label_purchased":
        return fulfillment.lifecycle.state === "requested" &&
          order.lifecycle.state === "fulfillment_pending"
          ? {
              ...commonShipping,
              state: "label_purchased",
              trackingNumber: shipment.lifecycle.trackingNumber,
              purchasedAt: shipment.lifecycle.purchasedAt,
            }
          : undefined;
      case "in_transit":
        return fulfillment.lifecycle.state === "handed_to_carrier" &&
          order.lifecycle.state === "fulfillment_pending"
          ? {
              ...commonShipping,
              state: "in_transit",
              trackingNumber: shipment.lifecycle.trackingNumber,
              handedOverAt: shipment.lifecycle.handedOverAt,
            }
          : undefined;
      case "delivered":
        return fulfillment.lifecycle.state === "handed_to_carrier" &&
          order.lifecycle.state === "fulfilled"
          ? {
              ...commonShipping,
              state: "delivered",
              trackingNumber: shipment.lifecycle.trackingNumber,
              handedOverAt: shipment.lifecycle.handedOverAt,
              deliveredAt: shipment.lifecycle.deliveredAt,
            }
          : undefined;
    }
  }
}
