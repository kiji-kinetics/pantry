import {
  CREDIT_PACK_IDS,
  PAID_PLAN_IDS,
  type BillingSales,
} from "@kiji-kinetics/control-api/portal/billing";
import type { MemberReader } from "@kiji-kinetics/control/worker/authorization";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { BillingAccount } from "../account/billing-account";
import { readPlanSubscription } from "../account/plan-subscription";
import { readBuyerRight } from "../payments/buyer";
import { fixedCurrency } from "../payments/purchase";
import { CREDIT_DAYS, CREDIT_PACKS, PAID_PLANS } from "../prices/products";
import {
  readShopWallet,
  salesStart,
  type ShopWalletEnv,
} from "../wallet/shop-wallet";

/** The member who looks at the page. */
export type SalesReader = Pick<
  MemberReader,
  "organisationId" | "executionScope" | "membership"
>;

/**
 * The plan of the shop and what it can buy, or null while the sale is closed
 * or Kiji AI is free for the shop. It throws when the wallet does not answer.
 */
export async function readBillingSales(
  input: Readonly<{
    env: ShopWalletEnv;
    scope: OrganisationExecutionScope;
    account: BillingAccount | null;
    /** Null: an agent reads for a person. */
    reader: SalesReader | null;
    now: number;
  }>,
): Promise<BillingSales | null> {
  const { env, scope, reader, now } = input;
  if (salesStart(env, now) === null) return null;
  const wallet = await readShopWallet(env, scope, now);
  if (!wallet.ok) throw new Error(wallet.error.code);
  if (wallet.value === null) return null;
  const plan = await readPlanSubscription(scope.database, scope.organisationId);
  return {
    currency: fixedCurrency(wallet.value, input.account),
    mayBuy: reader === null ? "none" : await readBuyerRight(reader),
    subscription:
      plan === null
        ? null
        : {
            planId: plan.planId,
            paymentState: plan.paymentState,
            periodEnd: plan.periodEnd,
            renews: plan.renews,
            cardOfOther:
              reader !== null && plan.startedBy !== reader.membership.userId,
          },
    plans: PAID_PLAN_IDS.map((id) => ({
      id,
      priceMinor: PAID_PLANS[id].price,
      includedAiMinor: PAID_PLANS[id].includedAi,
    })),
    packs: CREDIT_PACK_IDS.map((id) => ({ id, priceMinor: CREDIT_PACKS[id] })),
    creditDays: CREDIT_DAYS,
  };
}
