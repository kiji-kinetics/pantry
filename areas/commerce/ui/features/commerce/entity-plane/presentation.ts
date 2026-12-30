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
  attributes: Labels;
  statuses: Labels;
  units: Labels;
  quantity: (amount: string, unit: string) => string;
  types: Readonly<Record<string, TypeLabel>>;
  relationships: Labels;
  collections: Labels;
}>;

const PRESENTATION_MESSAGES = defineMessages<PresentationText>({
  en: {
    yes: "Yes",
    no: "No",
    attributes: { placed_at: "Placed", lifecycle: "Status" },
    statuses: {
      fulfillment_pending: "To hand over",
      partially_fulfilled: "Partly handed over",
      fulfilled: "Handed over",
    },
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
      fulfillment: { one: "handover", many: "handovers" },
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
      order_fulfillment: "Handover",
      fulfillment_shipment: "Shipment",
      shipment_production_batch: "Production batch",
      recipe_revision_production_batch: "Production batch",
      production_batch_recipe_revision: "Recipe",
      trade_partner_order: "Supplier",
      supplier_inventory_item: "Supplied item",
      shipment_export_document: "Export document",
    },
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

function knownLabel(labels: Labels, value: string): string | undefined {
  return Object.hasOwn(labels, value) ? labels[value] : undefined;
}

export const COMMERCE_VALUE_ABSENT = "—";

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

export function commerceCollectionName(id: string, published: string): string {
  return knownLabel(presentationMessages().collections, id) ?? published;
}

export function commerceValueText(attributeId: string, text: string): string {
  return attributeId === "quantity_unit"
    ? (knownLabel(presentationMessages().units, text) ?? text)
    : text;
}

export function commerceQuantityText(amount: string, unit: string): string {
  const messages = presentationMessages();
  const known = knownLabel(messages.units, unit);
  return known === undefined
    ? `${amount} ${unit}`.trim()
    : messages.quantity(amount, known);
}

function sentenceCaseIdentifier(value: string): string {
  const humanized = humanizeIdentifier(value);
  return `${humanized.slice(0, 1)}${humanized.slice(1).toLocaleLowerCase()}`;
}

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

export function commerceRecordLabel(displayName: string): string {
  const match = /^([a-z]+)_([0-9a-f]{16,})$/u.exec(displayName);
  if (match === null) return displayName;
  const [, type = "", hash = ""] = match;
  const word = knownType(type)?.one ?? type;
  return `${word.slice(0, 1).toLocaleUpperCase()}${word.slice(1)} ${hash.slice(0, 6).toLocaleUpperCase()}`;
}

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

export function commerceOptionLabel(
  option: Readonly<{ id: string; label: string }>,
): string {
  return (
    knownLabel(presentationMessages().statuses, String(option.id)) ??
    option.label
  );
}

function definitionOptions(
  definition: AttributeDefinitionKind | undefined,
): readonly AttributeOption[] {
  if (definition === undefined) return [];
  return definition.kind === "status" || definition.kind === "choice"
    ? definition.options
    : [];
}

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

export function commerceRelationshipLabel(definitionId: string): string {
  return (
    knownLabel(presentationMessages().relationships, definitionId) ??
    humanizeIdentifier(definitionId)
  );
}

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

export function formatCommerceTimestamp(value: string): string {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? value : formatAbsoluteTime(parsed);
}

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

function formatInteger(value: bigint): string {
  return new Intl.NumberFormat(portalLocale()).format(value);
}
