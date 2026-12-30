import { Type, type Static } from "typebox";
import { OpenObject, SafeInteger } from "@kiji-kinetics/contract-schema";
import { resourceIdSchema } from "./identifiers.ts";
import { currencyCodeSchema } from "./money.ts";
import { commerceTimestampSchema } from "./provenance.ts";
import { commercePaymentMethodSchema } from "./payment-bindings.ts";
import { giftOptionSchema } from "./order-details.ts";

const buyerContactPolicySchema = Type.Union([
  Type.Literal("email_required"),
  Type.Literal("email_required_phone_optional"),
  Type.Literal("email_and_phone_required"),
]);
export type BuyerContactPolicy = Static<typeof buyerContactPolicySchema>;

const checkoutRefundGovernancePolicySchema = OpenObject({
  kind: Type.Literal("approval_required"),
});
export type CheckoutRefundGovernancePolicy = Static<
  typeof checkoutRefundGovernancePolicySchema
>;

const checkoutAfterSalePolicySchema = OpenObject({
  cancellationPolicyId: resourceIdSchema,
  refundPolicyId: resourceIdSchema,
  refundGovernance: checkoutRefundGovernancePolicySchema,
});
export type CheckoutAfterSalePolicy = Static<
  typeof checkoutAfterSalePolicySchema
>;

const savedAddressPolicySchema = Type.Union([
  Type.Literal("disabled"),
  Type.Literal("enabled"),
]);
export type SavedAddressPolicy = Static<typeof savedAddressPolicySchema>;

const checkoutBuyerPolicySchema = Type.Union([
  OpenObject({
    kind: Type.Literal("guest"),
    requiredContact: buyerContactPolicySchema,
  }),
  OpenObject({
    kind: Type.Literal("guest_or_account"),
    requiredContact: buyerContactPolicySchema,
    savedAddressPolicy: savedAddressPolicySchema,
  }),
]);
export type CheckoutBuyerPolicy = Static<typeof checkoutBuyerPolicySchema>;

const checkoutCartPolicySchema = OpenObject({
  kind: Type.Literal("single_fulfillment"),
  minimumLines: SafeInteger,
  maximumLines: SafeInteger,
  maximumTotalQuantity: SafeInteger,
});
export type CheckoutCartPolicy = Static<typeof checkoutCartPolicySchema>;

const checkoutCurrencyPolicySchema = OpenObject({
  kind: Type.Literal("fixed"),
  currency: currencyCodeSchema,
});
export type CheckoutCurrencyPolicy = Static<
  typeof checkoutCurrencyPolicySchema
>;

const checkoutFulfillmentPolicySchema = Type.Union([
  OpenObject({
    kind: Type.Literal("pickup_only"),
    pickupPolicyId: resourceIdSchema,
  }),
  OpenObject({
    kind: Type.Literal("shipping_only"),
    shippingPolicyId: resourceIdSchema,
  }),
  OpenObject({
    kind: Type.Literal("buyer_choice"),
    pickupPolicyId: resourceIdSchema,
    shippingPolicyId: resourceIdSchema,
  }),
]);
export type CheckoutFulfillmentPolicy = Static<
  typeof checkoutFulfillmentPolicySchema
>;

const checkoutPaymentMethodRouteSchema = OpenObject({
  method: commercePaymentMethodSchema,
  paymentProviderBindingId: resourceIdSchema,
});
export type CheckoutPaymentMethodRoute = Static<
  typeof checkoutPaymentMethodRouteSchema
>;

const checkoutPaymentPolicySchema = Type.Union([
  OpenObject({
    kind: Type.Literal("external_provider"),
    paymentProviderBindingId: resourceIdSchema,
  }),
  OpenObject({
    kind: Type.Literal("method_routes"),
    routes: Type.Array(checkoutPaymentMethodRouteSchema),
  }),
]);
export type CheckoutPaymentPolicy = Static<typeof checkoutPaymentPolicySchema>;

