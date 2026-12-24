import type { platformModelUse } from "@kiji-kinetics/agent/models/platform-model-use";
import { requireActiveOrganisationActorAtScope } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { errorMessage } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { tellAiBalance } from "../wallet/balance-notice";
import type { AiWallet } from "../wallet/wallet-store";

/**
 * The port of the agent runs. Before a run it asks the wallet, and after each
 * model call it stores the use. The Organisation Actor answers from its own
 * rows. The owner hears of a low or an empty balance here, so no timer looks
 * for one. A run that may start never waits for that notice.
 */
export const billedModelUse: ReturnType<typeof platformModelUse.use> = {
  admit: async ({ env, scope }) => {
    const organisation = await organisationOf(env, scope);
    const wallet = await organisation.readAiWallet({
      organisationId: scope.organisationId,
    });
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

/** A notice that fails changes no admission and no count: the next use tries again. */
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
