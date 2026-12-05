// Plan 108 D4: the live options of a shop, for the one import into its menu
// draft. The menu draft room asks for them only while its draft holds no
// options, before an editor's first options edit: when an editor's socket
// opens the draft, and when Sous Chef edits it. The read writes nothing; a
// shop whose live menu pins no group gets no draft write.
import type { MenuOptionImport } from "@kiji-kinetics/menu-draft-crdt";
import { readOrganisationEnvironment } from "@kiji-kinetics/agent/control/organisation-runtime";
import { resolveOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import { publishedCafeMenu } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { liveMenuOptionImport } from "@kiji-kinetics/area-cafe-contract/server/menu-options";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

type LiveMenuOptionsEnv = Parameters<typeof createCommerceClient>[0];

/**
 * The groups that the shop's live café menu pins, with the groups of each
 * live entry. Null when the shop has no merchant, no live menu or no live
 * group; `unavailable` when a read failed.
 */
export async function readLiveMenuOptions(
  env: LiveMenuOptionsEnv,
  scope: OrganisationExecutionScope,
): Promise<MenuOptionImport | null | "unavailable"> {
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
  if (client === null) return null;
  // The light reads: no order history, so the read does not grow with the
  // shop's sales.
  const [catalog, foodService] = await Promise.all([
    client.readMerchantCatalog(binding.value.merchantId),
    client.readFoodServiceSnapshot(binding.value.merchantId),
  ]);
  if (!catalog.ok || !foodService.ok) return "unavailable";
  const source = {
    foodService: foodService.value,
    commerce: { resources: catalog.value.resources },
  };
  return liveMenuOptionImport(source, publishedCafeMenu(source));
}
