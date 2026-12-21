/**
 * Merchant-facing presentation of commerce entity-plane values.
 *
 * The graph API speaks wire format: decimals arrive as `{ unscaled, scale }`,
 * money as minor units, statuses and choices as option IDs, operators as
 * principal references. A café operator reads "460 cups", not "460000000e6".
 *
 * Nothing here decides what a value means — only how a person reads it. No JSX,
 * so wording can be tested without a component tree.
 */
import type {
  AttributeDefinitionKind,
  AttributeOption,
  AttributeValue,
  ListEntryAttributeDefinition,
} from "@kiji-kinetics/commerce-contracts";

import {
  formatAbsoluteTime,
  formatMoneyMinor,
  humanizeIdentifier,
} from "@kiji-kinetics/ui/formatting";
import type { StatusChipStatus } from "@kiji-kinetics/ui/status-chip";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";

type Labels = Readonly<Record<string, string>>;
type TypeLabel = Readonly<{ one: string; many: string }>;

type PresentationText = Readonly<{
  yes: string;
  no: string;
  /** English reads the published labels; it names only what has none. */
  attributes: Labels;
  statuses: Labels;
  units: Labels;
  quantity: (amount: string, unit: string) => string;
  types: Readonly<Record<string, TypeLabel>>;
  relationships: Labels;
  /** The published lists and views, by their ID. */
  collections: Labels;
}>;

/*
 * The words of the values of the known commerce schemas (Plan 101): the
 * record types, the attributes, the status options, the quantity units and
 * the links between records. A value that a catalogue lacks keeps its
 * published label, else a label from its identifier.
 */
const PRESENTATION_MESSAGES = defineMessages<PresentationText>({
  en: {
    yes: "Yes",
    no: "No",
    attributes: { placed_at: "Placed" },
    statuses: {},
    units: {
      gram: "g",
      kilogram: "kg",
      milliliter: "ml",
      liter: "L",
    },
    quantity: (amount, unit) => `${amount} ${unit}`,
    types: {
      trade_partner: { one: "supplier", many: "suppliers" },
      order: { one: "order", many: "orders" },
      product: { one: "product", many: "products" },
      inventory_item: { one: "inventory item", many: "inventory items" },
      stock_policy: { one: "stock rule", many: "stock rules" },
      shipment: { one: "shipment", many: "shipments" },
      fulfillment: { one: "fulfillment", many: "fulfillments" },
      payment: { one: "payment", many: "payments" },
      export_document: { one: "export document", many: "export documents" },
      production_batch: {
        one: "production batch",
        many: "production batches",
      },
      location: { one: "location", many: "locations" },
      menu: { one: "menu", many: "menus" },
      offer: { one: "offer", many: "offers" },
      sellable_variant: { one: "variant", many: "variants" },
      recipe_revision: { one: "recipe", many: "recipes" },
      preparation_ticket: {
        one: "preparation ticket",
        many: "preparation tickets",
      },
    },
    relationships: {
      order_shipment: "Shipment",
      order_fulfillment: "Fulfillment",
      fulfillment_shipment: "Shipment",
      shipment_production_batch: "Production batch",
      recipe_revision_production_batch: "Production batch",
      production_batch_recipe_revision: "Recipe",
      trade_partner_order: "Supplier",
      supplier_inventory_item: "Supplied item",
      shipment_export_document: "Export document",
    },
    // The preset publishes these in Title Case; the Portal uses its own words.
    collections: {
      supplier_directory: "Suppliers",
      suppliers: "Suppliers",
      replenishment_queue: "Supplier orders",
    },
  },
  ja: {
    yes: "はい",
    no: "いいえ",
    attributes: {
      placed_at: "注文日時",
      total: "合計",
      ship_on: "発送日",
      delivery_date: "お届け日",
      delivery_slot: "時間帯",
      gift: "ギフト",
      lifecycle: "状態",
      buyer: "購入者",
      title: "商品名",
      name: "名前",
      merchant_code: "品番",
      product_id: "商品",
      order_id: "注文",
      fulfillment_id: "お渡し",
      expected_by: "予定日時",
      tracking_number: "追跡番号",
      legal_name: "正式名称",
      country_code: "国コード",
      contact_name: "担当者名",
      email: "メール",
      phone: "電話番号",
      lead_time_days: "リードタイム（日）",
      minimum_order_quantity: "最小発注量",
      minimum_order_unit: "最小発注単位",
      purchasing_notes: "仕入れメモ",
      status: "状態",
      supplier_id: "仕入れ先",
      owner: "発注担当",
      inventory_item_id: "在庫品目",
      location_id: "場所",
      opened_at: "作成日時",
      available_quantity: "使用可能数",
      reorder_point: "発注点",
      target_quantity: "目標数",
      required_quantity: "必要数",
      received_quantity: "入荷数",
      quantity_unit: "単位",
      purchase_request_id: "発注依頼",
      expected_delivery_at: "納品予定",
      closed_at: "完了日時",
      notes: "メモ",
    },
    statuses: {
      pending_confirmation: "確認待ち",
      confirmed: "確定済み",
      fulfillment_pending: "お渡し待ち",
      partially_fulfilled: "一部お渡し済み",
      fulfilled: "お渡し済み",
      cancelled: "キャンセル済み",
      needs_review: "要確認",
      requested: "依頼済み",
      expected: "入荷予定",
      partial: "一部入荷",
      late: "遅延",
      received: "入荷済み",
      in_transit: "配送中",
      delivered: "配達済み",
    },
    units: {
      each: "個",
      gram: "g",
      kilogram: "kg",
      milliliter: "ml",
      liter: "L",
    },
    quantity: (amount, unit) => `${amount}${unit}`,
    types: {
      trade_partner: { one: "仕入れ先", many: "仕入れ先" },
      order: { one: "注文", many: "注文" },
      product: { one: "商品", many: "商品" },
      inventory_item: { one: "在庫品目", many: "在庫品目" },
      stock_policy: { one: "在庫ルール", many: "在庫ルール" },
      shipment: { one: "配送", many: "配送" },
      fulfillment: { one: "お渡し", many: "お渡し" },
      payment: { one: "決済", many: "決済" },
      export_document: { one: "輸出書類", many: "輸出書類" },
      production_batch: { one: "製造バッチ", many: "製造バッチ" },
      location: { one: "場所", many: "場所" },
      menu: { one: "メニュー", many: "メニュー" },
      offer: { one: "販売設定", many: "販売設定" },
      sellable_variant: { one: "バリエーション", many: "バリエーション" },
      recipe_revision: { one: "レシピ", many: "レシピ" },
      preparation_ticket: { one: "調理チケット", many: "調理チケット" },
    },
    relationships: {
      order_shipment: "配送",
      order_fulfillment: "お渡し",
      fulfillment_shipment: "配送",
      shipment_production_batch: "製造バッチ",
      recipe_revision_production_batch: "製造バッチ",
      production_batch_recipe_revision: "レシピ",
      trade_partner_order: "仕入れ先",
      supplier_inventory_item: "仕入れ品目",
      shipment_export_document: "輸出書類",
    },
    collections: {
      supplier_directory: "仕入れ先一覧",
      suppliers: "仕入れ先",
      replenishment_queue: "補充リスト",
    },
  },
});

