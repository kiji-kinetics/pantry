import type {
  CommerceBuyerCartLineV1,
  CommerceBuyerOrderV1,
  CommerceBuyerQuotedShippingCheckoutV1,
  CommerceBuyerShippingAddressAcceptanceV1,
  CommerceClientError,
} from "@kiji-kinetics/commerce-client";
import { japanPostalCode } from "@kiji-kinetics/checkout/postal-codes";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import {
  buyerClientError,
  discountCodeError,
  isQuoteExpiredError,
  shippingCheckoutError,
} from "./checkout-errors.ts";
import {
  CHECKOUT_FIELD_COPY,
  CHECKOUT_PAGE_COPY,
  GIFT_COPY,
} from "./checkout-copy.ts";
import { shopClosedError, shopHoursNotice } from "./shop-hours-status.ts";
import type { StorefrontApp } from "./storefront.tsx";
import {
  deliveryDateError,
  deliveryService,
  sameCarrierService,
} from "./delivery-date.tsx";
import {
  giftOfNewCheckout,
  giftOfRefresh,
  isGiftRefusal,
  offerAfterRefusal,
  offeredGift,
} from "./gift.tsx";
import { pickupTimeError } from "./order-ahead.tsx";
import type {
  BuyerBasket,
  BuyerContext,
  BuyerOrderAccess,
  CafeSelection,
  Feedback,
  PreparedBuyerCart,
  QuotedCheckout,
  ShippingAddressCorrectionContinuation,
  ShippingAddressDraft,
  StorefrontState,
} from "./storefront-types.ts";
import {
  cafeCheckoutLines,
  cafeSelection,
  shippingBasketCartLines,
  shippingBasketCheckoutLines,
  shippingSelection,
  shippingServiceSelection,
} from "./storefront-basket.tsx";
import {
  newRunId,
  normalizedBuyerContact,
  normalizedShippingAddress,
  quoteHasExpired,
  shippingAddressForCountry,
} from "./shipping-address.ts";
import {
  buyerContactPolicy,
  configurationFulfillment,
} from "./order-presentation.ts";
import {
  activeCartForSession,
  contextWithSubmittedCart,
  sameBuyerCartLines,
  saveStoredCheckoutContext,
} from "./checkout-recovery.ts";

/** The buyer's request with another basket. */
function withBasket(context: BuyerContext, basket: BuyerBasket): BuyerContext {
  // Another request needs another idempotency key.
  return { ...context, basket, runId: newRunId() };
}

/** The buyer's request with this code, or with none. */
function withDiscountCode(
  context: BuyerContext,
  discountCode: string | undefined,
): BuyerContext {
  return withBasket(context, { ...context.basket, discountCode });
}

/** A refresh names the buyer's code, or that there is none. */
function refreshedCodes({
  basket,
}: BuyerContext): Readonly<{ discountCodes: readonly string[] }> {
  return {
    discountCodes:
      basket.discountCode === undefined ? [] : [basket.discountCode],
  };
}

/** A new checkout names the buyer's code only when there is one. */
function newCodes({
  basket,
}: BuyerContext): Readonly<{ discountCodes?: readonly string[] }> {
  return basket.discountCode === undefined
    ? {}
    : { discountCodes: [basket.discountCode] };
}

