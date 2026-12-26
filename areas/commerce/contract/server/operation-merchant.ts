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

/** The merchant with its records of now: stock, products and recipes. */
export type OperationShop = Readonly<{
  merchant: Merchant<CommerceAdminClient>;
  snapshot: CommerceStockSnapshot;
}>;

/**
 * The shop for the run of an operation. Null: the Organisation has no
 * merchant, or Commerce gave no records of this merchant. Nothing changed.
 */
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

/** The shop for a card. An error: a card with no read shows nothing. */
export async function cardShop(context: StepContext): Promise<OperationShop> {
  const shop = await operationShop(context);
  if (shop === null) throw new Error("Commerce gave no records of the shop");
  return shop;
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

/**
 * The lists of the shop (purchase requests, production requests) for one step
 * of an operation, reached for the one who acts. Null: Commerce is not
 * configured.
 */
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
