// The preview of the checkout builder (Plan 170 phase 3): the shop's own
// checkout page in a frame of the Portal, with the design that the owner
// edits. It reads the shop's real menu, and the buyer's controls are off: it
// makes no cart, no checkout and no payment.
import React from "react";
import {
  DEFAULT_CHECKOUT_DESIGN,
  parseCheckoutDesign,
  type CheckoutDesign,
  type OrderGift,
  type CommerceBuyerShopPlaceV1,
} from "@kiji-kinetics/commerce-client";
import { isRecord } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";

import { CHECKOUT_PAGE_COPY } from "./checkout-copy.ts";
import { CheckoutOrder } from "./checkout-page.tsx";
import { offeredGift, orderGift, sampleGift } from "./gift.tsx";
import { StorefrontApp } from "./storefront.tsx";
import { cafeSelection } from "./storefront-basket.tsx";
import type {
  BuyerContext,
  GiftDraft,
  StorefrontAppProps,
  StorefrontState,
} from "./storefront-types.ts";

type PreviewView = "checkout" | "order";

export class CheckoutPreview extends StorefrontApp {
  #design: CheckoutDesign = DEFAULT_CHECKOUT_DESIGN;
  #view: PreviewView = "checkout";

  override checkoutDesign(): CheckoutDesign {
    return this.#design;
  }

  /** Nobody can type here, so the owner sees a gift that is filled in. */
  override giftDraft(): GiftDraft | undefined {
    return offeredGift(this.giftOffer(), sampleGift(this.cafeLanguage));
  }

  override componentDidMount(): void {
    super.componentDidMount();
    window.addEventListener("message", this.#receive);
    // The design holds no secret, and the Portal checks the sender.
    window.parent.postMessage({ type: "kiji.checkout-preview.ready" }, "*");
  }

  override componentWillUnmount(): void {
    super.componentWillUnmount();
    window.removeEventListener("message", this.#receive);
  }

  override componentDidUpdate(
    props: StorefrontAppProps,
    state: StorefrontState,
  ): void {
    super.componentDidUpdate(props, state);
    if (this.state.kind !== "catalog") return;
    // Two products of the menu, as a buyer's order. Each start of the page
    // gives a new, empty basket, so the basket itself says what to do.
    const { config } = this.props;
    const selection =
      config.kind === "cafe"
        ? cafeSelection(this.state.context.catalog, config, this.cafeLanguage)
        : undefined;
    const products = selection?.ok === true ? selection.value.products : [];
    const { basket } = this.state.context;
    if (
      basket.kind === "cafe" &&
      basket.items.length === 0 &&
      products.length > 0
    )
      this.updateBasket(this.state, {
        ...basket,
        items: products.slice(0, 2).map((product, index) => ({
          menuEntryId: product.config.menuEntryId,
          quantity: 2 - index,
          modifierOptionIds: [],
        })),
      });
    if (!this.checkoutOpen) this.showCheckout();
  }

  #receive = (event: MessageEvent<unknown>): void => {
    if (event.source !== window.parent || !isRecord(event.data)) return;
    if (event.data.type !== "kiji.checkout-preview") return;
    const design = parseCheckoutDesign(event.data.design);
    if (design.ok) this.#design = design.value;
    this.#view = event.data.view === "order" ? "order" : "checkout";
    this.forceUpdate();
  };

  override render(): React.ReactNode {
    return (
      <div inert>
        {this.#view === "order" && this.state.kind === "catalog"
          ? this.#renderSampleOrder(this.state.context)
          : super.render()}
      </div>
    );
  }

  #renderSampleOrder(context: BuyerContext): React.ReactNode {
    const { lines, totals } = this.basketOrder(context);
    if (totals.kind !== "basket") return null;
    return this.renderFullScreen({
      steps: this.renderOrderSteps(
        samplePickupOrder(
          totals.subtotal,
          orderGift(this.giftDraft()),
          context.catalog,
        ),
      ),
      order: (
        <CheckoutOrder
          copy={CHECKOUT_PAGE_COPY[this.cafeLanguage]}
          pictures={this.#design.orderPictures}
          lines={lines}
          totals={{ kind: "paid", total: totals.subtotal }}
        />
      ),
      checkout: false,
    });
  }
}

function samplePickupOrder(
  total: Readonly<{ amountMinor: number; currency: string }>,
  gift: OrderGift | undefined,
  { shopLocation, shopMapKey }: CommerceBuyerShopPlaceV1,
): Variant<StorefrontState, "pickup_order"> {
  const now = Date.now();
  return {
    kind: "pickup_order",
    access: {
      checkoutId: "checkout_preview",
      token: "preview",
      returnUrl: window.location.origin,
    },
    order: {
      schemaVersion: "commerce.buyer-order.v1",
      state: "placed",
      fulfillment: "pickup",
      checkoutId: "checkout_preview",
      orderId: "order_preview",
      paymentId: "payment_preview",
      fulfillmentId: "fulfillment_preview",
      placedAt: new Date(now).toISOString(),
      total: { ...total },
      paymentDisputes: [],
      pickup: {
        locationId: "location_preview",
        expectedBy: new Date(now + 15 * 60_000).toISOString(),
      },
      ...(gift === undefined ? {} : { orderDetails: { gift } }),
      ...(shopLocation === undefined ? {} : { shopLocation }),
      ...(shopMapKey === undefined ? {} : { shopMapKey }),
    },
    feedback: { kind: "none" },
  };
}
