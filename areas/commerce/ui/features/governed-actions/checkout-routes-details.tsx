import React from "react";

import type { CommerceActionDetails } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import type { Variant } from "@kiji-kinetics/type-utils";
import { useMessages } from "@kiji-kinetics/ui/language";
import { paymentMethodName } from "../payment-accounts/method-names";
import { GOVERNED_ACTION_MESSAGES } from "./governed-action-messages";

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
  const text = useMessages(GOVERNED_ACTION_MESSAGES).routes;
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
    text.off;
  return (
    <>
      <p className="action-summary">
        {text.heading(
          <bdi>{details.profileName}</bdi>,
          <bdi>{details.storefrontId}</bdi>,
        )}
      </p>
      <dl className="action-change-facts">
        {methods.map((method) => (
          <div key={method}>
            <dt>{paymentMethodName(method)}</dt>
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
