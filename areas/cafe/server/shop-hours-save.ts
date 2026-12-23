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

/** One save of the whole week and the special days. */
type ShopHoursSaveInput = ShopHoursWrite &
  Readonly<{
    /** `ShopHoursSave` of `@kiji-kinetics/control-api`. */
    save: unknown;
  }>;

export type ShopHoursSaved = Readonly<{
  hours: ShopHours;
  /** True when a row of the Organisation changed. */
  changed: boolean;
  /**
   * The QR order page: the engine took the hours (`updated`), had them
   * already (`unchanged`), the Organisation has no shop (`no_shop`), or the
   * engine did not answer (`failed`; the saved hours stay, and a save again
   * tries again).
   */
  orderPage: ShopHoursOrderPage;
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
 * Saves one change of the hours: the stored hours with the change, and the
 * special days from the shop's today on. `shop_hours_not_set` until a person
 * saved the week.
 */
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