function presentationMessages() {
  return PRESENTATION_MESSAGES[portalLanguage()];
}

/** The word of a known value in a catalogue, or undefined. */
function knownLabel(labels: Labels, value: string): string | undefined {
  return Object.hasOwn(labels, value) ? labels[value] : undefined;
}

/** Rendered when an attribute carries no value for this record. */
export const COMMERCE_VALUE_ABSENT = "—";

/**
 * The label of an attribute: the Portal's word for an attribute of a known
 * schema, else the published label, else a humanized identifier (a saved view
 * may list an attribute whose definition this page did not load).
 */
export function commerceAttributeLabel(
  attributeId: string,
  definition: ListEntryAttributeDefinition | undefined,
): string {
  return (
    knownLabel(presentationMessages().attributes, attributeId) ??
    definition?.definition.label ??
    sentenceCaseIdentifier(attributeId)
  );
}

/**
 * The name of a published list or view: the Portal's name for a known one
 * (the Supplier Directory, the Replenishment Queue), else its published name.
 */
export function commerceCollectionName(id: string, published: string): string {
  return knownLabel(presentationMessages().collections, id) ?? published;
}

/**
 * The text of a value as a list shows it. A quantity unit of a known schema
 * reads as the Portal names it; any other text stays as it is.
 */
export function commerceValueText(attributeId: string, text: string): string {
  return attributeId === "quantity_unit"
    ? (knownLabel(presentationMessages().units, text) ?? text)
    : text;
}

/**
 * An amount with its unit, such as "12 gram" or "12g". The Portal names a
 * known unit (`each`, `gram`); a unit that a person typed stays as it is.
 */
export function commerceQuantityText(amount: string, unit: string): string {
  const messages = presentationMessages();
  const known = knownLabel(messages.units, unit);
  return known === undefined
    ? `${amount} ${unit}`.trim()
    : messages.quantity(amount, known);
}

/**
 * Console labels are sentence case, so a derived label capitalises only its
 * first word: `expected_by` reads as "Expected by", not "Expected By".
 */
