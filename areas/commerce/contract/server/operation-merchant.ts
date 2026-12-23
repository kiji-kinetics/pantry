import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { IntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import type { OperationCardContext } from "@kiji-kinetics/operations/operation";
import { createCommerceClient } from "./client";
import { readMerchantBinding } from "./merchant-binding";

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
  OperationCardContext<Env>,
  "env" | "scope" | "actor" | "guard"
>): Promise<Readonly<{
  client: CommerceAdminClient;
  merchantId: string;
  integrationAccountId: IntegrationAccountId;
}> | null> {
  const binding = await readMerchantBinding(
    scope.database,
    scope.organisationId,
  );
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
