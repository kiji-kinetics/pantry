import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { queueCommerceFeed } from "@kiji-kinetics/area-commerce-contract/server/feed-read";
import {
  operationListClient,
  operationMerchant,
} from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import type {
  StockCountOperation,
  StockReceiveOperation,
} from "@kiji-kinetics/area-commerce-contract/server/stock-operations";
import { inventoryQuantity } from "@kiji-kinetics/area-kitchen-contract/server/inventory-overview";
import {
  executeStockOperation,
  readStockMutation,
} from "@kiji-kinetics/area-kitchen-contract/server/stock-action-execution";
import {
  parseListEntryReadRequest,
  type CommerceMutationErrorV1,
  type CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";
import type { Quantity } from "@kiji-kinetics/commerce-contracts";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseInventoryQuantityText,
  type StockAdjustInput,
  type StockCountInput,
  type StockReceiveInput,
} from "@kiji-kinetics/kitchen-control-api";
import {
  defineOperation,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefusalDetail,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { sha256Hex } from "@kiji-kinetics/std";
import { Type } from "typebox";
import { listEntryText } from "../purchasing/purchasing-lists";

/**
 * The stock of the shop (the Stock page), as operations (FND-12): a delivery,
 * a count, and waste, damage or a correction. A caller names the item, the
 * location and the lot as a person does. The step reads the position, the lot
 * and each revision from the stock of now.
 */

const RECORD_ID = "^[A-Za-z0-9_:.-]{1,128}$";
const DECIMAL = "^\\d{1,12}(?:\\.\\d{1,6})?$";
/** A time with its offset, such as 2027-06-30T23:59:59+09:00. */
const TIME =
  "^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d(?::\\d\\d(?:\\.\\d{1,3})?)?(?:Z|[+-]\\d\\d:\\d\\d)$";

const UNITS = ["each", "gram", "kilogram", "milliliter", "liter"] as const;

type ReceiveInput = StockReceiveInput;
type CountInput = StockCountInput;
type AdjustInput = StockAdjustInput;
type Place = Pick<CountInput, "inventoryItemId" | "locationId">;

const PLACE_PROPERTIES = {
  inventoryItemId: { type: "string", pattern: RECORD_ID },
  locationId: { type: ["string", "null"], pattern: RECORD_ID },
  quantity: { type: "string", pattern: DECIMAL },
  lotCode: textLimit({
    type: ["string", "null"],
    minLength: 1,
    maxLength: 128,
  }),
} as const;

const RECONCILE_PROPERTIES = {
  ...PLACE_PROPERTIES,
  expectedRevision: { type: ["integer", "null"], minimum: 1 },
} as const;

const outcome = Type.Object(
  {
    inventoryItemId: Type.String({ pattern: RECORD_ID }),
    locationId: Type.Union([Type.String({ pattern: RECORD_ID }), Type.Null()]),
    /** The stock position that changed: the record of the engine's receipt. */
    inventoryPositionId: Type.Union([
      Type.String({ pattern: RECORD_ID }),
      Type.Null(),
    ]),
    /** What the shop has of the item at the location after the change. */
    onHand: Type.Union([
      Type.Object(
        {
          amount: Type.Integer({ minimum: 0 }),
          scale: Type.Integer({ minimum: 0, maximum: 9 }),
          unit: Type.Unsafe<Quantity["unit"]>({ type: "string", enum: UNITS }),
        },
        { additionalProperties: false },
      ),
      Type.Null(),
    ]),
  },
  { additionalProperties: false },
);

type StockOutcome = Readonly<{
  inventoryItemId: string;
  locationId: string | null;
  inventoryPositionId: string | null;
  onHand: Quantity | null;
}>;

const READ_AGAIN = "Call inventory_read, and use what it shows.";

const REFUSALS = {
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
  stock_item_inactive: {
    status: 409,
    words: {
      en: "This stock item is not in use, so it takes no delivery.",
      ja: "この在庫品目は使用中ではないため、入荷を記録できません。",
    },
  },
  stock_not_counted: {
    status: 409,
    words: {
      en: "Pantry does not keep the quantity of this item at this location, so it cannot change it.",
      ja: "この場所のこの品目の数量はPantryで管理していないため、変更できません。",
    },
  },
  stock_lot_needed: {
    status: 422,
    words: {
      en: "This item is kept in lots. Name the lot.",
      ja: "この品目はロットで管理しています。ロットを指定してください。",
    },
    agent:
      "inventory_read lists the lots of the item with their codes. Ask the person which lot, and give its code as lotCode.",
  },
  stock_lot_not_found: {
    status: 404,
    words: {
      en: "This item has no lot with that code at the location.",
      ja: "この場所に、その番号のロットはありません。",
    },
    agent:
      "inventory_read lists the lots of the item with their codes. Tell the person which lots exist.",
  },
  stock_lot_not_tracked: {
    status: 422,
    words: {
      en: "This item is not kept in lots.",
      ja: "この品目はロットで管理していません。",
    },
    agent: "Set lotCode and lotExpiresAt to null, and call the tool again.",
  },
  stock_expiry_needed: {
    status: 422,
    words: {
      en: "This item needs the best-before date of the delivery.",
      ja: "この品目は、入荷分の期限が必要です。",
    },
    agent: "Ask the person for the date, and give lotExpiresAt.",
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
  stock_not_enough: {
    status: 409,
    words: {
      en: "The shop has less than that, so this quantity cannot go out.",
      ja: "在庫がその数量より少ないため、減らせません。",
    },
    agent: READ_AGAIN,
  },
  stock_increase_reason: {
    status: 422,
    words: {
      en: "An increase can only be a correction.",
      ja: "在庫を増やせるのは「修正」の場合だけです。",
    },
    agent:
      "Use the reason correction for an increase. For a delivery, use stock_receive.",
  },
  stock_lot_code_used: {
    status: 409,
    words: {
      en: "The shop already has a lot with that code. Give this delivery another lot code.",
      ja: "そのロット番号はすでに使われています。別のロット番号にしてください。",
    },
    agent: "Tell the person, and ask for another lot code.",
  },
  stock_delivery_recorded: {
    status: 409,
    words: {
      en: "This delivery is recorded already.",
      ja: "この入荷はすでに記録されています。",
    },
    agent:
      "Nothing more is necessary. Call inventory_read, and tell the person what the stock is.",
  },
  stock_purchase_not_found: {
    status: 404,
    words: {
      en: "No open purchase request of this item has that id.",
      ja: "この品目に、そのIDの発注依頼はありません。",
    },
    agent:
      "Set purchaseRequestEntryId to null, or give the id of an open purchase request of this item.",
  },
  stock_changed: {
    status: 409,
    words: {
      en: "The stock changed at that moment. Nothing was saved. Look at the stock and try again.",
      ja: "ちょうど在庫が変わったため、保存していません。在庫を確認して、もう一度お試しください。",
    },
    agent: "Call inventory_read, then call the tool one more time.",
  },
  stock_reserved_short: {
    status: 409,
    words: {
      en: "Orders hold more of this item than that quantity leaves. Nothing was saved.",
      ja: "注文の取り置きの数量を下回るため、保存していません。",
    },
    agent:
      "The detail gives the quantity that orders hold. Tell the person: the orders must change first.",
  },
  stock_refused: {
    status: 422,
    words: {
      en: "The shop refused this stock change.",
      ja: "この在庫の変更は記録できません。",
    },
    agent: READ_AGAIN,
  },
} as const;

type StockRefusal = keyof typeof REFUSALS;

type Refused = Readonly<{
  kind: "refused";
  code: StockRefusal;
  detail?: OperationRefusalDetail;
}>;

function refused(code: StockRefusal, detail?: OperationRefusalDetail): Refused {
  return detail === undefined
    ? { kind: "refused", code }
    : { kind: "refused", code, detail };
}

const AUTHORITY = {
  capability: CAPABILITY_KEYS.commerceStockChange,
  role: "operator",
  readRole: "viewer",
} as const;

/** A lot code and a note are text that each member reads on the Stock page. */
const CONTENT = {
  scope: "kitchen:stock",
  reaches: "organisation",
  readers: "every_member",
} as const;

// The engine signs its receipt for the stock position, so the line names the
// position too: the activity then tells the change one time.
const subject = (_: Place, outcome: StockOutcome | null) => ({
  type: "inventory_position",
  id: outcome?.inventoryPositionId ?? null,
});

function onHandWords(outcome: StockOutcome): Words {
  if (outcome.onHand === null) return { en: "", ja: "" };
  const text = inventoryQuantity(outcome.onHand);
  return { en: ` The shop has ${text} now.`, ja: `現在庫は${text}です。` };
}

const HOW_TO_NAME =
  "Give inventoryItemId and locationId from inventory_read. locationId can be null when the shop keeps the item at one location. " +
  'quantity is a decimal number as text, in the unit of the item in inventory_read: 10 kg of an item with the unit gram is "10000". ';

/** How a caller knows that an item has lots. */
const WITH_LOTS =
  "an item whose lotTracking in inventory_read is lots or lots_with_expiry";

export const stockReceive = defineOperation({
  id: "stock.receive",
  title: { en: "Receive a delivery", ja: "入荷を記録" },
  description:
    "Record a delivery into stock, as staff do with Receive on the Stock page. " +
    HOW_TO_NAME +
    `For ${WITH_LOTS}, lotCode is the lot code of the delivery, or null and Pantry names the lot; lotExpiresAt is the last moment of its best-before day with the offset of the shop, such as 2027-06-30T23:59:59+09:00, or null when the delivery has none (lots_with_expiry needs it). For an item with no lots, set both to null. ` +
    "deliveryNumber is the number on the delivery slip, or null. purchaseRequestEntryId is the purchase request that this delivery answers, or null. receivedAt is null, unless the person named another time than now. " +
    "Use only what the person gave. One call records one item of one delivery.",
  input: Type.Unsafe<ReceiveInput>({
    type: "object",
    properties: {
      ...PLACE_PROPERTIES,
      lotExpiresAt: { type: ["string", "null"], pattern: TIME },
      deliveryNumber: textLimit({
        type: ["string", "null"],
        minLength: 1,
        maxLength: 128,
      }),
      purchaseRequestEntryId: { type: ["string", "null"], pattern: RECORD_ID },
      receivedAt: { type: ["string", "null"], pattern: TIME },
    },
    required: [
      "inventoryItemId",
      "locationId",
      "quantity",
      "lotCode",
      "lotExpiresAt",
      "deliveryNumber",
      "purchaseRequestEntryId",
      "receivedAt",
    ],
    additionalProperties: false,
  }),
  outcome,
  refusals: REFUSALS,
  subject,
  authority: AUTHORITY,
  content: CONTENT,
  // A delivery changes what the shop can sell and what the books count.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "inventory_read",
  card: (context: OperationCardContext<Env>, input) =>
    cardOf(context, (shop) => planReceive(context, shop, input, null)),
  say: {
    en: (outcome) => `The delivery is in stock.${onHandWords(outcome).en}`,
    ja: (outcome) => `入荷を記録しました。${onHandWords(outcome).ja}`,
  },
  run: (context: OperationContext<Env>, input) =>
    runStock(context, input, (shop, nonce) =>
      planReceive(context, shop, input, nonce),
    ),
});

export const stockCount = defineOperation({
  id: "stock.count",
  title: { en: "Record a stock count", ja: "在庫の数を記録" },
  description:
    "Record what a person counted of one stock item, as staff do with Count on the Stock page. The count replaces the quantity that Pantry has. " +
    HOW_TO_NAME +
    `For ${WITH_LOTS}, lotCode is the code of the lot that the person counted, and the quantity is the quantity of that lot. For an item with no lots, lotCode is null. ` +
    "note is a short reason in the words of the person, or null. expectedRevision is null. " +
    "For a quantity that went out or came in, such as waste, use stock_adjust. For a delivery, use stock_receive.",
  input: Type.Unsafe<CountInput>({
    type: "object",
    properties: {
      ...RECONCILE_PROPERTIES,
      note: textLimit({
        type: ["string", "null"],
        minLength: 1,
        maxLength: 1000,
      }),
    },
    required: [
      "inventoryItemId",
      "locationId",
      "quantity",
      "lotCode",
      "note",
      "expectedRevision",
    ],
    additionalProperties: false,
  }),
  outcome,
  refusals: REFUSALS,
  subject,
  authority: AUTHORITY,
  content: CONTENT,
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "inventory_read",
  card: (context: OperationCardContext<Env>, input) =>
    cardOf(context, (shop) => planReconcile(shop, input, null)),
  say: {
    en: (outcome) => `The count is saved.${onHandWords(outcome).en}`,
    ja: (outcome) => `在庫の数を記録しました。${onHandWords(outcome).ja}`,
  },
  run: (context: OperationContext<Env>, input) =>
    runStock(context, input, (shop) => planReconcile(shop, input, null)),
});

export const stockAdjust = defineOperation({
  id: "stock.adjust",
  title: { en: "Adjust stock", ja: "在庫を調整" },
  description:
    "Take a quantity out of stock as waste or damage, or correct the stock by a quantity, as staff do with Adjust on the Stock page. " +
    HOW_TO_NAME +
    "direction is decrease or increase. reason is waste, damage or correction, and an increase is a correction only. " +
    `For ${WITH_LOTS}, lotCode is the code of the lot that changes. For an item with no lots, lotCode is null. ` +
    "note is why, in the words of the person, such as 'fell on the floor'. expectedRevision is null. " +
    "For the quantity that a person counted, use stock_count. For a delivery, use stock_receive.",
  input: Type.Unsafe<AdjustInput>({
    type: "object",
    properties: {
      ...RECONCILE_PROPERTIES,
      direction: { type: "string", enum: ["increase", "decrease"] },
      reason: { type: "string", enum: ["correction", "waste", "damage"] },
      note: textLimit({ type: "string", minLength: 1, maxLength: 1000 }),
    },
    required: [
      "inventoryItemId",
      "locationId",
      "quantity",
      "lotCode",
      "direction",
      "reason",
      "note",
      "expectedRevision",
    ],
    additionalProperties: false,
  }),
  outcome,
  check: ({ direction, reason }) =>
    direction === "increase" && reason !== "correction"
      ? "stock_increase_reason"
      : null,
  refusals: REFUSALS,
  subject,
  authority: AUTHORITY,
  content: CONTENT,
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "inventory_read",
  card: (context: OperationCardContext<Env>, input) =>
    cardOf(context, (shop) => planReconcile(shop, input, input)),
  say: {
    en: (outcome) => `The stock is adjusted.${onHandWords(outcome).en}`,
    ja: (outcome) => `在庫を調整しました。${onHandWords(outcome).ja}`,
  },
  run: (context: OperationContext<Env>, input) =>
    runStock(context, input, (shop) => planReconcile(shop, input, input)),
});

type Merchant = NonNullable<Awaited<ReturnType<typeof operationMerchant>>>;
type Resources = CommerceStockSnapshot["commerce"]["resources"];
type Item = Resources["inventoryItems"][number];
type Position = Resources["inventoryPositions"][number];

type Shop = Readonly<{ merchant: Merchant; snapshot: CommerceStockSnapshot }>;

/** The step as the stock of now allows it: the change and its card. */
type Planned = Readonly<{
  kind: "planned";
  operation: StockReceiveOperation | StockCountOperation;
  /** The text that the engine keeps with a count or an adjustment. */
  reason: string;
  /** What the shop has at the position after the change. */
  onHand: Quantity | null;
  facts: readonly OperationFact[];
}>;

/** Null: the shop did not answer, and nothing changed. */
type Plan = Planned | Refused | null;

async function openShop(
  context: OperationCardContext<Env>,
): Promise<Shop | null> {
  const merchant = await operationMerchant(context);
  if (merchant === null) return null;
  const snapshot = await merchant.client.readStockSnapshot(merchant.merchantId);
  return snapshot.ok &&
    snapshot.value.commerce.merchantId === merchant.merchantId
    ? { merchant, snapshot: snapshot.value }
    : null;
}

/** The item at its location, from the stock of now. */
function placeOf({ commerce }: CommerceStockSnapshot, place: Place) {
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

function quantityOf(text: string, item: Item, allowZero: boolean) {
  try {
    return parseInventoryQuantityText(text, item.baseUnit, allowZero);
  } catch {
    return refused("stock_quantity_invalid", { unit: item.baseUnit });
  }
}

function timeOf(text: string): string | null {
  const time = Date.parse(text);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/** `left` plus or minus `right`, in the finer scale of the two. */
function combine(left: Quantity, right: Quantity, sign: 1 | -1): Quantity {
  const scale = Math.max(left.scale, right.scale);
  const scaled = ({ amount, scale: own }: Quantity) =>
    amount * 10 ** (scale - own);
  return {
    amount: scaled(left) + sign * scaled(right),
    scale,
    unit: left.unit,
  };
}

function onHandOf(position: Position): Quantity | null {
  return position.balance.kind === "accounted" ? position.balance.onHand : null;
}

const LABELS = {
  item: { en: "Item", ja: "品目" },
  location: { en: "Location", ja: "場所" },
  lot: { en: "Lot", ja: "ロット" },
  received: { en: "Delivery", ja: "入荷" },
  onHand: { en: "On hand", ja: "現在庫" },
  inLot: { en: "In this lot", ja: "このロットの数量" },
  expiry: { en: "Expiry", ja: "期限" },
  purchase: { en: "Purchase request", ja: "発注依頼" },
  reason: { en: "Reason", ja: "理由" },
  note: { en: "Note", ja: "メモ" },
} as const satisfies Readonly<Record<string, Words>>;

const REASONS = {
  correction: { en: "correction", ja: "修正" },
  waste: { en: "waste", ja: "廃棄" },
  damage: { en: "damage", ja: "破損" },
} as const satisfies Readonly<Record<AdjustInput["reason"], Words>>;

const NAMED_BY_PANTRY: Words = {
  en: "Pantry names it",
  ja: "Pantryが付けます",
};

/** A name or a code that a person wrote: only the card shows it. */
function written(label: Words, text: string): OperationFact {
  return { label, before: null, after: text, written: true };
}

/**
 * A delivery. `nonce` names the delivery when its slip has no number. The
 * card has no nonce: its lot then has the words "Pantry names it".
 */
async function planReceive(
  context: OperationCardContext<Env>,
  shop: Shop,
  input: ReceiveInput,
  nonce: string | null,
): Promise<Plan> {
  const place = placeOf(shop.snapshot, input);
  if (place.kind === "refused") return place;
  const { item, position, location } = place;
  if (item.lifecycle !== "active") return refused("stock_item_inactive");
  const quantity = quantityOf(input.quantity, item, false);
  if ("kind" in quantity) return quantity;
  const tracked = item.tracking.kind === "lot_tracked";
  if (!tracked && (input.lotCode !== null || input.lotExpiresAt !== null))
    return refused("stock_lot_not_tracked");
  const expiresAt =
    input.lotExpiresAt === null ? null : timeOf(input.lotExpiresAt);
  const receivedAt =
    input.receivedAt === null ? null : timeOf(input.receivedAt);
  if (
    (input.lotExpiresAt !== null && expiresAt === null) ||
    (input.receivedAt !== null && receivedAt === null)
  )
    return refused("stock_time_invalid");
  if (
    item.tracking.kind === "lot_tracked" &&
    item.tracking.expiry === "required" &&
    expiresAt === null
  )
    return refused("stock_expiry_needed");
  if (input.purchaseRequestEntryId !== null) {
    const entry = await operationListClient(context)?.readListEntry(
      parseListEntryReadRequest({
        merchantId: shop.merchant.merchantId,
        listId: "replenishment_queue",
        entryId: input.purchaseRequestEntryId,
      }),
    );
    if (entry?.ok !== true) return null;
    if (
      entry.value.kind === "missing" ||
      listEntryText(entry.value.entry.attributeValues, "inventory_item_id") !==
        item.id
    )
      return refused("stock_purchase_not_found");
  }
  // The number of the slip names the delivery, and its lot when no code came.
  const number =
    input.deliveryNumber ?? `D-${(nonce ?? "").slice(0, 10).toUpperCase()}`;
  const lotCode = input.lotCode ?? number;
  const before = onHandOf(position);
  if (before === null) return refused("stock_not_counted");
  const after = combine(before, quantity, 1);
  return {
    kind: "planned",
    operation: {
      kind: "receive_stock",
      inventoryItemId: item.id,
      inventoryPositionId: position.id,
      locationId: location.id,
      itemName: item.name,
      locationName: location.name,
      quantity,
      lot: tracked
        ? { kind: "tracked", lotCode, expiresAt }
        : { kind: "not_tracked" },
      purchaseRequestEntryId: input.purchaseRequestEntryId,
      receivedAt,
      delivery: {
        receiptId: number,
        // One slip can bring many items, and two lots of one item.
        receiptLineId:
          input.lotCode === null ? position.id : `${position.id}:${lotCode}`,
      },
    },
    reason: "Delivery",
    onHand: after,
    facts: [
      written(LABELS.item, item.name),
      written(LABELS.location, location.name),
      {
        label: LABELS.received,
        before: null,
        after: inventoryQuantity(quantity),
      },
      {
        label: LABELS.onHand,
        before: inventoryQuantity(before),
        after: inventoryQuantity(after),
      },
      ...(tracked
        ? [
            input.lotCode === null
              ? { label: LABELS.lot, before: null, after: NAMED_BY_PANTRY }
              : written(LABELS.lot, input.lotCode),
          ]
        : []),
      ...(input.lotExpiresAt === null
        ? []
        : [{ label: LABELS.expiry, before: null, after: input.lotExpiresAt }]),
      ...(input.purchaseRequestEntryId === null
        ? []
        : [
            {
              label: LABELS.purchase,
              before: null,
              after: input.purchaseRequestEntryId,
            },
          ]),
    ],
  };
}

/** A count, or with `adjust` a change by a quantity. */
function planReconcile(
  shop: Shop,
  input: CountInput | AdjustInput,
  adjust: Pick<AdjustInput, "direction" | "reason"> | null,
): Plan {
  const place = placeOf(shop.snapshot, input);
  if (place.kind === "refused") return place;
  const { item, position, location } = place;
  const onHand = onHandOf(position);
  if (onHand === null) return refused("stock_not_counted");
  if (
    input.expectedRevision !== null &&
    input.expectedRevision !== position.revision
  )
    return refused("stock_changed");
  const tracked = item.tracking.kind === "lot_tracked";
  if (tracked && input.lotCode === null) return refused("stock_lot_needed");
  if (!tracked && input.lotCode !== null)
    return refused("stock_lot_not_tracked");
  const lot = shop.snapshot.lots.find(
    (candidate) =>
      candidate.inventoryItemId === position.inventoryItemId &&
      candidate.locationId === position.locationId &&
      candidate.lotCode === input.lotCode,
  );
  if (tracked && lot === undefined) return refused("stock_lot_not_found");
  const quantity = quantityOf(input.quantity, item, adjust === null);
  if ("kind" in quantity) return quantity;
  const before = lot?.remainingQuantity ?? onHand;
  const after =
    adjust === null
      ? quantity
      : combine(before, quantity, adjust.direction === "increase" ? 1 : -1);
  if (after.amount < 0) return refused("stock_not_enough");
  return {
    kind: "planned",
    operation: {
      kind: "count_stock",
      inventoryPositionId: position.id,
      expectedPositionRevision: position.revision,
      itemName: item.name,
      locationName: location.name,
      onHandAtProposal: before,
      target:
        lot === undefined
          ? { kind: "aggregate" }
          : {
              kind: "lot",
              lotId: lot.id,
              lotRevision: lot.revision,
              lotCode: lot.lotCode,
            },
      change:
        adjust === null
          ? { kind: "count", observedQuantity: quantity }
          : {
              kind: "adjustment",
              direction: adjust.direction,
              reason: adjust.reason,
              quantity,
            },
    },
    reason: input.note ?? "Stock count",
    // The other lots of the position keep their quantity.
    onHand: combine(combine(onHand, before, -1), after, 1),
    facts: [
      written(LABELS.item, item.name),
      written(LABELS.location, location.name),
      ...(lot === undefined ? [] : [written(LABELS.lot, lot.lotCode)]),
      ...(adjust === null
        ? []
        : [
            {
              label: LABELS.reason,
              before: null,
              after: REASONS[adjust.reason],
            },
          ]),
      {
        label: lot === undefined ? LABELS.onHand : LABELS.inLot,
        before: inventoryQuantity(before),
        after: inventoryQuantity(after),
      },
      ...(input.note === null ? [] : [written(LABELS.note, input.note)]),
    ],
  };
}

async function cardOf(
  context: OperationCardContext<Env>,
  plan: (shop: Shop) => Plan | Promise<Plan>,
): Promise<OperationCard<StockRefusal>> {
  const shop = await openShop(context);
  const planned = shop === null ? null : await plan(shop);
  if (planned === null) throw new Error("Commerce gave no stock");
  return planned.kind === "refused"
    ? planned
    : { kind: "card", facts: planned.facts };
}

/**
 * Runs one planned change through the commands of the Stock page. The engine
 * keeps the key of the call. A second run of the call (the first answer was
 * lost) can meet a stock that the first run changed: then the engine or the
 * plan refuses it, and the receipt of the key says that the change is made.
 */
async function runStock(
  context: OperationContext<Env>,
  place: Place,
  plan: (shop: Shop, nonce: string) => Plan | Promise<Plan>,
): Promise<OperationRun<StockOutcome, StockRefusal>> {
  const { env, scope, actor, now } = context;
  const nonce = (await sha256Hex(context.key)).slice(0, 32);
  const shop = await openShop(context);
  const lists = operationListClient(context);
  if (shop === null || lists === null) return { kind: "unavailable" };
  const { merchant, snapshot } = shop;
  const call = {
    admin: merchant.client,
    merchantId: merchant.merchantId,
    idempotencyKey: `stock_${nonce}`,
  };
  const planned = await plan(shop, nonce);
  if (planned === null) return { kind: "unavailable" };
  const located = placeOf(snapshot, place);
  const position = located.kind === "place" ? located.position : null;
  const done = (onHand: Quantity | null) =>
    ({
      kind: "done",
      outcome: {
        inventoryItemId: place.inventoryItemId,
        locationId:
          position === null ? place.locationId : String(position.locationId),
        inventoryPositionId: position === null ? null : String(position.id),
        onHand,
      },
    }) as const;
  /** The stock of now holds the change of the first run already. */
  const madeBefore = async () => {
    const first = await readStockMutation(call);
    if (first.kind === "indeterminate")
      throw new Error("Commerce did not confirm a stock change");
    return first.kind === "settled"
      ? done(position === null ? null : onHandOf(position))
      : null;
  };
  if (planned.kind === "refused") return (await madeBefore()) ?? planned;
  const executed = await executeStockOperation({
    ...call,
    plane: lists,
    organisationId: String(scope.organisationId),
    actor: String(actor.member.personId),
    nonce,
    action: {
      kind: "stock_operation",
      reason: planned.reason,
      operation: planned.operation,
    },
    now,
    snapshot,
  });
  switch (executed.kind) {
    case "settled":
      // The open Stock pages and the projections follow at once.
      await queueCommerceFeed(env, {
        organisationId: scope.organisationId,
        integrationAccountId: merchant.integrationAccountId,
      });
      return done(planned.onHand);
    case "indeterminate":
      throw new Error("Commerce did not confirm a stock change");
    case "absent": {
      if (executed.refusal?.code !== "idempotency_conflict")
        return refusalOf(executed.refusal);
      const made = await madeBefore();
      if (made === null)
        throw new Error("Commerce did not confirm a stock change");
      return made;
    }
  }
}

/** The refusal of the engine in the words of the operation. */
function refusalOf(refusal: CommerceMutationErrorV1 | undefined): Refused {
  switch (refusal?.code) {
    case "stale_merchant_revision":
    case "stale_resource_revision":
    case "resource_revision_not_advanced":
      return refused("stock_changed");
    case "inventory_count_shortage":
      return refused("stock_reserved_short", {
        observedAmount: refusal.observedAmount,
        reservedAmount: refusal.reservedAmount,
        scale: refusal.scale,
        unit: refusal.unit,
      });
    case "inventory_receipt_already_applied":
      return refused("stock_delivery_recorded");
    case "resource_relationship_invalid":
      return refusal.field === "lot.lotCode"
        ? refused("stock_lot_code_used")
        : refused("stock_refused", { field: refusal.field });
    default:
      return refused("stock_refused", { code: refusal?.code ?? "refused" });
  }
}
