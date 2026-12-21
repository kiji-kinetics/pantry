// A guest buyer of the Japan cookie shop who ships two boxes to Singapore,
// or to another address, for the shipping journeys of Plan 77.
import type {
  CommerceAdminClient,
  CommerceBuyerQuotedShippingCheckoutV1,
  CommerceDeliveryDatesV1,
  CommerceStorefrontClient,
} from "@kiji-kinetics/commerce-client";

import type { DeliveryChoice } from "@kiji-kinetics/commerce-contracts/records/delivery-plan";
import type { OrderDetails } from "@kiji-kinetics/commerce-contracts/records/order-details";

import { shippingStorefront } from "../scripts/configure-plan22-phase4-shipping.ts";
import { merchantId, organisationId, required } from "./journey-support.ts";

export const PARCEL_SHOP = "storefront_cookie_store_sg";
export const DOMESTIC_SHOP = "storefront_cookie_store_jp";

/** A shipping address as the buyer types it. */
export type ParcelAddress = Parameters<
  CommerceStorefrontClient["validateShippingAddress"]
>[3]["address"];

const SINGAPORE: ParcelAddress = {
  countryCode: "SG",
  recipientName: "Mei Lim",
  addressLine1: "1 Raffles Quay",
  locality: "Singapore",
  postalCode: "018956",
};

export type ParcelQuote =
  | Readonly<{
      outcome: "quoted";
      checkout: CommerceBuyerQuotedShippingCheckoutV1;
    }>
  | Readonly<{ outcome: "rejected"; error: unknown }>;

type ParcelCart = Readonly<{
  cart: Readonly<{ cartId: string; revision: number }>;
  validation: Extract<
    Awaited<ReturnType<CommerceStorefrontClient["validateShippingAddress"]>>,
    { ok: true }
  >["value"] & { state: "accepted" };
  serviceCode: string;
}>;

export const TOKYO: ParcelAddress = {
  countryCode: "JP",
  recipientName: "Ken Sato",
  addressLine1: "1-1 Marunouchi",
  locality: "Chiyoda-ku",
  administrativeArea: "Tokyo",
  postalCode: "100-0005",
};

/** Staff quote and buy the carrier's label of a shipment. */
export async function buyLabel(
  staff: CommerceAdminClient,
  shipmentId: string,
): Promise<void> {
  const before = await required(staff.readSnapshot(merchantId));
  const shipment = before.resources.shipments.find(
    (item) => item.id === shipmentId,
  );
  if (shipment === undefined) throw new Error(`${shipmentId} is missing`);
  const rate = await required(
    staff.quoteShipmentLabelRate({
      merchantId,
      idempotencyKey: `rate_${shipmentId}`,
      shipmentId,
      shipmentRevision: shipment.revision,
    }),
  );
  if (rate.outcome !== "quoted") throw new Error(JSON.stringify(rate));
  await required(
    staff.purchaseShippingLabel({
      merchantId,
      expectedMerchantRevision: before.merchantRevision,
      idempotencyKey: `label_${shipmentId}`,
      shipmentId,
      shipmentRevision: shipment.revision,
      labelRateId: rate.rate.labelRateId,
      labelAttemptId: `label_${shipmentId}_attempt`,
    }),
  );
}

/** A guest buyer who ships two boxes of cookies to Singapore. */
export class ParcelBuyer {
  readonly #client: CommerceStorefrontClient;
  readonly #name: string;
  readonly #token: string;
  readonly #shop: string;
  /** Discount codes this buyer enters at checkout. */
  discountCodes: readonly string[] = [];
  /** The delivery date this buyer chooses; without one, as soon as possible. */
  delivery: DeliveryChoice | undefined;
  /** The gift that this buyer makes of the parcel (Plan 190). */
  orderDetails: OrderDetails | undefined;
  #steps = 0;

  private constructor(
    client: CommerceStorefrontClient,
    name: string,
    token: string,
    shop: string,
  ) {
    this.#client = client;
    this.#name = name;
    this.#token = token;
    this.#shop = shop;
  }

  static async start(
    client: CommerceStorefrontClient,
    name: string,
    shop = PARCEL_SHOP,
  ): Promise<ParcelBuyer> {
    const session = await required(
      client.createSession(merchantId, shop, {
        schemaVersion: "commerce.create-buyer-session.v1",
        buyer: { kind: "guest" },
      }),
    );
    return new ParcelBuyer(client, name, session.token, shop);
  }

