// Plan 108 D4 and phase 3: the live options of a shop, for the one import
// into its menu draft and for the one-time stock fill of a draft of phase 2.
// The menu draft room asks for them only while its draft waits for one of
// them: when an editor's socket opens the draft, and when Sous Chef edits
// it. The read writes nothing; a shop whose live menu pins no group gets no
// import write. Sous Chef reads the shop's stock items with the same light
// catalog read.
import type { MenuOptionImport } from "@kiji-kinetics/menu-draft-crdt";
import { readOrganisationEnvironment } from "@kiji-kinetics/agent/control/organisation-runtime";
import { resolveOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import { publishedCafeMenu } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import {
  liveMenuOptionImport,
  menuStockItems,
  type MenuStockItem,
} from "@kiji-kinetics/area-cafe-contract/server/menu-options";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

type LiveMenuOptionsEnv = Parameters<typeof createCommerceClient>[0];
type LiveMerchant = Readonly<{
  client: NonNullable<ReturnType<typeof createCommerceClient>>;
  merchantId: string;
}>;

const NO_LIVE_OPTIONS: MenuOptionImport = {
  groups: [],
  links: [],
  latestStock: [],
};

/**
 * The groups that the shop's live café menu pins, with the groups of each
 * live entry, and the stock effect of each option in the latest revision of
 * each group. No groups for a shop with no merchant or no live menu;
 * `unavailable` when a read failed.
 */
export async function readLiveMenuOptions(
  env: LiveMenuOptionsEnv,
  scope: OrganisationExecutionScope,
): Promise<MenuOptionImport | "unavailable"> {
  const merchant = await liveMerchant(env, scope);
  if (merchant === null) return NO_LIVE_OPTIONS;
  if (merchant === "unavailable") return merchant;
  // The light reads: no order history, so the read does not grow with the
  // shop's sales.
  const [catalog, foodService] = await Promise.all([
    merchant.client.readMerchantCatalog(merchant.merchantId),
    merchant.client.readFoodServiceSnapshot(merchant.merchantId),
  ]);
  if (!catalog.ok || !foodService.ok) return "unavailable";
  const source = {
    foodService: foodService.value,
    commerce: { resources: catalog.value.resources },
  };
  return liveMenuOptionImport(source, publishedCafeMenu(source));
}

/**
 * The shop's active stock items, which an option's stock effect can name,
 * from the light catalog read. None for a shop with no merchant.
 */
export async function readMenuStockItems(
  env: LiveMenuOptionsEnv,
  scope: OrganisationExecutionScope,
): Promise<readonly MenuStockItem[] | "unavailable"> {
  const merchant = await liveMerchant(env, scope);
  if (merchant === null) return [];
  if (merchant === "unavailable") return merchant;
  const catalog = await merchant.client.readMerchantCatalog(
    merchant.merchantId,
  );
  return catalog.ok
    ? menuStockItems(catalog.value.resources.inventoryItems)
    : "unavailable";
}

/** The shop's Commerce client and merchant, or null for a shop with none. */
async function liveMerchant(
  env: LiveMenuOptionsEnv,
  scope: OrganisationExecutionScope,
): Promise<LiveMerchant | null | "unavailable"> {
  const environment = await readOrganisationEnvironment(
    scope.database,
    scope.organisationId,
  );
  if (environment === null) return "unavailable";
  const binding = await resolveOrganisationCommerceMerchantBinding({
    db: scope.database,
    organisationId: scope.organisationId,
    environment,
  });
  if (!binding.ok)
    return binding.error.code === "commerce_binding_not_found"
      ? null
      : "unavailable";
  const client = createCommerceClient(env, undefined, {
    kind: "organisation",
    organisationId: String(scope.organisationId),
  });
  return client === null
    ? null
    : { client, merchantId: binding.value.merchantId };
}
