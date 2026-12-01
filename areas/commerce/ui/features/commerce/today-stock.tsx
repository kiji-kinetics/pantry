import React from "react";
import {
  parseInventory,
  type StockRow,
} from "@kiji-kinetics/commerce-contracts";
import { needsReorder } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/stock-status";

import {
  ButtonLink,
  WorkRows,
  useLatestRead,
  type WorkListContent,
  type WorkListRow,
} from "@kiji-kinetics/ui/index";
import { ChartCard, LevelBar } from "@kiji-kinetics/ui/charts";
import { readInventory } from "./requests";
import "./today.css";

/**
 * The stock of the Today page, from one read of the inventory.
 *
 * `TodayStock` is the Order rows of the To do list: the ingredients and
 * supplies that are low or out, by the rule of the stock pages
 * (`needsReorder`). One item is a row with the quantity to order; more items
 * are one row with their names. The row opens Purchasing, where the person
 * orders. Products that are low or
 * out are one last row, which opens Products: a shop bakes some of them and
 * buys others.
 *
 * `TodayStockCard` is the "Stock to watch" card: the ingredients and supplies
 * with the least stock, each as a bar of what is left against the target,
 * with a mark at the reorder point.
 *
 * `TodayInventory` reads the inventory for both, again each minute while the
 * page is on screen.
 */

const REFRESH_MS = 60_000;
/** The card shows this many items; the stock page shows each one. */
const SHOWN_ITEMS = 5;

type Inventory = ReturnType<typeof useLatestRead<readonly StockRow[]>>["read"];

const TodayInventoryContext = React.createContext<Inventory | null>(null);

function useTodayInventory(): Inventory {
  const inventory = React.useContext(TodayInventoryContext);
  if (inventory === null)
    throw new Error("A Today stock block needs TodayInventory above it.");
  return inventory;
}

/** Reads the inventory for the stock blocks of Today below it. */
export function TodayInventory(
  props: Readonly<{ organisationId: string; children: React.ReactNode }>,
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
    <TodayInventoryContext.Provider value={loaded}>
      {props.children}
    </TodayInventoryContext.Provider>
  );
}

export function TodayStock(
  props: Readonly<{ purchasingHref: string; productsHref: string }>,
): React.ReactNode {
  return (
    <WorkRows
      kind="Order"
      name="Stock"
      content={stockContent(
        useTodayInventory(),
        props.purchasingHref,
        props.productsHref,
      )}
    />
  );
}

function stockContent(
  loaded: Inventory,
  purchasingHref: string,
  productsHref: string,
): WorkListContent {
  if (loaded.kind === "loading") return { kind: "loading" };
  if (loaded.kind === "failed") return { kind: "unavailable" };
  const short = loaded.value.filter(needsReorder);
  const supplies = short.filter((row) => row.kind === "supply");
  const products = short.length - supplies.length;
  const rows: WorkListRow[] = [];
  const [only] = supplies;
  // One item is a row with its quantity. More items are one row with their
  // names: Purchasing shows the quantity of each one.
  if (supplies.length === 1 && only !== undefined)
    rows.push(supplyRow(only, purchasingHref));
  else if (supplies.length > 1)
    rows.push({
      id: "supplies",
      title: `${supplies.length} items to order`,
      note: supplies.map((row) => row.name).join(", "),
      amount: null,
      quiet: false,
      action: { kind: "open", label: "Open", to: purchasingHref },
      problem: null,
    });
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

function quantity(value: string | null): number {
  const number = Number(value ?? "0");
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/** The share of the target that is left; an item with no target is full. */
function stockShare(row: StockRow): number {
  const target = quantity(row.target);
  return target === 0 ? 1 : quantity(row.available) / target;
}

const STATUS_ORDER: Readonly<Record<StockRow["status"], number>> = {
  out: 0,
  low: 1,
  healthy: 2,
  uncounted: 3,
  unconfigured: 3,
};

/** The items that are out first, then the low ones, then the least stock. */
function byShortage(left: StockRow, right: StockRow): number {
  return (
    STATUS_ORDER[left.status] - STATUS_ORDER[right.status] ||
    stockShare(left) - stockShare(right) ||
    left.name.localeCompare(right.name)
  );
}

function stockWords(out: number, low: number, counted: number): string {
  const items = counted === 1 ? "1 item" : `${counted} items`;
  if (out === 0 && low === 0)
    return counted === 1
      ? "The 1 counted item has enough stock."
      : `Each of the ${counted} counted items has enough stock.`;
  const parts: string[] = [];
  if (out > 0) parts.push(out === 1 ? "1 is out" : `${out} are out`);
  if (low > 0) parts.push(low === 1 ? "1 is low" : `${low} are low`);
  return `Of ${items}, ${parts.join(" and ")}. The mark is the reorder point.`;
}

export function TodayStockCard(
  props: Readonly<{ stockHref: string }>,
): React.ReactNode {
  const loaded = useTodayInventory();
  if (loaded.kind === "loading")
    return <ChartCard title="Stock to watch" line="Loading…" />;
  if (loaded.kind === "failed")
    return (
      <ChartCard title="Stock to watch" line="The stock could not be read." />
    );
  const counted = loaded.value.filter(
    (row) =>
      row.kind === "supply" &&
      (row.status === "out" ||
        row.status === "low" ||
        row.status === "healthy"),
  );
  if (counted.length === 0)
    return (
      <ChartCard
        title="Stock to watch"
        line={
          <>
            No ingredient has a stock count.{" "}
            <ButtonLink variant="link" to={props.stockHref}>
              Count the stock
            </ButtonLink>
          </>
        }
      />
    );
  const out = counted.filter((row) => row.status === "out").length;
  const low = counted.filter((row) => row.status === "low").length;
  return (
    <ChartCard
      title="Stock to watch"
      line={stockWords(out, low, counted.length)}
    >
      <ul className="today-levels">
        {[...counted]
          .sort(byShortage)
          .slice(0, SHOWN_ITEMS)
          .map((row) => {
            const scale = Math.max(
              quantity(row.target),
              quantity(row.available),
              quantity(row.reorderPoint) * 1.25,
              1,
            );
            return (
              <li key={row.id}>
                <span className="today-levels-name">{row.name}</span>
                <LevelBar
                  share={quantity(row.available) / scale}
                  mark={
                    row.reorderPoint === null
                      ? null
                      : quantity(row.reorderPoint) / scale
                  }
                  tone={
                    row.status === "out"
                      ? "bad"
                      : row.status === "low"
                        ? "accent"
                        : "ok"
                  }
                />
                <span className="today-levels-value">
                  {row.target === null
                    ? `${row.available ?? "0"} left`
                    : `${row.available ?? "0"} of ${row.target}`}
                </span>
              </li>
            );
          })}
      </ul>
    </ChartCard>
  );
}
