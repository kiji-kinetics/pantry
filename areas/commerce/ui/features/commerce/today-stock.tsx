import React from "react";
import {
  parseInventory,
  type StockRow,
} from "@kiji-kinetics/commerce-contracts";
import {
  needsReorder,
  REORDER_FILTER,
  STOCK_FILTER,
  stockQuantity,
} from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/stock-status";

import {
  ButtonLink,
  WorkRows,
  useLatestRead,
  type WorkListContent,
  type WorkListRow,
} from "@kiji-kinetics/ui/index";
import {
  ChartCard,
  GlanceTile,
  LevelBar,
  StateDots,
  type StateTone,
} from "@kiji-kinetics/ui/charts";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { readInventory } from "./requests";
import { TODAY_MESSAGES, type TodayText } from "./today-messages";
import "./today.css";

/**
 * The stock of the Today page, from one read of the inventory.
 *
 * `TodayStock` is the Order rows of the To do list: the ingredients and
 * supplies that are low or out, by the rule of the stock pages
 * (`needsReorder`). One item is a row with the quantity to order, and it opens
 * that item on the Stock page. More items are one row with their names, and
 * it opens the Stock page with only these items. Purchasing is one tab away:
 * a shop that did not turn purchasing on has nothing there but its setup.
 * Products that are low or out are one last row, which opens Products with
 * only these products: a shop bakes some of them and buys others.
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
  props: Readonly<{ stockHref: string; productsHref: string }>,
): React.ReactNode {
  const messages = useMessages(TODAY_MESSAGES);
  return (
    <WorkRows
      kind={messages.stock.kind}
      name={messages.stock.name}
      content={stockContent(
        useTodayInventory(),
        props.stockHref,
        props.productsHref,
        messages,
      )}
    />
  );
}

function stockContent(
  loaded: Inventory,
  stockHref: string,
  productsHref: string,
  messages: TodayText,
): WorkListContent {
  if (loaded.kind === "loading") return { kind: "loading" };
  if (loaded.kind === "failed") return { kind: "unavailable" };
  const short = loaded.value.filter(needsReorder);
  const supplies = short.filter((row) => row.kind === "supply");
  const products = short.length - supplies.length;
  const rows: WorkListRow[] = [];
  const [only] = supplies;
  // One item is a row with its quantity. More items are one row with their
  // names: the Stock page shows the quantity of each one.
  if (supplies.length === 1 && only !== undefined)
    rows.push(supplyRow(only, stockHref, messages));
  else if (supplies.length > 1)
    rows.push({
      id: "supplies",
      title: messages.stock.itemsToOrder(supplies.length),
      note: messages.list(shortNames(supplies, messages)),
      amount: null,
      quiet: false,
      action: {
        kind: "open",
        label: messages.open,
        to: `${stockHref}?${SHORT_ITEMS}`,
      },
      problem: null,
    });
  if (products > 0)
    rows.push({
      id: "products",
      title: messages.stock.productsLow(products),
      note: null,
      amount: null,
      quiet: false,
      action: {
        kind: "open",
        label: messages.open,
        to: `${productsHref}?${SHORT_ITEMS}`,
      },
      problem: null,
    });
  return { kind: "ready", rows };
}

/** The stock pages show only the rows that are low or out (`STOCK_FILTER`). */
const SHORT_ITEMS = `${STOCK_FILTER}=${REORDER_FILTER}`;

/** The row names this many items when it cannot name each one. */
const NAMED_ITEMS = 4;

/** The names of the items, or the first ones and the count of the rest. */
function shortNames(
  supplies: readonly StockRow[],
  messages: TodayText,
): readonly string[] {
  const names = supplies.map((row) => row.name);
  // One name takes no more room than "1 more".
  if (names.length <= NAMED_ITEMS + 1) return names;
  return [
    ...names.slice(0, NAMED_ITEMS),
    messages.stock.moreItems(names.length - NAMED_ITEMS),
  ];
}

function supplyRow(
  row: StockRow,
  stockHref: string,
  messages: TodayText,
): WorkListRow {
  const place = new URLSearchParams({ inventoryItem: row.inventoryItemId });
  if (row.locationId !== null) place.set("location", row.locationId);
  return {
    id: row.id,
    title: row.name,
    note: supplyNote(row, messages.stock),
    amount: orderQuantity(row),
    quiet: false,
    action: {
      kind: "open",
      label: messages.open,
      to: `${stockHref}?${place.toString()}`,
    },
    problem: null,
  };
}

