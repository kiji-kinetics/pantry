import { stripeBillingConfig } from "@kiji-kinetics/area-billing-contract/server/stripe-account";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { PaymentPage } from "@kiji-kinetics/control-api/portal/billing";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { readBillingAccount } from "../account/billing-account";
import type { ShopWalletEnv } from "../wallet/shop-wallet";
import { ensureBillingAccount } from "./billing-customer";
import {
  billingFailure,
  providerFailure,
  type BillingSetupError,
} from "./billing-error";
import { purchaseStop, startBillingPurchase } from "./purchase";
import {
  createStripeBillingCheckout,
  createStripeBillingPortal,
} from "./stripe-client";

type PageInput = Readonly<{
  env: ShopWalletEnv;
  scope: OrganisationExecutionScope;
  page: PaymentPage;
  now: number;
}>;

export async function paymentPageStop(
  input: PageInput,
): Promise<BillingSetupError["code"] | null> {
  const { env, page, scope } = input;
  if (page.kind === "plan" || page.kind === "credits")
    return purchaseStop({ ...input, purchase: page });
  const config = stripeBillingConfig(env);
  if (config === null) return "billing_closed";
  const account = await readBillingAccount(
    scope.database,
    scope.organisationId,
  );
  if (page.kind === "manage")
    return account === null ? "billing_account_missing" : null;
  if (config.jevPriceId === null) return "billing_closed";
  return account?.paymentState === "active" ||
    account?.paymentState === "past_due"
    ? "billing_payment_already_set_up"
    : null;
}

export async function openPaymentPage(
  input: PageInput & Readonly<{ userId: UserId; returnUrl: string }>,
): Promise<Result<Readonly<{ url: string }>, BillingSetupError>> {
  const { env, page, returnUrl, scope, now } = input;
  const stop = await paymentPageStop(input);
  if (stop !== null) return billingFailure(stop);
  if (page.kind === "plan" || page.kind === "credits")
    return startBillingPurchase({ ...input, purchase: page });
  const config = stripeBillingConfig(env);
  if (config === null) return billingFailure("billing_closed");
  const { database: db, organisationId } = scope;
  const call = { config };
  const account = await ensureBillingAccount(call, { db, organisationId, now });
  if (!account.ok) return account;
  const { stripeCustomerId: customerId } = account.value;
  const opened =
    page.kind === "manage"
      ? await createStripeBillingPortal(call, { customerId, returnUrl })
      : config.jevPriceId === null
        ? null
        : await createStripeBillingCheckout(call, {
            organisationId,
            customerId,
            priceId: config.jevPriceId,
            successUrl: returnUrl,
            cancelUrl: returnUrl,
          });
  if (opened === null) return billingFailure("billing_closed");
  return opened.ok
    ? { ok: true, value: { url: opened.value } }
    : providerFailure(opened.error);
}
