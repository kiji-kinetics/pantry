import React from "react";
import {
  CommerceStorefrontClient,
  type CommerceBuyerCatalogV1,
  type CommerceBuyerSessionV4,
} from "@kiji-kinetics/commerce-client";
import {
  hasBlockNumber,
  japanPostalCode,
} from "@kiji-kinetics/checkout/postal-codes";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever, isRecord } from "@kiji-kinetics/std";
import {
  isLanguage,
  LANGUAGE_NAMES,
  LANGUAGES,
  languageFromLocale,
  menuLanguageFromLocales,
  type Language,
} from "@kiji-kinetics/std/language";
import {
  CatalogSkeleton,
  OrderMenuSkeleton,
  PatisserieMenuSkeleton,
} from "./skeletons.tsx";
import type {
  BuyerBasket,
  BuyerContactDraft,
  BuyerContext,
  CafeConfiguration,
  GiftDraft,
  ShippingBasket,
  ShippingConfiguration,
  StorefrontAppProps,
  StorefrontConfiguration,
  StorefrontState,
} from "./storefront-types.ts";
import {
  clearOrderStatusUrl,
  locationHasOrderAccessIntent,
  readCafeLanguage,
  readKioskMode,
  readSavedCafeLanguage,
  recoveryFromLocation,
  saveCafeLanguage,
  saveStoredCheckoutContext,
} from "./checkout-recovery.ts";
import {
  buyerContactPolicy,
  buyerPhoneIsVisible,
  failureViewCopy,
  focusPageHeading,
  orderNeedsPolling,
  scrollToLocationAnchor,
  statePresentsPageHeading,
  statusMessage,
} from "./order-presentation.ts";
import {
  boundedQuantity,
  cafeBasketHasItems,
  cafeBasketQuantity,
  cafeInterfaceCopy,
  cafeMenuLanguages,
  cafeSelection,
  hasCafeProductSelectionId,
  initialShippingAddress,
  resolvedShippingServiceCode,
  shippingBasketItem,
  shippingBasketWithQuantity,
  shippingSelection,
  shippingServiceSelection,
  uniqueListing,
  uniqueShippingService,
  withCafeModifier,
  withCafeQuantity,
} from "./storefront-basket.tsx";
import { storefrontRecovery } from "./storefront-recovery.tsx";
import {
  focusFirstInvalidField,
  newRunId,
  parseShippingCountry,
  quoteHasExpired,
  shippingAddressForCountry,
  shippingAddressWithField,
} from "./shipping-address.ts";
import type { ShippingAddressField } from "./shipping-address.ts";
import { storefrontCheckoutFlow } from "./storefront-checkout-flow.tsx";
import { storefrontPayment } from "./storefront-payment.tsx";
import { storefrontOrderViews } from "./storefront-order-views.tsx";
import { StatusView } from "./storefront-views.tsx";
import type {
  CheckoutDesign,
  GiftOption,
} from "@kiji-kinetics/commerce-client";
import { CHECKOUT_FIELD_COPY, CHECKOUT_PAGE_COPY } from "./checkout-copy.ts";
import { checkoutDesignStyle, designOfState } from "./checkout-design.ts";
import { CheckoutLayout } from "./checkout-page.tsx";
import { storefrontCheckoutViews } from "./storefront-checkout-views.tsx";
import { storefrontCatalogViews } from "./storefront-catalog-views.tsx";
import {
  forgetUsual,
  heldPickupChoice,
  quotedPickupChoice,
  readUsual,
  shopServesNow,
  type StoredUsual,
} from "./order-ahead.tsx";
import type {
  CommerceDeliveryDatesV1,
  CommercePickupTimesV1,
  DeliveryChoice,
} from "@kiji-kinetics/commerce-client";
import {
  deliveryService,
  heldDeliveryChoice,
  sameCarrierService,
  type CarrierService,
} from "./delivery-date.tsx";
import { offeredGift, smallerOffer } from "./gift.tsx";
export {
  orderNeedsPolling,
  profileAllowsFulfillment,
} from "./order-presentation.ts";
export { parseStoredCheckoutRecovery } from "./checkout-recovery.ts";
export { normalizedBuyerContact } from "./shipping-address.ts";

const MERCHANT_ID = "merchant_nuki_cafe_demo";

const CAFE_CONFIGURATION: CafeConfiguration = {
  kind: "cafe",
  merchantId: MERCHANT_ID,
  storefrontId: "storefront_cafe",
  name: "Nuki Café",
  showcase: true,
  presentation: "nuki",
};

const SHIPPING_CONFIGURATION: ShippingConfiguration = {
  kind: "shipping",
  merchantId: MERCHANT_ID,
  storefrontId: "storefront_cookie_store_sg",
  name: "Nuki Cookie Post",
};

/**
 * The shop of a page. `orderPageMeta` is the content of the
 * `commerce-shop` meta tag, which the shop Worker adds to an order page
 * after it looks up the shop name in the page's path.
 */
export function storefrontConfiguration(
  pathname: string,
  orderPageMeta: string | null = null,
): StorefrontConfiguration {
  // An order page names its storefront; the path cannot open another.
  const orderPage = orderPageShop(orderPageMeta);
  if (orderPage !== undefined)
    return shopConfiguration(
      orderPage.merchantId,
      orderPage.storefrontId,
      "menu",
    );
  if (pathname === "/store/shipping") return SHIPPING_CONFIGURATION;
  const shop = /^\/shops\/([A-Za-z0-9_-]+)\/?$/u.exec(pathname);
  if (shop !== null)
    return shopConfiguration(shop[1] ?? "", CAFE_STOREFRONT_ID, "menu");
  // A site built for one shop, such as shop.kiji.sh, opens that shop.
  const homeShop: unknown = import.meta.env.VITE_SHOP_MERCHANT_ID;
  return typeof homeShop === "string" && homeShop.length > 0
    ? shopConfiguration(homeShop, CAFE_STOREFRONT_ID, "patisserie")
    : CAFE_CONFIGURATION;
}

const CAFE_STOREFRONT_ID = "storefront_cafe";

function orderPageShop(
  content: string | null,
): Readonly<{ merchantId: string; storefrontId: string }> | undefined {
  if (content === null) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    return undefined;
  }
  return isRecord(value) &&
    typeof value.merchantId === "string" &&
    value.merchantId.length > 0 &&
    typeof value.storefrontId === "string" &&
    value.storefrontId.length > 0
    ? { merchantId: value.merchantId, storefrontId: value.storefrontId }
    : undefined;
}

function shopConfiguration(
  merchantId: string,
  storefrontId: string,
  presentation: CafeConfiguration["presentation"],
): CafeConfiguration {
  return {
    kind: "cafe",
    merchantId,
    storefrontId,
    name: "Café",
    showcase: false,
    presentation,
  };
}

/** Each language by its own name, in its own script. */
function languageOption(language: Language): React.ReactNode {
  return (
    <option key={language} value={language} lang={language}>
      {LANGUAGE_NAMES[language]}
    </option>
  );
}

/** Marks the history entry of the checkout page. */
const CHECKOUT_ENTRY = "kijiCheckout";

function historyHoldsCheckout(): boolean {
  const entry: unknown = window.history.state;
  return isRecord(entry) && entry[CHECKOUT_ENTRY] === true;
}

