import React from "react";

import type { CommerceActionDetails } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import { PAYMENT_METHOD_LABELS } from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";
import type { Variant } from "@kiji-kinetics/type-utils";

/**
 * The payment account of each method before and after the change, as the
 * approval signs them (Plan 98).
 */
export function CheckoutRoutesDetails(input: {
  readonly details: Variant<
    CommerceActionDetails,
    "change_checkout_payment_routes"
  >;
}): React.JSX.Element {
  const { details } = input;
  const methods = [
    ...new Set([
      ...details.before.map((route) => route.method),
      ...details.after.map((route) => route.method),
    ]),
  ];
  const account = (
    routes: typeof details.before,
    method: (typeof methods)[number],
  ): string =>
    routes.find((route) => route.method === method)?.paymentProviderBindingId ??
    "Off";
  return (
    <>
      <p className="action-summary">
        Payment methods of <bdi>{details.profileName}</bdi> on{" "}
        <bdi>{details.storefrontId}</bdi>
      </p>
      <dl className="action-change-facts">
        {methods.map((method) => (
          <div key={method}>
            <dt>{PAYMENT_METHOD_LABELS[method]}</dt>
            <dd>
              <bdi>{account(details.before, method)}</bdi> →{" "}
              <strong>
                <bdi>{account(details.after, method)}</bdi>
              </strong>
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}
