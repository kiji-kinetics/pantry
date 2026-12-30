import {
  createCommerceClient,
  createCommerceEntityPlaneClient,
} from "@kiji-kinetics/area-commerce-contract/server/client";
import { resolveCurrentOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { CostsOverview } from "@kiji-kinetics/kitchen-control-api";

import { costsSheetChanged } from "./actors/costs-sheet-draft";
import { readCostsOverviewAndSnapshot } from "./cost-commands";
import {
  knownLotsOfSnapshot,
  saveOrganisationLotInvoiceCost,
} from "./cost-plan-store";

type Reach = Readonly<{
  env: Env;
  db: OrganisationDatabase;
  organisationId: OrganisationId;
}>;

type KitchenBillLot = Readonly<{
  supplierId: string;
  lotId: string;
  lotCode: string;
  itemName: string;
  receivedAt: string;
  receivedQuantity: number;
  baseUnit: string;
}>;

async function readCosts(reach: Reach) {
  const binding = await resolveCurrentOrganisationCommerceMerchantBinding({
    db: reach.db,
    organisationId: reach.organisationId,
  });
  if (!binding.ok)
    return binding.error.code === "commerce_binding_not_found"
      ? ({ ok: true, value: null } as const)
      : ({ ok: false } as const);
  const caller = {
    kind: "organisation",
    organisationId: reach.organisationId,
  } as const;
  const adminClient = createCommerceClient(reach.env, undefined, caller);
  const entityPlaneClient = createCommerceEntityPlaneClient(
    reach.env,
    undefined,
    caller,
  );
  if (adminClient === null || entityPlaneClient === null)
    return { ok: false } as const;
  const read = await readCostsOverviewAndSnapshot({
    adminClient,
    entityPlaneClient,
    organisationId: reach.organisationId,
    merchantId: binding.value.merchantId,
    nowMs: Date.now(),
    db: reach.db,
  });
  return read.ok ? ({ ok: true, value: read.value } as const) : read;
}

function openLotsOf(overview: CostsOverview): KitchenBillLot[] {
  const items = new Map(overview.items.map((item) => [item.id, item]));
  return (overview.lots ?? [])
    .flatMap((lot) => {
      const item = items.get(lot.inventoryItemId);
      const supplierId = item?.costTerms?.supplierId ?? null;
      return lot.invoiceCost !== null ||
        item === undefined ||
        supplierId === null
        ? []
        : [
            {
              supplierId,
              lotId: lot.id,
              lotCode: lot.lotCode,
              itemName: item.name,
              receivedAt: lot.receivedAt,
              receivedQuantity: lot.receivedQuantity,
              baseUnit: lot.baseUnit,
            },
          ];
    })
    .toSorted((left, right) => right.receivedAt.localeCompare(left.receivedAt));
}

export async function readBillLots(
  reach: Reach,
): Promise<Result<readonly KitchenBillLot[], "commerce_unavailable">> {
  const costs = await readCosts(reach);
  if (!costs.ok) return { ok: false, error: "commerce_unavailable" };
  return {
    ok: true,
    value: costs.value === null ? [] : openLotsOf(costs.value.overview),
  };
}

type BillLotCostsWrite = Reach &
  Readonly<{
    userId: string;
    supplierId: string;
    currency: string;
    invoiceReference: string;
    lots: readonly Readonly<{ lotId: string; invoiceTotalMinor: number }>[];
  }>;

type BillLotCostsResult = Result<
  true,
  "commerce_unavailable" | "lot_not_open" | "lot_cost_changed"
>;

export async function writeBillLotCosts(
  input: BillLotCostsWrite,
): Promise<BillLotCostsResult> {
  const written = { count: 0 };
  try {
    return await writeLots(input, written);
  } finally {
    if (written.count > 0)
      await costsSheetChanged(input.env, input.organisationId);
  }
}

async function writeLots(
  input: BillLotCostsWrite,
  written: { count: number },
): Promise<BillLotCostsResult> {
  const costs = await readCosts(input);
  if (!costs.ok || costs.value === null)
    return { ok: false, error: "commerce_unavailable" };
  const { overview, snapshot } = costs.value;
  const items = new Map(overview.items.map((item) => [item.id, item]));
  const lots = new Map((overview.lots ?? []).map((lot) => [lot.id, lot]));
  const known = knownLotsOfSnapshot(snapshot);
  const nowMs = Date.now();
  for (const named of input.lots) {
    const lot = lots.get(named.lotId);
    const item = lot === undefined ? undefined : items.get(lot.inventoryItemId);
    if (
      lot === undefined ||
      item?.costTerms?.supplierId !== input.supplierId ||
      (lot.invoiceCost !== null &&
        lot.invoiceCost.invoiceReference !== input.invoiceReference)
    )
      return { ok: false, error: "lot_not_open" };
    const saved = await saveOrganisationLotInvoiceCost({
      db: input.db,
      organisationId: input.organisationId,
      updatedBy: input.userId,
      nowMs,
      write: {
        lotId: lot.id,
        inventoryItemId: lot.inventoryItemId,
        expectedRevision: null,
        currency: input.currency,
        invoicedQuantity: lot.receivedQuantity,
        invoicedUnit: lot.baseUnit,
        invoiceTotalMinor: named.invoiceTotalMinor,
        invoiceReference: input.invoiceReference,
        supplierId: input.supplierId,
      },
      knownLotsById: known,
    });
    if (!saved.ok)
      return {
        ok: false,
        error:
          saved.code === "lot_cost_changed"
            ? "lot_cost_changed"
            : "lot_not_open",
      };
    written.count += 1;
  }
  return { ok: true, value: true };
}
