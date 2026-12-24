import type { BillingView } from "@kiji-kinetics/control-api/portal/billing";
import { jevStripeConfig } from "@kiji-kinetics/area-billing-contract/server/stripe-account";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  readBillingAccount,
  readOrganisationBillingProfile,
} from "../account/billing-account";
import { jevBilling } from "../jev-billing-port";
import { readBillingSales, type SalesReader } from "./sales-view";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  chatHistoryRule,
  readOrganisationChatRetention,
} from "@kiji-kinetics/tenancy/chat-retention";

/**
 * Settings › Billing (Plan 95 step 6): the plan with its chat history (Plan
 * 112), what the shop can buy, the payment state of Jev and its use of the
 * month. The billing account row is the record of that payment state; the Organisation Actor is the record of the use. The Portal page and
 * the agent's read tool share this view. The caller checks that the person is
 * the owner or an admin.
 */
export async function readBillingView(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    /** Null: an agent reads for a person. */
    reader: SalesReader | null;
    now: number;
  }>,
): Promise<Result<BillingView, Readonly<{ code: string }>>> {
  const { scope } = input;
  const [profile, account, retention] = await Promise.all([
    readOrganisationBillingProfile(scope.database, scope.organisationId),
    readBillingAccount(scope.database, scope.organisationId),
    readOrganisationChatRetention(
      { directory: input.env.DB, organisation: scope.database },
      scope.organisationId,
    ),
  ]);
  if (profile === null)
    return { ok: false, error: { code: "billing_organisation_not_found" } };
  const jev = await jevBilling.use().readUse({
    env: input.env,
    organisationId: scope.organisationId,
    now: input.now,
  });
  if (!jev.ok) return jev;
  const { allowance, paidUse } = jev.value;
  return {
    ok: true,
    value: {
      plan: {
        id: profile.plan.id,
        name: profile.plan.name,
        freeJevUseMicrousd: profile.plan.freeJevUseMicrousd,
        highestSpendingLimitMinor: profile.plan.highestSpendingLimitMinor,
        chatHistory: chatHistoryRule(retention),
      },
      sales: await readBillingSales({ ...input, account }),
      open: jevStripeConfig(input.env) !== null,
      paymentState: account?.paymentState ?? "none",
      freeUse:
        allowance === null
          ? null
          : {
              usedMicrousd: Math.min(
                allowance.usedMicrousd,
                allowance.limitMicrousd,
              ),
              limitMicrousd: allowance.limitMicrousd,
              resetsAt: allowance.resetsAt,
            },
      paidUse: {
        enabled: paidUse.enabled,
        spentMinor: paidUse.spentMinor,
        spendingLimitMinor: paidUse.spendingLimitMinor,
        limitReached: paidUse.limitReached,
      },
    },
  };
}