function sentenceCaseIdentifier(value: string): string {
  const humanized = humanizeIdentifier(value);
  return `${humanized.slice(0, 1)}${humanized.slice(1).toLocaleLowerCase()}`;
}

/**
 * Values a reader compares down a column — quantities, money, counts — are
 * aligned to the end of the cell and set in tabular figures.
 */
export function isNumericCommerceValue(value: AttributeValue): boolean {
  switch (value.kind) {
    case "integer":
    case "decimal":
    case "money":
      return true;
    case "short_text":
    case "long_text":
    case "boolean":
    case "date":
    case "timestamp":
    case "status":
    case "choice":
    case "merchant_operator_reference":
    case "external_resource_reference":
      return false;
    default:
      return assertNever(value, "Unhandled commerce attribute value");
  }
}

/**
 * Human-readable text for one typed attribute value. The definition supplies
 * status and choice labels; without it the option ID is humanized.
 */
export function formatCommerceAttributeValue(
  value: AttributeValue,
  definition: AttributeDefinitionKind | undefined,
): string {
  switch (value.kind) {
    case "short_text":
    case "long_text":
      return value.value;
    case "integer":
      return formatInteger(value.value);
    case "decimal":
      return formatDecimal(value.value.unscaled, value.value.scale);
    case "boolean":
      return value.value
        ? presentationMessages().yes
        : presentationMessages().no;
    case "date":
      return formatCommerceDate(value.value);
    case "timestamp":
      return formatCommerceTimestamp(value.value);
    case "status":
      return optionLabel(String(value.value), definition);
    case "choice":
      return value.values.length === 0
        ? COMMERCE_VALUE_ABSENT
        : value.values
            .map((option) => optionLabel(String(option), definition))
            .join(", ");
    case "money":
      return formatMoneyMinor(
        value.value.amountMinor,
        String(value.value.currency),
      );
    case "merchant_operator_reference":
      return value.value.displayName;
    case "external_resource_reference":
      return (
        value.value.label ??
        `${value.value.source} ${String(value.value.resourceId)}`
      );
    default:
      return assertNever(value, "Unhandled commerce attribute value");
  }
}

/**
 * A record whose name is its long hash identifier reads as "Order D2AF70", or
 * "注文 D2AF70" in Japanese. A name that a person can read stays as it is. The
 * full identifier stays on the record's page.
 */
export function commerceRecordLabel(displayName: string): string {
  const record = hashNamedRecord(displayName);
  if (record === null) return displayName;
  const word = knownType(record.type)?.one ?? record.type;
  return `${word.slice(0, 1).toLocaleUpperCase()}${word.slice(1)} ${record.number}`;
}

/**
 * The number of a record on a paper that already says what the record is,
 * such as "Order number" on a packing slip: "D2AF70", the number in the
 * record's label. A name that a person can read stays as it is.
 */
export function commerceRecordNumber(displayName: string): string {
  return hashNamedRecord(displayName)?.number ?? displayName;
}

/** The type and the short number of a name that is a long hash identifier. */
function hashNamedRecord(
  displayName: string,
): Readonly<{ type: string; number: string }> | null {
  const match = /^([a-z]+)_([0-9a-f]{16,})$/u.exec(displayName);
  if (match === null) return null;
  const [, type = "", hash = ""] = match;
  return { type, number: hash.slice(0, 6).toLocaleUpperCase() };
}

/**
 * A status value rendered as a chip rather than as text. Returns null for every
 * other value kind so callers can fall through to text.
 */
export function commerceStatusChip(
  value: AttributeValue,
  definition: AttributeDefinitionKind | undefined,
): StatusChipStatus | null {
  if (value.kind !== "status") return null;
  const optionId = String(value.value);
  return {
    kind: commerceStatusTone(optionId),
    label: optionLabel(optionId, definition),
  };
}

/**
 * Tone for the published status vocabularies in use today (export coordination
 * stages, replenishment lifecycle, priority, order lifecycle). An order in
 * work is "info", a part-done order is "warning", a done order is "success",
 * and a cancelled order stays neutral. An unrecognised merchant-defined
 * option stays neutral rather than guessing a severity.
 */
function commerceStatusTone(optionId: string): StatusChipStatus["kind"] {
  switch (optionId) {
    case "delivered":
    case "received":
    case "ready":
    case "fulfilled":
      return "success";
    case "exception":
    case "late":
      return "danger";
    case "missing_documents":
    case "trade_partner_follow_up":
    case "partial":
    case "needs_review":
    case "high":
    case "partially_fulfilled":
      return "warning";
    case "in_transit":
    case "requested":
    case "expected":
    case "pending_confirmation":
    case "confirmed":
    case "fulfillment_pending":
      return "info";
    default:
      return "neutral";
  }
}

