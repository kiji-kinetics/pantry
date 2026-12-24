import { isPlatformPiModel } from "@kiji-kinetics/agent/actors/pi-model-transport";
import type {
  PlatformModelUse,
  platformModelUse,
} from "@kiji-kinetics/agent/models/platform-model-use";
import { isOrganisationExecutionActive } from "@kiji-kinetics/actor-runtime/actors/actor-execution-quiescence";
import { requireActiveOrganisationActorAtScope } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { organisationPlacementConflict } from "@kiji-kinetics/tenancy/actors/organisation/organisation-record";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { modelCostMicrousd } from "../prices/model-prices";
import { readAiUseSums, writeAiUse, type AiUseSum } from "./ai-use-store";

type AiUseWindow = Parameters<typeof readAiUseSums>[1];

/**
 * The meter in the Organisation Actor. The class of the Worker implements
 * these methods: each one calls one function of this module inside a command
 * of the Organisation.
 */
export interface OrganisationBillingRpc {
  storeAiUse(
    input: Readonly<{ organisationId: OrganisationId; use: PlatformModelUse }>,
  ): Promise<Result<null, { code: string }>>;
  readAiUse(
    input: Readonly<{ organisationId: OrganisationId; window: AiUseWindow }>,
  ): Promise<Result<readonly AiUseSum[], { code: string }>>;
}

/** What the Organisation Actor gives to the meter. */
type OrganisationMeterHost = Readonly<{
  storage: DurableObjectStorage;
  /** Checks the Organisation record of this Actor. */
  validateOrganisation(
    organisationId: OrganisationId,
  ): Result<unknown, { code: string }>;
}>;

export async function storeAiUseForOrganisation(
  host: OrganisationMeterHost,
  use: PlatformModelUse,
  scope: OrganisationExecutionScope,
): Promise<Result<null, { code: string }>> {
  const organisation = host.validateOrganisation(scope.organisationId);
  if (!organisation.ok) return organisation;
  if (!isPlatformPiModel(use.model))
    return { ok: false, error: { code: "ai_use_model_unknown" } };
  if (!(await isOrganisationExecutionActive(host.storage.sql, scope)))
    return organisationPlacementConflict();
  writeAiUse(
    host.storage.sql,
    use,
    modelCostMicrousd(use.model, use.tokens),
    Date.now(),
  );
  return { ok: true, value: null };
}

export async function readAiUseForOrganisation(
  host: OrganisationMeterHost,
  window: AiUseWindow,
  scope: OrganisationExecutionScope,
): Promise<Result<readonly AiUseSum[], { code: string }>> {
  const organisation = host.validateOrganisation(scope.organisationId);
  if (!organisation.ok) return organisation;
  return { ok: true, value: readAiUseSums(host.storage.sql, window) };
}

/** The port of the agent runs: the Organisation Actor stores the use. */
export const storePlatformModelUse: ReturnType<
  typeof platformModelUse.use
>["store"] = async ({ env, scope, use }) => {
  const organisation = await requireActiveOrganisationActorAtScope({
    env,
    scope,
    now: Date.now(),
  });
  const stored = await organisation.storeAiUse({
    organisationId: scope.organisationId,
    use,
  });
  if (!stored.ok) throw new Error(stored.error.code);
};
