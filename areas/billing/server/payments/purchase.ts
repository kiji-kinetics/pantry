import { stripeBillingConfig } from "@kiji-kinetics/area-billing-contract/server/stripe-account";
import {
  isAiCurrency,
  type AiCurrency,
} from "@kiji-kinetics/control-api/portal/ai-balance";
import {
  isCreditPackId,
  isPaidPlanId,
  type BillingPurchase,
} from "@kiji-kinetics/control-api/portal/billing";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { isRecord } from "@kiji-kinetics/std";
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

export function parseBillingPurchase(raw: unknown): BillingPurchase | null {
  if (!isRecord(raw) || !isAiCurrency(raw.currency)) return null;
  const { currency } = raw;
  if (raw.kind === "plan" && isPaidPlanId(raw.planId))
    return { kind: "plan", planId: raw.planId, currency };
  if (raw.kind === "credits" && isCreditPackId(raw.packId))
    return { kind: "credits", packId: raw.packId, currency };
  return null;
}

/**
 * The address of the Stripe Checkout for a plan or for credits. The route
 * checks who may buy (`buyer.ts`). The webhook gives the shop what it
 * paid, so a page that nobody finishes changes nothing.
 */
export async function startBillingPurchase(
  input: Readonly<{
    env: ShopWalletEnv;
    scope: OrganisationExecutionScope;
    purchase: BillingPurchase;
    userId: UserId;
    returnUrl: string;
    now: number;
  }>,
): Promise<Result<Readonly<{ url: string }>, BillingSetupError>> {
  const { env, scope, purchase, now } = input;
  const { database: db, organisationId } = scope;
  const config = stripeBillingConfig(env);
  if (config === null || salesStart(env, now) === null)
    return billingFailure("billing_closed");
  const wallet = await readShopWallet(env, scope, now);
  if (!wallet.ok) return billingFailure("billing_provider_unavailable");
  // Kiji AI is free for a shop with no wallet, so it buys nothing.
  if (wallet.value === null) return billingFailure("billing_closed");
  const fixed = fixedCurrency(
    wallet.value,
    await readBillingAccount(db, organisationId),
  );
  if (fixed !== null && fixed !== purchase.currency)
    return billingFailure("billing_currency_fixed");
  if (purchase.kind === "plan") {
    const plan = await readPlanSubscription(db, organisationId);
    if (plan !== null && plan.paymentState !== "canceled")
      return billingFailure("billing_plan_active");
  }
  const call = { config };
  const account = await ensureBillingAccount(call, { db, organisationId, now });
  if (!account.ok) return account;
  const order = await orderOf(call, purchase, input.userId);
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

/**
 * The one currency that the shop can pay in, or null before its first payment.
 * The price of Jev is in dollars, so a shop with paid Jev use pays in dollars.
 */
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
