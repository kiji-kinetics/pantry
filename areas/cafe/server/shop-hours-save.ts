import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import { readOrganisationEnvironment } from "@kiji-kinetics/agent/control/organisation-runtime";
import { resolveOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import type {
  ShopHours,
  ShopHoursChange,
  ShopHoursOrderPage,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { saveShopHours, shopHoursSaveOf } from "./data/shop-hours";

type ShopHoursWrite = Readonly<{
  env: Env;
  scope: OrganisationExecutionScope;
  userId: string | null;
  now: number;
}>;

type ShopHoursSaveInput = ShopHoursWrite &
  Readonly<{
    save: unknown;
  }>;

type ShopHoursSaved = Readonly<{
  hours: ShopHours;
  changed: boolean;
  orderPage: ShopHoursOrderPage;
}>;

export async function saveShopHoursWithOrderPage(
  input: ShopHoursSaveInput,
): Promise<Result<ShopHoursSaved, "shop_hours_invalid">> {
  const saved = await saveShopHours(input.scope.database, {
    organisationId: input.scope.organisationId,
    save: input.save,
    userId: input.userId,
    now: input.now,
  });
  if (!saved.ok) return saved;
  return {
    ok: true,
    value: {
      ...saved.value,
      orderPage: await sendToOrderPage(
        input.env,
        input.scope,
        saved.value.hours,
      ),
    },
  };
}

export async function saveShopHoursChange(
  input: ShopHoursWrite & Readonly<{ change: ShopHoursChange }>,
): Promise<
  Result<ShopHoursSaved, "shop_hours_invalid" | "shop_hours_not_set">
> {
  const save = await shopHoursSaveOf(
    input.scope.database,
    input.scope.organisationId,
    input.change,
    input.now,
  );
  if (!save.ok) return save;
  return saveShopHoursWithOrderPage({ ...input, save: save.value });
}

async function sendToOrderPage(
  env: Env,
  scope: OrganisationExecutionScope,
  hours: ShopHours,
): Promise<ShopHoursOrderPage> {
  const shop = await organisationShop(env, scope);
  if (shop === "no_shop") return "no_shop";
  if (shop === null) return "failed";
  const sent = await shop.client.setShopHours(shop.merchantId, { hours });
  if (!sent.ok) return "failed";
  return sent.value.outcome === "set" ? "updated" : "unchanged";
}

async function organisationShop(
  env: Env,
  scope: OrganisationExecutionScope,
): Promise<
  | Readonly<{ client: CommerceAdminClient; merchantId: string }>
  | "no_shop"
  | null
> {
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
  if (!binding.ok)
    return binding.error.code === "commerce_binding_not_found"
      ? "no_shop"
      : null;
  const client = createCommerceClient(env, undefined, {
    kind: "organisation",
    organisationId: String(scope.organisationId),
  });
  return client === null
    ? "no_shop"
    : { client, merchantId: binding.value.merchantId };
}
