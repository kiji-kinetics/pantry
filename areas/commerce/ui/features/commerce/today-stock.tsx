import React from "react";
import { parseInventory, type StockRow } from "@purin-labs/commerce-contracts";
import { needsReorder } from "@purin-labs/area-commerce-contract/ui/features/commerce/stock-status";

import {
  WorkList,
  useLatestRead,
  type WorkListContent,
  type WorkListRow,
} from "@purin-labs/ui/index";
import { readInventory } from "./requests";

/**
 * The Order block of the Today page: each ingredient and supply that is low
 * or out, by the rule of the stock pages (`needsReorder`). A row opens
 * Purchasing, where the person orders. Products that are low or out are one
 * last row, which opens Products: a shop bakes some of them and buys others.
 *
 * The block reads again each minute while the page is on screen.
 */

const REFRESH_MS = 60_000;

export function TodayStock(
  props: Readonly<{
    organisationId: string;
    purchasingHref: string;
    productsHref: string;
  }>,
): React.ReactNode {
  const { organisationId } = props;
  const read = React.useCallback(
    async () => parseInventory(await readInventory(organisationId)).rows,
    [organisationId],
  );
  const { read: loaded } = useLatestRead(read, {
    everyMs: REFRESH_MS,
    pauseWhenHidden: true,
  });
  return (
    <WorkList
      title="Order"
      content={stockContent(loaded, props.purchasingHref, props.productsHref)}
      empty="Nothing to order."
    />
  );
}

function stockContent(
  loaded: ReturnType<typeof useLatestRead<readonly StockRow[]>>["read"],
  purchasingHref: string,
  productsHref: string,
): WorkListContent {
  if (loaded.kind === "loading") return { kind: "loading" };
  if (loaded.kind === "failed") return { kind: "unavailable" };
  const short = loaded.value.filter(needsReorder);
  const rows: WorkListRow[] = [];
  let products = 0;
  for (const row of short) {
    if (row.kind === "supply") rows.push(supplyRow(row, purchasingHref));
    else products += 1;
  }
  if (products > 0)
    rows.push({
      id: "products",
      title:
        products === 1
          ? "1 product is low or out"
          : `${products} products are low or out`,
      note: null,
      amount: null,
      quiet: false,
      action: { kind: "open", label: "Open", to: productsHref },
      problem: null,
    });
  return { kind: "ready", rows };
}

function supplyRow(row: StockRow, purchasingHref: string): WorkListRow {
  return {
    id: row.id,
    title: row.name,
    note: supplyNote(row),
    amount: orderQuantity(row),
    quiet: false,
    action: { kind: "open", label: "Open", to: purchasingHref },
    problem: null,
  };
}

function supplyNote(row: StockRow): string {
  const left =
    row.status === "out" || row.available === null
      ? "None left"
      : `${row.available} left`;
  return row.reorderPoint === null
    ? left
    : `${left}, reorder at ${row.reorderPoint}`;
}

/**
 * The quantity that fills the stock to its target, in the unit of the item.
 * Null when the item has no target or the stock already reaches it.
 */
function orderQuantity(row: StockRow): string | null {
  if (row.target === null) return null;
  const target = Number(row.target);
  const available = Number(row.available ?? "0");
  if (!Number.isFinite(target) || !Number.isFinite(available)) return null;
  const quantity = target - available;
  if (quantity <= 0) return null;
  return String(Math.round(quantity * 1000) / 1000);
}