export class StorefrontApp extends React.Component<
  StorefrontAppProps,
  StorefrontState
> {
  state: StorefrontState = { kind: "booting" };
  readonly client = new CommerceStorefrontClient({
    baseUrl: window.location.origin,
  });
  cafeLanguage = readCafeLanguage();
  kioskMode = false;
  /** A postal code that the list does not have, until the buyer changes it. */
  unknownPostalCode: string | null = null;
  /** What the last postal code filled, which the next one can replace. */
  filledAddress: Readonly<{
    administrativeArea: string;
    locality: string;
    addressLine1: string;
  }> | null = null;
  /** The street for which the page asked for a block number. */
  askedBlockNumber: string | null = null;
  cafeContactSubmitted = false;
  /** The cart drawer of a shop's own pages. */
  cartOpen = false;
  /** The checkout page is open over the menu. A quote keeps it open. */
  checkoutOpen = false;
  /** The payment frame waits for the buyer: a voucher, a transfer or an app. */
  paymentPending = false;
  shippingFormSubmitted = false;
  /** Order ahead: the times that the shop offers; undefined: not read yet. */
  pickupTimes: CommercePickupTimesV1 | undefined;
  /** The pickup time that the buyer chose; undefined: as soon as possible. */
  pickupChoice: string | undefined;
  /** The delivery dates of a carrier service, as the shop last gave them. */
  deliveryDates:
    | Readonly<{ service: CarrierService; dates: CommerceDeliveryDatesV1 }>
    | undefined;
  /** The service that the form asked about; undefined: the form is closed. */
  deliveryDatesAsked: CarrierService | undefined;
  /**
   * The most that the shop takes for a gift after it refused one. The design
   * of this session can say more, until the page reads a new one.
   */
  giftLimit: GiftOption = "message_and_noshi";
  /** The last order that this phone keeps, for "my usual". */
  usual: StoredUsual | undefined;
  private hasPresentedPage = false;
  private pollTimer: number | undefined;
  private quoteTimer: number | undefined;

  /**
   * The checkout profile's locale sets the first language of a guest who
   * chose none on this browser; a saved choice stays (Plan 103 D7).
   */
  applySessionPresentation = (session: CommerceBuyerSessionV4): void => {
    const presentation =
      session.checkoutProfileConfiguration.presentationPolicy;
    const saved = readSavedCafeLanguage();
    this.cafeLanguage = saved ?? languageFromLocale(presentation.locale);
    if (typeof document !== "undefined") {
      document.documentElement.lang =
        saved === undefined
          ? presentation.locale
          : cafeInterfaceCopy(saved).htmlLanguage;
      document.title = `${presentation.merchantDisplayName} · Kiji Checkout`;
    }
  };

  /**
   * A menu in several languages chooses the first language of a guest who
   * chose none: the first of the browser's languages that the menu has, or
   * the menu's source language (Plan 103 D7).
   */
  chooseMenuLanguage = (catalog: CommerceBuyerCatalogV1): void => {
    if (
      this.props.config.kind !== "cafe" ||
      readSavedCafeLanguage() !== undefined
    )
      return;
    const languages = cafeMenuLanguages(catalog).filter(isLanguage);
    // A menu in one language keeps the choice of the checkout profile.
    if (languages.length < 2) return;
    const browser =
      typeof navigator === "undefined"
        ? []
        : navigator.languages.length > 0
          ? navigator.languages
          : [navigator.language];
    const chosen = menuLanguageFromLocales(browser, languages) ?? languages[0];
    if (chosen === undefined) return;
    this.cafeLanguage = chosen;
    if (typeof document !== "undefined")
      document.documentElement.lang = cafeInterfaceCopy(chosen).htmlLanguage;
  };

  /**
   * The languages of the language choice: the menu's languages, or every
   * language of the page's own buttons for a menu in one language.
   */
  cafeLanguageChoices(): readonly Language[] {
    const current = this.state;
    const languages =
      "context" in current
        ? cafeMenuLanguages(current.context.catalog).filter(isLanguage)
        : [];
    return languages.length > 1 ? languages : LANGUAGES;
  }

  componentDidMount(): void {
    document.title = `${this.props.config.name} · Kiji Checkout`;
    document.documentElement.lang =
      this.props.config.kind === "cafe"
        ? cafeInterfaceCopy(this.cafeLanguage).htmlLanguage
        : "en";
    this.kioskMode = readKioskMode(this.props.config, window.location);
    // A kiosk serves many buyers, so it keeps no usual.
    this.usual =
      this.props.config.kind === "cafe" && !this.kioskMode
        ? readUsual(this.props.config)
        : undefined;
    window.addEventListener("hashchange", this.handleHashChange);
    window.addEventListener("popstate", this.handlePopState);
    void this.bootstrap();
  }

  /** The browser's Back closes the checkout page, as a page of its own. */
  handlePopState = (): void => {
    const held = historyHoldsCheckout();
    if (held && this.state.kind === "catalog") this.showCheckout();
    if (held || this.checkoutState() === undefined) return;
    if (this.checkoutHolds())
      window.history.pushState({ [CHECKOUT_ENTRY]: true }, "");
    else this.closeCheckout();
  };

  openCheckout = (): void => {
    if (this.state.kind !== "catalog") return;
    if (!historyHoldsCheckout())
      window.history.pushState({ [CHECKOUT_ENTRY]: true }, "");
    this.showCheckout();
  };

  showCheckout(): void {
    this.checkoutOpen = true;
    this.forceUpdate(focusPageHeading);
  }

  /** The way back to the menu: a payment that is not paid ends first. */
  backToMenu = (): void => {
    if (historyHoldsCheckout()) window.history.replaceState(null, "");
    this.closeCheckout();
  };

  closeCheckout(): void {
    this.checkoutOpen = false;
    switch (this.state.kind) {
      case "pickup_quote":
      case "shipping_quote":
        this.editBasket();
        return;
      case "payment_pickup":
      case "payment_shipping":
        this.leavePayment();
        return;
      case "shipping_address_correction":
        this.editShippingAddressCorrection();
        return;
      case "declined":
        this.restartOrder(this.state.context, { kind: "none" });
        return;
      // Any other step ends by itself; the menu shows after it.
      default:
        this.forceUpdate(focusPageHeading);
    }
  }

  /** From the payment back to the contact, the pickup or the address. */
  changeCheckoutDetails = (): void => {
    this.checkoutOpen = true;
    this.editBasket();
    this.leavePayment();
  };

  /** A checkout keeps its contact, so another contact needs a new one. */
  changeBuyerContact = (): void => {
    if (this.state.kind === "catalog")
      this.restartOrder(this.state.context, { kind: "none" });
  };

  setPaymentPending = (pending: boolean): void => {
    this.paymentPending = pending;
    this.forceUpdate();
  };

  handleHashChange = (): void => {
    const current = this.state;
    const recovery = recoveryFromLocation(window.location);
    if (
      recovery === undefined &&
      !locationHasOrderAccessIntent(window.location)
    ) {
      if (window.location.hash.length > 0 || current.kind === "catalog") return;
    }
    if (
      (current.kind === "pickup_order" || current.kind === "shipping_order") &&
      recovery !== undefined &&
      recovery.checkoutId === current.access.checkoutId
    ) {
      return;
    }
    if (
      current.kind === "booting" ||
      current.kind === "quoting" ||
      current.kind === "paying_pickup" ||
      current.kind === "paying_shipping"
    ) {
      return;
    }
    this.cancelPoll();
    this.cancelQuoteTimer();
    void this.bootstrap();
  };

  componentDidUpdate(
    previousProps: StorefrontAppProps,
    previousState: StorefrontState,
  ): void {
    if (previousProps.config !== this.props.config) {
      this.cancelPoll();
      void this.bootstrap();
      return;
    }
    if (
      previousState.kind !== this.state.kind &&
      statePresentsPageHeading(this.state)
    ) {
      if (this.hasPresentedPage) {
        focusPageHeading();
      } else {
        scrollToLocationAnchor();
      }
      this.hasPresentedPage = true;
    }
    if (previousState !== this.state) {
      this.schedulePoll();
      this.scheduleQuoteExpiry();
    }
    // Each return to the menu reads the times again: a slot can fill.
    if (previousState.kind !== "catalog" && this.state.kind === "catalog")
      void this.loadPickupTimes();
    void storefrontCheckoutFlow.loadDeliveryDates.call(this);
  }

  /** Reads the pickup times of a café. A failure leaves the last answer. */
  async loadPickupTimes(): Promise<void> {
    const current = this.state;
    const config = this.props.config;
    if (current.kind !== "catalog" || config.kind !== "cafe") return;
    const times = await this.client.readPickupTimes(
      config.merchantId,
      config.storefrontId,
      current.context.session.token,
    );
    if (!times.ok || this.props.config !== config) return;
    this.pickupTimes = times.value;
    // After a reload the page holds no choice, but the quote can have one.
    if (
      this.pickupChoice === undefined &&
      this.state.kind === "catalog" &&
      this.state.continuation.kind === "pickup"
    )
      this.pickupChoice = quotedPickupChoice(
        times.value,
        this.state.continuation.quote.quote.pickup.readyAt,
      );
    this.forceUpdate();
  }

  /**
   * The pickup time that an order asks for: the buyer's choice while the
   * shop offers it, else as soon as possible (undefined), or the next free
   * time when the shop does not serve now.
   */
  heldPickupAt(context: BuyerContext): string | undefined {
    return heldPickupChoice(
      this.pickupTimes,
      this.pickupChoice,
      shopServesNow(context.catalog.menus),
    );
  }

  choosePickupTime = (at: string | undefined): void => {
    this.pickupChoice = at;
    const current = this.state;
    // A new time is a new request, as a new basket is.
    if (current.kind === "catalog")
      this.updateBasket(current, current.context.basket);
  };

  /** The dates of the service in the basket; undefined: no answer yet. */
  deliveryDatesOf({
    basket,
  }: BuyerContext): CommerceDeliveryDatesV1 | undefined {
    const read = this.deliveryDates;
    return sameCarrierService(read?.service, deliveryService(basket))
      ? read?.dates
      : undefined;
  }

  /** The delivery date that an order asks for; undefined: none. */
  heldDelivery(context: BuyerContext): DeliveryChoice | undefined {
    return context.basket.kind === "shipping"
      ? heldDeliveryChoice(
          this.deliveryDatesOf(context),
          context.basket.delivery,
        )
      : undefined;
  }

  refusedDelivery(
    ...args: Parameters<typeof storefrontCheckoutFlow.refusedDelivery>
  ) {
    return storefrontCheckoutFlow.refusedDelivery.apply(this, args);
  }

  chooseDelivery = (delivery: DeliveryChoice | undefined): void => {
    const current = this.state;
    if (
      current.kind === "catalog" &&
      current.context.basket.kind === "shipping"
    )
      this.updateBasket(current, { ...current.context.basket, delivery });
  };

  /**
   * What the design of this page offers for a gift. The shop's own tablet
   * offers none: it keeps nothing that a buyer wrote.
   */
  giftDesign(): GiftOption {
    return this.kioskMode ? "off" : this.checkoutDesign().gift;
  }

  /** What the buyer can ask for now: the design, less what the shop refused. */
  giftOffer(): GiftOption {
    return smallerOffer(this.giftDesign(), this.giftLimit);
  }

  /** The gift that an order asks for; undefined: the order is no gift. */
  giftDraft({ basket }: BuyerContext): GiftDraft | undefined {
    return offeredGift(this.giftOffer(), basket.gift);
  }

  changeGift = (gift: GiftDraft | undefined): void => {
    const current = this.state;
    if (current.kind === "catalog")
      this.updateBasket(current, { ...current.context.basket, gift });
  };

  refusedGift(...args: Parameters<typeof storefrontCheckoutFlow.refusedGift>) {
    return storefrontCheckoutFlow.refusedGift.apply(this, args);
  }

  /** One tap: the last order, at the next free time, to the review step. */
  orderUsual = (): void => {
    const current = this.state;
    const config = this.props.config;
    const usual = this.usual;
    if (
      current.kind !== "catalog" ||
      config.kind !== "cafe" ||
      usual === undefined ||
      current.continuation.kind !== "new"
    )
      return;
    const selection = cafeSelection(
      current.context.catalog,
      config,
      this.cafeLanguage,
    );
    if (!selection.ok) return;
    const typed = current.context.basket.buyerContact;
    const context: BuyerContext = {
      ...current.context,
      runId: newRunId(),
      basket: {
        kind: "cafe",
        items: usual.items,
        buyerContact: typed.email.trim().length > 0 ? typed : usual.contact,
      },
    };
    this.pickupChoice = undefined;
    this.checkoutOpen = true;
    saveStoredCheckoutContext(config, context);
    void this.submitCafeQuote(context, selection.value);
  };

  forgetUsual = (): void => {
    if (this.props.config.kind !== "cafe") return;
    forgetUsual(this.props.config);
    this.usual = undefined;
    this.forceUpdate();
  };

  componentWillUnmount(): void {
    window.removeEventListener("hashchange", this.handleHashChange);
    window.removeEventListener("popstate", this.handlePopState);
    this.cancelPoll();
    this.cancelQuoteTimer();
  }

  bootstrap(...args: Parameters<typeof storefrontRecovery.bootstrap>) {
    return storefrontRecovery.bootstrap.apply(this, args);
  }

  recoverBuyerContext(
    ...args: Parameters<typeof storefrontRecovery.recoverBuyerContext>
  ) {
    return storefrontRecovery.recoverBuyerContext.apply(this, args);
  }

  recoverSubmittedCheckout(
    ...args: Parameters<typeof storefrontRecovery.recoverSubmittedCheckout>
  ) {
    return storefrontRecovery.recoverSubmittedCheckout.apply(this, args);
  }

  recoverSquareCard(
    ...args: Parameters<typeof storefrontRecovery.recoverSquareCard>
  ) {
    return storefrontRecovery.recoverSquareCard.apply(this, args);
  }

  createCafeQuote = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const current = this.state;
    if (current.kind !== "catalog" || this.props.config.kind !== "cafe") return;
    if (!event.currentTarget.checkValidity()) {
      this.cafeContactSubmitted = true;
      focusFirstInvalidField(event.currentTarget);
      this.setState({ ...current, feedback: { kind: "none" } });
      return;
    }
    this.cafeContactSubmitted = false;
    const selection = cafeSelection(
      current.context.catalog,
      this.props.config,
      this.cafeLanguage,
    );
    if (!selection.ok) {
      this.setState({
        ...current,
        feedback: { kind: "error", message: selection.message },
      });
      return;
    }
    if (
      current.context.basket.kind !== "cafe" ||
      !cafeBasketHasItems(current.context.basket)
    ) {
      this.setState({
        ...current,
        feedback: {
          kind: "error",
          message: "Add at least one item to review your order.",
        },
      });
      return;
    }
    if (current.continuation.kind === "pickup") {
      void this.refreshPickupQuote({
        kind: "pickup_quote",
        context: current.context,
        quote: current.continuation.quote,
        expired: quoteHasExpired(current.continuation.quote),
        feedback: { kind: "none" },
      });
      return;
    }
    void this.submitCafeQuote(current.context, selection.value);
  };

  updateCafeQuantity = (menuEntryId: string, quantity: number): void => {
    const current = this.state;
    if (current.kind !== "catalog" || current.context.basket.kind !== "cafe")
      return;
    const basket = withCafeQuantity(
      current.context.basket,
      menuEntryId,
      boundedQuantity(quantity),
    );
    this.updateBasket(current, basket);
  };

  decreaseCafeQuantity = (event: React.MouseEvent<HTMLButtonElement>): void => {
    const current = this.state;
    if (current.kind !== "catalog" || current.context.basket.kind !== "cafe")
      return;
    const menuEntryId = this.cafeItemKey(event.currentTarget.dataset.itemKey);
    if (menuEntryId === undefined) return;
    this.updateCafeQuantity(
      menuEntryId,
      cafeBasketQuantity(current.context.basket, menuEntryId) - 1,
    );
  };

  increaseCafeQuantity = (event: React.MouseEvent<HTMLButtonElement>): void => {
    const current = this.state;
    if (current.kind !== "catalog" || current.context.basket.kind !== "cafe")
      return;
    const menuEntryId = this.cafeItemKey(event.currentTarget.dataset.itemKey);
    if (menuEntryId === undefined) return;
    this.updateCafeQuantity(
      menuEntryId,
      cafeBasketQuantity(current.context.basket, menuEntryId) + 1,
    );
  };

  changeCafeModifier = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const menuEntryId = this.cafeItemKey(
      event.currentTarget.dataset.menuEntryId,
    );
    if (menuEntryId === undefined) return;
    this.toggleCafeModifier(menuEntryId, event.currentTarget.value);
  };

  /** The basket key of an item that the current menu shows. */
  cafeItemKey(value: string | undefined): string | undefined {
    const current = this.state;
    if (
      value === undefined ||
      current.kind !== "catalog" ||
      this.props.config.kind !== "cafe"
    )
      return undefined;
    const selection = cafeSelection(
      current.context.catalog,
      this.props.config,
      this.cafeLanguage,
    );
    return selection.ok &&
      selection.value.products.some(
        hasCafeProductSelectionId.bind(undefined, value),
      )
      ? value
      : undefined;
  }

  changeCafeLanguage = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    const language = event.currentTarget.value;
    if (!isLanguage(language)) return;
    this.cafeLanguage = language;
    saveCafeLanguage(language);
    document.documentElement.lang = cafeInterfaceCopy(language).htmlLanguage;
    this.forceUpdate();
  };

  toggleCafeModifier = (
    menuEntryId: string,
    modifierOptionId: string,
  ): void => {
    const current = this.state;
    if (current.kind !== "catalog" || current.context.basket.kind !== "cafe")
      return;
    const basket = withCafeModifier(
      current.context.basket,
      menuEntryId,
      modifierOptionId,
    );
    this.updateBasket(current, basket);
  };

  updateBuyerContact = (
    field: keyof BuyerContactDraft,
    value: string,
  ): void => {
    const current = this.state;
    if (current.kind !== "catalog") return;
    if (
      field === "phone" &&
      !buyerPhoneIsVisible(buyerContactPolicy(current.context.session))
    )
      return;
    const basket: BuyerBasket = {
      ...current.context.basket,
      buyerContact: { ...current.context.basket.buyerContact, [field]: value },
    };
    this.updateBasket(current, basket);
  };

  changeBuyerEmail = (event: React.ChangeEvent<HTMLInputElement>): void => {
    this.updateBuyerContact("email", event.currentTarget.value);
  };

  changeBuyerPhone = (event: React.ChangeEvent<HTMLInputElement>): void => {
    this.updateBuyerContact("phone", event.currentTarget.value);
  };

  updateShippingSelection = (variantId: string, quantity: number): void => {
    const current = this.state;
    if (
      current.kind !== "catalog" ||
      current.context.basket.kind !== "shipping"
    )
      return;
    const listing = uniqueListing(current.context.catalog.listings, variantId);
    if (listing === undefined || listing.availability !== "available") return;
    const basket = shippingBasketWithQuantity(
      current.context.basket,
      variantId,
      quantity,
    );
    this.updateBasket(current, basket);
  };

  decreaseShippingQuantity = (
    event: React.MouseEvent<HTMLButtonElement>,
  ): void => {
    const current = this.state;
    if (
      current.kind !== "catalog" ||
      current.context.basket.kind !== "shipping"
    )
      return;
    const variantId = event.currentTarget.dataset.itemKey;
    if (variantId === undefined) return;
    const item = shippingBasketItem(current.context.basket, variantId);
    if (item === undefined) return;
    this.updateShippingSelection(variantId, item.quantity - 1);
  };

  increaseShippingQuantity = (
    event: React.MouseEvent<HTMLButtonElement>,
  ): void => {
    const current = this.state;
    if (
      current.kind !== "catalog" ||
      current.context.basket.kind !== "shipping"
    )
      return;
    const variantId = event.currentTarget.dataset.itemKey;
    if (variantId === undefined) return;
    const basket = current.context.basket;
    const item = shippingBasketItem(basket, variantId);
    this.updateShippingSelection(
      variantId,
      item === undefined ? 1 : item.quantity + 1,
    );
  };

  updateShippingAddress = (
    field: ShippingAddressField,
    value: string,
  ): void => {
    const current = this.state;
    if (
      current.kind !== "catalog" ||
      current.context.basket.kind !== "shipping"
    )
      return;
    const address = shippingAddressWithField(
      current.context.basket.address,
      field,
      value,
    );
    if (address === undefined) return;
    const basket: ShippingBasket = {
      ...current.context.basket,
      address,
    };
    this.updateBasket(current, basket);
  };

  updateBasket(
    current: Variant<StorefrontState, "catalog">,
    basket: BuyerBasket,
  ): void {
    const context: BuyerContext = {
      ...current.context,
      basket,
      runId: newRunId(),
    };
    saveStoredCheckoutContext(this.props.config, context);
    this.setState({ ...current, context, feedback: { kind: "none" } });
  }

  changeDiscountCode = (code: string | undefined): void => {
    void storefrontCheckoutFlow.changeDiscountCode.call(this, code);
  };

  changeRecipientName = (event: React.ChangeEvent<HTMLInputElement>): void => {
    this.updateShippingAddress("recipientName", event.currentTarget.value);
  };

  changeAddressLine1 = (event: React.ChangeEvent<HTMLInputElement>): void => {
    this.updateShippingAddress("addressLine1", event.currentTarget.value);
  };

  changePostalCode = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const { value } = event.currentTarget;
    this.unknownPostalCode = null;
    this.updateShippingAddress("postalCode", value);
    const postalCode = japanPostalCode(value);
    const { state } = this;
    if (
      postalCode !== undefined &&
      this.checkoutDesign().postalCodeFill &&
      state.kind === "catalog" &&
      state.context.basket.kind === "shipping" &&
      state.context.basket.address.countryCode === "JP"
    )
      void storefrontCheckoutFlow.fillFromPostalCode.call(this, postalCode);
  };

  changeShippingLocality = (
    event: React.ChangeEvent<HTMLInputElement>,
  ): void => {
    this.updateShippingAddress("locality", event.currentTarget.value);
  };

  changeShippingAdministrativeArea = (
    event: React.ChangeEvent<HTMLInputElement>,
  ): void => {
    this.updateShippingAddress("administrativeArea", event.currentTarget.value);
  };

  changeShippingCountry = (
    event: React.ChangeEvent<HTMLSelectElement>,
  ): void => {
    const current = this.state;
    if (
      current.kind !== "catalog" ||
      current.context.basket.kind !== "shipping"
    )
      return;
    const countryCode = parseShippingCountry(event.currentTarget.value);
    if (countryCode === undefined) return;
    const basket: ShippingBasket = {
      ...current.context.basket,
      address: initialShippingAddress(countryCode),
      delivery: undefined,
      shippingServiceCode: resolvedShippingServiceCode(
        current.context.catalog,
        countryCode,
        undefined,
      ),
    };
    this.updateBasket(current, basket);
  };

  changeShippingService = (
    event: React.ChangeEvent<HTMLInputElement>,
  ): void => {
    const current = this.state;
    if (
      current.kind !== "catalog" ||
      current.context.basket.kind !== "shipping"
    )
      return;
    const service = uniqueShippingService(
      current.context.catalog,
      current.context.basket.address.countryCode,
      event.currentTarget.value,
    );
    if (service === undefined) return;
    const basket: ShippingBasket = {
      ...current.context.basket,
      shippingServiceCode: service.service.code,
    };
    this.updateBasket(current, basket);
  };

  retryBootstrap = (): void => {
    void this.bootstrap();
  };

  returnToStore = (): void => {
    clearOrderStatusUrl(this.props.config);
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}`,
    );
    void this.bootstrap();
  };

  editBasket = (): void => {
    const current = this.state;
    if (current.kind !== "pickup_quote" && current.kind !== "shipping_quote")
      return;
    this.cancelQuoteTimer();
    this.setState({
      kind: "catalog",
      context: current.context,
      continuation:
        current.kind === "pickup_quote"
          ? { kind: "pickup", quote: current.quote }
          : { kind: "shipping", quote: current.quote },
      feedback: { kind: "none" },
    });
  };

  refreshQuote = (): void => {
    const current = this.state;
    if (current.kind === "pickup_quote") void this.refreshPickupQuote(current);
    if (current.kind === "shipping_quote")
      void this.refreshShippingQuote(current);
  };

  refreshPickupQuote(
    ...args: Parameters<typeof storefrontCheckoutFlow.refreshPickupQuote>
  ) {
    return storefrontCheckoutFlow.refreshPickupQuote.apply(this, args);
  }

  refreshShippingQuote(
    ...args: Parameters<typeof storefrontCheckoutFlow.refreshShippingQuote>
  ) {
    return storefrontCheckoutFlow.refreshShippingQuote.apply(this, args);
  }

  submitShippingRefresh(
    ...args: Parameters<typeof storefrontCheckoutFlow.submitShippingRefresh>
  ) {
    return storefrontCheckoutFlow.submitShippingRefresh.apply(this, args);
  }

  openNewCheckout(
    ...args: Parameters<typeof storefrontCheckoutFlow.openNewCheckout>
  ) {
    return storefrontCheckoutFlow.openNewCheckout.apply(this, args);
  }

  withoutRefusedCode(
    ...args: Parameters<typeof storefrontCheckoutFlow.withoutRefusedCode>
  ) {
    return storefrontCheckoutFlow.withoutRefusedCode.apply(this, args);
  }

  submitCafeQuote(
    ...args: Parameters<typeof storefrontCheckoutFlow.submitCafeQuote>
  ) {
    return storefrontCheckoutFlow.submitCafeQuote.apply(this, args);
  }

  prepareBuyerCart(
    ...args: Parameters<typeof storefrontCheckoutFlow.prepareBuyerCart>
  ) {
    return storefrontCheckoutFlow.prepareBuyerCart.apply(this, args);
  }

  createShippingQuote = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const current = this.state;
    if (current.kind !== "catalog" || this.props.config.kind !== "shipping")
      return;
    if (current.context.basket.kind !== "shipping") return;
    const form = event.currentTarget;
    if (!form.checkValidity()) {
      this.shippingFormSubmitted = true;
      focusFirstInvalidField(form);
      this.setState({ ...current, feedback: { kind: "none" } });
      return;
    }
    this.shippingFormSubmitted = false;
    // The carrier needs the block number, but some addresses have none: the
    // page asks one time, and the buyer can go on.
    const { address } = current.context.basket;
    if (
      address.countryCode === "JP" &&
      !hasBlockNumber(address.addressLine1) &&
      this.askedBlockNumber !== address.addressLine1
    ) {
      this.askedBlockNumber = address.addressLine1;
      form.querySelector<HTMLInputElement>("#addressLine1")?.focus();
      this.setState({ ...current, feedback: { kind: "none" } });
      return;
    }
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
    const serviceSelection = shippingServiceSelection(
      current.context.catalog,
      current.context.basket,
    );
    if (!serviceSelection.ok) {
      this.setState({
        ...current,
        feedback: { kind: "error", message: serviceSelection.message },
      });
      return;
    }
    if (current.continuation.kind === "shipping") {
      void this.refreshShippingQuote({
        kind: "shipping_quote",
        context: current.context,
        quote: current.continuation.quote,
        expired: quoteHasExpired(current.continuation.quote),
        feedback: { kind: "none" },
      });
      return;
    }
    void this.validateShippingAddress(current.context, {
      kind: "new",
      operationId: current.context.runId,
    });
  };

  validateShippingAddress(
    ...args: Parameters<typeof storefrontCheckoutFlow.validateShippingAddress>
  ) {
    return storefrontCheckoutFlow.validateShippingAddress.apply(this, args);
  }

  acceptShippingAddressCorrection = (): void => {
    const current = this.state;
    if (current.kind !== "shipping_address_correction") return;
    if (current.context.basket.kind !== "shipping") return;
    const address = shippingAddressForCountry(
      current.validation.proposedAddress,
      current.context.basket.address.countryCode,
    );
    if (address === undefined) {
      this.restoreShippingCatalog(current.context, current.continuation, {
        kind: "error",
        message: CHECKOUT_FIELD_COPY[this.cafeLanguage].otherDestination,
      });
      return;
    }
    this.continueWithValidatedShippingAddress(
      current.context,
      current.continuation,
      address,
      {
        kind: "accepted_correction",
        addressValidationReference: current.validation.validationReference,
      },
    );
  };

  keepShippingAddress = (): void => {
    const current = this.state;
    if (
      current.kind !== "shipping_address_correction" ||
      current.context.basket.kind !== "shipping"
    )
      return;
    this.continueWithValidatedShippingAddress(
      current.context,
      current.continuation,
      current.context.basket.address,
      {
        kind: "accepted_as_entered",
        addressValidationReference: current.validation.validationReference,
      },
    );
  };

  editShippingAddressCorrection = (): void => {
    const current = this.state;
    if (current.kind !== "shipping_address_correction") return;
    this.restoreShippingCatalog(current.context, current.continuation, {
      kind: "none",
    });
  };

  continueWithValidatedShippingAddress(
    ...args: Parameters<
      typeof storefrontCheckoutFlow.continueWithValidatedShippingAddress
    >
  ) {
    return storefrontCheckoutFlow.continueWithValidatedShippingAddress.apply(
      this,
      args,
    );
  }

  restoreShippingCatalog(
    ...args: Parameters<typeof storefrontCheckoutFlow.restoreShippingCatalog>
  ) {
    return storefrontCheckoutFlow.restoreShippingCatalog.apply(this, args);
  }

  submitShippingQuote(
    ...args: Parameters<typeof storefrontCheckoutFlow.submitShippingQuote>
  ) {
    return storefrontCheckoutFlow.submitShippingQuote.apply(this, args);
  }

  pay = (): void => {
    const current = this.state;
    if (
      (current.kind === "pickup_quote" || current.kind === "shipping_quote") &&
      !current.expired
    )
      void this.openPayment(current.context, current.quote);
    if (
      current.kind === "indeterminate_pickup" ||
      current.kind === "indeterminate_shipping"
    )
      void this.reconcilePayment(current.context, current.quote, {
        kind: "provider_ui_completed",
      });
  };

  openPayment(...args: Parameters<typeof storefrontPayment.openPayment>) {
    return storefrontPayment.openPayment.apply(this, args);
  }

  finishPayment = (
    ...args: Parameters<typeof storefrontPayment.finishPayment>
  ): void => {
    void storefrontPayment.finishPayment.apply(this, args);
  };

  leavePayment = (): void => {
    void storefrontPayment.leavePayment.apply(this);
  };

  endPayment(...args: Parameters<typeof storefrontPayment.endPayment>) {
    return storefrontPayment.endPayment.apply(this, args);
  }

  openSquareCard = (): void => {
    void storefrontPayment.openSquareCard.apply(this);
  };

  startSquareCard(
    ...args: Parameters<typeof storefrontPayment.startSquareCard>
  ) {
    return storefrontPayment.startSquareCard.apply(this, args);
  }

  paySquareCard = (sourceToken: string): void => {
    const current = this.state;
    if (
      current.kind === "payment_pickup" ||
      current.kind === "payment_shipping"
    )
      void this.reconcilePayment(current.context, current.quote, {
        kind: "square_source_token",
        sourceToken,
      });
  };

  reconcilePayment(
    ...args: Parameters<typeof storefrontPayment.reconcilePayment>
  ) {
    return storefrontPayment.reconcilePayment.apply(this, args);
  }

  restoreQuote(...args: Parameters<typeof storefrontPayment.restoreQuote>) {
    return storefrontPayment.restoreQuote.apply(this, args);
  }

  readQuote(...args: Parameters<typeof storefrontPayment.readQuote>) {
    return storefrontPayment.readQuote.apply(this, args);
  }

  readPlacedOrder(
    ...args: Parameters<typeof storefrontPayment.readPlacedOrder>
  ) {
    return storefrontPayment.readPlacedOrder.apply(this, args);
  }

  showOrder(...args: Parameters<typeof storefrontCheckoutFlow.showOrder>) {
    return storefrontCheckoutFlow.showOrder.apply(this, args);
  }

  startNewOrder = (): void => {
    const current = this.state;
    if (current.kind !== "declined") return;
    this.checkoutOpen = true;
    this.restartOrder(current.context, { kind: "none" });
  };

  restartOrder(...args: Parameters<typeof storefrontPayment.restartOrder>) {
    return storefrontPayment.restartOrder.apply(this, args);
  }

  copyOrderLink = (): void => {
    const current = this.state;
    if (current.kind !== "pickup_order" && current.kind !== "shipping_order")
      return;
    void this.writeOrderLink(current);
  };

  writeOrderLink(
    ...args: Parameters<typeof storefrontCheckoutFlow.writeOrderLink>
  ) {
    return storefrontCheckoutFlow.writeOrderLink.apply(this, args);
  }

  clearPickupKiosk = (): void => {
    if (this.state.kind !== "pickup_order" || this.props.config.kind !== "cafe")
      return;
    this.cancelPoll();
    clearOrderStatusUrl(this.props.config);
    window.history.replaceState(null, "", window.location.pathname);
    void this.bootstrap();
  };

  refreshOrder = (): void => {
    const current = this.state;
    if (current.kind !== "pickup_order" && current.kind !== "shipping_order")
      return;
    void this.pollOrder(current);
  };

  pollOrder(...args: Parameters<typeof storefrontCheckoutFlow.pollOrder>) {
    return storefrontCheckoutFlow.pollOrder.apply(this, args);
  }

  schedulePoll(): void {
    this.cancelPoll();
    if (
      this.state.kind !== "pickup_order" &&
      this.state.kind !== "shipping_order"
    )
      return;
    if (!orderNeedsPolling(this.state.order)) return;
    this.pollTimer = window.setTimeout(this.refreshOrder, 4_000);
  }

  cancelPoll(): void {
    if (this.pollTimer !== undefined) window.clearTimeout(this.pollTimer);
    this.pollTimer = undefined;
  }

  scheduleQuoteExpiry(): void {
    this.cancelQuoteTimer();
    const current = this.state;
    if (
      (current.kind !== "pickup_quote" && current.kind !== "shipping_quote") ||
      current.expired
    )
      return;
    const delay = Date.parse(current.quote.quote.expiresAt) - Date.now();
    if (delay <= 0) {
      this.markQuoteExpired();
      return;
    }
    this.quoteTimer = window.setTimeout(this.markQuoteExpired, delay);
  }

  markQuoteExpired = (): void => {
    const current = this.state;
    if (current.kind === "pickup_quote" || current.kind === "shipping_quote") {
      this.setState({ ...current, expired: true, feedback: { kind: "none" } });
    }
  };

  cancelQuoteTimer(): void {
    if (this.quoteTimer !== undefined) window.clearTimeout(this.quoteTimer);
    this.quoteTimer = undefined;
  }

  /** Where the shop's own name leads. */
  homeHref(): string {
    const { config } = this.props;
    if (config.kind === "shipping") return "/store/shipping";
    switch (config.presentation) {
      // An order page (`menu.<domain>/<shop name>/` or `/shops/<merchantId>`)
      // links to its own path.
      case "menu":
        return window.location.pathname;
      case "patisserie":
        return "/";
      case "nuki":
        return "/store/cafe";
      default:
        return assertNever(config.presentation, "Unhandled presentation");
    }
  }

  checkoutDesign(): CheckoutDesign {
    return designOfState(this.state);
  }

  merchantDisplayName(): string {
    return "context" in this.state
      ? this.state.context.session.checkoutProfileConfiguration
          .presentationPolicy.merchantDisplayName
      : this.props.config.name;
  }

  renderLanguageSelect(): React.ReactNode {
    const label = cafeInterfaceCopy(this.cafeLanguage).languageLabel;
    return (
      // The name of the language sizes the list of the shop page on an iPhone.
      <label
        className="language-select"
        data-language-name={LANGUAGE_NAMES[this.cafeLanguage]}
      >
        <span className="sr-only">{label}</span>
        <select
          aria-label={label}
          value={this.cafeLanguage}
          onChange={this.changeCafeLanguage}
        >
          {this.cafeLanguageChoices().map(languageOption)}
        </select>
      </label>
    );
  }

  /** The checkout and the order fill the screen: no menu header, no footer. */
  renderFullScreen(
    page: Readonly<{
      steps: React.ReactNode;
      order: React.ReactNode;
      checkout: boolean;
    }>,
  ): React.ReactNode {
    const { config } = this.props;
    const copy = CHECKOUT_PAGE_COPY[this.cafeLanguage];
    const shop = config.kind === "cafe" && config.presentation !== "nuki";
    return (
      <div
        className={`storefront storefront-${config.kind} checkout-page${shop ? " checkout-page-shop" : ""}`}
        style={checkoutDesignStyle(this.checkoutDesign())}
        lang={this.cafeLanguage}
      >
        <a className="skip-link" href="#main">
          {cafeInterfaceCopy(this.cafeLanguage).skipLink}
        </a>
        <CheckoutLayout
          shopName={this.merchantDisplayName()}
          homeHref={this.homeHref()}
          title={page.checkout ? copy.title : undefined}
          back={
            page.checkout && !this.checkoutHolds()
              ? {
                  label:
                    config.kind === "cafe" ? copy.backToMenu : copy.backToShop,
                  onBack: this.backToMenu,
                }
              : undefined
          }
          tools={this.renderLanguageSelect()}
          order={page.order}
        >
          {page.steps}
        </CheckoutLayout>
        <div className="sr-only" role="status">
          {statusMessage(this.state)}
        </div>
      </div>
    );
  }

  render(): React.ReactNode {
    // The cart drawer belongs to the menu; a checkout or an order closes it.
    if (this.state.kind !== "catalog" || this.checkoutOpen)
      this.cartOpen = false;
    if (
      this.state.kind !== "payment_pickup" &&
      this.state.kind !== "payment_shipping"
    )
      this.paymentPending = false;
    const checkout = this.checkoutState();
    if (checkout !== undefined)
      return this.renderFullScreen({
        steps: this.renderCheckoutSteps(checkout),
        order: this.renderCheckoutOrder(checkout),
        checkout: true,
      });
    if (
      this.state.kind === "pickup_order" ||
      this.state.kind === "shipping_order"
    )
      return this.renderFullScreen({
        steps: this.renderOrderSteps(this.state),
        order: this.renderPlacedOrder(this.state),
        checkout: false,
      });
    const orderStatusHref = this.orderStatusHref();
    const cafeCopy = cafeInterfaceCopy(this.cafeLanguage);
    const merchantDisplayName = this.merchantDisplayName();
    const patisserie =
      this.props.config.kind === "cafe" &&
      this.props.config.presentation === "patisserie";
    // An order page shows only the shop's own name: no demo tagline.
    const orderPage =
      this.props.config.kind === "cafe" &&
      this.props.config.presentation === "menu";
    // The shop's own pages have the shop's look; the menu's section bar holds
    // the links of the header.
    const shopPage = patisserie || orderPage;
    const orderMenu =
      orderPage &&
      (this.state.kind === "catalog" || this.state.kind === "booting");
    const patisserieMenu =
      patisserie &&
      (this.state.kind === "catalog" || this.state.kind === "booting");
    const mastheadOwnsTitle = orderMenu || patisserieMenu;
    const homeHref = this.homeHref();
    return (
      <div
        className={`storefront storefront-${this.props.config.kind}${shopPage ? " storefront-shop" : ""}${orderMenu ? " storefront-order-menu" : ""}${patisserieMenu ? " storefront-patisserie-menu" : ""}`}
      >
        <a className="skip-link" href="#main">
          {this.props.config.kind === "cafe"
            ? cafeCopy.skipLink
            : "Skip to shopping"}
        </a>
        <header className="site-header">
          {/* On a shop menu page the centered masthead holds the shop's name. */}
          {mastheadOwnsTitle ? null : (
            <a className="wordmark" href={homeHref}>
              {shopPage ? null : (
                <span aria-hidden="true" className="wordmark-mark">
                  N
                </span>
              )}
              <span className="wordmark-copy">
                <strong>{merchantDisplayName}</strong>
                {orderPage ? null : (
                  <small>
                    {this.props.config.kind === "cafe"
                      ? cafeCopy.headerDetail
                      : "Baked in Tokyo · Delivered abroad"}
                  </small>
                )}
              </span>
            </a>
          )}
          <div className="site-actions">
            {this.props.config.kind === "cafe"
              ? this.renderLanguageSelect()
              : null}
            {orderMenu ||
            (patisserie && this.state.kind === "catalog") ? null : (
              <nav aria-label="Store" className="store-nav">
                <a aria-current="page" href={homeHref}>
                  {this.props.config.kind === "cafe"
                    ? cafeCopy.menuNav
                    : "Shop"}
                </a>
                {orderStatusHref === undefined ? null : (
                  <a href={orderStatusHref}>
                    {this.props.config.kind === "cafe"
                      ? cafeCopy.orderStatusNav
                      : "Order status"}
                  </a>
                )}
              </nav>
            )}
          </div>
        </header>
        <main
          id="main"
          className={`store-main store-main-${this.props.config.kind}`}
          tabIndex={-1}
        >
          {this.renderState()}
        </main>
        <footer className="site-footer">
          <div className="site-footer-brand">
            <strong>{merchantDisplayName}</strong>
            <p>
              {this.props.config.kind === "cafe"
                ? cafeCopy.footerPickup
                : "Carrier service and estimated delivery dates are confirmed in your quote."}
            </p>
          </div>
          <div className="site-footer-meta">
            <p>
              {this.props.config.kind === "cafe"
                ? orderPage
                  ? cafeCopy.footerPrices
                  : cafeCopy.footerTrust
                : "Shipping, duty, and tax shown before payment · Prices in JPY"}
            </p>
            <a href="#main">
              {this.props.config.kind === "cafe" && this.cafeLanguage === "ja"
                ? "ページ上部へ"
                : "Back to top"}
            </a>
          </div>
        </footer>
        <div className="sr-only" role="status">
          {statusMessage(this.state)}
        </div>
      </div>
    );
  }

  orderStatusHref(
    ...args: Parameters<typeof storefrontOrderViews.orderStatusHref>
  ) {
    return storefrontOrderViews.orderStatusHref.apply(this, args);
  }

  renderState(): React.ReactNode {
    switch (this.state.kind) {
      case "booting": {
        const label =
          this.cafeLanguage === "ja"
            ? "本日のメニューを読み込んでいます"
            : "Loading today’s menu";
        if (this.props.config.kind !== "cafe")
          return <CatalogSkeleton label={label} />;
        switch (this.props.config.presentation) {
          case "patisserie":
            return <PatisserieMenuSkeleton label={label} />;
          case "menu":
            return <OrderMenuSkeleton label={label} />;
          case "nuki":
            return <CatalogSkeleton label={label} />;
          default:
            return assertNever(
              this.props.config.presentation,
              "Unhandled presentation",
            );
        }
      }
      case "failed": {
        const copy = failureViewCopy(
          this.props.config.kind,
          this.cafeLanguage,
          this.state.failure.kind,
        );
        return (
          <StatusView
            title={copy.title}
            detail={this.state.failure.message}
            actionLabel={copy.action}
            onAction={
              this.state.failure.kind === "order_access"
                ? this.returnToStore
                : this.retryBootstrap
            }
          />
        );
      }
      case "catalog":
        return this.props.config.kind === "cafe"
          ? this.renderCafeCatalog(this.state, this.props.config)
          : this.renderShippingCatalog(this.state);
      // renderFullScreen shows every other state.
      default:
        return null;
    }
  }

  renderCafeCatalog(
    ...args: Parameters<typeof storefrontCatalogViews.renderCafeCatalog>
  ) {
    return storefrontCatalogViews.renderCafeCatalog.apply(this, args);
  }

  placeBasket(...args: Parameters<typeof storefrontCatalogViews.placeBasket>) {
    return storefrontCatalogViews.placeBasket.apply(this, args);
  }

  openCart = (): void => {
    this.cartOpen = true;
    this.forceUpdate();
  };

  closeCart = (): void => {
    this.cartOpen = false;
    this.forceUpdate();
  };

  renderPatisserieMenu(
    ...args: Parameters<typeof storefrontCatalogViews.renderPatisserieMenu>
  ) {
    return storefrontCatalogViews.renderPatisserieMenu.apply(this, args);
  }

  renderPublishedMenu(
    ...args: Parameters<typeof storefrontCatalogViews.renderPublishedMenu>
  ) {
    return storefrontCatalogViews.renderPublishedMenu.apply(this, args);
  }

  renderCafeModifiers(
    ...args: Parameters<typeof storefrontCatalogViews.renderCafeModifiers>
  ) {
    return storefrontCatalogViews.renderCafeModifiers.apply(this, args);
  }

  renderCafeProducts(
    ...args: Parameters<typeof storefrontCatalogViews.renderCafeProducts>
  ) {
    return storefrontCatalogViews.renderCafeProducts.apply(this, args);
  }

  renderCafeProduct(
    ...args: Parameters<typeof storefrontCatalogViews.renderCafeProduct>
  ) {
    return storefrontCatalogViews.renderCafeProduct.apply(this, args);
  }

  renderShippingCatalog(
    ...args: Parameters<typeof storefrontCatalogViews.renderShippingCatalog>
  ) {
    return storefrontCatalogViews.renderShippingCatalog.apply(this, args);
  }

  renderShippingListings(
    ...args: Parameters<typeof storefrontCatalogViews.renderShippingListings>
  ) {
    return storefrontCatalogViews.renderShippingListings.apply(this, args);
  }

  renderShippingListing(
    ...args: Parameters<typeof storefrontCatalogViews.renderShippingListing>
  ) {
    return storefrontCatalogViews.renderShippingListing.apply(this, args);
  }

  checkoutState(
    ...args: Parameters<typeof storefrontCheckoutViews.checkoutState>
  ) {
    return storefrontCheckoutViews.checkoutState.apply(this, args);
  }

  checkoutHolds(
    ...args: Parameters<typeof storefrontCheckoutViews.checkoutHolds>
  ) {
    return storefrontCheckoutViews.checkoutHolds.apply(this, args);
  }

  renderCheckoutSteps(
    ...args: Parameters<typeof storefrontCheckoutViews.renderCheckoutSteps>
  ) {
    return storefrontCheckoutViews.renderCheckoutSteps.apply(this, args);
  }

  renderCheckoutAnswers(
    ...args: Parameters<typeof storefrontCheckoutViews.renderCheckoutAnswers>
  ) {
    return storefrontCheckoutViews.renderCheckoutAnswers.apply(this, args);
  }

  renderContactFields(
    ...args: Parameters<typeof storefrontCheckoutViews.renderContactFields>
  ) {
    return storefrontCheckoutViews.renderContactFields.apply(this, args);
  }

  renderPickupForm(
    ...args: Parameters<typeof storefrontCheckoutViews.renderPickupForm>
  ) {
    return storefrontCheckoutViews.renderPickupForm.apply(this, args);
  }

  renderShippingForm(
    ...args: Parameters<typeof storefrontCheckoutViews.renderShippingForm>
  ) {
    return storefrontCheckoutViews.renderShippingForm.apply(this, args);
  }

  renderAddressCorrection(
    ...args: Parameters<typeof storefrontCheckoutViews.renderAddressCorrection>
  ) {
    return storefrontCheckoutViews.renderAddressCorrection.apply(this, args);
  }

  renderDiscountCode(
    ...args: Parameters<typeof storefrontCheckoutViews.renderDiscountCode>
  ) {
    return storefrontCheckoutViews.renderDiscountCode.apply(this, args);
  }

  renderGift(...args: Parameters<typeof storefrontCheckoutViews.renderGift>) {
    return storefrontCheckoutViews.renderGift.apply(this, args);
  }

  renderCheckoutOrder(
    ...args: Parameters<typeof storefrontCheckoutViews.renderCheckoutOrder>
  ) {
    return storefrontCheckoutViews.renderCheckoutOrder.apply(this, args);
  }

  quotedOrder(...args: Parameters<typeof storefrontCheckoutViews.quotedOrder>) {
    return storefrontCheckoutViews.quotedOrder.apply(this, args);
  }

  basketOrder(...args: Parameters<typeof storefrontCheckoutViews.basketOrder>) {
    return storefrontCheckoutViews.basketOrder.apply(this, args);
  }

  renderOrderSteps(
    ...args: Parameters<typeof storefrontOrderViews.renderOrderSteps>
  ) {
    return storefrontOrderViews.renderOrderSteps.apply(this, args);
  }

  renderPickupOrder(
    ...args: Parameters<typeof storefrontOrderViews.renderPickupOrder>
  ) {
    return storefrontOrderViews.renderPickupOrder.apply(this, args);
  }

  renderShippingOrder(
    ...args: Parameters<typeof storefrontOrderViews.renderShippingOrder>
  ) {
    return storefrontOrderViews.renderShippingOrder.apply(this, args);
  }

  renderOrderPage(
    ...args: Parameters<typeof storefrontOrderViews.renderOrderPage>
  ) {
    return storefrontOrderViews.renderOrderPage.apply(this, args);
  }

  renderPlacedOrder(
    ...args: Parameters<typeof storefrontOrderViews.renderPlacedOrder>
  ) {
    return storefrontOrderViews.renderPlacedOrder.apply(this, args);
  }
}
