import { sendOperationsCard } from "@kiji-kinetics/actor-runtime/actors/operations-channel";
import { aiBalanceNoticeDeliveryId } from "@kiji-kinetics/area-billing-contract/server/ai-balance-notice";
import { AI_BALANCE_USED_UP } from "@kiji-kinetics/control-api/portal/ai-balance";
import type { Env } from "@kiji-kinetics/kernel/env";
import { readOperationsDestination } from "@kiji-kinetics/tenancy/data/operations-destination";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { minorOf } from "../prices/charge";
import type { AiWallet } from "./wallet-store";

/**
 * Tells the operations channel in Slack that little or nothing is left for
 * Kiji AI. False: Slack did not answer, so the next use tries again. A shop
 * with no channel sees the balance on the Today page and in Settings ›
 * Billing, so there is nothing to try again.
 */
export async function tellAiBalance(
  env: Env,
  scope: OrganisationExecutionScope,
  wallet: AiWallet,
  untold: string,
): Promise<boolean> {
  const destination = await readOperationsDestination(
    scope.database,
    scope.organisationId,
  );
  if (!destination.ok)
    return destination.error === "operations_destination_missing";
  const deliveryId = aiBalanceNoticeDeliveryId(untold);
  const sent = await sendOperationsCard(
    env,
    scope,
    destination.value,
    {
      deliveryId,
      bindingId: `ai_balance_binding_${untold}`,
      caseId: `ai_balance_case_${untold}`,
      caseRevision: 1,
      text: wallet.state === "used_up" ? AI_BALANCE_USED_UP : lowText(wallet),
      idempotencyKey: deliveryId,
      trace: "billing.ai_balance_notice",
    },
    Date.now(),
  );
  return sent.kind === "sent" || sent.kind === "refused";
}

function lowText({ currency, leftMicro, totalMicro }: AiWallet): string {
  const format = new Intl.NumberFormat("en", { style: "currency", currency });
  const money = (micro: number) =>
    format.format(minorOf(micro, currency) / (currency === "JPY" ? 1 : 100));
  return `Kiji AI has ${money(leftMicro)} left of ${money(totalMicro)}. When it is used up, Kiji AI stops and the rest of Pantry continues.`;
}
