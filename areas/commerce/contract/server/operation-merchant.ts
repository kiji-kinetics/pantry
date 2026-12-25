import type {
  CommerceAdminClient,
  CommerceEntityPlaneClient,
} from "@kiji-kinetics/commerce-client";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { IntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import type { OperationCardContext } from "@kiji-kinetics/operations/operation";
import {
  createCommerceClient,
  createCommerceEntityPlaneClient,
  type CommerceCaller,
} from "./client";
import { readMerchantBinding } from "./merchant-binding";

type StepContext = Pick<
  OperationCardContext<Env>,
  "env" | "scope" | "actor" | "guard"
>;

type Merchant<Client> = Readonly<{
  client: Client;
  merchantId: string;
  integrationAccountId: IntegrationAccountId;
}>;

/**
 * The merchant of the Organisation for one step of an operation (FND-12),
 * reached for the one who acts: Commerce names that person on each receipt.
 * Null: the Organisation has no merchant, or Commerce is not configured.
 */
export function operationMerchant(
  context: StepContext,
): Promise<Merchant<CommerceAdminClient> | null> {
  return merchantOf(context, createCommerceClient);
}

/** The same merchant through the entity plane: its lists and its records. */
export function operationEntityPlane(
  context: StepContext,
): Promise<Merchant<CommerceEntityPlaneClient> | null> {
  return merchantOf(context, createCommerceEntityPlaneClient);
}

async function merchantOf<Client>(
  { env, scope, actor, guard }: StepContext,
  create: (
    env: Env,
    fetcher: typeof fetch,
    caller: CommerceCaller,
  ) => Client | null,
): Promise<Merchant<Client> | null> {
  const binding = await readMerchantBinding(
    scope.database,
    scope.organisationId,
  );
  if (!binding.ok) return null;
  const client = create(env, guard(env.COMMERCE.fetch.bind(env.COMMERCE)), {
    kind: "organisation",
    organisationId: String(scope.organisationId),
    actor:
      actor.kind === "person"
        ? String(actor.member.personId)
        : actor.workflowId,
  });
  return client === null
    ? null
    : {
        client,
        merchantId: binding.value.merchantId,
        integrationAccountId: binding.value.integrationAccountId,
      };
}
