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

export async function readLiveMenuOptions(
  env: LiveMenuOptionsEnv,
  scope: OrganisationExecutionScope,
): Promise<MenuOptionImport | "unavailable"> {
  const merchant = await liveMerchant(env, scope);
  if (merchant === null) return NO_LIVE_OPTIONS;
  if (merchant === "unavailable") return merchant;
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
