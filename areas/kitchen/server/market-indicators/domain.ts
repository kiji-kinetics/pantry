import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  filterMarketIndicators,
  type CostUnit,
  type MarketIndicatorCatalogResponse,
  type MarketIndicatorCategory,
  type MarketIndicatorQuote,
} from "@kiji-kinetics/kitchen-control-api";
import {
  deleteOrganisationMarketIndicatorLink,
  readJapanMarketIndicators,
  saveOrganisationMarketIndicatorLink,
  type MarketIndicatorLinkError,
  type MarketIndicatorStoreEnv,
} from "./store";

export type LinkMarketIndicatorDomainError =
  | MarketIndicatorLinkError
  | Readonly<{ code: "commerce_unavailable"; detail: string }>
  | Readonly<{ code: "supply_item_not_found"; detail: string }>
  | Readonly<{ code: "supply_item_not_linkable"; detail: string }>;

export async function queryJapanMarketIndicators(
  env: MarketIndicatorStoreEnv,
  options: Readonly<{
    query?: string | null;
    category?: MarketIndicatorCategory | null;
    compatibleBaseUnit?: CostUnit | null;
    nowMs: number;
  }>,
): Promise<MarketIndicatorCatalogResponse> {
  const catalogue = await readJapanMarketIndicators(env, options.nowMs);
  const items = filterMarketIndicators(catalogue, {
    query: options.query ?? null,
    category: options.category ?? null,
    compatibleBaseUnit: options.compatibleBaseUnit ?? null,
  });
  return {
    market: "JP",
    currency: "JPY",
    items: [...items],
  };
}

export async function linkOrganisationMarketIndicator(
  env: MarketIndicatorStoreEnv,
  db: OrganisationDatabase,
  input: Readonly<{
    adminClient: CommerceAdminClient;
    organisationId: string;
    merchantId: string;
    inventoryItemId: string;
    indicatorId: string;
    userId: string;
    nowMs: number;
  }>,
): Promise<Result<MarketIndicatorQuote, LinkMarketIndicatorDomainError>> {
  const snapshotResult = await input.adminClient.readStockSnapshot(
    input.merchantId,
  );
  if (!snapshotResult.ok) {
    return {
      ok: false,
      error: {
        code: "commerce_unavailable",
        detail: "Could not read the shop's inventory items from Kiji Checkout.",
      },
    };
  }
  const item = snapshotResult.value.commerce.resources.inventoryItems.find(
    (candidate) => candidate.id === input.inventoryItemId,
  );
  if (item === undefined || item.lifecycle !== "active") {
    return {
      ok: false,
      error: {
        code: "supply_item_not_found",
        detail: `Active inventory item '${input.inventoryItemId}' was not found.`,
      },
    };
  }
  if (item.category === "finished_good") {
    return {
      ok: false,
      error: {
        code: "supply_item_not_linkable",
        detail:
          "Finished goods derive their cost from recipes rather than market indicators.",
      },
    };
  }
  return saveOrganisationMarketIndicatorLink(env, db, {
    organisationId: input.organisationId,
    inventoryItemId: input.inventoryItemId,
    itemBaseUnit: item.baseUnit,
    indicatorId: input.indicatorId,
    userId: input.userId,
    nowMs: input.nowMs,
  });
}

export async function unlinkOrganisationMarketIndicator(
  db: OrganisationDatabase,
  organisationId: string,
  inventoryItemId: string,
): Promise<void> {
  await deleteOrganisationMarketIndicatorLink(
    db,
    organisationId,
    inventoryItemId,
  );
}
