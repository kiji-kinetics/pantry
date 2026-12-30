import type { platformModelUse } from "@kiji-kinetics/agent/models/platform-model-use";
import { requireActiveOrganisationActorAtScope } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { errorMessage } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { tellAiBalance } from "../wallet/balance-notice";
import { readShopWallet } from "../wallet/shop-wallet";
import type { AiWallet } from "../wallet/wallet-store";

export const billedModelUse: ReturnType<typeof platformModelUse.use> = {
  admit: async ({ env, scope }) => {
    const wallet = await readShopWallet(env, scope, Date.now());
    if (!wallet.ok) throw new Error(wallet.error.code);
    if (wallet.value?.state !== "used_up") return true;
    await tell(env, scope, wallet.value);
    return false;
  },
  store: async ({ env, scope, use }) => {
    const organisation = await organisationOf(env, scope);
    const wallet = await organisation.storeAiUse({
      organisationId: scope.organisationId,
      use,
    });
    if (!wallet.ok) throw new Error(wallet.error.code);
    await tell(env, scope, wallet.value);
  },
};

async function tell(
  env: Env,
  scope: OrganisationExecutionScope,
  wallet: AiWallet | null,
): Promise<void> {
  if (wallet === null || wallet.untold === null) return;
  const { organisationId } = scope;
  try {
    if (!(await tellAiBalance(env, scope, wallet, wallet.untold))) return;
    const organisation = await organisationOf(env, scope);
    await organisation.markAiWalletTold({
      organisationId,
      told: wallet.untold,
    });
  } catch (error) {
    traceWarn("billing.ai_balance_notice_failed", {
      requestId: newRequestId(),
      organisation_id: organisationId,
      reason: errorMessage(error),
    });
  }
}

function organisationOf(env: Env, scope: OrganisationExecutionScope) {
  return requireActiveOrganisationActorAtScope({ env, scope, now: Date.now() });
}
