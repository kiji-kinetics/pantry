import type {
  CommerceBuyerCheckoutPaymentV1,
  CommercePaymentClientConfirmationV1,
} from "@purin-labs/commerce-client";
import type { CheckoutResult } from "@purin-labs/checkout/client";
import { assertNever } from "@purin-labs/std";
import {
  PAYMENT_UNAVAILABLE,
  buyerClientError,
  isQuoteExpiredError,
  paymentSessionError,
} from "./checkout-errors.ts";
import type { CafeLanguage } from "./checkout-errors.ts";
import type { StorefrontApp } from "./storefront.tsx";
import type {
  BuyerContext,
  Feedback,
  PaymentCollection,
  QuotedCheckout,
  StorefrontState,
} from "./storefront-types.ts";
import {
  createOrderAccess,
  newRunId,
  quoteHasExpired,
} from "./shipping-address.ts";
import { configurationFulfillment, formatDate } from "./order-presentation.ts";
import {
  clearStoredCheckoutContext,
  pickupReceipt,
  saveOrderReceipt,
  saveOrderStatusUrl,
  saveStoredCheckoutContext,
  shippingReceipt,
} from "./checkout-recovery.ts";

const FRAME_UNAVAILABLE: Readonly<Record<CafeLanguage, string>> = {
  en: "The payment page did not open. Try again.",
  ja: "お支払い画面を開けませんでした。もう一度お試しください。",
};

const CHECK_OUT_AGAIN: Readonly<Record<CafeLanguage, string>> = {
  en: "This quote expired. Check out again.",
  ja: "見積もりの有効期限が切れました。もう一度ご注文手続きをしてください。",
};

/** Square takes the card of this checkout, and the frame cannot hold it. */
export function squareTakesCard(
  payment: CommerceBuyerCheckoutPaymentV1,
): boolean {
  return (
    (payment.state === "open" || payment.state === "paying") &&
    payment.methods.some(
      ({ method, provider }) =>
        method === "card" && provider === "square_online",
    )
  );
}

function payingState(
  context: BuyerContext,
  quote: QuotedCheckout,
): StorefrontState {
  return quote.schemaVersion === "commerce.buyer-quoted-checkout.v1"
    ? { kind: "paying_pickup", context, quote }
    : { kind: "paying_shipping", context, quote };
}

function paymentState(
  context: BuyerContext,
  quote: QuotedCheckout,
  collection: PaymentCollection,
): StorefrontState {
  return quote.schemaVersion === "commerce.buyer-quoted-checkout.v1"
    ? { kind: "payment_pickup", context, quote, collection }
    : { kind: "payment_shipping", context, quote, collection };
}

