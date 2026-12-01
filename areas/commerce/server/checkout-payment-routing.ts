// The payment routes of a checkout profile on the server (Plan 98): the
// bindings that the routes can name, and the check that a profile passes
// before it is published or activated. The Checkout page's control route and
// the agent's approved routing change use the same check.
import type { CheckoutProfileConfiguration } from "@kiji-kinetics/commerce-contracts";
import type {
  CommerceAdminClient,
  CommerceClientError,
} from "@kiji-kinetics/commerce-client";
import {
  checkoutPaymentBindings,
  checkoutPaymentRouteProblems,
  checkoutPaymentRouteProblemText,
  checkoutPaymentRoutes,
  type CheckoutPaymentBinding,
} from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";
import type { Result } from "@kiji-kinetics/kernel/result";

/** The merchant's payment bindings, as the routes name them. No key. */
export async function readCheckoutPaymentBindings(
  client: Pick<CommerceAdminClient, "listPaymentAccounts">,
  merchantId: string,
): Promise<Result<readonly CheckoutPaymentBinding[], CommerceClientError>> {
  const accounts = await client.listPaymentAccounts(merchantId);
  return accounts.ok
    ? { ok: true, value: checkoutPaymentBindings(accounts.value.accounts) }
    : accounts;
}

type CheckoutPaymentRoutingRefusal = Readonly<{
  /**
   * `checkout_payment_account_inactive`: a route names a binding that does
   * not take payments now. `checkout_payment_route_invalid`: the profile
   * offers no method, or a binding does not take its method.
   */
  error: "checkout_payment_account_inactive" | "checkout_payment_route_invalid";
  /** Plain sentences that a person or the agent can act on. */
  detail: string;
}>;

/**
 * Why a profile may not go live, or null. Each method must go to an active
 * binding that takes that method (Plan 80 step 5, Plan 98).
 */
export function checkoutPaymentRoutingRefusal(
  configuration: CheckoutProfileConfiguration,
  bindings: readonly CheckoutPaymentBinding[],
): CheckoutPaymentRoutingRefusal | null {
  const routes = checkoutPaymentRoutes(configuration.paymentPolicy, bindings);
  if (routes.length === 0)
    return {
      error: "checkout_payment_route_invalid",
      detail: "The profile offers no payment method. Turn on one method.",
    };
  const problems = checkoutPaymentRouteProblems(routes, bindings);
  if (problems.length === 0) return null;
  return {
    error: problems.some((problem) => problem.reason === "method_not_taken")
      ? "checkout_payment_route_invalid"
      : "checkout_payment_account_inactive",
    detail: problems.map(checkoutPaymentRouteProblemText).join(" "),
  };
}
