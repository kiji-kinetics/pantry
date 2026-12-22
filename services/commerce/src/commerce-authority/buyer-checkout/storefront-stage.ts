import type { CommerceDeliveryDatesV1 } from "@kiji-kinetics/commerce-contracts/records/api-delivery-schedule";
import { deliveryShop, readDeliveryDates } from "../../delivery-schedule.ts";
import { readShippingProfile } from "../catalog.ts";
import {
  type CommerceBuyerCatalogListingV1,
  type CommerceBuyerCatalogV1,
  type CommerceBuyerShopPlaceV1,
} from "@kiji-kinetics/commerce-client";
import type { ShopHours } from "@kiji-kinetics/contract-schema/shop-hours";
import { readStorefront } from "../../checkout-persistence.ts";
import {
  listOffers,
  listProducts,
  listSalesChannels,
  listVariants,
} from "../../commerce-persistence.ts";
import {
  buyerVariantIsAvailable,
  shippingVariantIsEligible,
} from "../checkout-planning.ts";
import { findResource, variantIsSellable } from "../checkout-shared.ts";
import { pluginActive } from "../../plugins/plugin-state.ts";
import { shopLocationOf } from "../../shop-location.ts";
import { buyerCatalogStorefront } from "./carts.ts";
import { buyerVariantMedia } from "./variant-media.ts";
import { requireIdentity } from "../command-guards.ts";
import type { BuyerStorefrontContext } from "./types.ts";
import { BuyerCheckoutBase } from "./base.ts";
import { pickupAheadIsOn, readPickupTimes } from "../../pickup-ahead.ts";
import type { CommercePickupTimesV1 } from "@kiji-kinetics/commerce-contracts/records/api-pickup-ahead";

/**
 * Stage 1 of a buyer checkout: the storefront and its catalog.
 */
export abstract class BuyerStorefrontStage extends BuyerCheckoutBase {
  readBuyerStorefrontContext(
    merchantId: string,
    storefrontId: string,
  ): BuyerStorefrontContext | undefined {
    const merchant = this.options.readMerchant(
      requireIdentity(merchantId, "merchantId"),
    );
    if (merchant === undefined) return undefined;
    const storefront = readStorefront(
      this.options.database,
      merchant.merchantId,
      requireIdentity(storefrontId, "storefrontId"),
    );
    if (storefront?.lifecycle.state !== "active") {
      return undefined;
    }
    const salesChannel = findResource(
      listSalesChannels(this.options.database, merchant.merchantId),
      storefront.salesChannelId,
    );
    if (salesChannel?.lifecycle.state !== "active") return undefined;
    return { organisationId: merchant.organisationId, storefront };
  }

  /** The pickup times that the buyer can choose now (Plan 104). */
  readPickupTimes(
    merchantId: string,
    storefrontId: string,
  ): CommercePickupTimesV1 | undefined {
    const context = this.readBuyerStorefrontContext(merchantId, storefrontId);
    if (context === undefined) return undefined;
    const { storefront } = context;
    if (
      storefront.fulfillment.kind !== "pickup" ||
      !pluginActive(this.options.database, merchantId, "food_service")
    )
      return undefined;
    return readPickupTimes(
      this.options.database,
      merchantId,
      { ...storefront, fulfillment: storefront.fulfillment },
      this.options.readFoodServiceResources(merchantId).menus,
      this.options.now(),
    );
  }

  /** The delivery dates that a carrier service offers now (Plan 190). */
  readDeliveryDates(
    merchantId: string,
    storefrontId: string,
    service: Readonly<{ countryCode: string; serviceCode: string }>,
  ): CommerceDeliveryDatesV1 | undefined {
    const { database, now } = this.options;
    const fulfillment = this.readBuyerStorefrontContext(
      merchantId,
      storefrontId,
    )?.storefront.fulfillment;
    const shipping = this.options.shipping(merchantId);
    if (fulfillment?.kind !== "shipping" || shipping === undefined)
      return undefined;
    const carrier = shipping.deliveryOf(
      readShippingProfile(database, merchantId, fulfillment.shippingProfileId)
        ?.routes ?? [],
      service.countryCode,
      service.serviceCode,
    );
    return carrier === undefined
      ? undefined
      : readDeliveryDates(
          deliveryShop({
            database,
            merchantId,
            storefrontId,
            carrierTimeZone: shipping.timeZone,
            now: now(),
          }),
          carrier,
        );
  }

