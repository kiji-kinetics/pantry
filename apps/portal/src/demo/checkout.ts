import type { CheckoutProfileConfiguration } from "@kiji-kinetics/commerce-contracts";

import { DAY, iso } from "./clock";
import { localText } from "./language";
import { DEMO_PERSON } from "./shop";

/* The checkout profile of the demo shop. The commerce preview shows it too. */
export const CHECKOUT_DIGEST =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/** A checkout for pickup and delivery in Japan, with cards and konbini. */
export function checkoutConfiguration(
  shop: Readonly<{ name: string; support: string; stripeBinding: string }>,
): CheckoutProfileConfiguration {
  return {
    currencyPolicy: { kind: "fixed", currency: "JPY" },
    buyerPolicy: {
      kind: "guest",
      requiredContact: "email_required_phone_optional",
    },
    cartPolicy: {
      kind: "single_fulfillment",
      minimumLines: 1,
      maximumLines: 20,
      maximumTotalQuantity: 60,
    },
    pricingPolicy: {
      kind: "published_offers",
      salesChannelId: "channel_cafe_online",
    },
    fulfillmentPolicy: {
      kind: "buyer_choice",
      pickupPolicyId: "pickup_cafe_counter",
      shippingPolicyId: "shipping_jp_standard",
    },
    taxPolicy: {
      kind: "merchant_inclusive",
      jurisdictionPolicyId: "tax_jp_inclusive",
    },
    paymentPolicy: {
      kind: "method_routes",
      routes: [
        { method: "card", paymentProviderBindingId: shop.stripeBinding },
        {
          method: "konbini",
          paymentProviderBindingId: "payment_binding_komoju",
        },
      ],
    },
    afterSalePolicy: {
      cancellationPolicyId: "cancel_24h",
      refundPolicyId: "refund_standard",
      refundGovernance: { kind: "approval_required" },
    },
    presentationPolicy: {
      locale: "ja-JP",
      merchantDisplayName: shop.name,
      termsPolicyId: "terms_v2",
      privacyPolicyId: "privacy_v2",
      supportContact: shop.support,
    },
  };
}

/** The one published checkout of the demo shop's storefront. */
export function checkoutProfiles(): object {
  const published = { by: DEMO_PERSON.userId, at: iso(Date.now() - 40 * DAY) };
  return {
    profiles: [
      {
        profile: {
          checkoutProfileId: "checkout_demo",
          merchantId: "merchant_demo",
          revision: 3,
          name: localText("Pickup and delivery", "店頭受け取りと配送"),
          configuration: checkoutConfiguration({
            name: "Demo Pâtisserie",
            support: "hello@demo.example",
            stripeBinding: "binding_demo_stripe",
          }),
          lifecycle: {
            state: "published",
            publishedAt: published.at,
            publishedBy: published.by,
          },
        },
        configurationDigest: CHECKOUT_DIGEST,
      },
    ],
    activations: [
      {
        merchantId: "merchant_demo",
        storefrontId: "storefront_cafe",
        checkoutProfileId: "checkout_demo",
        checkoutProfileRevision: 3,
        activatedAt: published.at,
        activatedBy: published.by,
      },
    ],
    storefrontIds: ["storefront_cafe"],
    paymentBindings: [
      {
        paymentProviderBindingId: "binding_demo_stripe",
        provider: "stripe",
        active: true,
        methods: ["card"],
        environment: "development",
      },
      {
        paymentProviderBindingId: "payment_binding_komoju",
        provider: "komoju",
        active: true,
        methods: ["konbini", "paypay"],
        environment: "development",
      },
    ],
  };
}
