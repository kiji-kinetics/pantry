import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { requireActiveOrganisationActorAtScope } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { BrainOrganisationActor } from "../actors/organisation-brain-rpc";

/**
 * The Cases of `caseIds` that a revision of a Memory or an Eval cites
 * (Plan 112). The erase of a chat keeps them, so that each Memory and Eval
 * still opens what it cites.
 */
export async function brainCitedCases(
  env: Env,
  execution: OrganisationExecutionScope,
  caseIds: readonly string[],
): Promise<ReadonlySet<string>> {
  if (caseIds.length === 0) return new Set();
  const organisation =
    await requireActiveOrganisationActorAtScope<BrainOrganisationActor>({
      env,
      scope: execution,
      now: Date.now(),
    });
  const cited = await organisation.readBrainCitedCases({
    organisationId: execution.organisationId,
    caseIds,
  });
  if (!cited.ok) throw new Error(cited.error.code);
  return new Set(cited.value);
}
