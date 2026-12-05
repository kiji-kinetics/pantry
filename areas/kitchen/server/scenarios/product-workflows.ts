import {
  scaledQuantityAmount,
  type DeleteKitchenProductWorkflowInput,
  type KitchenProductWorkflow,
  type KitchenProductWorkflowListResponse,
  type SetKitchenProductWorkflowInput,
} from "@kiji-kinetics/kitchen-control-api";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import { commerceCanonicalResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import type { CommerceStockSnapshot } from "@kiji-kinetics/commerce-client";
import { resolveCurrentOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  listAppliedWorkflows,
  readAppliedWorkflowHead,
} from "../bakery/workflow-revisions";

/**
 * Plan 107 phase 1B (D2): single Kitchen owner of
 * `(organisation_id, location_id, inventory_item_id) -> (workflow_id, output_destination_id)`.
 *
 * Replaces `bake_stock_level.workflow_id` so only one owner exists. Commerce
 * product, variant, recipe and price relations are resolved live at read/run
 * time instead of copying Commerce IDs into Kitchen D1.
 */

type ProductWorkflowRow = Readonly<{
  location_id: string;
  inventory_item_id: string;
  workflow_id: string;
  output_destination_id: string | null;
  revision: number;
  set_by: string;
  set_at: number;
}>;

const COLUMNS = `location_id, inventory_item_id, workflow_id,
  output_destination_id, revision, set_by, set_at`;

function fromRow(row: ProductWorkflowRow): KitchenProductWorkflow {
  return {
    locationId: row.location_id,
    inventoryItemId: row.inventory_item_id,
    workflowId: row.workflow_id,
    outputDestinationId: row.output_destination_id,
    revision: row.revision,
    setBy: row.set_by,
    setAt: row.set_at,
  };
}

export async function listKitchenProductWorkflows(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  locationId?: string | null,
): Promise<readonly KitchenProductWorkflow[]> {
  if (locationId !== undefined && locationId !== null) {
    const rows = await db
      .prepare(
        `SELECT ${COLUMNS} FROM kitchen_product_workflow
          WHERE organisation_id = ? AND location_id = ?
          ORDER BY inventory_item_id`,
      )
      .bind(organisationId, locationId)
      .all<ProductWorkflowRow>();
    return rows.results.map(fromRow);
  }
  const rows = await db
    .prepare(
      `SELECT ${COLUMNS} FROM kitchen_product_workflow
        WHERE organisation_id = ?
        ORDER BY location_id, inventory_item_id`,
    )
    .bind(organisationId)
    .all<ProductWorkflowRow>();
  return rows.results.map(fromRow);
}

async function readKitchenProductWorkflow(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  locationId: string,
  inventoryItemId: string,
): Promise<KitchenProductWorkflow | null> {
  const row = await db
    .prepare(
      `SELECT ${COLUMNS} FROM kitchen_product_workflow
        WHERE organisation_id = ? AND location_id = ? AND inventory_item_id = ?`,
    )
    .bind(organisationId, locationId, inventoryItemId)
    .first<ProductWorkflowRow>();
  return row === null ? null : fromRow(row);
}

export type KitchenProductWorkflowError = Readonly<{
  code:
    | "product_workflow_invalid"
    | "product_workflow_recipe_missing"
    | "product_workflow_stale"
    | "product_workflow_not_found";
  message: string;
}>;

export async function setKitchenProductWorkflow(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  input: SetKitchenProductWorkflowInput,
  setBy: string,
  now: number,
): Promise<
  Result<
    Readonly<{ kind: "written" | "unchanged"; binding: KitchenProductWorkflow }>,
    KitchenProductWorkflowError
  >
> {
  const locationId = input.locationId.trim();
  const inventoryItemId = input.inventoryItemId.trim();
  const outputDestinationId =
    input.outputDestinationId === null
      ? null
      : input.outputDestinationId.trim() || null;
  if (locationId.length === 0 || inventoryItemId.length === 0) {
    return {
      ok: false,
      error: {
        code: "product_workflow_invalid",
        message: "Location and inventory item IDs are required.",
      },
    };
  }
  const applied = await readAppliedWorkflowHead(
    db,
    organisationId,
    input.workflowId,
  );
  if (applied === null) {
    return {
      ok: false,
      error: {
        code: "product_workflow_recipe_missing",
        message: `The recipe workflow ${input.workflowId} has no applied revision. Apply it in Kitchen first.`,
      },
    };
  }
  const current = await readKitchenProductWorkflow(
    db,
    organisationId,
    locationId,
    inventoryItemId,
  );
  if ((current?.revision ?? null) !== input.expectedRevision) {
    return {
      ok: false,
      error: {
        code: "product_workflow_stale",
        message:
          "Someone changed this product workflow binding after you read it. Read it again.",
      },
    };
  }
  if (
    current !== null &&
    current.workflowId === input.workflowId &&
    current.outputDestinationId === outputDestinationId
  ) {
    return { ok: true, value: { kind: "unchanged", binding: current } };
  }
  const revision = (current?.revision ?? 0) + 1;
  const written = await db
    .prepare(
      `INSERT INTO kitchen_product_workflow (organisation_id, ${COLUMNS})
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (organisation_id, location_id, inventory_item_id) DO UPDATE SET
         workflow_id = excluded.workflow_id,
         output_destination_id = excluded.output_destination_id,
         revision = excluded.revision,
         set_by = excluded.set_by,
         set_at = excluded.set_at
       WHERE kitchen_product_workflow.revision = ?`,
    )
    .bind(
      organisationId,
      locationId,
      inventoryItemId,
      input.workflowId,
      outputDestinationId,
      revision,
      setBy,
      now,
      revision - 1,
    )
    .run();
  if ((written.meta.changes ?? 0) === 0) {
    return {
      ok: false,
      error: {
        code: "product_workflow_stale",
        message:
          "Someone changed this product workflow binding after you read it. Read it again.",
      },
    };
  }
  return {
    ok: true,
    value: {
      kind: "written",
      binding: {
        locationId,
        inventoryItemId,
        workflowId: input.workflowId,
        outputDestinationId,
        revision,
        setBy,
        setAt: now,
      },
    },
  };
}

/**
 * Keeps `kitchen_product_workflow` as the single owner when an admin saves a
 * robot-baked `bake_stock_level` (D2).
 */
export async function upsertProductWorkflowForBakeLevel(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  locationId: string,
  inventoryItemId: string,
  workflowId: string,
  setBy: string,
  now: number,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO kitchen_product_workflow (organisation_id, ${COLUMNS})
       VALUES (?, ?, ?, ?, NULL, 1, ?, ?)
       ON CONFLICT (organisation_id, location_id, inventory_item_id) DO UPDATE SET
         workflow_id = excluded.workflow_id,
         revision = kitchen_product_workflow.revision + 1,
         set_by = excluded.set_by,
         set_at = excluded.set_at`,
    )
    .bind(organisationId, locationId, inventoryItemId, workflowId, setBy, now)
    .run();
}

export async function deleteKitchenProductWorkflow(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  input: DeleteKitchenProductWorkflowInput,
): Promise<Result<Readonly<{ deleted: true }>, KitchenProductWorkflowError>> {
  const current = await readKitchenProductWorkflow(
    db,
    organisationId,
    input.locationId.trim(),
    input.inventoryItemId.trim(),
  );
  if (current === null) {
    return {
      ok: false,
      error: {
        code: "product_workflow_not_found",
        message: "No product workflow binding exists for that item and location.",
      },
    };
  }
  if (current.revision !== input.expectedRevision) {
    return {
      ok: false,
      error: {
        code: "product_workflow_stale",
        message:
          "Someone changed this product workflow binding after you read it. Read it again.",
      },
    };
  }
  const deleted = await db
    .prepare(
      `DELETE FROM kitchen_product_workflow
        WHERE organisation_id = ? AND location_id = ?
          AND inventory_item_id = ? AND revision = ?`,
    )
    .bind(
      organisationId,
      current.locationId,
      current.inventoryItemId,
      input.expectedRevision,
    )
    .run();
  if ((deleted.meta.changes ?? 0) === 0) {
    return {
      ok: false,
      error: {
        code: "product_workflow_stale",
        message:
          "Someone changed this product workflow binding after you read it. Read it again.",
      },
    };
  }
  return { ok: true, value: { deleted: true } };
}

export type ResolvedCatalogProduct = Readonly<{
  inventoryItemId: string;
  productName: string;
  variantIds: readonly string[];
  batchYieldPieces: number;
  availablePieces: number;
}>;

export type ResolvedVariantMeta = Readonly<{
  variantId: string;
  inventoryItemId: string | null;
  title: string;
}>;

/**
 * Resolves live Commerce catalog products, variant->inventoryItem links,
 * recipe batch yields, and usable opening stock for one location (or all
 * locations when locationId is null). Stores zero copies in Kitchen D1.
 */
export function resolveCommerceCatalogForLocation(
  snapshot: CommerceStockSnapshot,
  locationId: string | null,
  merchantId: string,
): Readonly<{
  locations: readonly Readonly<{
    locationId: string;
    name: string;
    timeZone: string | null;
  }>[];
  catalogProducts: readonly ResolvedCatalogProduct[];
  variantCatalog: readonly ResolvedVariantMeta[];
}> {
  const { resources } = snapshot.commerce;
  const locations = resources.locations
    .filter((loc) => loc.lifecycle.state === "active")
    .map((loc) => ({
      locationId: loc.id,
      name: loc.name,
      timeZone: null as string | null,
    }));

  const productById = new Map(
    resources.products.map((product) => [product.id, product]),
  );

  // Map recipeId -> latest active recipe revision (output inventoryItemId + yield).
  const latestRecipeById = new Map<
    string,
    { inventoryItemId: string | null; yieldPieces: number; revision: number }
  >();
  for (const recipe of snapshot.foodService.resources.recipeRevisions) {
    const prior = latestRecipeById.get(recipe.recipeId);
    if (prior !== undefined && prior.revision >= recipe.revision) continue;
    const outputItemId =
      recipe.output.kind === "stocked" ? recipe.output.inventoryItemId : null;
    const yieldPieces =
      recipe.output.kind === "stocked"
        ? Math.max(1, Math.round(scaledQuantityAmount(recipe.output.yieldQuantity)))
        : 1;
    latestRecipeById.set(recipe.recipeId, {
      inventoryItemId: outputItemId,
      yieldPieces,
      revision: recipe.revision,
    });
  }

  // Map inventoryItemId -> batch yield pieces from active recipe output.
  const yieldByInventoryItem = new Map<string, number>();
  for (const recipe of latestRecipeById.values()) {
    if (recipe.inventoryItemId !== null) {
      yieldByInventoryItem.set(recipe.inventoryItemId, recipe.yieldPieces);
    }
  }

  // Map variantId -> inventoryItemId via active consumption plans.
  const itemByVariant = new Map<string, string>();
  const variantIdsByItem = new Map<string, Set<string>>();
  for (const plan of snapshot.consumptionPlans) {
    if (plan.lifecycle !== "active") continue;
    if (
      locationId !== null &&
      plan.scope.kind === "location" &&
      plan.scope.locationId !== locationId
    ) {
      continue;
    }
    let resolvedItemId: string | null = null;
    if (plan.mode.kind === "direct") {
      resolvedItemId = plan.mode.components[0]?.inventoryItemId ?? null;
    } else if (plan.mode.kind === "prepared") {
      resolvedItemId =
        latestRecipeById.get(plan.mode.recipeId)?.inventoryItemId ?? null;
    }
    if (resolvedItemId === null) continue;
    itemByVariant.set(plan.variantId, resolvedItemId);
    const set = variantIdsByItem.get(resolvedItemId) ?? new Set<string>();
    set.add(plan.variantId);
    variantIdsByItem.set(resolvedItemId, set);
  }

  // Map usable stock by inventoryItemId at the chosen location (or across all).
  const usableByPosition = new Map<string, number>();
  for (const entry of snapshot.usable) {
    usableByPosition.set(
      entry.positionId,
      Math.max(0, Math.floor(scaledQuantityAmount(entry.quantity))),
    );
  }
  const stockByItem = new Map<string, number>();
  for (const position of resources.inventoryPositions) {
    if (locationId !== null && position.locationId !== locationId) continue;
    const available = usableByPosition.get(position.id) ?? 0;
    stockByItem.set(
      position.inventoryItemId,
      (stockByItem.get(position.inventoryItemId) ?? 0) + available,
    );
  }

  const variantCatalog: ResolvedVariantMeta[] = resources.variants.map(
    (variant) => {
      const product = productById.get(variant.productId);
      const title =
        product !== undefined && product.title !== variant.title
          ? `${product.title} — ${variant.title}`
          : variant.title || product?.title || variant.id;
      const rawItemId = itemByVariant.get(variant.id) ?? null;
      return {
        variantId: variant.id,
        inventoryItemId:
          rawItemId === null
            ? null
            : commerceCanonicalResourceId(merchantId, rawItemId),
        title,
      };
    },
  );

  const catalogProducts: ResolvedCatalogProduct[] = resources.inventoryItems
    .map((item) => ({
      inventoryItemId: commerceCanonicalResourceId(merchantId, item.id),
      productName: item.name,
      variantIds: [...(variantIdsByItem.get(item.id) ?? [])].sort(),
      batchYieldPieces: yieldByInventoryItem.get(item.id) ?? 1,
      availablePieces: stockByItem.get(item.id) ?? 0,
    }))
    .sort((a, b) => a.productName.localeCompare(b.productName));

  return { locations, catalogProducts, variantCatalog };
}

export async function readProductWorkflowBoard(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    actor: string;
    locationId: string | null;
  }>,
): Promise<KitchenProductWorkflowListResponse> {
  const { env, scope, locationId } = input;
  const [bindings, workflows, merchantBinding] = await Promise.all([
    listKitchenProductWorkflows(
      scope.database,
      scope.organisationId,
      locationId,
    ),
    listAppliedWorkflows(scope.database, scope.organisationId),
    resolveCurrentOrganisationCommerceMerchantBinding({
      db: scope.database,
      organisationId: scope.organisationId,
    }),
  ]);

  let locations: KitchenProductWorkflowListResponse["locations"] = [];
  let catalogProducts: KitchenProductWorkflowListResponse["catalogProducts"] = [];

  if (merchantBinding.ok) {
    const client = createCommerceClient(env, undefined, {
      kind: "organisation",
      organisationId: scope.organisationId,
      actor: input.actor,
    });
    if (client !== null) {
      const snapshot = await client.readStockSnapshot(
        merchantBinding.value.merchantId,
      );
      if (snapshot.ok) {
        const resolved = resolveCommerceCatalogForLocation(
          snapshot.value,
          locationId,
          merchantBinding.value.merchantId,
        );
        locations = [...resolved.locations];
        catalogProducts = resolved.catalogProducts.map((p) => ({
          ...p,
          variantIds: [...p.variantIds],
        }));
      }
    }
  }

  return {
    ok: true,
    locationId,
    locations,
    bindings: [...bindings],
    appliedWorkflows: workflows.map((wf) => ({
      workflowId: wf.workflowId,
      recipe: wf.recipe,
      title: wf.title,
      currentRevision: wf.revision,
    })),
    catalogProducts,
  };
}
