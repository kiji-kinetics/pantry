import {
  createCommerceClient,
  installPantryCommerceApp,
} from "@kiji-kinetics/area-commerce-contract/server/client";
import { queueCommerceFeed } from "@kiji-kinetics/area-commerce-contract/server/feed-read";
import {
  ensureCreatedOrganisationActor,
  readOrganisationEnvironment,
} from "@kiji-kinetics/agent/control/organisation-runtime";
import type {
  CommerceClientError,
  CommerceMerchantSnapshotV1,
} from "@kiji-kinetics/commerce-client";
import {
  bindCommerceMerchant,
  resolveOrganisationCommerceMerchantBinding,
} from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import {
  resolveOrganisationCommerceSystem,
  selectOrganisationCommerceSystem,
} from "@kiji-kinetics/connections/data/organisation-commerce-system";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  organisationIdUniquePart,
  parseIntegrationAccountId,
} from "@kiji-kinetics/kernel/ids";
import { assertNever, decodeBase64Url } from "@kiji-kinetics/std";
import type { OrganisationEnvironment } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

type SetupContext = Readonly<{
  env: Env;
  scope: OrganisationExecutionScope;
  userId: UserId;
  fetcher: typeof fetch;
  now: number;
}>;

type SetupFailure = Readonly<{ kind: "conflict" | "unavailable" }>;

type BuiltinCommerceSetup =
  | Readonly<{ kind: "already_set_up" }>
  | Readonly<{ kind: "set_up"; products: number; orders: number }>
  | SetupFailure;

const CONFLICT: SetupFailure = { kind: "conflict" };
const UNAVAILABLE: SetupFailure = { kind: "unavailable" };

export async function setUpBuiltinCommerce(
  context: SetupContext,
): Promise<BuiltinCommerceSetup> {
  const { env, scope, userId, fetcher, now } = context;
  const { database: db, organisationId } = scope;
  const current = await resolveOrganisationCommerceSystem({
    db,
    organisationId,
  });
  if (current.ok) return { kind: "already_set_up" };
  await ensureCreatedOrganisationActor({ env, organisationId, now });
  const environment = await readOrganisationEnvironment(db, organisationId);
  if (environment === null)
    throw new Error("The Organisation has no environment");
  const engine = createCommerceClient(env, fetcher, { kind: "operator" });
  if (engine === null) return UNAVAILABLE;
  const suffix = organisationIdUniquePart(organisationId).replaceAll("-", "_");
  const merchantId = `merchant_pantry_${suffix}`;
  const provisioned = await engine.provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: organisationId,
    merchantId,
    profile: "cafe_patisserie",
    createdAt: new Date(now).toISOString(),
  });
  if (!provisioned.ok) return engineFailure(provisioned.error);
  if (!(await installPantryCommerceApp(engine, organisationId, merchantId)))
    return UNAVAILABLE;
  const bound = await resolveOrganisationCommerceMerchantBinding({
    db,
    organisationId,
    environment,
  });
  const binding = bound.ok
    ? bound
    : await bindShop(context, {
        environment,
        merchantId,
        suffix,
        snapshot: provisioned.value,
      });
  if (!binding.ok || binding.value.merchantId !== merchantId) return CONFLICT;
  const selected = await selectOrganisationCommerceSystem({
    db,
    organisationId,
    selectedByUserId: userId,
    selection: {
      kind: "select_builtin_commerce",
      expectedRevision: 0,
      commerceBindingId: binding.value.bindingId,
    },
    now,
  });
  if (!selected.ok) return CONFLICT;
  await queueCommerceFeed(env, {
    organisationId,
    integrationAccountId: binding.value.integrationAccountId,
  });
  const { products, orders } = provisioned.value.resources;
  return { kind: "set_up", products: products.length, orders: orders.length };
}

function engineFailure(error: CommerceClientError): SetupFailure {
  switch (error.kind) {
    case "rejected":
      return CONFLICT;
    case "http":
      return error.status === 409 ? CONFLICT : UNAVAILABLE;
    case "network":
    case "invalid_response":
      return UNAVAILABLE;
    default:
      return assertNever(error);
  }
}

async function bindShop(
  { scope, now }: SetupContext,
  shop: Readonly<{
    environment: OrganisationEnvironment;
    merchantId: string;
    suffix: string;
    snapshot: CommerceMerchantSnapshotV1;
  }>,
): ReturnType<typeof bindCommerceMerchant> {
  const { keyId, publicKeyB64 } = shop.snapshot.deliverySigner;
  const publicKey = decodeBase64Url(publicKeyB64);
  const integrationAccountId = parseIntegrationAccountId(
    `integration_commerce_pantry_${shop.suffix}`,
  );
  if (
    !/^key_[a-z0-9_-]{4,156}$/u.test(keyId) ||
    publicKey === null ||
    publicKey.byteLength !== 32 ||
    !integrationAccountId.ok
  )
    return {
      ok: false,
      error: { code: "commerce_binding_invalid", field: "demo" },
    };
  return bindCommerceMerchant({
    db: scope.database,
    bindingId: `commerce_binding_pantry_${shop.suffix}`,
    organisationId: scope.organisationId,
    integrationAccountId: integrationAccountId.value,
    merchantId: shop.merchantId,
    environment: shop.environment,
    deliverySigningKeyId: keyId,
    deliverySigningPublicKey: publicKey,
    now,
  });
}
