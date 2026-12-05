import type {
  ShopHoursChangeInput,
  ShopHoursSaved,
} from "@kiji-kinetics/area-cafe-contract/server/shop-hours";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import { readOrganisationEnvironment } from "@kiji-kinetics/agent/control/organisation-runtime";
import { resolveOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import type { ShopHours, ShopHoursOrderPage } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { saveShopHours, shopHoursSaveOf } from "./data/shop-hours";

/** One save of the shop hours, as `PUT …/shop-hours` makes it. */
type ShopHoursSaveInput = Omit<ShopHoursChangeInput, "change"> &
  Readonly<{
    /** The body of the save: `ShopHoursSave` of `@kiji-kinetics/control-api`. */
    save: unknown;
  }>;

/**
 * Saves the shop hours of an Organisation, then sends them to its shop in
 * the commerce engine, so that the QR order page shows them and takes no
 * order outside them (Plan 102). The Organisation's rows are the record: a
 * failed send keeps them, and the answer says so. Each save sends the
 * hours, also a save that changed no row, so a save again repairs a failed
 * send; the engine writes nothing for the hours that it has. A read sends
 * nothing, and nothing sends on a timer.
 */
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

/**
 * Saves one change of the hours, as a confirmed card of the agent does: the
 * stored hours with the change, through the save of the page.
 */
export async function saveShopHoursChange(
  input: ShopHoursChangeInput,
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

/**
 * The commerce merchant of the Organisation and a client for it. `no_shop`:
 * the Organisation has no merchant, or this Worker has no engine. Null: the
 * merchant binding could not be read.
 */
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
