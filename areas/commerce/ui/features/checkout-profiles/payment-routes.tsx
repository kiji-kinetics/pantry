import { Select } from "@kiji-kinetics/ui/select";
import React from "react";

import type {
  CheckoutPaymentMethodRoute,
  CheckoutProfileConfiguration,
  CommercePaymentMethodV1,
} from "@kiji-kinetics/commerce-contracts";
import {
  PAYMENT_METHODS,
  checkoutPaymentRouteProblems,
  checkoutPaymentRoutes,
  sortedPaymentRoutes,
  type CheckoutPaymentBinding,
  type CheckoutPaymentRouteProblem,
} from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";
import { useMessages } from "@kiji-kinetics/ui/language";
import { paymentMethodName } from "../payment-accounts/method-names";
import {
  CHECKOUT_MESSAGES,
  checkoutText,
  paymentBindingName,
  type CheckoutText,
} from "./checkout-messages";

/**
 * The payment methods of a draft (Plan 98): each method is on or off, and
 * an "on" method names the payment account that takes it. The page offers a
 * method only when an account takes it, or when the draft already routes it.
 */
export function PaymentRoutesEditor(props: {
  readonly configuration: CheckoutProfileConfiguration;
  readonly bindings: readonly CheckoutPaymentBinding[];
  readonly onChange: (routes: readonly CheckoutPaymentMethodRoute[]) => void;
}): React.ReactNode {
  const all = useMessages(CHECKOUT_MESSAGES);
  const text = all.routes;
  const routes = checkoutPaymentRoutes(
    props.configuration.paymentPolicy,
    props.bindings,
  );
  const problems = checkoutPaymentRouteProblems(routes, props.bindings);
  const methods = PAYMENT_METHODS.filter(
    (method) =>
      props.bindings.some((binding) => binding.methods.includes(method)) ||
      routes.some((route) => route.method === method),
  );
  if (methods.length === 0)
    return <p className="checkout-payment-routes-empty">{text.noAccount}</p>;
  const change = (
    method: CommercePaymentMethodV1,
    bindingId: string | null,
  ): void => {
    const others = routes.filter((route) => route.method !== method);
    props.onChange(
      sortedPaymentRoutes(
        bindingId === null
          ? others
          : [...others, { method, paymentProviderBindingId: bindingId }],
      ),
    );
  };
  return (
    <ul className="checkout-payment-routes" aria-label={all.paymentMethods}>
      {methods.map((method) => {
        const route = routes.find((candidate) => candidate.method === method);
        const takers = props.bindings.filter((binding) =>
          binding.methods.includes(method),
        );
        const items = takers.map((binding) => ({
          value: binding.paymentProviderBindingId,
          label: paymentBindingName(binding),
        }));
        if (
          route !== undefined &&
          !items.some((item) => item.value === route.paymentProviderBindingId)
        )
          items.push({
            value: route.paymentProviderBindingId,
            label: route.paymentProviderBindingId,
          });
        const first =
          takers.find((binding) => binding.active) ?? takers[0] ?? null;
        const problem = problems.find(
          (candidate) => candidate.method === method,
        );
        const checkboxId = `checkout-route-${method}`;
        return (
          <li key={method}>
            <label
              className="checkout-payment-route-method"
              htmlFor={checkboxId}
            >
              <input
                id={checkboxId}
                type="checkbox"
                checked={route !== undefined}
                disabled={route === undefined && first === null}
                onChange={(event) =>
                  change(
                    method,
                    event.currentTarget.checked
                      ? (first?.paymentProviderBindingId ?? null)
                      : null,
                  )
                }
              />
              <span>{paymentMethodName(method)}</span>
            </label>
            <Select.Root
              items={items}
              value={route?.paymentProviderBindingId ?? null}
              disabled={route === undefined}
              onValueChange={(value) => {
                if (value !== null) change(method, value);
              }}
            >
              <Select.Trigger
                aria-label={text.accountFor(paymentMethodName(method))}
              >
                <Select.Value placeholder={text.off} />
              </Select.Trigger>
              <Select.Popup>
                {items.map((item) => (
                  <Select.Item key={item.value} value={item.value}>
                    {item.label}
                  </Select.Item>
                ))}
              </Select.Popup>
            </Select.Root>
            {problem === undefined ? null : (
              <small className="checkout-blocked">
                {problemLabel(text, problem)}
              </small>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The routes of a revision as plain rows: the method, its account, and a
 * flag when that account cannot take the payment now.
 */
export function PaymentRoutesSummary(props: {
  readonly configuration: CheckoutProfileConfiguration;
  readonly bindings: readonly CheckoutPaymentBinding[];
}): React.ReactNode {
  const text = useMessages(CHECKOUT_MESSAGES).routes;
  const routes = sortedPaymentRoutes(
    checkoutPaymentRoutes(props.configuration.paymentPolicy, props.bindings),
  );
  const problems = checkoutPaymentRouteProblems(routes, props.bindings);
  if (routes.length === 0)
    return <p className="checkout-blocked">{text.noneOn}</p>;
  return (
    <ul className="checkout-payment-route-summary">
      {routes.map((route) => {
        const binding = props.bindings.find(
          (candidate) =>
            candidate.paymentProviderBindingId ===
            route.paymentProviderBindingId,
        );
        const problem = problems.find(
          (candidate) => candidate.method === route.method,
        );
        return (
          <li key={route.method}>
            <span>{paymentMethodName(route.method)}</span>
            <span>
              {binding === undefined
                ? route.paymentProviderBindingId
                : paymentBindingName(binding)}
            </span>
            {problem === undefined ? null : (
              <small className="checkout-blocked">
                {problemLabel(text, problem)}
              </small>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The methods of a revision, in words, such as "Card, Konbini". */
export function paymentMethodsText(
  configuration: CheckoutProfileConfiguration,
  bindings: readonly CheckoutPaymentBinding[],
): string {
  const text = checkoutText();
  const routes = sortedPaymentRoutes(
    checkoutPaymentRoutes(configuration.paymentPolicy, bindings),
  );
  return routes.length === 0
    ? text.notSet
    : text.list(routes.map((route) => paymentMethodName(route.method)));
}

function problemLabel(
  text: CheckoutText["routes"],
  problem: CheckoutPaymentRouteProblem,
): string {
  switch (problem.reason) {
    case "binding_missing":
      return text.bindingMissing;
    case "binding_inactive":
      return text.bindingInactive;
    case "method_not_taken":
      return text.methodNotTaken;
  }
}