export const checkoutDesignSchema = OpenObject({
  accentColor: Type.Union([Type.String(), Type.Null()]),
  corners: Type.Union([
    Type.Literal("square"),
    Type.Literal("soft"),
    Type.Literal("round"),
  ]),
  font: Type.Union([
    Type.Literal("sans"),
    Type.Literal("serif"),
    Type.Literal("rounded"),
  ]),
  orderPictures: Type.Boolean(),
  postalCodeFill: Type.Boolean(),
  addressProblem: Type.Union([
    Type.Literal("ignore"),
    Type.Literal("warn"),
    Type.Literal("block"),
  ]),
  trackButton: Type.Boolean(),
  discountCode: Type.Boolean(),
  gift: giftOptionSchema,
});
export type CheckoutDesign = Static<typeof checkoutDesignSchema>;

const checkoutPresentationPolicySchema = OpenObject({
  locale: Type.String(),
  merchantDisplayName: Type.String(),
  termsPolicyId: resourceIdSchema,
  privacyPolicyId: resourceIdSchema,
  supportContact: Type.String(),
  design: Type.Optional(checkoutDesignSchema),
});
export type CheckoutPresentationPolicy = Static<
  typeof checkoutPresentationPolicySchema
>;

const checkoutPricingPolicySchema = OpenObject({
  kind: Type.Literal("published_offers"),
  salesChannelId: resourceIdSchema,
});
export type CheckoutPricingPolicy = Static<typeof checkoutPricingPolicySchema>;

const checkoutTaxPolicySchema = Type.Union([
  OpenObject({
    kind: Type.Literal("merchant_inclusive"),
    jurisdictionPolicyId: resourceIdSchema,
  }),
  OpenObject({
    kind: Type.Literal("provider_quoted"),
    taxCapabilityId: resourceIdSchema,
    registrationPolicyId: resourceIdSchema,
  }),
]);
export type CheckoutTaxPolicy = Static<typeof checkoutTaxPolicySchema>;

const checkoutProfileConfigurationSchema = OpenObject({
  currencyPolicy: checkoutCurrencyPolicySchema,
  buyerPolicy: checkoutBuyerPolicySchema,
  cartPolicy: checkoutCartPolicySchema,
  pricingPolicy: checkoutPricingPolicySchema,
  fulfillmentPolicy: checkoutFulfillmentPolicySchema,
  taxPolicy: checkoutTaxPolicySchema,
  paymentPolicy: checkoutPaymentPolicySchema,
  afterSalePolicy: checkoutAfterSalePolicySchema,
  presentationPolicy: checkoutPresentationPolicySchema,
});
export type CheckoutProfileConfiguration = Static<
  typeof checkoutProfileConfigurationSchema
>;

const checkoutProfileLifecycleSchema = Type.Union([
  OpenObject({
    state: Type.Literal("draft"),
    createdAt: commerceTimestampSchema,
    updatedAt: commerceTimestampSchema,
  }),
  OpenObject({
    state: Type.Literal("published"),
    publishedAt: commerceTimestampSchema,
    publishedBy: resourceIdSchema,
  }),
  OpenObject({
    state: Type.Literal("retired"),
    publishedAt: commerceTimestampSchema,
    retiredAt: commerceTimestampSchema,
    retiredBy: resourceIdSchema,
  }),
]);
export type CheckoutProfileLifecycle = Static<
  typeof checkoutProfileLifecycleSchema
>;

const checkoutProfileSchema = OpenObject({
  checkoutProfileId: resourceIdSchema,
  merchantId: resourceIdSchema,
  revision: SafeInteger,
  name: Type.String(),
  configuration: checkoutProfileConfigurationSchema,
  lifecycle: checkoutProfileLifecycleSchema,
});
export type CheckoutProfile = Static<typeof checkoutProfileSchema>;

export const checkoutProfileReferenceSchema = OpenObject({
  checkoutProfileId: resourceIdSchema,
  revision: SafeInteger,
});
export type CheckoutProfileReference = Static<
  typeof checkoutProfileReferenceSchema
>;