function supplyNote(row: StockRow, text: TodayText["stock"]): string {
  const left =
    row.status === "out" || row.available === null
      ? text.noneLeft
      : text.left(row.available);
  return row.reorderPoint === null
    ? left
    : text.reorderAt(left, row.reorderPoint);
}

/**
 * The quantity that fills the stock to its target, in the unit of the item.
 * Null when the item has no target or the stock already reaches it.
 */
function orderQuantity(row: StockRow): string | null {
  if (row.target === null) return null;
  const target = stockQuantity(row.target);
  const quantity = target.value - stockQuantity(row.available).value;
  if (quantity <= 0) return null;
  const text = quantity.toLocaleString(portalLocale(), {
    maximumFractionDigits: 3,
  });
  return `${text} ${target.unit}`.trim();
}

function quantity(value: string | null): number {
  return Math.max(0, stockQuantity(value).value);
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

/** The ingredients and supplies with a stock count. */
function countedSupplies(rows: readonly StockRow[]): readonly StockRow[] {
  return rows.filter(
    (row) =>
      row.kind === "supply" &&
      (row.status === "out" ||
        row.status === "low" ||
        row.status === "healthy"),
  );
}

const STOCK_TONE: Readonly<Record<StockRow["status"], StateTone>> = {
  out: "bad",
  low: "warn",
  healthy: "ok",
  uncounted: "muted",
  unconfigured: "muted",
};

/**
 * The Stock tile of the strip: how many counted ingredients and supplies are
 * low or out, and one dot for each counted item, the shortest first.
 */
export function TodayStockTile(
  props: Readonly<{ stockHref: string }>,
): React.ReactNode {
  const loaded = useTodayInventory();
  const messages = useMessages(TODAY_MESSAGES);
  const text = messages.now.stock;
  if (loaded.kind !== "ready")
    return (
      <GlanceTile
        title={text.title}
        to={props.stockHref}
        value={null}
        note={
          loaded.kind === "loading" ? messages.loading : messages.now.failed
        }
      >
        <StateDots marks={[]} empty={8} />
      </GlanceTile>
    );
  const counted = [...countedSupplies(loaded.value)].sort(byShortage);
  const out = counted.filter((row) => row.status === "out").length;
  const low = counted.filter((row) => row.status === "low").length;
  return (
    <GlanceTile
      title={text.title}
      to={props.stockHref}
      value={counted.length === 0 ? null : String(out + low)}
      unit={text.unit}
      note={
        counted.length === 0
          ? text.noCount
          : out + low === 0
            ? text.enough(counted.length)
            : text.parts(out, low)
      }
      oldSince={loaded.oldSince}
    >
      <StateDots
        marks={counted.map((row) => STOCK_TONE[row.status])}
        empty={8}
      />
    </GlanceTile>
  );
}

export function TodayStockCard(
  props: Readonly<{ stockHref: string }>,
): React.ReactNode {
  const loaded = useTodayInventory();
  const messages = useMessages(TODAY_MESSAGES);
  const text = messages.stock;
  if (loaded.kind === "loading")
    return <ChartCard title={text.title} line={messages.loading} />;
  if (loaded.kind === "failed")
    return <ChartCard title={text.title} line={text.failed} />;
  const counted = countedSupplies(loaded.value);
  if (counted.length === 0)
    return (
      <ChartCard
        title={text.title}
        line={
          <>
            {text.noCount}{" "}
            <ButtonLink variant="link" to={props.stockHref}>
              {text.countStock}
            </ButtonLink>
          </>
        }
      />
    );
  const out = counted.filter((row) => row.status === "out").length;
  const low = counted.filter((row) => row.status === "low").length;
  return (
    <ChartCard
      title={text.title}
      line={
        out === 0 && low === 0
          ? text.enough(counted.length)
          : text.short(counted.length, out, low)
      }
      oldSince={loaded.oldSince}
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
                    ? text.left(row.available ?? "0")
                    : text.ofTarget(row.available ?? "0", row.target)}
                </span>
              </li>
            );
          })}
      </ul>
    </ChartCard>
  );
}
