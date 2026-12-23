import { readOrganisationEnvironment } from "@kiji-kinetics/agent/control/organisation-runtime";
import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import { resolveOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { IntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import type { OperationFactsContext } from "@kiji-kinetics/operations/operation";
import { createCommerceClient } from "./client";

/**
 * The merchant of the Organisation for one step of an operation (FND-12),
 * reached for the one who acts: Commerce names that person on each receipt.
 * Null: the Organisation has no merchant, or Commerce is not configured.
 */
export async function operationMerchant({
  env,
  scope,
  actor,
  guard,
}: Pick<
  OperationFactsContext<Env>,
  "env" | "scope" | "actor" | "guard"
>): Promise<Readonly<{
  client: CommerceAdminClient;
  merchantId: string;
  integrationAccountId: IntegrationAccountId;
}> | null> {
  const environment = await readOrganisationEnvironment(
    scope.database,
    scope.organisationId,
  );
  if (environment === null) return null;
  const binding = await resolveOrganisationCommerceMerchantBinding({
    db: scope.database,
    organisationId: scope.organisationId,
    environment,
  });
  if (!binding.ok) return null;
  const client = createCommerceClient(
    env,
    guard(env.COMMERCE.fetch.bind(env.COMMERCE)),
    {
      kind: "organisation",
      organisationId: String(scope.organisationId),
      actor:
        actor.kind === "person"
          ? String(actor.member.personId)
          : actor.workflowId,
    },
  );
  return client === null
    ? null
    : {
        client,
        merchantId: binding.value.merchantId,
        integrationAccountId: binding.value.integrationAccountId,
      };
}
