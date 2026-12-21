import type {
  CommerceBuyerCatalogV1,
  CommerceBuyerCheckoutPaymentProgressV1,
} from "@kiji-kinetics/commerce-client";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import { buyerClientError } from "./checkout-errors.ts";
import type { StorefrontApp } from "./storefront.tsx";
import {
  activeCartForSession,
  clearOrderStatusUrl,
  clearStoredCheckoutContext,
  isMissingBuyerCart,
  isMissingBuyerCheckout,
  isUnavailableBuyerSession,
  locationHasOrderAccessIntent,
  readStoredCheckoutRecovery,
  recoveryFromLocation,
  restoredBasket,
  saveOrderStatusUrl,
  saveStoredCheckoutContext,
  storedBasket,
  submittedCartForSession,
} from "./checkout-recovery.ts";
import {
  buyerContactPolicy,
  configurationFulfillment,
  invalidOrderAccessMessage,
  isTerminalOrderAccessError,
  profileAllowsFulfillment,
} from "./order-presentation.ts";
import {
  createOrderAccess,
  newRunId,
  quoteHasExpired,
} from "./shipping-address.ts";
import { squareTakesCard, waitsForSquareCard } from "./storefront-payment.tsx";
import type {
  BuyerBasket,
  BuyerCartState,
  BuyerContext,
  BuyerContextRecovery,
  QuotedCheckout,
  StoredCheckoutRecovery,
  StorefrontConfiguration,
} from "./storefront-types.ts";
import { initialBasket } from "./storefront-basket.tsx";