  /** "open", or the kind of the catalog read's failure. */
  async catalogStatus(): Promise<string> {
    const result = await this.#client.readCatalog(
      merchantId,
      this.#shop,
      this.#token,
    );
    return result.ok ? "open" : result.error.kind;
  }

  /** The delivery dates that the page offers for the carrier of a cart. */
  async deliveryDates({
    validation,
    serviceCode,
  }: ParcelCart): Promise<CommerceDeliveryDatesV1> {
    return required(
      this.#client.readDeliveryDates(merchantId, this.#shop, this.#token, {
        countryCode: validation.address.countryCode,
        serviceCode,
      }),
    );
  }

  /** The quote, or the refusal of a market. */
  async quote(
    marketId?: string,
    address: ParcelAddress = SINGAPORE,
  ): Promise<ParcelQuote> {
    return this.checkout(await this.prepare(address), marketId);
  }

  /** Reads the catalog, fills the cart and has the address accepted. */
  async prepare(address: ParcelAddress = SINGAPORE): Promise<ParcelCart> {
    const catalog = await required(
      this.#client.readCatalog(merchantId, this.#shop, this.#token),
    );
    const listing = catalog.listings.find(
      (item) => item.availability === "available",
    );
    const service =
      catalog.storefront.fulfillment === "shipping"
        ? catalog.storefront.shippingServices.find(
            (item) =>
              item.destinationCountry === address.countryCode &&
              item.availability.state === "available",
          )
        : undefined;
    if (listing === undefined || service === undefined)
      throw new Error(
        `The shipping storefront sells nothing to ${address.countryCode}`,
      );
    const cart = await required(
      this.#client.createCart(merchantId, this.#shop, this.#token, {
        schemaVersion: "commerce.create-buyer-cart.v1",
        idempotencyKey: this.#key("cart"),
        lines: [{ kind: "catalog", variantId: listing.variantId, quantity: 2 }],
      }),
    );
    const validation = await required(
      this.#client.validateShippingAddress(
        merchantId,
        this.#shop,
        this.#token,
        {
          schemaVersion: "commerce.validate-buyer-shipping-address.v1",
          idempotencyKey: this.#key("address"),
          address,
        },
      ),
    );
    if (validation.state !== "accepted")
      throw new Error(`The ${address.countryCode} address was not accepted`);
    return { cart, validation, serviceCode: service.service.code };
  }

  /** The checkout of a prepared cart, or its refusal. */
  async checkout(
    { cart, validation, serviceCode }: ParcelCart,
    marketId?: string,
  ): Promise<ParcelQuote> {
    const result = await this.#client.createShippingCheckout(
      merchantId,
      this.#shop,
      this.#token,
      {
        schemaVersion: "commerce.create-buyer-shipping-checkout.v1",
        idempotencyKey: this.#key("checkout"),
        cartId: cart.cartId,
        cartRevision: cart.revision,
        buyer: {
          kind: "guest",
          contact: { kind: "email", email: `${this.#name}@example.test` },
        },
        shippingServiceCode: serviceCode,
        shippingDestination: {
          kind: "provided_address",
          address: validation.address,
          acceptance: {
            kind: "accepted_as_entered",
            addressValidationReference: validation.validationReference,
          },
        },
        ...(marketId === undefined ? {} : { marketId }),
        ...(this.discountCodes.length === 0
          ? {}
          : { discountCodes: this.discountCodes }),
        ...(this.delivery === undefined ? {} : { delivery: this.delivery }),
        ...(this.orderDetails === undefined
          ? {}
          : { orderDetails: this.orderDetails }),
      },
    );
    return parcelQuote(result);
  }

  #key(step: string): string {
    return `${this.#name}_${step}_${(this.#steps += 1)}`;
  }

  /**
   * A new quote of the checkout for the same address and lines. It keeps the
   * delivery date, unless `delivery` names another, or null for none, and the
   * gift in the same way.
   */
  async refresh(
    checkout: CommerceBuyerQuotedShippingCheckoutV1,
    { validation, serviceCode }: ParcelCart,
    delivery?: DeliveryChoice | null,
    orderDetails?: OrderDetails | null,
  ): Promise<ParcelQuote> {
    return parcelQuote(
      await this.#client.refreshShippingCheckout(
        merchantId,
        this.#shop,
        checkout.checkoutId,
        this.#token,
        {
          schemaVersion: "commerce.refresh-buyer-shipping-checkout.v1",
          idempotencyKey: this.#key("refresh"),
          ...(delivery === undefined ? {} : { delivery }),
          ...(orderDetails === undefined ? {} : { orderDetails }),
          checkoutRevision: checkout.revision,
          quoteDigest: checkout.quote.quoteDigest,
          lines: checkout.quote.lines.map((line) => ({
            variantId: line.variantId,
            quantity: line.quantity,
          })),
          shippingServiceCode: serviceCode,
          shippingDestination: {
            kind: "provided_address",
            address: validation.address,
            acceptance: {
              kind: "accepted_as_entered",
              addressValidationReference: validation.validationReference,
            },
          },
        },
      ),
    );
  }

  async pay(checkout: CommerceBuyerQuotedShippingCheckoutV1) {
    const key = `${this.#name}_payment`;
    const session = await required(
      this.#client.createPaymentSession(
        merchantId,
        this.#shop,
        checkout.checkoutId,
        this.#token,
        {
          schemaVersion: "commerce.create-buyer-payment-session.v1",
          idempotencyKey: key,
          checkoutRevision: checkout.revision,
          quoteDigest: checkout.quote.quoteDigest,
          returnUrl: "https://commerce.test/store/cookies",
        },
      ),
    );
    if (session.state !== "ready")
      throw new Error(`${this.#name} payment is not ready`);
    return required(
      this.#client.reconcilePayment(
        merchantId,
        this.#shop,
        checkout.checkoutId,
        this.#token,
        {
          schemaVersion: "commerce.reconcile-buyer-payment.v1",
          idempotencyKey: key,
          checkoutRevision: checkout.revision,
          quoteDigest: checkout.quote.quoteDigest,
          confirmation: { kind: "provider_ui_completed" },
        },
      ),
    );
  }
}

