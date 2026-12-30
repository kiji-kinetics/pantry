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
  error: "checkout_payment_account_inactive" | "checkout_payment_route_invalid";
  detail: string;
}>;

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
