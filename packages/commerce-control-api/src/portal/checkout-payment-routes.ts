// The payment routes of a checkout profile (Plan 98): which binding takes
// each payment method that a buyer chooses. The Checkout page, its control
// route and the agent's tools read and check the routes with these
// functions, so that the three give the same answer.
import type {
  CheckoutPaymentMethodRoute,
  CheckoutProfileConfiguration,
  CommercePaymentMethodV1,
} from "@kiji-kinetics/commerce-contracts";
import { COMMERCE_PAYMENT_METHODS } from "@kiji-kinetics/commerce-contracts/records/payment-bindings";
import type { CommercePaymentAccountsV1 } from "@kiji-kinetics/commerce-contracts/records/api-admin";
import { isRecord } from "@kiji-kinetics/std";
import { PAYMENT_METHOD_LABELS as METHOD_LABELS } from "@kiji-kinetics/control-api/portal/payment-accounts";

/** The words for each method. */
export const PAYMENT_METHOD_LABELS: Readonly<
  Record<CommercePaymentMethodV1, string>
> = METHOD_LABELS;

/** Every online method, in the order of the contract. A KOMOJU account can take each. */
export const PAYMENT_METHODS: readonly CommercePaymentMethodV1[] =
  COMMERCE_PAYMENT_METHODS;

type CheckoutPaymentProvider = "stripe" | "square" | "komoju";

/**
 * A payment binding that a route can name: its provider, whether it takes
 * payments now, and the methods that it takes. It holds no key.
 */
export type CheckoutPaymentBinding = Readonly<{
  paymentProviderBindingId: string;
  provider: CheckoutPaymentProvider;
  active: boolean;
  methods: readonly CommercePaymentMethodV1[];
  /** The test or live mode of the account. */
  environment: "development" | "production";
}>;

type PaymentAccount = CommercePaymentAccountsV1["accounts"][number];

/** The bindings of a merchant's payment accounts. Stripe and Square take a card. */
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

/**
 * The routes of a profile. A revision of the old `external_provider` kind
 * sends each method of its one binding to that binding; with no known
 * binding, it sends a card there.
 */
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

/**
 * The configuration that a draft holds: a revision of the old
 * `external_provider` kind becomes a route for each method of its binding,
 * because Pantry writes only `method_routes`.
 */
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

/** The routes in the order of the contract's methods. */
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

/**
 * Why routes cannot go live: a route names a binding that does not exist,
 * that does not take payments now, or that does not take the method. An
 * empty list of routes offers no method, which is a problem too (null
 * method and binding).
 */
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

/** One plain sentence for a route problem, for a page, an error or the agent. */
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

/** The words of a binding, such as "KOMOJU (test)". */
export function checkoutPaymentBindingLabel(
  binding: CheckoutPaymentBinding,
): string {
  const provider =
    binding.provider === "komoju"
      ? "KOMOJU"
      : binding.provider === "stripe"
        ? "Stripe"
        : "Square";
  return binding.environment === "production" ? provider : `${provider} (test)`;
}

/** Reads the bindings of a control answer; throws on another shape. */
export function parseCheckoutPaymentBindings(
  raw: unknown,
): readonly CheckoutPaymentBinding[] {
  if (!Array.isArray(raw))
    throw new Error("The payment bindings are not a list.");
  return raw.map((item: unknown) => {
    if (
      !isRecord(item) ||
      typeof item.paymentProviderBindingId !== "string" ||
      (item.provider !== "stripe" &&
        item.provider !== "square" &&
        item.provider !== "komoju") ||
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
