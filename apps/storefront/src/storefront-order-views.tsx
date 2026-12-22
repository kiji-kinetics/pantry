import React from "react";
import {
  commercePickupCode,
  type CommerceBuyerOrderV1,
} from "@kiji-kinetics/commerce-client";
import type { Language } from "@kiji-kinetics/std/language";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { StorefrontApp } from "./storefront.tsx";
import { carrierTrackingUrl } from "./carrier-tracking.ts";
import { CHECKOUT_PAGE_COPY, GIFT_COPY } from "./checkout-copy.ts";
import { deliveryTimeText } from "./delivery-date.tsx";
import { GiftDetails } from "./gift.tsx";
import {
  CheckoutOrder,
  type CheckoutReviewLine,
  type CheckoutTotals,
} from "./checkout-page.tsx";
import {
  readOrderReceipt,
  readOrderStatusUrl,
  type StoredReceiptV1,
} from "./checkout-recovery.ts";
import {
  OrderPage,
  type OrderFact,
  type OrderHandoff,
  type OrderStatusPresentation,
} from "./order-page.tsx";
import {
  buyerOrderLastUpdated,
  cafeOrderTitle,
  pickupMomentLabel,
  orderTimelineWithPaymentReview,
  paymentReviewPresentation,
  pickupOrderDetail,
  pickupOrderNextAction,
  pickupOrderTimeline,
  shippingOrderStatus,
} from "./order-presentation.ts";
import {
  parseShippingCountry,
  shippingAddressLines,
} from "./shipping-address.ts";
import {
  cafeInterfaceCopy,
  hasText,
  money,
  shippingCountryName,
} from "./storefront-basket.tsx";
import { ShopPlace } from "./shop-place.tsx";
import type { StorefrontState } from "./storefront-types.ts";

type OrderState = Variant<StorefrontState, "pickup_order" | "shipping_order">;

