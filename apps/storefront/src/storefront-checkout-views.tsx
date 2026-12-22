// The checkout page (Plan 170): which steps and which order the state of the
// storefront shows. checkout-page.tsx draws the parts.
import React from "react";
import { hasBlockNumber } from "@kiji-kinetics/checkout/postal-codes";
import { assertNever } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { StorefrontApp } from "./storefront.tsx";
import {
  CHECKOUT_FIELD_COPY,
  CHECKOUT_PAGE_COPY,
  GIFT_COPY,
} from "./checkout-copy.ts";
import {
  CheckoutAnswers,
  CheckoutOrder,
  CheckoutSection,
  CheckoutWait,
  DiscountCodeField,
  type CheckoutAnswer,
  type CheckoutReviewLine,
  type CheckoutTotals,
} from "./checkout-page.tsx";
import {
  DeliveryDateField,
  deliveryIsFull,
  deliveryTimeText,
} from "./delivery-date.tsx";
import { GiftDetails, GiftField } from "./gift.tsx";
import { PickupTimeField, shopServesNow } from "./order-ahead.tsx";
import {
  buyerContactPolicy,
  buyerPhoneIsRequired,
  buyerPhoneIsVisible,
  configurationFulfillment,
  formatDate,
  pickupMomentLabel,
} from "./order-presentation.ts";
import { PaymentView } from "./payment-view.tsx";
import {
  contactFieldError,
  normalizedShippingAddress,
  parseShippingCountry,
  shippingAddressForCountry,
  shippingAddressSummary,
  shippingCountryOptions,
  shippingFieldError,
  type ShippingAddressField,
} from "./shipping-address.ts";
import { shopHoursNotice } from "./shop-hours-status.ts";
import {
  cafeBasketReviewLines,
  cafeBasketTotal,
  cafeCheckoutReviewLines,
  cafeInterfaceCopy,
  cafeSelection,
  hasText,
  isAvailableShippingService,
  money,
  shippingBasketReviewLines,
  shippingBasketSubtotal,
  shippingCheckoutReviewLines,
  shippingCountryCopy,
  shippingCountryName,
  shippingSelection,
  shippingServicesForCountry,
} from "./storefront-basket.tsx";
import type {
  BuyerContext,
  QuotedCheckout,
  ShippingBasket,
  StorefrontState,
} from "./storefront-types.ts";
import {
  FeedbackView,
  FormField,
  QuoteCountdown,
  StatusView,
} from "./storefront-views.tsx";

/** The states of a checkout that is open: they all have the buyer's basket. */
type CheckoutState = Variant<
  StorefrontState,
  | "catalog"
  | "quoting"
  | "shipping_address_correction"
  | "pickup_quote"
  | "shipping_quote"
  | "paying_pickup"
  | "paying_shipping"
  | "payment_pickup"
  | "payment_shipping"
  | "declined"
  | "indeterminate_pickup"
  | "indeterminate_shipping"
>;