export const storefrontRecovery = {
  /** Opens the shop. `kept`: the basket of a session that ended meanwhile. */
  async bootstrap(this: StorefrontApp, kept?: BuyerBasket): Promise<void> {
    this.cafeContactSubmitted = false;
    this.shippingFormSubmitted = false;
    this.checkoutOpen = false;
    // A new start reads the design again, so it forgets what a shop refused.
    this.giftLimit = "message_and_noshi";
    this.setState({ kind: "booting" });
    const config = this.props.config;
    const recovery = recoveryFromLocation(window.location);
    if (
      recovery === undefined &&
      locationHasOrderAccessIntent(window.location)
    ) {
      clearOrderStatusUrl(config);
      this.setState({
        kind: "failed",
        failure: {
          kind: "order_access",
          message: invalidOrderAccessMessage(
            config.kind,
            this.cafeLanguage,
            false,
          ),
        },
      });
      return;
    }
    if (recovery !== undefined) {
      const order = await this.client.recoverOrder(
        config.merchantId,
        config.storefrontId,
        recovery.checkoutId,
        recovery.token,
        { include: "summary" },
      );
      if (!order.ok) {
        if (isTerminalOrderAccessError(order.error)) {
          clearOrderStatusUrl(config);
          this.setState({
            kind: "failed",
            failure: {
              kind: "order_access",
              message: invalidOrderAccessMessage(
                config.kind,
                this.cafeLanguage,
                false,
              ),
            },
          });
        } else {
          this.setState({
            kind: "failed",
            failure: {
              kind: "storefront",
              message: buyerClientError(order.error),
            },
          });
        }
        return;
      }
      if (order.value.fulfillment !== configurationFulfillment(config)) {
        clearOrderStatusUrl(config);
        this.setState({
          kind: "failed",
          failure: {
            kind: "order_access",
            message: invalidOrderAccessMessage(
              config.kind,
              this.cafeLanguage,
              true,
            ),
          },
        });
        return;
      }
      saveOrderStatusUrl(config, recovery.returnUrl);
      this.showOrder(recovery, order.value);
      return;
    }
    const recovered = await this.recoverBuyerContext(config);
    if (recovered.kind === "failed") {
      this.setState({
        kind: "failed",
        failure: { kind: "storefront", message: recovered.message },
      });
      return;
    }
    if (recovered.kind === "recovered") {
      this.setState({
        kind: "catalog",
        context: recovered.context,
        continuation: { kind: "new" },
        feedback: { kind: "none" },
      });
      return;
    }
    if (recovered.kind === "recovered_pickup_quote") {
      this.setState({
        kind: "pickup_quote",
        context: recovered.context,
        quote: recovered.quote,
        expired: quoteHasExpired(recovered.quote),
        feedback: { kind: "none" },
      });
      return;
    }
    if (recovered.kind === "recovered_shipping_quote") {
      this.setState({
        kind: "shipping_quote",
        context: recovered.context,
        quote: recovered.quote,
        expired: quoteHasExpired(recovered.quote),
        feedback: { kind: "none" },
      });
      return;
    }
    if (recovered.kind === "recovered_pickup_payment") {
      this.setState({
        kind: "payment_pickup",
        context: recovered.context,
        quote: recovered.quote,
        collection: recovered.collection,
      });
      return;
    }
    if (recovered.kind === "recovered_shipping_payment") {
      this.setState({
        kind: "payment_shipping",
        context: recovered.context,
        quote: recovered.quote,
        collection: recovered.collection,
      });
      return;
    }
    if (recovered.kind === "recovered_square_card") {
      await this.startSquareCard(recovered.context, recovered.quote);
      return;
    }
    if (recovered.kind === "recovered_order") {
      // The page opens the order as its private link would.
      const access = createOrderAccess(recovered.checkoutId, recovered.token);
      window.history.replaceState(null, "", access.returnUrl);
      clearStoredCheckoutContext(config);
      await this.bootstrap();
      return;
    }
    if (recovered.kind === "recovered_declined") {
      this.setState({
        kind: "declined",
        context: recovered.context,
        reasonCode: recovered.reasonCode,
      });
      return;
    }
    if (recovered.kind === "recovered_pickup_indeterminate") {
      this.setState({
        kind: "indeterminate_pickup",
        context: recovered.context,
        quote: recovered.quote,
        reconcileAfter: recovered.reconcileAfter,
      });
      return;
    }
    if (recovered.kind === "recovered_shipping_indeterminate") {
      this.setState({
        kind: "indeterminate_shipping",
        context: recovered.context,
        quote: recovered.quote,
        reconcileAfter: recovered.reconcileAfter,
      });
      return;
    }
    const session = await this.client.createSession(
      config.merchantId,
      config.storefrontId,
      {
        schemaVersion: "commerce.create-buyer-session.v1",
        buyer: { kind: "guest" },
      },
    );
    if (!session.ok) {
      this.setState({
        kind: "failed",
        failure: {
          kind: "storefront",
          message: buyerClientError(session.error),
        },
      });
      return;
    }
    const catalog = await this.client.readCatalog(
      config.merchantId,
      config.storefrontId,
      session.value.token,
    );
    if (!catalog.ok) {
      this.setState({
        kind: "failed",
        failure: {
          kind: "storefront",
          message: buyerClientError(catalog.error),
        },
      });
      return;
    }
    if (
      catalog.value.storefront.storefrontId !== config.storefrontId ||
      catalog.value.storefront.fulfillment !== configurationFulfillment(config)
    ) {
      this.setState({
        kind: "failed",
        failure: {
          kind: "storefront",
          message: "This storefront configuration is unavailable.",
        },
      });
      return;
    }
    if (
      !profileAllowsFulfillment(
        session.value,
        catalog.value.storefront.fulfillment,
      )
    ) {
      this.setState({
        kind: "failed",
        failure: {
          kind: "storefront",
          message:
            "This checkout profile does not allow this storefront's fulfillment.",
        },
      });
      return;
    }
    this.applySessionPresentation(session.value);
    this.chooseMenuLanguage(catalog.value);
    const context: BuyerContext = {
      session: session.value,
      catalog: catalog.value,
      runId: newRunId(),
      basket:
        kept === undefined
          ? initialBasket(config, catalog.value)
          : restoredBasket(
              config,
              catalog.value,
              storedBasket(kept),
              buyerContactPolicy(session.value),
            ),
      cart: { kind: "absent" },
    };
    saveStoredCheckoutContext(config, context);
    this.setState({
      kind: "catalog",
      context,
      continuation: { kind: "new" },
      feedback: { kind: "none" },
    });
  },

  async recoverBuyerContext(
    this: StorefrontApp,
    config: StorefrontConfiguration,
  ): Promise<BuyerContextRecovery> {
    const stored = readStoredCheckoutRecovery(config);
    if (stored === undefined) return { kind: "new_session" };
    this.applySessionPresentation(stored.session);
    const catalog = await this.client.readCatalog(
      config.merchantId,
      config.storefrontId,
      stored.session.token,
    );
    if (!catalog.ok) {
      if (isUnavailableBuyerSession(catalog.error)) {
        clearStoredCheckoutContext(config);
        return { kind: "new_session" };
      }
      return { kind: "failed", message: buyerClientError(catalog.error) };
    }
    if (
      catalog.value.storefront.storefrontId !== config.storefrontId ||
      catalog.value.storefront.fulfillment !== configurationFulfillment(config)
    ) {
      clearStoredCheckoutContext(config);
      return { kind: "new_session" };
    }
    if (
      !profileAllowsFulfillment(
        stored.session,
        catalog.value.storefront.fulfillment,
      )
    ) {
      return {
        kind: "failed",
        message:
          "This checkout profile does not allow this storefront's fulfillment.",
      };
    }
    this.chooseMenuLanguage(catalog.value);
    if (stored.cart.kind === "submitted") {
      return this.recoverSubmittedCheckout(
        config,
        stored,
        catalog.value,
        stored.cart,
      );
    }
    let cart: BuyerCartState = { kind: "absent" };
    if (stored.cart.kind === "active") {
      const recoveredCart = await this.client.readCart(
        config.merchantId,
        config.storefrontId,
        stored.cart.cartId,
        stored.session.token,
      );
      if (!recoveredCart.ok && isUnavailableBuyerSession(recoveredCart.error)) {
        clearStoredCheckoutContext(config);
        return { kind: "new_session" };
      }
      if (!recoveredCart.ok && !isMissingBuyerCart(recoveredCart.error)) {
        return {
          kind: "failed",
          message: buyerClientError(recoveredCart.error),
        };
      }
      if (recoveredCart.ok) {
        if (recoveredCart.value.state === "submitted") {
          const submitted = submittedCartForSession(
            recoveredCart.value,
            stored.session,
            configurationFulfillment(config),
            stored.cart.cartId,
            stored.cart.revision,
          );
          if (submitted === undefined) {
            clearStoredCheckoutContext(config);
            return { kind: "new_session" };
          }
          return this.recoverSubmittedCheckout(
            config,
            stored,
            catalog.value,
            submitted,
          );
        }
        const active = activeCartForSession(
          recoveredCart.value,
          stored.session,
          configurationFulfillment(config),
          stored.cart.cartId,
          stored.cart.revision,
        );
        if (active !== undefined) cart = { kind: "active", cart: active };
      }
    }
    const context: BuyerContext = {
      session: stored.session,
      catalog: catalog.value,
      runId: stored.operationId,
      basket: restoredBasket(
        config,
        catalog.value,
        stored.basket,
        buyerContactPolicy(stored.session),
      ),
      cart,
    };
    saveStoredCheckoutContext(config, context);
    return { kind: "recovered", context };
  },

  async recoverSubmittedCheckout(
    this: StorefrontApp,
    config: StorefrontConfiguration,
    stored: StoredCheckoutRecovery,
    catalog: CommerceBuyerCatalogV1,
    cart: Variant<BuyerCartState, "submitted">,
  ): Promise<BuyerContextRecovery> {
    const checkout = await this.client.readCheckout(
      config.merchantId,
      config.storefrontId,
      cart.checkoutId,
      stored.session.token,
    );
    if (!checkout.ok) {
      if (
        isUnavailableBuyerSession(checkout.error) ||
        isMissingBuyerCheckout(checkout.error)
      ) {
        const placed = await this.client.readCheckoutPayment(
          config.merchantId,
          config.storefrontId,
          cart.checkoutId,
          stored.session.token,
        );
        if (placed.ok && placed.value.state === "placed")
          return {
            kind: "recovered_order",
            checkoutId: cart.checkoutId,
            token: placed.value.orderRecovery.token,
          };
        clearStoredCheckoutContext(config);
        return { kind: "new_session" };
      }
      return { kind: "failed", message: buyerClientError(checkout.error) };
    }
    const quote = checkout.value.checkout;
    if (quote.checkoutId !== cart.checkoutId) {
      clearStoredCheckoutContext(config);
      return { kind: "new_session" };
    }
    const context: BuyerContext = {
      session: stored.session,
      catalog,
      runId: stored.operationId,
      basket: restoredBasket(
        config,
        catalog,
        stored.basket,
        buyerContactPolicy(stored.session),
      ),
      cart,
    };
    if (
      (config.kind === "cafe" &&
        quote.schemaVersion !== "commerce.buyer-quoted-checkout.v1") ||
      (config.kind === "shipping" &&
        quote.schemaVersion !== "commerce.buyer-quoted-shipping-checkout.v1")
    ) {
      clearStoredCheckoutContext(config);
      return { kind: "new_session" };
    }
    saveStoredCheckoutContext(config, context);
    if (checkout.value.progress.state === "quoted") {
      return quote.schemaVersion === "commerce.buyer-quoted-checkout.v1"
        ? { kind: "recovered_pickup_quote", context, quote }
        : { kind: "recovered_shipping_quote", context, quote };
    }
    const pickup = quote.schemaVersion === "commerce.buyer-quoted-checkout.v1";
    const payment = await this.client.readCheckoutPayment(
      config.merchantId,
      config.storefrontId,
      quote.checkoutId,
      context.session.token,
    );
    if (!payment.ok)
      return { kind: "failed", message: buyerClientError(payment.error) };
    // The frame shows each payment that it can take, at the point where the
    // buyer left it.
    if (!waitsForSquareCard(payment.value)) {
      const squareCard = squareTakesCard(payment.value);
      const collection = { kind: "frame", squareCard } as const;
      return pickup
        ? { kind: "recovered_pickup_payment", context, quote, collection }
        : { kind: "recovered_shipping_payment", context, quote, collection };
    }
    return this.recoverSquareCard(
      context,
      quote,
      checkout.value.progress.payment,
    );
  },

  /** Square's card after a reload: the fields again, or a question to Square. */
  recoverSquareCard(
    this: StorefrontApp,
    context: BuyerContext,
    quote: QuotedCheckout,
    payment: CommerceBuyerCheckoutPaymentProgressV1,
  ): BuyerContextRecovery {
    const checkAgain = (reconcileAfter: string): BuyerContextRecovery =>
      quote.schemaVersion === "commerce.buyer-quoted-checkout.v1"
        ? {
            kind: "recovered_pickup_indeterminate",
            context,
            quote,
            reconcileAfter,
          }
        : {
            kind: "recovered_shipping_indeterminate",
            context,
            quote,
            reconcileAfter,
          };
    switch (payment.state) {
      case "pending":
        return { kind: "recovered_square_card", context, quote };
      case "captured":
        return checkAgain(new Date().toISOString());
      case "declined":
        return {
          kind: "recovered_declined",
          context,
          reasonCode: payment.reasonCode,
        };
      case "processing":
      case "indeterminate":
        return checkAgain(payment.reconcileAfter);
      default:
        return assertNever(payment, "Unhandled storefront state");
    }
  },
};
