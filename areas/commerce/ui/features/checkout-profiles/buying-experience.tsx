import type { CheckoutProfileConfiguration } from "@kiji-kinetics/commerce-contracts";
import React from "react";
import type { CheckoutPaymentBinding } from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";
import { useMessages } from "@kiji-kinetics/ui/language";
import { CHECKOUT_MESSAGES } from "./checkout-messages";
import { paymentMethodsText } from "./payment-routes";

type Fact = readonly [label: string, value: string];

/**
 * What a customer meets in this checkout, as plain facts in the order of a
 * purchase. Each fact is a setting of the profile; nothing here is advice.
 */
export function BuyingExperience(props: {
  readonly configuration: CheckoutProfileConfiguration;
  readonly paymentBindings: readonly CheckoutPaymentBinding[];
  readonly isDraft: boolean;
  readonly unsaved: boolean;
}): React.ReactNode {
  const all = useMessages(CHECKOUT_MESSAGES);
  const text = all.experience;
  const config = props.configuration;
  const currency = config.currencyPolicy.currency || all.notSet;
  return (
    <section className="checkout-experience" aria-label={text.label}>
      {props.isDraft || props.unsaved ? (
        <p className="checkout-experience-intro">{text.intro}</p>
      ) : null}
      <div className="checkout-facts">
        <FactGroup
          title={text.shop}
          facts={[
            [
              text.name,
              config.presentationPolicy.merchantDisplayName || text.nameNeeded,
            ],
            [all.currency, currency],
            [
              text.orderLimit,
              text.items(config.cartPolicy.maximumTotalQuantity),
            ],
          ]}
        />
        <FactGroup
          title={text.customerDetails}
          facts={[
            [
              text.account,
              config.buyerPolicy.kind === "guest"
                ? all.guestCheckout
                : text.guestOrAccount,
            ],
            [text.email, all.required],
            [
              text.phone,
              config.buyerPolicy.requiredContact === "email_and_phone_required"
                ? all.required
                : all.optional,
            ],
          ]}
        />
        <FactGroup
          title={text.receiving}
          facts={[
            [text.choices, text.fulfillment[config.fulfillmentPolicy.kind]],
            [
              text.fulfillmentRules,
              fulfillmentConfigured(config.fulfillmentPolicy)
                ? text.configured
                : text.setupNeeded,
            ],
          ]}
        />
        <FactGroup
          title={text.payment}
          facts={[
            [text.payIn, currency],
            [text.methods, paymentMethodsText(config, props.paymentBindings)],
            [
              text.tax,
              config.taxPolicy.kind === "merchant_inclusive"
                ? text.taxIncluded
                : text.taxQuoted,
            ],
          ]}
        />
        <FactGroup
          title={text.afterPurchase}
          wide
          facts={[
            [text.refunds, all.refundGovernance],
            [
              text.support,
              config.presentationPolicy.supportContact || text.addSupport,
            ],
          ]}
        />
      </div>
    </section>
  );
}

function FactGroup(props: {
  readonly title: string;
  readonly facts: readonly Fact[];
  readonly wide?: boolean;
}): React.ReactNode {
  return (
    <section data-wide={props.wide === true}>
      <h3>{props.title}</h3>
      <dl>{props.facts.map(renderFact)}</dl>
    </section>
  );
}

function renderFact([label, value]: Fact): React.ReactNode {
  return (
    <div key={label}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function fulfillmentConfigured(
  policy: CheckoutProfileConfiguration["fulfillmentPolicy"],
): boolean {
  switch (policy.kind) {
    case "pickup_only":
      return policy.pickupPolicyId.trim().length > 0;
    case "shipping_only":
      return policy.shippingPolicyId.trim().length > 0;
    case "buyer_choice":
      return (
        policy.pickupPolicyId.trim().length > 0 &&
        policy.shippingPolicyId.trim().length > 0
      );
  }
}
