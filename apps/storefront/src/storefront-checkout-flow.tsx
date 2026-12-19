import type {
  CommerceBuyerCartLineV1,
  CommerceBuyerOrderV1,
  CommerceBuyerQuotedShippingCheckoutV1,
  CommerceBuyerShippingAddressAcceptanceV1,
} from "@kiji-kinetics/commerce-client";
import { japanPostalCode } from "@kiji-kinetics/checkout/postal-codes";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import {
  buyerClientError,
  isQuoteExpiredError,
  shippingCheckoutError,
} from "./checkout-errors.ts";
import { CHECKOUT_FIELD_COPY, CHECKOUT_PAGE_COPY } from "./checkout-copy.ts";
import { shopClosedError, shopHoursNotice } from "./shop-hours-status.ts";
import type { StorefrontApp } from "./storefront.tsx";
import { pickupTimeError } from "./order-ahead.tsx";
import type {
  BuyerContext,
  BuyerOrderAccess,
  CafeSelection,
  Feedback,
  PreparedBuyerCart,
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

export const storefrontCheckoutFlow = {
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
      },
    );
    if (!result.ok) {
      const refusedTime = pickupTimeError(result.error, this.cafeLanguage);
      if (refusedTime !== undefined) {
        // Back to the menu, where the buyer chooses another time.
        this.setState({
          kind: "catalog",
          context: current.context,
          continuation: { kind: "pickup", quote: current.quote },
          feedback: { kind: "error", message: refusedTime },
        });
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
      },
    );
    if (!result.ok) {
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
      });
      return;
    }
    const submittedContext = contextWithSubmittedCart(
      prepared.context,
      prepared.cart,
      result.value.checkoutId,
    );
    saveStoredCheckoutContext(config, submittedContext);
    await this.openPayment(submittedContext, result.value);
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
      });
      return;
    }
    const submittedContext = contextWithSubmittedCart(
      prepared.context,
      prepared.cart,
      result.value.checkoutId,
    );
    saveStoredCheckoutContext(config, submittedContext);
    await this.openPayment(submittedContext, result.value);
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
