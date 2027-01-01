import { stripeBillingConfig } from "@kiji-kinetics/area-billing-contract/server/stripe-account";
import type { AiCurrency } from "@kiji-kinetics/control-api/portal/ai-balance";
import type { BillingPurchase } from "@kiji-kinetics/control-api/portal/billing";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  readBillingAccount,
  type BillingAccount,
} from "../account/billing-account";
import { readPlanSubscription } from "../account/plan-subscription";
import { CREDIT_PACKS, PAID_PLANS, planPriceKey } from "../prices/products";
import {
  readShopWallet,
  salesStart,
  type ShopWalletEnv,
} from "../wallet/shop-wallet";
import type { AiWallet } from "../wallet/wallet-store";
import { ensureBillingAccount } from "./billing-customer";
import {
  billingFailure,
  providerFailure,
  type BillingSetupError,
} from "./billing-error";
import { createPurchaseCheckout, readPlanPrice } from "./stripe-client";

type PurchaseInput = Readonly<{
  env: ShopWalletEnv;
  scope: OrganisationExecutionScope;
  purchase: BillingPurchase;
  now: number;
}>;

export async function purchaseStop({
  env,
  scope,
  purchase,
  now,
}: PurchaseInput): Promise<BillingSetupError["code"] | null> {
  const { database: db, organisationId } = scope;
  if (stripeBillingConfig(env) === null || salesStart(env, now) === null)
    return "billing_closed";
  const wallet = await readShopWallet(env, scope, now);
  if (!wallet.ok) return "billing_provider_unavailable";
  if (wallet.value === null) return "billing_closed";
  const fixed = fixedCurrency(
    wallet.value,
    await readBillingAccount(db, organisationId),
  );
  if (fixed !== null && fixed !== purchase.currency)
    return "billing_currency_fixed";
  if (purchase.kind !== "plan") return null;
  const plan = await readPlanSubscription(db, organisationId);
  return plan !== null && plan.paymentState !== "canceled"
    ? "billing_plan_active"
    : null;
}

export async function startBillingPurchase(
  input: PurchaseInput & Readonly<{ userId: UserId; returnUrl: string }>,
): Promise<Result<Readonly<{ url: string }>, BillingSetupError>> {
  const { database: db, organisationId } = input.scope;
  const config = stripeBillingConfig(input.env);
  if (config === null) return billingFailure("billing_closed");
  const call = { config };
  const account = await ensureBillingAccount(call, {
    db,
    organisationId,
    now: input.now,
  });
  if (!account.ok) return account;
  const order = await orderOf(call, input.purchase, input.userId);
  if (!order.ok) return providerFailure(order.error);
  const checkout = await createPurchaseCheckout(call, {
    organisationId,
    customerId: account.value.stripeCustomerId,
    successUrl: input.returnUrl,
    cancelUrl: input.returnUrl,
    purchase: order.value,
  });
  return checkout.ok
    ? { ok: true, value: { url: checkout.value } }
    : providerFailure(checkout.error);
}

export function fixedCurrency(
  wallet: AiWallet,
  account: BillingAccount | null,
): AiCurrency | null {
  if (wallet.currencyFixed) return wallet.currency;
  return account !== null && account.paymentState !== "none" ? "USD" : null;
}

type Order = Parameters<typeof createPurchaseCheckout>[1]["purchase"];

async function orderOf(
  call: Parameters<typeof readPlanPrice>[0],
  purchase: BillingPurchase,
  startedBy: UserId,
) {
  const { currency } = purchase;
  if (purchase.kind === "credits")
    return {
      ok: true,
      value: {
        kind: "credits",
        currency,
        priceMinor: CREDIT_PACKS[purchase.packId][currency],
      } satisfies Order,
    } as const;
  const price = await readPlanPrice(call, {
    key: planPriceKey(purchase.planId, currency),
    currency,
    priceMinor: PAID_PLANS[purchase.planId].price[currency],
  });
  return price.ok
    ? ({
        ok: true,
        value: {
          kind: "plan",
          priceId: price.value,
          startedBy,
        } satisfies Order,
      } as const)
    : price;
}