export const storefrontOrderViews = {
  orderStatusHref(this: StorefrontApp): string | undefined {
    const current = this.state;
    if (current.kind === "pickup_order" || current.kind === "shipping_order") {
      return current.access.returnUrl;
    }
    return readOrderStatusUrl(this.props.config);
  },

  renderOrderSteps(this: StorefrontApp, state: OrderState): React.ReactNode {
    return state.kind === "pickup_order"
      ? this.renderPickupOrder(state)
      : this.renderShippingOrder(state);
  },

  renderPickupOrder(
    this: StorefrontApp,
    state: Variant<StorefrontState, "pickup_order">,
  ): React.ReactNode {
    const copy = cafeInterfaceCopy(this.cafeLanguage);
    const { order } = state;
    return this.renderOrderPage(
      state,
      {
        title: cafeOrderTitle(order.state, copy),
        detail: pickupOrderDetail(order, this.cafeLanguage),
        nextAction: pickupOrderNextAction(order, this.cafeLanguage),
        timeline: pickupOrderTimeline(order, this.cafeLanguage),
        complete: order.state === "completed",
      },
      {
        eyebrow: copy.pickupEyebrow,
        codeLabel: copy.pickupCodeLabel,
        // A buyer at the shop's own device, or with the order in hand, does
        // not look for the shop.
        place:
          this.kioskMode ||
          order.state === "completed" ||
          order.state === "cancelled" ? undefined : (
            <ShopPlace place={order} language={this.cafeLanguage} />
          ),
        facts: [
          {
            label: CHECKOUT_PAGE_COPY[this.cafeLanguage].pickup,
            lines: [
              pickupMomentLabel(order.pickup.expectedBy, this.cafeLanguage),
            ],
          },
        ],
        handoff: this.kioskMode
          ? {
              kind: "pickup_kiosk",
              heading: copy.kioskHeading,
              detail: copy.kioskDetail,
              clearLabel: copy.clearKiosk,
              confirmHeading: copy.kioskConfirmHeading,
              confirmDetail: copy.kioskConfirmDetail,
              confirmClear: copy.kioskConfirmClear,
              confirmKeep: copy.kioskConfirmKeep,
              onClear: this.clearPickupKiosk,
            }
          : { kind: "standard" },
      },
    );
  },

  renderShippingOrder(
    this: StorefrontApp,
    state: Variant<StorefrontState, "shipping_order">,
  ): React.ReactNode {
    const language = this.cafeLanguage;
    const copy = CHECKOUT_PAGE_COPY[language];
    const { order } = state;
    const country = parseShippingCountry(order.shipping.destinationCountry);
    if (country === undefined) return null;
    const address = readOrderReceipt(state.access.checkoutId)?.buyer?.address;
    const service = order.summary?.deliveryService ?? undefined;
    const trackingNumber =
      order.state === "ready" ? undefined : order.trackingNumber;
    const method = [
      service?.name,
      deliveryTimeText(order.shipping, country, language),
    ].filter(hasText);
    return this.renderOrderPage(
      state,
      shippingOrderStatus(
        order,
        shippingCountryName(country, language),
        language,
      ),
      {
        eyebrow: shippingCountryName(country, language),
        codeLabel: copy.orderReference,
        facts: [
          {
            label: copy.deliverTo,
            lines:
              address === undefined
                ? [shippingCountryName(country, language)]
                : shippingAddressLines(address),
          },
          { label: copy.deliveryMethod, lines: method },
          ...(trackingNumber === undefined
            ? []
            : [{ label: copy.trackingNumber, lines: [trackingNumber] }]),
        ],
        trackingUrl:
          trackingNumber === undefined ||
          service === undefined ||
          !this.checkoutDesign().trackButton
            ? undefined
            : carrierTrackingUrl(service.code, trackingNumber),
        handoff: { kind: "standard" },
      },
    );
  },

  renderOrderPage(
    this: StorefrontApp,
    state: OrderState,
    base: OrderStatusPresentation,
    page: Readonly<{
      eyebrow: string;
      codeLabel: string;
      place?: React.ReactNode;
      facts: readonly OrderFact[];
      trackingUrl?: string | undefined;
      handoff: OrderHandoff;
    }>,
  ): React.ReactNode {
    const { order } = state;
    const copy = CHECKOUT_PAGE_COPY[this.cafeLanguage];
    const review = paymentReviewPresentation(
      order.paymentDisputes,
      this.cafeLanguage,
    );
    const contact = readOrderReceipt(state.access.checkoutId)?.buyer?.contact;
    const { gift } = order.orderDetails ?? {};
    return (
      <OrderPage
        copy={copy}
        eyebrow={page.eyebrow}
        status={{
          ...base,
          complete: base.complete && !(review?.active ?? false),
          timeline: orderTimelineWithPaymentReview(
            base,
            review,
            this.cafeLanguage,
          ),
        }}
        orderCode={{
          label: page.codeLabel,
          value: commercePickupCode(order.orderId),
        }}
        lastUpdated={buyerOrderLastUpdated(order, this.cafeLanguage)}
        paymentReview={review}
        place={page.place}
        facts={[
          ...page.facts,
          ...(contact === undefined
            ? []
            : [
                {
                  label: copy.contact,
                  lines: [contact.email, contact.phone].filter(hasText),
                },
              ]),
          {
            label: copy.payment,
            lines: [`${copy.paid} ${money(order.total)}`],
          },
        ]}
        gift={
          gift === undefined
            ? undefined
            : {
                heading: GIFT_COPY[this.cafeLanguage].heading,
                details: (
                  <GiftDetails
                    gift={gift}
                    fulfillment={order.fulfillment}
                    language={this.cafeLanguage}
                  />
                ),
              }
        }
        trackingUrl={page.trackingUrl}
        returnUrl={state.access.returnUrl}
        homeHref={this.homeHref()}
        feedback={state.feedback}
        onRefresh={this.refreshOrder}
        onCopyLink={this.copyOrderLink}
        handoff={page.handoff}
      />
    );
  },

  /**
   * The lines of a placed order. This device's own receipt has the names and
   * the pictures that the guest saw; another device reads them from the shop.
   */
  renderPlacedOrder(this: StorefrontApp, state: OrderState): React.ReactNode {
    const { order } = state;
    return (
      <CheckoutOrder
        pictures={this.checkoutDesign().orderPictures}
        copy={CHECKOUT_PAGE_COPY[this.cafeLanguage]}
        lines={placedOrderLines(
          order,
          readOrderReceipt(state.access.checkoutId),
          this.cafeLanguage,
        )}
        totals={placedOrderTotals(order)}
      />
    );
  },
};

function placedOrderLines(
  order: CommerceBuyerOrderV1,
  receipt: StoredReceiptV1 | undefined,
  language: Language,
): readonly CheckoutReviewLine[] {
  if (receipt !== undefined && receipt.lines.length > 0)
    return receipt.lines.map((line, index) => ({
      key: `receipt_${index}`,
      label: line.label,
      detail: line.detail ?? "",
      quantity: line.quantity,
      total: { amountMinor: line.totalMinor, currency: line.currency },
      imageUrl: line.imageUrl,
    }));
  return (order.summary?.lines ?? []).map((line, index) => ({
    key: `line_${index}`,
    label: line.title ?? CHECKOUT_PAGE_COPY[language].line,
    detail: line.modifiers.join(", "),
    quantity: line.quantity,
    total: line.total,
    imageUrl: line.imageUrl ?? undefined,
  }));
}

function placedOrderTotals(order: CommerceBuyerOrderV1): CheckoutTotals {
  return order.summary === undefined
    ? { kind: "paid", total: order.total }
    : {
        kind: "quote",
        totals: order.summary.totals,
        shipping: order.fulfillment === "shipping",
      };
}
