// The stock and its costs for the books (Plan 110): the read and the cost
// rule that the waste list and the month-end stock share. The cost of one
// base unit is the invoice cost of a lot, or else the standing pack price of
// the item, or else the recipe cost of an item that a recipe makes. Kitchen
// keeps no cost history, so each rate is the one that Kitchen knows now.
import {
  createCommerceClient,
  createCommerceEntityPlaneClient,
} from "@kiji-kinetics/area-commerce-contract/server/client";
import type { CommerceStockSnapshot } from "@kiji-kinetics/commerce-client";
import { resolveCurrentOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  calculateBakeryCostsAndMargins,
  convertCostQuantity,
  lotCostPerBaseUnitMinor,
  scaledQuantityAmount,
  type CostsOverview,
  type SupplyCostItem,
} from "@kiji-kinetics/kitchen-control-api";
import { readCostsOverviewAndSnapshot } from "./cost-commands";

/** Where a cost comes from: a lot's invoice, the standing price, a recipe. */
export type StockCostBasis = "lot" | "standing" | "recipe";

/** The cost of one base unit, in minor units, and where it comes from. */
export type StockRate = Readonly<{
  minorPerBaseUnit: number;
  basis: StockCostBasis;
}>;

/** The invoice rate of a lot, with its item and the time of its receipt. */
type LotRate = StockRate &
  Readonly<{ inventoryItemId: string; receivedAtMs: number }>;

export type StockRates = Readonly<{
  /** The invoice rate of each lot, by lot id. */
  lots: ReadonlyMap<string, LotRate>;
  /** The standing or the recipe rate of each item, by item id. */
  items: ReadonlyMap<string, StockRate>;
}>;

type StockCostRead = Readonly<{
  overview: CostsOverview;
  snapshot: CommerceStockSnapshot;
  rates: StockRates;
}>;

type StockQuantity =
  CommerceStockSnapshot["movements"][number]["change"]["quantity"];

/**
 * The stock snapshot of the Organisation's shop with the Costs overview and
 * its rates, in one read; null for a shop with no merchant, which has no
 * stock.
 */
export async function readStockCosts(
  input: Readonly<{
    env: Env;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
  }>,
): Promise<Result<StockCostRead | null, "commerce_unavailable">> {
  const binding = await resolveCurrentOrganisationCommerceMerchantBinding({
    db: input.db,
    organisationId: input.organisationId,
  });
  if (!binding.ok) {
    return binding.error.code === "commerce_binding_not_found"
      ? { ok: true, value: null }
      : { ok: false, error: "commerce_unavailable" };
  }
  const caller = {
    kind: "organisation",
    organisationId: input.organisationId,
  } as const;
  const adminClient = createCommerceClient(input.env, undefined, caller);
  const entityPlaneClient = createCommerceEntityPlaneClient(
    input.env,
    undefined,
    caller,
  );
  if (adminClient === null || entityPlaneClient === null) {
    return { ok: false, error: "commerce_unavailable" };
  }
  const read = await readCostsOverviewAndSnapshot({
    adminClient,
    entityPlaneClient,
    organisationId: input.organisationId,
    merchantId: binding.value.merchantId,
    nowMs: Date.now(),
    db: input.db,
  });
  if (!read.ok) {
    return { ok: false, error: "commerce_unavailable" };
  }
  const { overview, snapshot } = read.value;
  return {
    ok: true,
    value: { overview, snapshot, rates: stockRates(overview) },
  };
}

/**
 * The rates of Costs & margins at the standing pack prices: no bulk tier, so
 * the recipe cost of a part also uses the standing prices of its inputs.
 */
function stockRates(overview: CostsOverview): StockRates {
  const calculation = calculateBakeryCostsAndMargins({
    overview,
    assumptions: { applyBulkTiers: false, lotCostBasis: "standing" },
  });
  const items = new Map<string, StockRate>();
  for (const supply of calculation.supplies) {
    const rate = supply.standardCostPerBaseUnitMinor;
    if (rate !== null && supply.costTerms?.currency === overview.currency) {
      items.set(supply.inventoryItemId, {
        minorPerBaseUnit: rate,
        basis: "standing",
      });
    }
  }
  for (const part of calculation.parts) {
    const rate = part.costPerBaseUnitMinor;
    if (rate !== null && !items.has(part.inventoryItemId)) {
      items.set(part.inventoryItemId, {
        minorPerBaseUnit: rate,
        basis: "recipe",
      });
    }
  }
  const lots = new Map<string, LotRate>();
  for (const lot of overview.lots ?? []) {
    if (lot.invoiceCost?.currency !== overview.currency) {
      continue;
    }
    const rate = lotCostPerBaseUnitMinor(lot.invoiceCost, lot.baseUnit);
    if (rate !== null) {
      lots.set(lot.id, {
        minorPerBaseUnit: rate,
        basis: "lot",
        inventoryItemId: lot.inventoryItemId,
        receivedAtMs: Date.parse(lot.receivedAt),
      });
    }
  }
  return { lots, items };
}

/** A quantity in the base unit of its item, or null for a unit that differs. */
export function inBaseUnit(
  quantity: StockQuantity,
  item: Pick<SupplyCostItem, "baseUnit">,
): number | null {
  return convertCostQuantity(
    scaledQuantityAmount(quantity),
    quantity.unit,
    item.baseUnit,
  );
}