export const storefrontCheckoutFlow = {
  /**
   * Reads the delivery dates of the carrier service that the open form shows:
   * once for each service, and again after each step, because a day can fill.
   * A failure leaves the last answer of the service.
   */
  async loadDeliveryDates(this: StorefrontApp): Promise<void> {
    const { state } = this;
    const context =
      state.kind === "catalog" && this.checkoutOpen ? state.context : undefined;
    const service =
      context === undefined ? undefined : deliveryService(context.basket);
    if (sameCarrierService(service, this.deliveryDatesAsked)) return;
    this.deliveryDatesAsked = service;
    if (context === undefined || service === undefined) return;
    const { merchantId, storefrontId } = this.props.config;
    const dates = await this.client.readDeliveryDates(
      merchantId,
      storefrontId,
      context.session.token,
      service,
    );
    if (!dates.ok || this.deliveryDatesAsked !== service) return;
    this.deliveryDates = { service, dates: dates.value };
    this.forceUpdate();
  },

  /** A refused delivery date: back to the form, where the buyer sees why. */
  refusedDelivery(
    this: StorefrontApp,
    context: BuyerContext,
    error: CommerceClientError,
    continuation: Variant<StorefrontState, "catalog">["continuation"],
  ): Variant<StorefrontState, "catalog"> | undefined {
    const message = deliveryDateError(
      error,
      this.heldDelivery(context),
      this.cafeLanguage,
    );
    return message === undefined
      ? undefined
      : {
          kind: "catalog",
          context,
          continuation,
          feedback: { kind: "error", message },
        };
  },

  /**
   * A refused gift: back to the form with the reason, and without the part
   * that the shop does not take. That is the noshi of a gift that has one,
   * else the gift. The page offers that part no more.
   */
  refusedGift(
    this: StorefrontApp,
    context: BuyerContext,
    error: CommerceClientError,
    continuation: Variant<StorefrontState, "catalog">["continuation"],
  ): Variant<StorefrontState, "catalog"> | undefined {
    const refused = this.giftDraft(context);
    if (refused === undefined || !isGiftRefusal(error)) return undefined;
    this.giftLimit = offerAfterRefusal(refused);
    const copy = GIFT_COPY[this.cafeLanguage];
    const next = withBasket(context, {
      ...context.basket,
      gift: offeredGift(this.giftLimit, refused),
    });
    saveStoredCheckoutContext(this.props.config, next);
    return {
      kind: "catalog",
      context: next,
      continuation,
      feedback: {
        kind: "error",
        message: refused.noshi === null ? copy.giftRefused : copy.noshiRefused,
      },
    };
  },

  /**
   * Applies or removes the buyer's discount code. A quote is priced again at
   * once, so a payment that is open and not paid ends first. Without a quote,
   * the engine checks the code at the next step.
   */
  async changeDiscountCode(
    this: StorefrontApp,
    code: string | undefined,
  ): Promise<void> {
    const current = this.state;
    if (current.kind === "catalog") {
      this.updateBasket(current, {
        ...current.context.basket,
        discountCode: code,
      });
      return;
    }
    if (
      current.kind !== "pickup_quote" &&
      current.kind !== "shipping_quote" &&
      current.kind !== "payment_pickup" &&
      current.kind !== "payment_shipping"
    )
      return;
    if (this.checkoutHolds()) return;
    const context = withDiscountCode(current.context, code);
    let { quote } = current;
    this.cancelQuoteTimer();
    this.setState({ kind: "quoting", context: current.context });
    if (
      current.kind === "payment_pickup" ||
      current.kind === "payment_shipping"
    ) {
      if (!(await this.endPayment(current.context, quote))) return;
      const fresh = await this.readQuote(current.context, quote);
      if (fresh === undefined) {
        this.restartOrder(context, { kind: "none" });
        return;
      }
      quote = fresh;
    }
    saveStoredCheckoutContext(this.props.config, context);
    const expired = quoteHasExpired(quote);
    const feedback: Feedback = { kind: "none" };
    if (quote.schemaVersion === "commerce.buyer-quoted-checkout.v1")
      await this.refreshPickupQuote({
        kind: "pickup_quote",
        context,
        quote,
        expired,
        feedback,
      });
    else
      await this.refreshShippingQuote({
        kind: "shipping_quote",
        context,
        quote,
        expired,
        feedback,
      });
  },

  /**
   * After a refused discount code: the buyer's request without the code, and
   * the reason. Undefined: the engine refused something else.
   */
  withoutRefusedCode(
    this: StorefrontApp,
    context: BuyerContext,
    error: CommerceClientError,
  ): Readonly<{ context: BuyerContext; feedback: Feedback }> | undefined {
    const message = discountCodeError(
      error,
      context.basket.discountCode,
      this.cafeLanguage,
    );
    if (message === undefined) return undefined;
    const next = withDiscountCode(context, undefined);
    saveStoredCheckoutContext(this.props.config, next);
    return { context: next, feedback: { kind: "error", message } };
  },

  async refreshPickupQuote(
    this: StorefrontApp,
    current: Variant<StorefrontState, "pickup_quote">,
  ): Promise<void> {
    const config = this.props.config;
    if (config.kind !== "cafe" || current.context.basket.kind !== "cafe")
      return;
    const selection = cafeSelection(
      current.context.catalog,
      config,
      this.cafeLanguage,
    );
    if (!selection.ok) {
      this.setState({
        ...current,
        feedback: { kind: "error", message: selection.message },
      });
      return;
    }
    this.setState({ kind: "quoting", context: current.context });
    const result = await this.client.refreshPickupCheckout(
      config.merchantId,
      config.storefrontId,
      current.quote.checkoutId,
      current.context.session.token,
      {
        schemaVersion: "commerce.refresh-buyer-pickup-checkout.v1",
        idempotencyKey: `${newRunId()}_checkout`,
        checkoutRevision: current.quote.revision,
        quoteDigest: current.quote.quote.quoteDigest,
        lines: cafeCheckoutLines(current.context.basket, selection.value),
        // The page names the time only when it knows what the shop offers;
        // else the quote keeps the time that it has.
        ...(this.pickupTimes?.state === "open"
          ? { pickupAt: this.heldPickupAt(current.context) ?? null }
          : {}),
        ...refreshedCodes(current.context),
        ...giftOfRefresh(this.giftDesign(), this.giftDraft(current.context)),
      },
    );
    if (!result.ok) {
      // Back to the form, where the buyer chooses another time or sees the
      // gift without the part that the shop refused.
      const form = {
        kind: "catalog",
        context: current.context,
        continuation: { kind: "pickup", quote: current.quote },
      } as const;
      const refusedTime = pickupTimeError(result.error, this.cafeLanguage);
      const refused =
        refusedTime === undefined
          ? this.refusedGift(current.context, result.error, form.continuation)
          : {
              ...form,
              feedback: { kind: "error", message: refusedTime } as const,
            };
      if (refused !== undefined) {
        this.setState(refused);
        return;
      }
      if (isQuoteExpiredError(result.error)) {
        this.setState({
          ...current,
          expired: true,
          feedback: { kind: "none" },
        });
        return;
      }
      this.setState({
        ...current,
        feedback: {
          kind: "error",
          message: buyerClientError(result.error),
        },
        // The quote on the engine stays as it was, without the refused code.
        ...this.withoutRefusedCode(current.context, result.error),
      });
      return;
    }
    await this.openPayment(current.context, result.value);
  },

  async refreshShippingQuote(
    this: StorefrontApp,
    current: Variant<StorefrontState, "shipping_quote">,
  ): Promise<void> {
    const config = this.props.config;
    if (
      config.kind !== "shipping" ||
      current.context.basket.kind !== "shipping"
    )
      return;
    const selection = shippingSelection(
      current.context.catalog,
      current.context.basket,
    );
    if (!selection.ok) {
      this.setState({
        ...current,
        feedback: { kind: "error", message: selection.message },
      });
      return;
    }
    await this.validateShippingAddress(current.context, {
      kind: "refresh",
      quote: current.quote,
      operationId: newRunId(),
    });
  },

  async submitShippingRefresh(
    this: StorefrontApp,
    context: BuyerContext,
    quote: CommerceBuyerQuotedShippingCheckoutV1,
    operationId: string,
    address: ShippingAddressDraft,
    acceptance: CommerceBuyerShippingAddressAcceptanceV1,
  ): Promise<void> {
    const config = this.props.config;
    if (config.kind !== "shipping" || context.basket.kind !== "shipping")
      return;
    const selection = shippingSelection(context.catalog, context.basket);
    const serviceSelection = shippingServiceSelection(
      context.catalog,
      context.basket,
    );
    if (!selection.ok) {
      this.setState({
        kind: "catalog",
        context,
        continuation: { kind: "shipping", quote },
        feedback: { kind: "error", message: selection.message },
      });
      return;
    }
    if (!serviceSelection.ok) {
      this.setState({
        kind: "catalog",
        context,
        continuation: { kind: "shipping", quote },
        feedback: { kind: "error", message: serviceSelection.message },
      });
      return;
    }
    this.setState({ kind: "quoting", context });
    const delivery = this.heldDelivery(context);
    const result = await this.client.refreshShippingCheckout(
      config.merchantId,
      config.storefrontId,
      quote.checkoutId,
      context.session.token,
      {
        schemaVersion: "commerce.refresh-buyer-shipping-checkout.v1",
        idempotencyKey: `${operationId}_checkout`,
        checkoutRevision: quote.revision,
        quoteDigest: quote.quote.quoteDigest,
        lines: shippingBasketCheckoutLines(context.basket),
        shippingServiceCode: serviceSelection.value.service.code,
        shippingDestination: {
          kind: "provided_address",
          address: normalizedShippingAddress(address),
          acceptance,
        },
        // With no answer about the dates and no choice, the quote keeps its
        // own. Null: as soon as possible, also for a shop with no dates.
        ...(this.deliveryDatesOf(context) === undefined &&
        delivery === undefined
          ? {}
          : { delivery: delivery ?? null }),
        ...refreshedCodes(context),
        ...giftOfRefresh(this.giftDesign(), this.giftDraft(context)),
      },
    );
    if (!result.ok) {
      const continuation = { kind: "shipping", quote } as const;
      const refused =
        this.refusedDelivery(context, result.error, continuation) ??
        this.refusedGift(context, result.error, continuation);
      if (refused !== undefined) {
        this.setState(refused);
        return;
      }
      if (isQuoteExpiredError(result.error)) {
        this.setState({
          kind: "shipping_quote",
          context,
          quote,
          expired: true,
          feedback: { kind: "none" },
        });
        return;
      }
      this.setState({
        kind: "shipping_quote",
        context,
        quote,
        expired: quoteHasExpired(quote),
        feedback: {
          kind: "error",
          message: shippingCheckoutError(result.error),
        },
        ...this.withoutRefusedCode(context, result.error),
      });
      return;
    }
    await this.openPayment(context, result.value);
  },

  async submitCafeQuote(
    this: StorefrontApp,
    context: BuyerContext,
    selection: CafeSelection,
  ): Promise<void> {
    const config = this.props.config;
    if (config.kind !== "cafe") return;
    if (context.basket.kind !== "cafe") return;
    // Outside the shop's hours no cart and no checkout is sent (Plan 102),
    // unless the buyer chose a later pickup time (Plan 104): the engine
    // checks the hours at that time.
    const hours = shopHoursNotice(
      context.catalog.shopHours,
      Date.now(),
      this.cafeLanguage,
    );
    if (hours?.open === false && this.heldPickupAt(context) === undefined) {
      this.setState({
        kind: "catalog",
        context,
        continuation: { kind: "new" },
        feedback: { kind: "error", message: hours.text },
      });
      return;
    }
    this.setState({ kind: "quoting", context });
    const lines = cafeCheckoutLines(context.basket, selection);
    const prepared = await this.prepareBuyerCart(context, lines);
    if (!prepared.ok) {
      this.setState({
        kind: "catalog",
        context,
        continuation: { kind: "new" },
        feedback: { kind: "error", message: prepared.message },
      });
      return;
    }
    const pickupAt = this.heldPickupAt(prepared.context);
    const result = await this.client.createPickupCheckout(
      config.merchantId,
      config.storefrontId,
      prepared.context.session.token,
      {
        schemaVersion: "commerce.create-buyer-pickup-checkout.v1",
        idempotencyKey: `${prepared.context.runId}_checkout`,
        cartId: prepared.cart.cartId,
        cartRevision: prepared.cart.revision,
        buyer: {
          kind: "guest",
          contact: normalizedBuyerContact(
            prepared.context.basket.buyerContact,
            buyerContactPolicy(prepared.context.session),
          ),
        },
        ...(pickupAt === undefined ? {} : { pickupAt }),
        ...newCodes(prepared.context),
        ...giftOfNewCheckout(this.giftDraft(prepared.context)),
      },
    );
    if (!result.ok) {
      // The catalog state reads the pickup times again, so a full slot shows.
      this.setState({
        kind: "catalog",
        context: prepared.context,
        continuation: { kind: "new" },
        feedback: {
          kind: "error",
          message:
            pickupTimeError(result.error, this.cafeLanguage) ??
            shopClosedError(
              result.error,
              prepared.context.catalog.shopHours,
              Date.now(),
              this.cafeLanguage,
            ) ??
            buyerClientError(result.error),
        },
        ...this.withoutRefusedCode(prepared.context, result.error),
        ...this.refusedGift(prepared.context, result.error, { kind: "new" }),
      });
      return;
    }
    await this.openNewCheckout(prepared, result.value);
  },

  /** A new checkout takes the cart, and its payment opens. */
  async openNewCheckout(
    this: StorefrontApp,
    prepared: Extract<PreparedBuyerCart, { ok: true }>,
    quote: QuotedCheckout,
  ): Promise<void> {
    const context = contextWithSubmittedCart(
      prepared.context,
      prepared.cart,
      quote.checkoutId,
    );
    saveStoredCheckoutContext(this.props.config, context);
    await this.openPayment(context, quote);
  },

  async prepareBuyerCart(
    this: StorefrontApp,
    context: BuyerContext,
    lines: readonly CommerceBuyerCartLineV1[],
  ): Promise<PreparedBuyerCart> {
    const config = this.props.config;
    if (context.cart.kind === "submitted") {
      return { ok: false, message: "This cart has already been submitted." };
    }
    if (
      context.cart.kind === "active" &&
      sameBuyerCartLines(context.cart.cart.lines, lines)
    ) {
      return { ok: true, context, cart: context.cart.cart };
    }
    const result =
      context.cart.kind === "active"
        ? await this.client.replaceCart(
            config.merchantId,
            config.storefrontId,
            context.cart.cart.cartId,
            context.session.token,
            {
              schemaVersion: "commerce.replace-buyer-cart.v1",
              idempotencyKey: `${context.runId}_cart_replace`,
              cartRevision: context.cart.cart.revision,
              lines,
            },
          )
        : await this.client.createCart(
            config.merchantId,
            config.storefrontId,
            context.session.token,
            {
              schemaVersion: "commerce.create-buyer-cart.v1",
              idempotencyKey: `${context.runId}_cart_create`,
              lines,
            },
          );
    if (!result.ok)
      return { ok: false, message: buyerClientError(result.error) };
    const cart = activeCartForSession(
      result.value,
      context.session,
      configurationFulfillment(config),
      context.cart.kind === "active" ? context.cart.cart.cartId : undefined,
      context.cart.kind === "active" ? context.cart.cart.revision + 1 : 1,
    );
    const expectedRevision =
      context.cart.kind === "active" ? context.cart.cart.revision + 1 : 1;
    if (cart === undefined || cart.revision !== expectedRevision) {
      return {
        ok: false,
        message: "This cart is no longer available for checkout.",
      };
    }
    const nextContext: BuyerContext = {
      ...context,
      cart: { kind: "active", cart },
    };
    saveStoredCheckoutContext(config, nextContext);
    return { ok: true, context: nextContext, cart };
  },

  async validateShippingAddress(
    this: StorefrontApp,
    context: BuyerContext,
    continuation: ShippingAddressCorrectionContinuation,
  ): Promise<void> {
    const config = this.props.config;
    if (config.kind !== "shipping" || context.basket.kind !== "shipping")
      return;
    this.setState({ kind: "quoting", context });
    const result = await this.client.validateShippingAddress(
      config.merchantId,
      config.storefrontId,
      context.session.token,
      {
        schemaVersion: "commerce.validate-buyer-shipping-address.v1",
        idempotencyKey: `${continuation.operationId}_address_validation`,
        address: normalizedShippingAddress(context.basket.address),
      },
    );
    if (!result.ok) {
      this.restoreShippingCatalog(context, continuation, {
        kind: "error",
        message: buyerClientError(result.error),
      });
      return;
    }
    switch (result.value.state) {
      case "accepted": {
        const address = shippingAddressForCountry(
          result.value.address,
          context.basket.address.countryCode,
        );
        if (address === undefined) {
          this.restoreShippingCatalog(context, continuation, {
            kind: "error",
            message: CHECKOUT_FIELD_COPY[this.cafeLanguage].otherDestination,
          });
          return;
        }
        this.continueWithValidatedShippingAddress(
          context,
          continuation,
          address,
          {
            kind: "accepted_as_entered",
            addressValidationReference: result.value.validationReference,
          },
        );
        return;
      }
      case "correction_required":
        if (
          shippingAddressForCountry(
            result.value.proposedAddress,
            context.basket.address.countryCode,
          ) === undefined
        ) {
          this.restoreShippingCatalog(context, continuation, {
            kind: "error",
            message: CHECKOUT_FIELD_COPY[this.cafeLanguage].otherDestination,
          });
          return;
        }
        if (this.checkoutDesign().addressProblem === "ignore") {
          this.continueWithValidatedShippingAddress(
            context,
            continuation,
            context.basket.address,
            {
              kind: "accepted_as_entered",
              addressValidationReference: result.value.validationReference,
            },
          );
          return;
        }
        this.setState({
          kind: "shipping_address_correction",
          context,
          validation: result.value,
          continuation,
        });
        return;
      case "unserviceable":
        this.restoreShippingCatalog(context, continuation, {
          kind: "error",
          message: result.value.reason,
        });
        return;
      case "indeterminate":
        this.restoreShippingCatalog(context, continuation, {
          kind: "notice",
          message: CHECKOUT_FIELD_COPY[this.cafeLanguage].addressStillChecked,
        });
        return;
      default:
        return assertNever(result.value, "Unhandled storefront state");
    }
  },

  /**
   * Fills what the postal code of Japan says. It writes only in an empty
   * field, or over a name that an earlier code filled.
   */
  async fillFromPostalCode(
    this: StorefrontApp,
    postalCode: string,
  ): Promise<void> {
    const { merchantId, storefrontId } = this.props.config;
    const read = await this.client.readPostalCode(
      merchantId,
      storefrontId,
      postalCode,
    );
    const current = this.state;
    if (
      !read.ok ||
      current.kind !== "catalog" ||
      current.context.basket.kind !== "shipping"
    )
      return;
    const { basket } = current.context;
    const { address } = basket;
    // The buyer changed the code or the country meanwhile.
    if (
      address.countryCode !== "JP" ||
      japanPostalCode(address.postalCode) !== postalCode
    )
      return;
    const { places } = read.value;
    this.unknownPostalCode = places.length === 0 ? postalCode : null;
    const [place] = places;
    if (place === undefined || places.length > 1) {
      this.forceUpdate();
      return;
    }
    const filled = this.filledAddress;
    const fill = (
      field: "administrativeArea" | "locality" | "addressLine1",
      value: string,
    ) =>
      address[field].trim().length === 0 || address[field] === filled?.[field]
        ? value
        : address[field];
    const next = {
      administrativeArea: place.administrativeArea,
      locality: place.locality,
      addressLine1: place.towns.length === 1 ? (place.towns[0] ?? "") : "",
    };
    this.filledAddress = next;
    this.updateBasket(current, {
      ...basket,
      address: {
        ...address,
        administrativeArea: fill("administrativeArea", next.administrativeArea),
        locality: fill("locality", next.locality),
        addressLine1: fill("addressLine1", next.addressLine1),
      },
    });
  },

  continueWithValidatedShippingAddress(
    this: StorefrontApp,
    context: BuyerContext,
    continuation: ShippingAddressCorrectionContinuation,
    address: ShippingAddressDraft,
    acceptance: CommerceBuyerShippingAddressAcceptanceV1,
  ): void {
    if (context.basket.kind !== "shipping") return;
    const selectedAddress = shippingAddressForCountry(
      address,
      context.basket.address.countryCode,
    );
    if (selectedAddress === undefined) {
      this.restoreShippingCatalog(context, continuation, {
        kind: "error",
        message: CHECKOUT_FIELD_COPY[this.cafeLanguage].otherDestination,
      });
      return;
    }
    const nextContext: BuyerContext = {
      ...context,
      basket: {
        ...context.basket,
        address: normalizedShippingAddress(selectedAddress),
      },
    };
    saveStoredCheckoutContext(this.props.config, nextContext);
    switch (continuation.kind) {
      case "new":
        void this.submitShippingQuote(
          nextContext,
          continuation.operationId,
          selectedAddress,
          acceptance,
        );
        return;
      case "refresh":
        void this.submitShippingRefresh(
          nextContext,
          continuation.quote,
          continuation.operationId,
          selectedAddress,
          acceptance,
        );
        return;
      default:
        return assertNever(continuation, "Unhandled storefront state");
    }
  },

  restoreShippingCatalog(
    this: StorefrontApp,
    context: BuyerContext,
    continuation: ShippingAddressCorrectionContinuation,
    feedback: Feedback,
  ): void {
    this.setState({
      kind: "catalog",
      context,
      continuation:
        continuation.kind === "refresh"
          ? { kind: "shipping", quote: continuation.quote }
          : { kind: "new" },
      feedback,
    });
  },

  async submitShippingQuote(
    this: StorefrontApp,
    context: BuyerContext,
    operationId: string,
    address: ShippingAddressDraft,
    acceptance: CommerceBuyerShippingAddressAcceptanceV1,
  ): Promise<void> {
    const config = this.props.config;
    if (config.kind !== "shipping") return;
    if (context.basket.kind !== "shipping") return;
    const serviceSelection = shippingServiceSelection(
      context.catalog,
      context.basket,
    );
    const selection = shippingSelection(context.catalog, context.basket);
    if (!selection.ok) {
      this.setState({
        kind: "catalog",
        context,
        continuation: { kind: "new" },
        feedback: { kind: "error", message: selection.message },
      });
      return;
    }
    if (!serviceSelection.ok) {
      this.setState({
        kind: "catalog",
        context,
        continuation: { kind: "new" },
        feedback: { kind: "error", message: serviceSelection.message },
      });
      return;
    }
    this.setState({ kind: "quoting", context });
    const prepared = await this.prepareBuyerCart(
      context,
      shippingBasketCartLines(context.basket),
    );
    if (!prepared.ok) {
      this.setState({
        kind: "catalog",
        context,
        continuation: { kind: "new" },
        feedback: { kind: "error", message: prepared.message },
      });
      return;
    }
    const delivery = this.heldDelivery(prepared.context);
    const result = await this.client.createShippingCheckout(
      config.merchantId,
      config.storefrontId,
      prepared.context.session.token,
      {
        schemaVersion: "commerce.create-buyer-shipping-checkout.v1",
        idempotencyKey: `${operationId}_checkout`,
        cartId: prepared.cart.cartId,
        cartRevision: prepared.cart.revision,
        shippingServiceCode: serviceSelection.value.service.code,
        buyer: {
          kind: "guest",
          contact: normalizedBuyerContact(
            prepared.context.basket.buyerContact,
            buyerContactPolicy(prepared.context.session),
          ),
        },
        shippingDestination: {
          kind: "provided_address",
          address: normalizedShippingAddress(address),
          acceptance,
        },
        ...(delivery === undefined ? {} : { delivery }),
        ...newCodes(prepared.context),
        ...giftOfNewCheckout(this.giftDraft(prepared.context)),
      },
    );
    if (!result.ok) {
      this.setState({
        kind: "catalog",
        context: prepared.context,
        continuation: { kind: "new" },
        feedback: {
          kind: "error",
          message: shippingCheckoutError(result.error),
        },
        ...this.withoutRefusedCode(prepared.context, result.error),
        ...this.refusedDelivery(prepared.context, result.error, {
          kind: "new",
        }),
        ...this.refusedGift(prepared.context, result.error, { kind: "new" }),
      });
      return;
    }
    await this.openNewCheckout(prepared, result.value);
  },

  showOrder(
    this: StorefrontApp,
    access: BuyerOrderAccess,
    order: CommerceBuyerOrderV1,
  ): void {
    if (order.fulfillment === "pickup") {
      this.setState({
        kind: "pickup_order",
        access,
        order,
        feedback: { kind: "none" },
      });
      return;
    }
    this.setState({
      kind: "shipping_order",
      access,
      order,
      feedback: { kind: "none" },
    });
  },

  async writeOrderLink(
    this: StorefrontApp,
    current: Variant<StorefrontState, "pickup_order" | "shipping_order">,
  ): Promise<void> {
    try {
      await navigator.clipboard.writeText(current.access.returnUrl);
      const message = CHECKOUT_PAGE_COPY[this.cafeLanguage].linkCopied;
      this.setState({ ...current, feedback: { kind: "notice", message } });
    } catch {
      this.setState({
        ...current,
        feedback: {
          kind: "error",
          message:
            "Copying failed. Select the private link and copy it manually.",
        },
      });
    }
  },

  async pollOrder(
    this: StorefrontApp,
    current: Variant<StorefrontState, "pickup_order" | "shipping_order">,
  ): Promise<void> {
    const config = this.props.config;
    const result = await this.client.recoverOrder(
      config.merchantId,
      config.storefrontId,
      current.access.checkoutId,
      current.access.token,
    );
    if (!result.ok) {
      this.setState({
        ...current,
        feedback: { kind: "error", message: buyerClientError(result.error) },
      });
      return;
    }
    if (
      current.kind === "pickup_order" &&
      result.value.fulfillment === "pickup"
    ) {
      this.setState({
        ...current,
        order: { ...result.value, summary: current.order.summary },
        feedback: { kind: "none" },
      });
      return;
    }
    if (
      current.kind === "shipping_order" &&
      result.value.fulfillment === "shipping"
    ) {
      this.setState({
        ...current,
        order: { ...result.value, summary: current.order.summary },
        feedback: { kind: "none" },
      });
      return;
    }
    this.setState({
      ...current,
      feedback: {
        kind: "error",
        message: "The order response did not match this storefront.",
      },
    });
  },
};