  /**
   * `mediaBaseUrl` is where this storefront serves uploaded images; without
   * it the catalog lists only the variants' own image links.
   */
  readBuyerCatalog(
    merchantId: string,
    storefrontId: string,
    mediaBaseUrl?: string,
  ): CommerceBuyerCatalogV1 | undefined {
    const context = this.readBuyerStorefrontContext(merchantId, storefrontId);
    if (context === undefined) return undefined;
    const products = listProducts(this.options.database, merchantId);
    const variants = listVariants(this.options.database, merchantId);
    const offers = listOffers(this.options.database, merchantId);
    const foodService = this.options.readFoodServiceResources(merchantId);
    const listings: CommerceBuyerCatalogListingV1[] = [];
    // A paused food service plugin keeps no marks; one read for the whole list.
    const soldOut: ReadonlySet<string> = pluginActive(
      this.options.database,
      merchantId,
      "food_service",
    )
      ? (this.options.foodService?.menus.soldOutVariants(
          this.options.database,
          merchantId,
          context.storefront.fulfillment.kind === "pickup"
            ? context.storefront.fulfillment.locationId
            : context.storefront.fulfillment.originLocationId,
          this.options.now(),
        ) ?? new Set<string>())
      : new Set<string>();
    for (const offer of offers) {
      if (
        offer.salesChannelId !== context.storefront.salesChannelId ||
        offer.lifecycle.state !== "listed"
      ) {
        continue;
      }
      const variant = findResource(variants, offer.variantId);
      const product =
        variant === undefined
          ? undefined
          : findResource(products, variant.productId);
      if (
        variant === undefined ||
        product === undefined ||
        !variantIsSellable(products, variant)
      )
        continue;
      const locationId =
        context.storefront.fulfillment.kind === "pickup"
          ? context.storefront.fulfillment.locationId
          : context.storefront.fulfillment.originLocationId;
      const shippingEligible =
        context.storefront.fulfillment.kind === "pickup" ||
        shippingVariantIsEligible(
          this.options.database,
          merchantId,
          variant.id,
          variant.revision,
          context.storefront.fulfillment.shippingProfileId,
        );
      listings.push({
        productId: product.id,
        productRevision: product.revision,
        title: product.title,
        description: product.description,
        variantId: variant.id,
        variantRevision: variant.revision,
        variantTitle: variant.title,
        sku: variant.sku,
        offerId: offer.id,
        offerRevision: offer.revision,
        price: offer.price,
        compareAtPrice: offer.compareAtPrice,
        handle: product.handle,
        options: variant.options,
        media: buyerVariantMedia(
          this.options.database,
          merchantId,
          variant,
          mediaBaseUrl,
        ),
        availability: buyerVariantIsAvailable(
          this.options.database,
          merchantId,
          locationId,
          variant.id,
          offer.availability.state === "available" &&
            shippingEligible &&
            !soldOut.has(variant.id),
          this.options.now(),
        )
          ? "available"
          : "unavailable",
      });
    }
    // A paused food service plugin shows no menus.
    const menus =
      context.storefront.fulfillment.kind === "pickup" &&
      pluginActive(this.options.database, merchantId, "food_service")
        ? (this.options.foodService?.menus.buyerMenus({
            database: this.options.database,
            merchantId,
            foodService,
            resources: { offers, variants, products },
            salesChannelId: context.storefront.salesChannelId,
            locationId: context.storefront.fulfillment.locationId,
            now: this.options.now(),
            keepLater: pickupAheadIsOn(
              this.options.database,
              merchantId,
              context.storefront.storefrontId,
            ),
          }) ?? [])
        : [];
    const buyerStorefront = buyerCatalogStorefront(
      this.options.database,
      merchantId,
      context.storefront,
      this.options.shipping(merchantId),
      this.options.checkoutCapabilityHealthProvider,
    );
    if (buyerStorefront === undefined) return undefined;
    const pickup = context.storefront.fulfillment.kind === "pickup";
    const shopHours = pickup ? this.pickupShopHours(merchantId) : undefined;
    return {
      schemaVersion: "commerce.buyer-catalog.v1",
      storefront: buyerStorefront,
      listings,
      menus,
      ...(shopHours === undefined ? {} : { shopHours }),
      ...(pickup ? this.pickupShopPlace(merchantId) : {}),
    };
  }

  /**
   * Where a buyer picks an order up (Plan 170 phase 4): the location that the
   * shop has now, and the key of the map that shows it. Nothing until the
   * shop gives its location, so an older page still reads the answer. A
   * ship-to order does not need the place of the shop.
   */
  protected pickupShopPlace(merchantId: string): CommerceBuyerShopPlaceV1 {
    const shopLocation = shopLocationOf(this.options.database, merchantId);
    if (shopLocation === null) return {};
    const { shopMapKey } = this.options;
    return shopMapKey === undefined
      ? { shopLocation }
      : { shopLocation, shopMapKey };
  }

  /**
   * The opening hours of the shop for a pickup (Plan 102): undefined when the
   * shop never set them, or its food service plugin is paused. A ship-to
   * order does not wait for the shop to open.
   */
  protected pickupShopHours(merchantId: string): ShopHours | undefined {
    return pluginActive(this.options.database, merchantId, "food_service")
      ? this.options.foodService?.menus.shopHours(
          this.options.database,
          merchantId,
          this.options.now(),
        )
      : undefined;
  }
}
