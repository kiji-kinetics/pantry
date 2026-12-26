import type { CommerceStockSnapshot } from "@kiji-kinetics/commerce-client";
import { parseInventoryQuantityText } from "@kiji-kinetics/kitchen-control-api";
import {
  refused,
  type OperationFact,
  type OperationRefusal,
  type Words,
} from "@kiji-kinetics/operations/operation";

/**
 * What the operations on the stock of the shop share (FND-12): how a caller
 * names an item at its location, the refusals of that name, and the texts of
 * a card. The stock operations (stock.ts) and the requests for production and
 * for a purchase (requests.ts) use them.
 */

export const RECORD_ID = "^[A-Za-z0-9_:.-]{1,128}$";
export const DECIMAL = "^\\d{1,12}(?:\\.\\d{1,6})?$";
/** A time with its offset, such as 2027-06-30T23:59:59+09:00. */
export const TIME =
  "^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d(?::\\d\\d(?:\\.\\d{1,3})?)?(?:Z|[+-]\\d\\d:\\d\\d)$";

export const READ_AGAIN = "Call inventory_read, and use what it shows.";

type Item =
  CommerceStockSnapshot["commerce"]["resources"]["inventoryItems"][number];

/** How a caller names the stock of one item. */
export type StockPlaceName = Readonly<{
  inventoryItemId: string;
  /** Null: the shop keeps the item at one location. */
  locationId: string | null;
}>;

/** The refusals of an item, its location, a quantity and a time. */
export const PLACE_REFUSALS = {
  stock_item_not_found: {
    status: 404,
    words: {
      en: "The shop has no stock item with that id.",
      ja: "そのIDの在庫品目はありません。",
    },
    agent: "Call inventory_read, and give an inventoryItemId from it.",
  },
  stock_location_needed: {
    status: 422,
    words: {
      en: "The shop keeps this item at more than one location. Name the location.",
      ja: "この品目は複数の場所にあります。場所を指定してください。",
    },
    agent:
      "The detail lists the location ids. inventory_read shows their names. Ask the person which one, and give locationId.",
  },
  stock_position_not_found: {
    status: 404,
    words: {
      en: "The shop does not keep this item at that location.",
      ja: "その場所にこの品目の在庫はありません。",
    },
    agent: READ_AGAIN,
  },
  stock_quantity_invalid: {
    status: 422,
    words: {
      en: "The quantity is not valid for this item.",
      ja: "この品目には使えない数量です。",
    },
    agent:
      "Give a decimal number in the unit of the detail. An item in pieces takes a whole number. A delivery and an adjustment are more than zero.",
  },
  stock_time_invalid: {
    status: 422,
    words: {
      en: "The date or the time is not valid.",
      ja: "日付または時刻が正しくありません。",
    },
    agent: "Give a real date and time with an offset.",
  },
  stock_changed: {
    status: 409,
    words: {
      en: "The stock changed at that moment. Nothing was saved. Look at the stock and try again.",
      ja: "ちょうど在庫が変わったため、保存していません。在庫を確認して、もう一度お試しください。",
    },
    agent: "Call inventory_read, then call the tool one more time.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

/** A lot code and a note are text that each member reads on the Stock page. */
export const STOCK_CONTENT = {
  scope: "kitchen:stock",
  reaches: "organisation",
  readers: "every_member",
} as const;

/** The value of a field that has none, on a card. */
export const NONE = { en: "None", ja: "なし" } as const;

export const PURCHASING_INACTIVE = {
  status: 409,
  words: {
    en: "Purchasing is not on in this shop, so it has no supplier directory. An admin turns it on with Activate purchasing on the Suppliers page.",
    ja: "この店舗では仕入れが有効になっていないため、仕入れ先一覧がありません。管理者が仕入れ先ページの「仕入れを有効にする」で有効にします。",
  },
  agent: "Tell the person. Do not call the tool again in this turn.",
} as const satisfies OperationRefusal;

export const PLACE_LABELS = {
  item: { en: "Item", ja: "品目" },
  location: { en: "Location", ja: "場所" },
} as const satisfies Readonly<Record<string, Words>>;

/** The item at its location, from the stock of now. */
export function placeOf(
  { commerce }: CommerceStockSnapshot,
  place: StockPlaceName,
) {
  const { inventoryItems, inventoryPositions, locations } = commerce.resources;
  const item = inventoryItems.find(({ id }) => id === place.inventoryItemId);
  if (item === undefined) return refused("stock_item_not_found");
  const held = inventoryPositions.filter(
    ({ inventoryItemId }) => inventoryItemId === item.id,
  );
  const locationIds = held.map(({ locationId }) => String(locationId));
  if (place.locationId === null && held.length > 1)
    return refused("stock_location_needed", { locationIds });
  const position =
    place.locationId === null
      ? held[0]
      : held.find(({ locationId }) => locationId === place.locationId);
  const location = locations.find(({ id }) => id === position?.locationId);
  return position === undefined || location === undefined
    ? refused("stock_position_not_found", { locationIds })
    : ({ kind: "place", item, position, location } as const);
}

/** A quantity of the item from its text, in the base unit of the item. */
export function quantityOf(text: string, item: Item, allowZero: boolean) {
  try {
    return parseInventoryQuantityText(text, item.baseUnit, allowZero);
  } catch {
    return refused("stock_quantity_invalid", { unit: item.baseUnit });
  }
}

/** The moment of a time text, or null for a text that names no moment. */
export function timeOf(text: string): string | null {
  const time = Date.parse(text);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/** A name or a code that a person wrote: only the card shows it. */
export function written(label: Words, text: string): OperationFact {
  return { label, before: null, after: text, written: true };
}
