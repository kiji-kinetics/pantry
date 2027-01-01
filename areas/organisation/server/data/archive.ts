import { planStop } from "@kiji-kinetics/area-billing-contract/server/plan-stop";
import { holdOrganisationPolicyDistribution } from "@kiji-kinetics/authority/policy-snapshot";
import type { Env } from "@kiji-kinetics/kernel/env";
import { archiveOrganisation } from "@kiji-kinetics/tenancy/data/organisation-lifecycle";

type ArchiveInput = Extract<
  Parameters<typeof archiveOrganisation>[0],
  Readonly<{ reasonCode: "merchant_archived" | "automatic_inactivity" }>
>;

export async function archiveWithPlan(
  env: Env,
  input: Omit<ArchiveInput, "authority" | "identityDatabase">,
) {
  const { execution, now } = input;
  if (!(await planStop.use().stopPlan({ env, scope: execution, now })))
    return {
      ok: false,
      error: { code: "billing_provider_unavailable" },
    } as const;
  const archived = await archiveOrganisation({
    ...input,
    identityDatabase: env.DB,
    authority: { kind: "organisation_owner" },
  });
  if (archived.ok)
    await holdOrganisationPolicyDistribution({
      kv: env.POLICY_KV,
      organisationId: execution.organisationId,
    });
  return archived;
}