/**
 * The Portal's word for an option of a known schema, else the label published
 * for the option ID, else a humanized fallback.
 */
function optionLabel(
  optionId: string,
  definition: AttributeDefinitionKind | undefined,
): string {
  const known = knownLabel(presentationMessages().statuses, optionId);
  if (known !== undefined) return known;
  for (const option of definitionOptions(definition)) {
    if (String(option.id) === optionId) return option.label;
  }
  return sentenceCaseIdentifier(optionId);
}

/** The word of one published status or choice option, as a list offers it. */
export function commerceOptionLabel(
  option: Readonly<{ id: string; label: string }>,
): string {
  return (
    knownLabel(presentationMessages().statuses, String(option.id)) ??
    option.label
  );
}

/** The selectable options of a status or choice definition. */
function definitionOptions(
  definition: AttributeDefinitionKind | undefined,
): readonly AttributeOption[] {
  if (definition === undefined) return [];
  return definition.kind === "status" || definition.kind === "choice"
    ? definition.options
    : [];
}

/**
 * Merchant-facing names for the entity types this console shows. `TradePartner`
 * is the entity-plane identity behind the merchant-facing "Supplier" (Plan
 * 31-B): the internal name never reaches the page.
 */
export function commerceEntityTypeLabel(
  typeId: string,
  plural: boolean,
): string {
  const known = knownType(typeId);
  if (known !== undefined) return plural ? known.many : known.one;
  const humanized = humanizeIdentifier(typeId).toLocaleLowerCase();
  return plural ? `${humanized}s` : humanized;
}

function knownType(typeId: string): TypeLabel | undefined {
  const types = presentationMessages().types;
  return Object.hasOwn(types, typeId) ? types[typeId] : undefined;
}

/**
 * How one record relates to another, read from the relationship's own
 * identifier: `supplier_inventory_item` between a supplier and an item reads as
 * "Supplied item". The published definition carries source and inverse labels,
 * but a graph result returns only definition references, so the identifier is
 * the best source available on this page.
 */
export function commerceRelationshipLabel(definitionId: string): string {
  return (
    knownLabel(presentationMessages().relationships, definitionId) ??
    humanizeIdentifier(definitionId)
  );
}

/** Where a projected record's facts came from, in words rather than an enum. */
export function commerceSourceLabel(source: string): string {
  switch (source) {
    case "commerce":
      return "Kiji Checkout";
    case "stripe":
      return "Stripe";
    default:
      return humanizeIdentifier(source);
  }
}

/**
 * Dates arrive as calendar days (`2026-09-01`). Constructing them through the
 * Date parser would read them as UTC midnight and shift the day backwards for
 * any viewer west of Greenwich, so the parts are placed in local time.
 */
export function formatCommerceDate(value: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})/u.exec(value);
  if (parts === null) return value;
  const local = new Date(
    Number(parts[1]),
    Number(parts[2]) - 1,
    Number(parts[3]),
  );
  return local.toLocaleDateString(portalLocale(), { dateStyle: "medium" });
}

/** Instants keep their time; the console shows them in the viewer's zone. */
export function formatCommerceTimestamp(value: string): string {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? value : formatAbsoluteTime(parsed);
}

/**
 * `{ unscaled: 460000000, scale: 6 }` is 460. The digits are placed by string
 * so a large unscaled value cannot lose precision on the way through a float,
 * and trailing zeros of the fixed scale are dropped: quantities read as "460",
 * not "460.000000".
 */
function formatDecimal(unscaled: number, scale: number): string {
  const exact = exactDecimalText(unscaled, scale);
  const separator = exact.indexOf(".");
  const fractionDigits = separator === -1 ? 0 : exact.length - separator - 1;
  const numeric = Number(exact);
  if (!Number.isFinite(numeric)) return exact;
  return new Intl.NumberFormat(portalLocale(), {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(numeric);
}

function exactDecimalText(unscaled: number, scale: number): string {
  if (!Number.isFinite(unscaled) || !Number.isFinite(scale) || scale <= 0)
    return String(unscaled);
  const negative = unscaled < 0;
  const digits = String(Math.abs(Math.trunc(unscaled))).padStart(
    scale + 1,
    "0",
  );
  const whole = digits.slice(0, digits.length - scale);
  const fraction = digits.slice(digits.length - scale).replace(/0+$/u, "");
  const text = fraction.length === 0 ? whole : `${whole}.${fraction}`;
  return negative ? `-${text}` : text;
}

/** Counts arrive as bigint; Intl formats them without a lossy Number cast. */
function formatInteger(value: bigint): string {
  return new Intl.NumberFormat(portalLocale()).format(value);
}