function parcelQuote(
  result: Awaited<
    ReturnType<CommerceStorefrontClient["createShippingCheckout"]>
  >,
): ParcelQuote {
  if (result.ok) return { outcome: "quoted", checkout: result.value };
  if (result.error.kind === "rejected")
    return { outcome: "rejected", error: result.error.error };
  throw new Error(JSON.stringify(result.error));
}

/** The checkout of a quote that must not be refused. */
export function quotedParcel(
  quote: ParcelQuote,
): CommerceBuyerQuotedShippingCheckoutV1 {
  if (quote.outcome !== "quoted") throw new Error(JSON.stringify(quote.error));
  return quote.checkout;
}

/** A second storefront of the shop that ships the cookies inside Japan. */
export async function openDomesticShop(
  staff: CommerceAdminClient,
): Promise<void> {
  const snapshot = await required(staff.readSnapshot(merchantId));
  const base = shippingStorefront(
    { merchantId, organisationId },
    snapshot.merchantRevision,
  );
  const channelId = "channel_cookie_store_jp";
  const variantId = "variant_cookie_box_jp";
  const profileId = "shipping_profile_jp";
  const configured = await required(
    staff.configureShippingStorefront({
      ...base,
      idempotencyKey: "domestic_storefront",
      salesChannel: {
        ...base.salesChannel,
        id: channelId,
        name: "Japan cookie store",
      },
      product: { ...base.product, id: "product_cookie_box_jp" },
      variant: {
        ...base.variant,
        id: variantId,
        productId: "product_cookie_box_jp",
        sku: "COOKIE-BOX-6-JP",
      },
      offer: {
        ...base.offer,
        id: "offer_cookie_box_jp",
        variantId,
        salesChannelId: channelId,
      },
      storefront: {
        ...base.storefront,
        storefrontId: DOMESTIC_SHOP,
        name: "Japan cookie store",
        salesChannelId: channelId,
        fulfillment: {
          kind: "shipping",
          originLocationId: "location_tokyo_fulfillment",
          shippingProfileId: profileId,
        },
      },
      consumptionPlan: {
        ...base.consumptionPlan,
        consumptionPlanId: "consumption_plan_cookie_box_jp",
        variantId,
      },
      shippingProfile: {
        ...base.shippingProfile,
        shippingProfileId: profileId,
        name: "Japan",
        routes: [
          {
            kind: "domestic_japan",
            routeId: "route_jp_domestic_yamato",
            zoneId: "zone_domestic_japan",
            carrierRateCapabilityId: "carrier_rate_yamato_test",
            serviceCodes: ["takkyubin_test"],
          },
        ],
      },
      shippingSpecification: {
        ...base.shippingSpecification,
        variantId,
        shippingProfileId: profileId,
      },
    }),
  );
  if (configured.outcome !== "applied")
    throw new Error("The domestic storefront was not configured");
}