export const storefrontCheckoutViews = {
  /** The state of the open checkout, or undefined on the menu or an order. */
  checkoutState(this: StorefrontApp): CheckoutState | undefined {
    const { state } = this;
    switch (state.kind) {
      case "catalog":
        return this.checkoutOpen ? state : undefined;
      case "quoting":
      case "shipping_address_correction":
      case "pickup_quote":
      case "shipping_quote":
      case "paying_pickup":
      case "paying_shipping":
      case "payment_pickup":
      case "payment_shipping":
      case "declined":
      case "indeterminate_pickup":
      case "indeterminate_shipping":
        return state;
      case "booting":
      case "failed":
      case "pickup_order":
      case "shipping_order":
        return undefined;
      default:
        return assertNever(state, "Unhandled storefront state");
    }
  },

  /**
   * The buyer must wait or act at this step, so no way back may end it: a
   * voucher that waits for its money, or a payment that the shop looks at.
   */
  checkoutHolds(this: StorefrontApp): boolean {
    const { state } = this;
    switch (state.kind) {
      case "quoting":
      case "paying_pickup":
      case "paying_shipping":
      case "indeterminate_pickup":
      case "indeterminate_shipping":
        return true;
      case "payment_pickup":
      case "payment_shipping":
        return (
          this.paymentPending ||
          (state.collection.kind === "frame" &&
            state.collection.closed === true)
        );
      default:
        return false;
    }
  },

  renderCheckoutSteps(
    this: StorefrontApp,
    state: CheckoutState,
  ): React.ReactNode {
    const copy = CHECKOUT_PAGE_COPY[this.cafeLanguage];
    switch (state.kind) {
      case "catalog":
      case "quoting":
      case "shipping_address_correction":
        return this.props.config.kind === "cafe"
          ? this.renderPickupForm(state)
          : this.renderShippingForm(state);
      case "pickup_quote":
      case "shipping_quote":
        return (
          <>
            {this.renderCheckoutAnswers(state.context, state.quote, true)}
            {this.renderDiscountCode(state, "steps")}
            <CheckoutSection id="payment-heading" heading={copy.payment}>
              <FeedbackView feedback={state.feedback} />
              {state.expired ? (
                <>
                  <p className="checkout-note">{copy.quoteExpired}</p>
                  <button
                    className="primary-button"
                    type="button"
                    onClick={this.refreshQuote}
                  >
                    {copy.refreshQuote}
                  </button>
                </>
              ) : (
                <>
                  <button
                    className="primary-button"
                    type="button"
                    onClick={this.pay}
                  >
                    {copy.pay} · {money(state.quote.quote.totals.total)}
                  </button>
                  <QuoteCountdown
                    expiresAt={state.quote.quote.expiresAt}
                    label={copy.priceHeld}
                  />
                </>
              )}
            </CheckoutSection>
          </>
        );
      case "paying_pickup":
      case "paying_shipping":
        return (
          <>
            {this.renderCheckoutAnswers(state.context, state.quote, false)}
            <CheckoutWait heading={copy.payment} detail={copy.oneMoment} />
          </>
        );
      case "payment_pickup":
      case "payment_shipping":
        return (
          <>
            {this.renderCheckoutAnswers(
              state.context,
              state.quote,
              !this.checkoutHolds(),
            )}
            {this.renderDiscountCode(state, "steps")}
            <PaymentView
              key={state.quote.checkoutId}
              config={this.props.config}
              context={state.context}
              quote={state.quote}
              collection={state.collection}
              language={this.cafeLanguage}
              design={this.checkoutDesign()}
              pending={this.paymentPending}
              onPending={this.setPaymentPending}
              onResult={this.finishPayment}
              onSquareCard={this.openSquareCard}
              onSquareToken={this.paySquareCard}
              onEdit={this.backToMenu}
            />
          </>
        );
      case "declined":
        return (
          <StatusView
            title={copy.declinedTitle}
            detail={copy.declinedDetail}
            actionLabel={copy.startNewOrder}
            onAction={this.startNewOrder}
          />
        );
      case "indeterminate_pickup":
      case "indeterminate_shipping":
        return (
          <StatusView
            title={copy.checkingTitle}
            detail={copy.checkingDetail.replace(
              "{time}",
              formatDate(
                state.reconcileAfter,
                this.props.config.kind,
                this.cafeLanguage,
              ),
            )}
            actionLabel={copy.checkAgain}
            onAction={this.pay}
          />
        );
      default:
        return assertNever(state, "Unhandled checkout state");
    }
  },

  /** The contact and the delivery or pickup that the quote has. */
  renderCheckoutAnswers(
    this: StorefrontApp,
    context: BuyerContext,
    quote: QuotedCheckout,
    changeable: boolean,
  ): React.ReactNode {
    const copy = CHECKOUT_PAGE_COPY[this.cafeLanguage];
    const change = changeable ? { onChange: this.changeCheckoutDetails } : {};
    const { email, phone } = context.basket.buyerContact;
    const answers: CheckoutAnswer[] = [
      {
        label: copy.contact,
        value: [email, phone].filter(hasText).join(" · "),
        ...change,
      },
    ];
    // The gift is where the form has it: after the contact or the address.
    const { gift } = quote.quote.orderDetails ?? {};
    const giftAnswer: readonly CheckoutAnswer[] =
      gift === undefined
        ? []
        : [
            {
              label: GIFT_COPY[this.cafeLanguage].heading,
              value: (
                <GiftDetails
                  gift={gift}
                  fulfillment={configurationFulfillment(this.props.config)}
                  language={this.cafeLanguage}
                />
              ),
              ...change,
            },
          ];
    if (quote.schemaVersion === "commerce.buyer-quoted-checkout.v1") {
      answers.push(...giftAnswer, {
        label: copy.pickup,
        value: pickupMomentLabel(quote.quote.pickup.readyAt, this.cafeLanguage),
        ...change,
      });
    } else {
      const { shipping } = quote.quote;
      const country = parseShippingCountry(shipping.destinationCountry);
      const address =
        context.basket.kind === "shipping" && country !== undefined
          ? shippingAddressForCountry(
              normalizedShippingAddress(context.basket.address),
              country,
            )
          : undefined;
      if (address !== undefined)
        answers.push({
          label: copy.deliverTo,
          value: shippingAddressSummary(address),
          ...change,
        });
      answers.push(...giftAnswer, {
        label: copy.deliveryMethod,
        value: shipping.service.name,
        ...change,
      });
      const arrives =
        country === undefined
          ? undefined
          : deliveryTimeText(shipping, country, this.cafeLanguage);
      const chosen = typeof shipping.deliveryPlan?.date === "string";
      if (arrives !== undefined)
        answers.push({
          label: chosen ? copy.deliveryDate : copy.estimatedDelivery,
          value: arrives,
          ...(chosen || this.deliveryDatesOf(context)?.state === "open"
            ? change
            : {}),
        });
      if (shipping.dutyTerms.incoterm === "dap")
        answers.push({ label: copy.duty, value: copy.dutyLater });
    }
    return <CheckoutAnswers copy={copy} answers={answers} />;
  },

  /** The contact fields. A checkout that exists keeps the contact it has. */
  renderContactFields(
    this: StorefrontApp,
    state: CheckoutFormState,
    ids: Readonly<{ email: string; phone: string }>,
    submitted: boolean,
  ): React.ReactNode {
    const copy = CHECKOUT_PAGE_COPY[this.cafeLanguage];
    const fields = CHECKOUT_FIELD_COPY[this.cafeLanguage];
    const { buyerContact } = state.context.basket;
    if (state.context.cart.kind === "submitted")
      return (
        <CheckoutSection id="contact-heading" heading={copy.contact}>
          <CheckoutAnswers
            copy={copy}
            answers={[
              {
                label: fields.email,
                value: [buyerContact.email, buyerContact.phone]
                  .filter(hasText)
                  .join(" · "),
                onChange: this.changeBuyerContact,
              },
            ]}
          />
          <p className="checkout-note">{copy.contactLocked}</p>
        </CheckoutSection>
      );
    const policy = buyerContactPolicy(state.context.session);
    return (
      <CheckoutSection id="contact-heading" heading={copy.contact}>
        <FormField
          id={ids.email}
          label={fields.email}
          type="email"
          autoComplete="email"
          placeholder="name@example.com"
          error={contactFieldError(
            submitted,
            "email",
            buyerContact.email,
            policy,
            this.cafeLanguage,
          )}
          value={buyerContact.email}
          onChange={this.changeBuyerEmail}
        />
        {buyerPhoneIsVisible(policy) ? (
          <FormField
            id={ids.phone}
            label={
              buyerPhoneIsRequired(policy) ? fields.phone : fields.phoneOptional
            }
            type="tel"
            autoComplete="tel"
            pattern="\+[1-9][0-9]{7,14}"
            placeholder="+819012345678"
            hint={fields.phoneHint}
            error={contactFieldError(
              submitted,
              "phone",
              buyerContact.phone,
              policy,
              this.cafeLanguage,
            )}
            value={buyerContact.phone}
            onChange={this.changeBuyerPhone}
            required={buyerPhoneIsRequired(policy)}
          />
        ) : null}
      </CheckoutSection>
    );
  },

  renderPickupForm(
    this: StorefrontApp,
    state: CheckoutFormState,
  ): React.ReactNode {
    const copy = CHECKOUT_PAGE_COPY[this.cafeLanguage];
    const { context } = state;
    const busy = state.kind === "quoting";
    const hours = shopHoursNotice(
      context.catalog.shopHours,
      Date.now(),
      this.cafeLanguage,
    );
    // Outside the shop's hours an order needs a later pickup time (Plan 104).
    const closed =
      hours?.open === false && this.heldPickupAt(context) === undefined;
    const choosesTime = this.pickupTimes?.state === "open";
    return (
      <form
        className="checkout-form"
        noValidate
        aria-busy={busy}
        onSubmit={this.createCafeQuote}
      >
        <fieldset disabled={busy}>
          {this.renderContactFields(
            state,
            { email: "cafeEmail", phone: "cafePhone" },
            this.cafeContactSubmitted,
          )}
          {this.renderGift(state)}
          <CheckoutSection id="pickup-heading" heading={copy.pickup}>
            {choosesTime ? (
              <PickupTimeField
                times={this.pickupTimes}
                choice={this.heldPickupAt(context)}
                servingNow={shopServesNow(context.catalog.menus)}
                language={this.cafeLanguage}
                onChoose={this.choosePickupTime}
              />
            ) : (
              <p className="checkout-fact">
                <strong>
                  {
                    context.session.checkoutProfileConfiguration
                      .presentationPolicy.merchantDisplayName
                  }
                </strong>
                {closed ? hours.text : copy.soonest}
              </p>
            )}
            {context.catalog.shopLocation === undefined ||
            this.kioskMode ? null : (
              <address className="checkout-note shop-place-address">
                {context.catalog.shopLocation.address}
              </address>
            )}
          </CheckoutSection>
          {this.renderDiscountCode(state, "steps")}
          {state.kind === "catalog" ? (
            <FeedbackView feedback={state.feedback} />
          ) : null}
          <button className="primary-button" type="submit" disabled={closed}>
            {busy ? copy.preparing : copy.continueToPayment}
          </button>
        </fieldset>
      </form>
    );
  },

  renderShippingForm(
    this: StorefrontApp,
    state: CheckoutFormState,
  ): React.ReactNode {
    const copy = CHECKOUT_PAGE_COPY[this.cafeLanguage];
    const fields = CHECKOUT_FIELD_COPY[this.cafeLanguage];
    const { context } = state;
    if (context.basket.kind !== "shipping") return null;
    const { address, shippingServiceCode } = context.basket;
    const { catalog } = context;
    const busy = state.kind === "quoting";
    const countryCopy = shippingCountryCopy(address.countryCode);
    const japan = address.countryCode === "JP";
    const services = shippingServicesForCountry(catalog, address.countryCode);
    const available = services.some(isAvailableShippingService);
    const dates = this.deliveryDatesOf(context);
    const error = (field: ShippingAddressField) =>
      shippingFieldError(
        this.shippingFormSubmitted,
        field,
        address,
        this.cafeLanguage,
      );
    return (
      <form
        className="checkout-form"
        id="shipping-delivery"
        noValidate
        aria-busy={busy}
        onSubmit={this.createShippingQuote}
      >
        <fieldset disabled={busy}>
          {this.renderContactFields(
            state,
            { email: "shippingEmail", phone: "shippingPhone" },
            this.shippingFormSubmitted,
          )}
          <CheckoutSection id="address-heading" heading={copy.deliverTo}>
            <label className="field" htmlFor="shippingCountry">
              <span>{fields.country}</span>
              <select
                id="shippingCountry"
                name="shippingCountry"
                autoComplete="shipping country"
                value={address.countryCode}
                onChange={this.changeShippingCountry}
              >
                {shippingCountryOptions(catalog, address.countryCode).map(
                  (country) => (
                    <option key={country} value={country}>
                      {shippingCountryName(country, this.cafeLanguage)}
                    </option>
                  ),
                )}
              </select>
            </label>
            <FormField
              id="recipientName"
              label={fields.recipientName}
              autoComplete="shipping name"
              error={error("recipientName")}
              value={address.recipientName}
              onChange={this.changeRecipientName}
            />
            <div className="checkout-field-row">
              <FormField
                id="postalCode"
                label={
                  this.cafeLanguage === "ja"
                    ? fields.postalCode
                    : countryCopy.postalLabel
                }
                autoComplete="shipping postal-code"
                inputMode={countryCopy.postalInputMode}
                pattern={countryCopy.postalPattern}
                error={
                  error("postalCode") ??
                  (japan && this.unknownPostalCode !== null
                    ? fields.postalUnknown
                    : undefined)
                }
                value={address.postalCode}
                onChange={this.changePostalCode}
              />
              {address.administrativeArea !== undefined ? (
                <FormField
                  id="shippingAdministrativeArea"
                  label={japan ? fields.areaJapan : fields.area}
                  autoComplete="shipping address-level1"
                  error={error("administrativeArea")}
                  value={address.administrativeArea}
                  onChange={this.changeShippingAdministrativeArea}
                />
              ) : null}
              {address.countryCode !== "SG" ? (
                <FormField
                  id="shippingLocality"
                  label={japan ? fields.localityJapan : fields.locality}
                  autoComplete="shipping address-level2"
                  error={error("locality")}
                  value={address.locality}
                  onChange={this.changeShippingLocality}
                />
              ) : null}
            </div>
            <FormField
              id="addressLine1"
              label={japan ? fields.addressLine1Japan : fields.addressLine1}
              autoComplete="shipping address-line1"
              error={
                error("addressLine1") ??
                (japan &&
                this.askedBlockNumber === address.addressLine1 &&
                !hasBlockNumber(address.addressLine1)
                  ? fields.blockNumberMissing
                  : undefined)
              }
              value={address.addressLine1}
              onChange={this.changeAddressLine1}
            />
            {state.kind === "shipping_address_correction"
              ? this.renderAddressCorrection(state, context.basket)
              : null}
          </CheckoutSection>
          {this.renderGift(state)}
          <CheckoutSection id="method-heading" heading={copy.deliveryMethod}>
            {available ? (
              <>
                <div className="checkout-options">
                  {services.map((service) => (
                    <label key={service.service.code}>
                      <input
                        type="radio"
                        name="shippingServiceCode"
                        value={service.service.code}
                        checked={service.service.code === shippingServiceCode}
                        disabled={!isAvailableShippingService(service)}
                        onChange={this.changeShippingService}
                      />
                      <span>{service.service.name}</span>
                      {isAvailableShippingService(service) ? null : (
                        <small>{copy.serviceUnavailable}</small>
                      )}
                    </label>
                  ))}
                </div>
                {dates?.state === "open" ? null : (
                  <p className="checkout-note">{copy.deliveryMethodDetail}</p>
                )}
                <DeliveryDateField
                  dates={dates}
                  choice={this.heldDelivery(context)}
                  language={this.cafeLanguage}
                  onChoose={this.chooseDelivery}
                />
              </>
            ) : (
              <p className="checkout-note">{copy.deliveryUnavailable}</p>
            )}
          </CheckoutSection>
          {this.renderDiscountCode(state, "steps")}
          {state.kind === "catalog" ? (
            <FeedbackView feedback={state.feedback} />
          ) : null}
          {state.kind === "shipping_address_correction" ? null : (
            <button
              className="primary-button"
              type="submit"
              disabled={!available || deliveryIsFull(dates)}
            >
              {busy ? copy.preparing : copy.continueToPayment}
            </button>
          )}
        </fieldset>
      </form>
    );
  },

  /** A close match of the address check, below the fields that it changes. */
  renderAddressCorrection(
    this: StorefrontApp,
    state: Variant<StorefrontState, "shipping_address_correction">,
    basket: ShippingBasket,
  ): React.ReactNode {
    const copy = CHECKOUT_PAGE_COPY[this.cafeLanguage];
    const proposed = shippingAddressForCountry(
      state.validation.proposedAddress,
      basket.address.countryCode,
    );
    if (proposed === undefined) return null;
    const entered = normalizedShippingAddress(basket.address);
    // A proposal that equals the address means: a problem, no correction.
    const corrected =
      shippingAddressSummary(proposed) !== shippingAddressSummary(entered);
    return (
      <section
        className="checkout-suggestion"
        aria-labelledby="address-correction-heading"
        role="alert"
        tabIndex={-1}
      >
        <h3 id="address-correction-heading">
          {corrected ? copy.addressCorrection : copy.addressDisagrees}
        </h3>
        {corrected ? (
          <dl>
            <div>
              <dt>{copy.addressAsEntered}</dt>
              <dd>{shippingAddressSummary(entered)}</dd>
            </div>
            <div>
              <dt>{copy.addressSuggested}</dt>
              <dd>{shippingAddressSummary(proposed)}</dd>
            </div>
          </dl>
        ) : null}
        <div className="checkout-suggestion-actions">
          {corrected ? (
            <button
              className="primary-button"
              type="button"
              onClick={this.acceptShippingAddressCorrection}
            >
              {copy.useSuggested}
            </button>
          ) : (
            <button
              className="primary-button"
              type="button"
              onClick={this.editShippingAddressCorrection}
            >
              {copy.editAddress}
            </button>
          )}
          {this.checkoutDesign().addressProblem === "block" ? null : (
            <button
              className="secondary-button"
              type="button"
              onClick={this.keepShippingAddress}
            >
              {copy.keepAddress}
            </button>
          )}
        </div>
        {corrected ? (
          <button
            className="text-button"
            type="button"
            onClick={this.editShippingAddressCorrection}
          >
            {copy.editAddress}
          </button>
        ) : null}
      </section>
    );
  },

  /** "This is a gift" and its fields, where the shop offers a gift. */
  renderGift(this: StorefrontApp, state: CheckoutFormState): React.ReactNode {
    const offer = this.giftOffer();
    return offer === "off" ? null : (
      <GiftField
        offer={offer}
        gift={this.giftDraft(state.context)}
        fulfillment={configurationFulfillment(this.props.config)}
        language={this.cafeLanguage}
        onChange={this.changeGift}
      />
    );
  },

  /** The order beside the steps: the quote when there is one, else the basket. */
  renderCheckoutOrder(
    this: StorefrontApp,
    state: CheckoutState,
  ): React.ReactNode {
    const { lines, totals } =
      "quote" in state
        ? this.quotedOrder(state.context, state.quote)
        : this.basketOrder(state.context);
    return (
      <CheckoutOrder
        pictures={this.checkoutDesign().orderPictures}
        copy={CHECKOUT_PAGE_COPY[this.cafeLanguage]}
        lines={lines}
        totals={totals}
        code={this.renderDiscountCode(state, "order")}
      />
    );
  },

  /**
   * The field of a discount code, when the shop has it. It is in the order,
   * and on a phone, where the order is closed, in the steps.
   */
  renderDiscountCode(
    this: StorefrontApp,
    state: CheckoutState,
    place: "order" | "steps",
  ): React.ReactNode {
    const quoted = "quote" in state;
    if (
      !this.checkoutDesign().discountCode ||
      state.kind === "declined" ||
      (quoted && this.checkoutHolds())
    )
      return null;
    return (
      <DiscountCodeField
        copy={CHECKOUT_PAGE_COPY[this.cafeLanguage]}
        code={state.context.basket.discountCode}
        unchecked={!quoted}
        disabled={!quoted && state.kind !== "catalog"}
        place={place}
        onChange={this.changeDiscountCode}
      />
    );
  },

  quotedOrder(
    this: StorefrontApp,
    context: BuyerContext,
    quote: QuotedCheckout,
  ): CheckoutOrderContent {
    return quote.schemaVersion === "commerce.buyer-quoted-checkout.v1"
      ? {
          lines: cafeCheckoutReviewLines(
            quote,
            context.catalog,
            this.props.config,
            cafeInterfaceCopy(this.cafeLanguage),
            this.cafeLanguage,
          ),
          totals: {
            kind: "quote",
            totals: quote.quote.totals,
            shipping: false,
          },
        }
      : {
          lines: shippingCheckoutReviewLines(quote, context.catalog.listings),
          totals: { kind: "quote", totals: quote.quote.totals, shipping: true },
        };
  },

  basketOrder(
    this: StorefrontApp,
    context: BuyerContext,
  ): CheckoutOrderContent {
    const { config } = this.props;
    const { basket, catalog } = context;
    if (basket.kind === "shipping") {
      const selection = shippingSelection(catalog, basket);
      const listings = selection.ok ? selection.value : [];
      return {
        lines: shippingBasketReviewLines(listings, basket),
        totals: {
          kind: "basket",
          subtotal: shippingBasketSubtotal(listings, basket),
          shipping: true,
        },
      };
    }
    const selection =
      config.kind === "cafe"
        ? cafeSelection(catalog, config, this.cafeLanguage)
        : undefined;
    if (selection?.ok !== true)
      return {
        lines: [],
        totals: {
          kind: "basket",
          subtotal: { amountMinor: 0, currency: "JPY" },
          shipping: false,
        },
      };
    return {
      lines: cafeBasketReviewLines(basket, selection.value, this.cafeLanguage),
      totals: {
        kind: "basket",
        subtotal: cafeBasketTotal(basket, selection.value),
        shipping: false,
      },
    };
  },
};

type CheckoutFormState = Variant<
  StorefrontState,
  "catalog" | "quoting" | "shipping_address_correction"
>;

type CheckoutOrderContent = Readonly<{
  lines: readonly CheckoutReviewLine[];
  totals: CheckoutTotals;
}>;