export const storefrontPayment = {
  /** The payment step of a quote: the payment frame, or Square's card. */
  async openPayment(
    this: StorefrontApp,
    context: BuyerContext,
    quote: QuotedCheckout,
  ): Promise<void> {
    const config = this.props.config;
    this.setState(payingState(context, quote));
    saveOrderReceipt(
      quote.schemaVersion === "commerce.buyer-quoted-checkout.v1"
        ? pickupReceipt(quote, context, config, this.cafeLanguage)
        : shippingReceipt(quote, context),
    );
    const payment = await this.client.readCheckoutPayment(
      config.merchantId,
      config.storefrontId,
      quote.checkoutId,
      context.session.token,
    );
    if (!payment.ok) {
      this.restoreQuote(context, quote, buyerClientError(payment.error));
      return;
    }
    switch (payment.value.state) {
      case "placed":
        await this.readPlacedOrder(
          context,
          quote,
          payment.value.orderRecovery.token,
        );
        return;
      case "ended":
        // The frame says why, also that the shop has the buyer's money.
        this.setState(
          paymentState(context, quote, { kind: "frame", squareCard: false }),
        );
        return;
      case "open":
      case "paying": {
        const { methods } = payment.value;
        const squareCard = squareTakesCard(payment.value);
        if (methods.length === 0)
          this.restoreQuote(
            context,
            quote,
            PAYMENT_UNAVAILABLE[this.cafeLanguage],
          );
        else if (squareCard && methods.length === 1)
          await this.startSquareCard(context, quote);
        else
          this.setState(
            paymentState(context, quote, { kind: "frame", squareCard }),
          );
        return;
      }
      default:
        return assertNever(payment.value, "Unhandled storefront state");
    }
  },

  /** How the payment frame ended. Only the engine's answer is an order. */
  async finishPayment(
    this: StorefrontApp,
    result: CheckoutResult,
  ): Promise<void> {
    const current = this.state;
    if (
      current.kind !== "payment_pickup" &&
      current.kind !== "payment_shipping"
    )
      return;
    const { context, quote } = current;
    if (result.kind === "paid") {
      this.setState(payingState(context, quote));
      await this.readPlacedOrder(context, quote, result.order.recoveryToken);
      return;
    }
    // The frame keeps its message while the buyer or the shop must act.
    if (result.kind !== "failed") return;
    switch (result.reason) {
      case "payment_received":
        return;
      case "declined":
        this.setState({
          kind: "declined",
          context,
          reasonCode: "payment_declined",
        });
        return;
      case "expired": {
        const fresh = await this.readQuote(context, quote);
        if (fresh === undefined)
          this.restartOrder(context, {
            kind: "notice",
            message: CHECK_OUT_AGAIN[this.cafeLanguage],
          });
        else this.restoreQuote(context, fresh, null, true);
        return;
      }
      case "unavailable":
        this.restoreQuote(context, quote, FRAME_UNAVAILABLE[this.cafeLanguage]);
        return;
      default:
        return assertNever(result.reason, "Unhandled payment result");
    }
  },

  /** The buyer edits the order. A payment that is not paid ends first. */
  async leavePayment(this: StorefrontApp): Promise<void> {
    const current = this.state;
    if (
      current.kind !== "payment_pickup" &&
      current.kind !== "payment_shipping"
    )
      return;
    const config = this.props.config;
    const { context, quote } = current;
    this.setState({ kind: "quoting", context });
    const address = [
      config.merchantId,
      config.storefrontId,
      quote.checkoutId,
      context.session.token,
    ] as const;
    const payment = await this.client.readCheckoutPayment(...address);
    if (!payment.ok) {
      this.restoreQuote(context, quote, buyerClientError(payment.error));
      return;
    }
    if (payment.value.state === "placed") {
      await this.readPlacedOrder(
        context,
        quote,
        payment.value.orderRecovery.token,
      );
      return;
    }
    if (payment.value.state === "paying") {
      const ended = await this.client.cancelPayment(...address, {
        schemaVersion: "commerce.cancel-buyer-payment.v1",
        paymentAttemptId: payment.value.paymentAttemptId,
      });
      if (!ended.ok || ended.value.state === "unavailable") {
        this.restoreQuote(
          context,
          quote,
          ended.ok
            ? FRAME_UNAVAILABLE[this.cafeLanguage]
            : buyerClientError(ended.error),
        );
        return;
      }
      if (ended.value.state === "placed") {
        await this.openPayment(context, quote);
        return;
      }
    }
    const fresh = await this.readQuote(context, quote);
    if (fresh === undefined) {
      this.restartOrder(context, { kind: "none" });
      return;
    }
    this.setState({
      kind: "catalog",
      context,
      continuation:
        fresh.schemaVersion === "commerce.buyer-quoted-checkout.v1"
          ? { kind: "pickup", quote: fresh }
          : { kind: "shipping", quote: fresh },
      feedback: { kind: "none" },
    });
  },

  /** The buyer takes Square's card after another method of the frame. */
  async openSquareCard(this: StorefrontApp): Promise<void> {
    const current = this.state;
    if (
      current.kind !== "payment_pickup" &&
      current.kind !== "payment_shipping"
    )
      return;
    const { context, quote } = current;
    this.setState(payingState(context, quote));
    // A method that ended in the frame gave the quote a new revision.
    const fresh = await this.readQuote(context, quote);
    await this.startSquareCard(context, fresh ?? quote);
  },

  async startSquareCard(
    this: StorefrontApp,
    context: BuyerContext,
    quote: QuotedCheckout,
  ): Promise<void> {
    const config = this.props.config;
    const result = await this.client.createPaymentSession(
      config.merchantId,
      config.storefrontId,
      quote.checkoutId,
      context.session.token,
      {
        schemaVersion: "commerce.create-buyer-payment-session.v1",
        idempotencyKey: `${context.runId}_payment`,
        checkoutRevision: quote.revision,
        quoteDigest: quote.quote.quoteDigest,
        returnUrl: window.location.href,
        method: "card",
      },
    );
    if (!result.ok) {
      const expired = isQuoteExpiredError(result.error);
      this.restoreQuote(
        context,
        quote,
        expired ? null : paymentSessionError(result.error, this.cafeLanguage),
        expired,
      );
      return;
    }
    const session =
      result.value.state === "ready" ? result.value.session : null;
    if (
      session?.kind !== "embedded_public_session" ||
      session.publicConfiguration.provider !== "square_online"
    ) {
      this.restoreQuote(
        context,
        quote,
        result.value.state === "unavailable"
          ? `Payment collection is temporarily unavailable. Try again after ${formatDate(result.value.retryAfter, config.kind, this.cafeLanguage)}.`
          : PAYMENT_UNAVAILABLE[this.cafeLanguage],
      );
      return;
    }
    this.setState(
      paymentState(context, quote, {
        kind: "square",
        configuration: session.publicConfiguration,
      }),
    );
  },

  /** Sends what Square's fields gave, or asks again about that payment. */
  async reconcilePayment(
    this: StorefrontApp,
    context: BuyerContext,
    quote: QuotedCheckout,
    confirmation: CommercePaymentClientConfirmationV1,
  ): Promise<void> {
    const config = this.props.config;
    this.setState(payingState(context, quote));
    const result = await this.client.reconcilePayment(
      config.merchantId,
      config.storefrontId,
      quote.checkoutId,
      context.session.token,
      {
        schemaVersion: "commerce.reconcile-buyer-payment.v1",
        idempotencyKey: `${context.runId}_payment`,
        checkoutRevision: quote.revision,
        quoteDigest: quote.quote.quoteDigest,
        confirmation,
      },
    );
    if (!result.ok) {
      const expired = isQuoteExpiredError(result.error);
      this.restoreQuote(
        context,
        quote,
        expired ? null : buyerClientError(result.error),
        expired,
      );
      return;
    }
    switch (result.value.state) {
      case "declined":
        this.setState({
          kind: "declined",
          context,
          reasonCode: result.value.reasonCode,
        });
        return;
      case "processing":
      case "indeterminate": {
        const { reconcileAfter } = result.value;
        this.setState(
          quote.schemaVersion === "commerce.buyer-quoted-checkout.v1"
            ? { kind: "indeterminate_pickup", context, quote, reconcileAfter }
            : {
                kind: "indeterminate_shipping",
                context,
                quote,
                reconcileAfter,
              },
        );
        return;
      }
      case "placed":
        await this.readPlacedOrder(
          context,
          quote,
          result.value.orderRecovery.token,
        );
        return;
      default:
        return assertNever(result.value, "Unhandled storefront state");
    }
  },

  /** The quote of the checkout as the engine has it, if it can be paid. */
  async readQuote(
    this: StorefrontApp,
    context: BuyerContext,
    quote: QuotedCheckout,
  ): Promise<QuotedCheckout | undefined> {
    const config = this.props.config;
    const read = await this.client.readCheckout(
      config.merchantId,
      config.storefrontId,
      quote.checkoutId,
      context.session.token,
    );
    return read.ok && read.value.progress.state === "quoted"
      ? read.value.checkout
      : undefined;
  },

  restoreQuote(
    this: StorefrontApp,
    context: BuyerContext,
    quote: QuotedCheckout,
    message: string | null,
    expired: boolean = quoteHasExpired(quote),
  ): void {
    const feedback: Feedback =
      message === null ? { kind: "none" } : { kind: "error", message };
    this.setState(
      quote.schemaVersion === "commerce.buyer-quoted-checkout.v1"
        ? { kind: "pickup_quote", context, quote, expired, feedback }
        : { kind: "shipping_quote", context, quote, expired, feedback },
    );
  },

  /** The basket stays; checking out again quotes it on a new checkout. */
  restartOrder(
    this: StorefrontApp,
    current: BuyerContext,
    feedback: Feedback,
  ): void {
    const context: BuyerContext = {
      ...current,
      runId: newRunId(),
      cart: { kind: "absent" },
    };
    saveStoredCheckoutContext(this.props.config, context);
    this.setState({
      kind: "catalog",
      context,
      continuation: { kind: "new" },
      feedback,
    });
  },

  async readPlacedOrder(
    this: StorefrontApp,
    context: BuyerContext,
    quote: QuotedCheckout,
    token: string,
  ): Promise<void> {
    const config = this.props.config;
    const access = createOrderAccess(quote.checkoutId, token);
    const result = await this.client.recoverOrder(
      config.merchantId,
      config.storefrontId,
      quote.checkoutId,
      access.token,
    );
    if (
      !result.ok ||
      result.value.fulfillment !== configurationFulfillment(config)
    ) {
      this.restoreQuote(
        context,
        quote,
        result.ok
          ? "The order response did not match this storefront."
          : buyerClientError(result.error),
      );
      return;
    }
    window.history.replaceState(null, "", access.returnUrl);
    saveOrderStatusUrl(config, access.returnUrl);
    clearStoredCheckoutContext(config);
    this.showOrder(access, result.value);
  },
};
