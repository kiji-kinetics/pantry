import type {
  CommerceAdminClient,
  CommerceEntityPlaneClient,
  CommerceStockSnapshot,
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

export function operationMerchant(
  context: StepContext,
): Promise<Merchant<CommerceAdminClient> | null> {
  return merchantOf(context, createCommerceClient);
}

export type OperationShop = Readonly<{
  merchant: Merchant<CommerceAdminClient>;
  snapshot: CommerceStockSnapshot;
}>;

export async function operationShop(
  context: StepContext,
): Promise<OperationShop | null> {
  const merchant = await operationMerchant(context);
  if (merchant === null) return null;
  const snapshot = await merchant.client.readStockSnapshot(merchant.merchantId);
  return snapshot.ok &&
    snapshot.value.commerce.merchantId === merchant.merchantId
    ? { merchant, snapshot: snapshot.value }
    : null;
}

export async function cardShop(context: StepContext): Promise<OperationShop> {
  const shop = await operationShop(context);
  if (shop === null) throw new Error("Commerce gave no records of the shop");
  return shop;
}

export async function hasMerchant({
  scope,
}: Pick<StepContext, "scope">): Promise<boolean> {
  return (await readMerchantBinding(scope.database, scope.organisationId)).ok;
}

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
  const client = create(
    env,
    guard(env.COMMERCE.fetch.bind(env.COMMERCE)),
    callerOf({ scope, actor }),
  );
  return client === null
    ? null
    : {
        client,
        merchantId: binding.value.merchantId,
        integrationAccountId: binding.value.integrationAccountId,
      };
}

export function operationListClient({
  env,
  scope,
  actor,
  guard,
}: Pick<
  OperationCardContext<Env>,
  "env" | "scope" | "actor" | "guard"
>): CommerceEntityPlaneClient | null {
  return createCommerceEntityPlaneClient(
    env,
    guard(env.COMMERCE.fetch.bind(env.COMMERCE)),
    callerOf({ scope, actor }),
  );
}

function callerOf({
  scope,
  actor,
}: Pick<OperationCardContext<Env>, "scope" | "actor">): CommerceCaller {
  return {
    kind: "organisation",
    organisationId: String(scope.organisationId),
    actor:
      actor.kind === "person"
        ? String(actor.member.personId)
        : actor.workflowId,
  };
}
