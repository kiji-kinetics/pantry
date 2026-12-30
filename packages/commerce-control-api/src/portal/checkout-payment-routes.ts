import type {
  CheckoutPaymentMethodRoute,
  CheckoutProfileConfiguration,
  CommercePaymentMethodV1,
} from "@kiji-kinetics/commerce-contracts";
import { COMMERCE_PAYMENT_METHODS } from "@kiji-kinetics/commerce-contracts/records/payment-bindings";
import type { CommercePaymentAccountsV1 } from "@kiji-kinetics/commerce-contracts/records/api-admin";
import { isRecord } from "@kiji-kinetics/std";
import { PAYMENT_METHOD_LABELS as METHOD_LABELS } from "@kiji-kinetics/control-api/portal/payment-accounts";

export const PAYMENT_METHOD_LABELS: Readonly<
  Record<CommercePaymentMethodV1, string>
> = METHOD_LABELS;

export const PAYMENT_METHODS: readonly CommercePaymentMethodV1[] =
  COMMERCE_PAYMENT_METHODS;

type CheckoutPaymentProvider = "square" | "komoju";

export type CheckoutPaymentBinding = Readonly<{
  paymentProviderBindingId: string;
  provider: CheckoutPaymentProvider;
  active: boolean;
  methods: readonly CommercePaymentMethodV1[];
  environment: "development" | "production";
}>;

type PaymentAccount = CommercePaymentAccountsV1["accounts"][number];

export function checkoutPaymentBindings(
  accounts: readonly PaymentAccount[],
): readonly CheckoutPaymentBinding[] {
  return accounts.map((account) => ({
    paymentProviderBindingId: account.paymentProviderBindingId,
    provider: account.provider,
    active: account.state === "active",
    methods: account.provider === "komoju" ? account.methods : ["card"],
    environment: account.environment,
  }));
}

export function checkoutPaymentRoutes(
  policy: CheckoutProfileConfiguration["paymentPolicy"],
  bindings: readonly CheckoutPaymentBinding[],
): readonly CheckoutPaymentMethodRoute[] {
  if (policy.kind === "method_routes") return policy.routes;
  const binding = bindings.find(
    (candidate) =>
      candidate.paymentProviderBindingId === policy.paymentProviderBindingId,
  );
  return (binding?.methods ?? ["card"]).map((method) => ({
    method,
    paymentProviderBindingId: policy.paymentProviderBindingId,
  }));
}

export function editableConfiguration(
  configuration: CheckoutProfileConfiguration,
  bindings: readonly CheckoutPaymentBinding[],
): CheckoutProfileConfiguration {
  return configuration.paymentPolicy.kind === "method_routes"
    ? configuration
    : {
        ...configuration,
        paymentPolicy: {
          kind: "method_routes",
          routes: [
            ...checkoutPaymentRoutes(configuration.paymentPolicy, bindings),
          ],
        },
      };
}

export function sortedPaymentRoutes(
  routes: readonly CheckoutPaymentMethodRoute[],
): readonly CheckoutPaymentMethodRoute[] {
  return [...routes].sort(
    (left, right) =>
      COMMERCE_PAYMENT_METHODS.indexOf(left.method) -
      COMMERCE_PAYMENT_METHODS.indexOf(right.method),
  );
}

export type CheckoutPaymentRouteProblem = Readonly<{
  method: CommercePaymentMethodV1;
  paymentProviderBindingId: string;
  reason: "binding_missing" | "binding_inactive" | "method_not_taken";
}>;

export function checkoutPaymentRouteProblems(
  routes: readonly CheckoutPaymentMethodRoute[],
  bindings: readonly CheckoutPaymentBinding[],
): readonly CheckoutPaymentRouteProblem[] {
  const problems: CheckoutPaymentRouteProblem[] = [];
  for (const route of routes) {
    const binding = bindings.find(
      (candidate) =>
        candidate.paymentProviderBindingId === route.paymentProviderBindingId,
    );
    const reason =
      binding === undefined
        ? "binding_missing"
        : !binding.methods.includes(route.method)
          ? "method_not_taken"
          : binding.active
            ? null
            : "binding_inactive";
    if (reason !== null) problems.push({ ...route, reason });
  }
  return problems;
}

export function checkoutPaymentRouteProblemText(
  problem: CheckoutPaymentRouteProblem,
): string {
  const method = PAYMENT_METHOD_LABELS[problem.method];
  switch (problem.reason) {
    case "binding_missing":
      return `${method} goes to ${problem.paymentProviderBindingId}, but the shop has no payment account with that binding.`;
    case "binding_inactive":
      return `${method} goes to ${problem.paymentProviderBindingId}, but that payment account does not take payments now.`;
    case "method_not_taken":
      return `${method} goes to ${problem.paymentProviderBindingId}, but that payment account does not take ${method}.`;
  }
}

export function checkoutPaymentBindingLabel(
  binding: CheckoutPaymentBinding,
): string {
  const provider = binding.provider === "komoju" ? "KOMOJU" : "Square";
  return binding.environment === "production" ? provider : `${provider} (test)`;
}

export function parseCheckoutPaymentBindings(
  raw: unknown,
): readonly CheckoutPaymentBinding[] {
  if (!Array.isArray(raw))
    throw new Error("The payment bindings are not a list.");
  return raw.map((item: unknown) => {
    if (
      !isRecord(item) ||
      typeof item.paymentProviderBindingId !== "string" ||
      (item.provider !== "square" && item.provider !== "komoju") ||
      typeof item.active !== "boolean" ||
      (item.environment !== "development" &&
        item.environment !== "production") ||
      !Array.isArray(item.methods) ||
      !item.methods.every(isPaymentMethod)
    )
      throw new Error("A payment binding has an unexpected form.");
    return {
      paymentProviderBindingId: item.paymentProviderBindingId,
      provider: item.provider,
      active: item.active,
      methods: item.methods,
      environment: item.environment,
    };
  });
}

export function isPaymentMethod(
  value: unknown,
): value is CommercePaymentMethodV1 {
  return (
    typeof value === "string" &&
    (COMMERCE_PAYMENT_METHODS as readonly string[]).includes(value)
  );
}
