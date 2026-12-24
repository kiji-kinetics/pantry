import React from "react";
import type {
  AttributeValue,
  CommerceEntity,
} from "@kiji-kinetics/commerce-contracts";
import { NOSHI_OMOTEGAKI, NOSHI_WORDS } from "@kiji-kinetics/commerce-client";
import {
  orderGiftSummary,
  type OrderGiftFacts,
} from "@kiji-kinetics/area-commerce-contract/ui/features/orders/order-gift";
import { StatusChip } from "@kiji-kinetics/ui/page-components";
import type { CrmColumn } from "@kiji-kinetics/ui/index";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  COMMERCE_VALUE_ABSENT,
  commerceAttributeLabel,
  commerceStatusChip,
  formatCommerceAttributeValue,
  isNumericCommerceValue,
} from "./presentation";

/**
 * The table column for one attribute of a page of commerce records. Money in
 * one currency sorts and sums by its amount; a time sorts by when it was, not
 * by its text; any other number only displays.
 */
export function commerceEntityAttributeColumn(
  entities: readonly CommerceEntity[],
  attributeId: string,
): CrmColumn<CommerceEntity> {
  const values = entities.flatMap(
    entityAttributeValues.bind(null, attributeId),
  );
  const first = values[0];
  const base = {
    id: `attribute-${attributeId}`,
    label: commerceAttributeLabel(attributeId, undefined),
    width: columnWidth(first),
    render: renderCommerceEntityAttribute.bind(null, attributeId),
  };
  if (attributeId === ORDER_GIFT_ATTRIBUTE)
    return {
      ...base,
      align: "start",
      kind: "text",
      value: orderGiftCell,
      render: renderOrderGiftCell,
    };
  const currency = singleCurrency(values);
  if (currency !== null)
    return {
      ...base,
      align: "end",
      kind: "number",
      value: entityMoneyAmount.bind(null, attributeId),
      format: formatAmountIn.bind(null, currency),
    };
  if (first !== undefined && isNumericCommerceValue(first))
    return { ...base, align: "end", kind: "display" };
  return {
    ...base,
    align: "start",
    kind: "text",
    value:
      first?.kind === "timestamp"
        ? entityTimestamp.bind(null, attributeId)
        : commerceEntityAttributeValue.bind(null, attributeId),
  };
}

/**
 * The attributes present on a page, in the order that the records declare
 * them, with the state (`lifecycle`) last: a row reads from its facts to the
 * state that it is in, whatever order a source lists them in. The parts of a
 * gift have no column of their own: the Gift column says them.
 */
export function entityTableAttributeIds(
  entities: readonly CommerceEntity[],
): readonly string[] {
  const ids: string[] = [];
  for (const entity of entities) {
    for (const attribute of entity.attributes) {
      const id = String(attribute.attributeId);
      if (!ids.includes(id) && !ORDER_GIFT_PARTS.has(id)) ids.push(id);
    }
  }
  const state = ids.indexOf("lifecycle");
  return state === -1
    ? ids
    : [...ids.slice(0, state), ...ids.slice(state + 1), "lifecycle"];
}

export function findEntityAttribute(
  entity: CommerceEntity,
  attributeId: string,
) {
  for (const attribute of entity.attributes) {
    if (attribute.attributeId === attributeId) return attribute;
  }
  return undefined;
}

/** The mark of a gift order (Plan 190): `true`, absent when not a gift. */
const ORDER_GIFT_ATTRIBUTE = "gift";
/** The card message, the code of the noshi words and the noshi name. */
const ORDER_GIFT_PARTS: ReadonlySet<string> = new Set([
  "gift_message",
  "gift_noshi",
  "gift_noshi_name",
]);

/** True for the mark of a gift and for each of its parts. */
export function isOrderGiftAttribute(attributeId: string): boolean {
  return (
    attributeId === ORDER_GIFT_ATTRIBUTE || ORDER_GIFT_PARTS.has(attributeId)
  );
}

/**
 * The gift of an order record, or null when the order is not a gift. A record
 * does not say how the order reaches the buyer, so the place of the noshi is
 * absent; the packing slip read has it.
 */
export function orderGiftOfEntity(
  entity: CommerceEntity,
): OrderGiftFacts | null {
  if (findEntityAttribute(entity, ORDER_GIFT_ATTRIBUTE) === undefined)
    return null;
  const code = entityText(entity, "gift_noshi");
  const known = NOSHI_OMOTEGAKI.find((candidate) => candidate === code);
  // A code that this page does not know yet shows as it is.
  const words =
    known === undefined
      ? { ja: code ?? "", en: code ?? "" }
      : NOSHI_WORDS[known];
  return {
    message: entityText(entity, "gift_message"),
    noshi:
      code === null
        ? null
        : {
            words: words.ja,
            meaning: words.en,
            name: entityText(entity, "gift_noshi_name"),
            placement: null,
          },
  };
}

function entityText(
  entity: CommerceEntity,
  attributeId: string,
): string | null {
  const value = findEntityAttribute(entity, attributeId)?.value;
  return value?.kind === "short_text" || value?.kind === "long_text"
    ? value.value
    : null;
}

/** "御歳暮 · 田中", "Card message" or "Wrapping only"; null: not a gift. */
function orderGiftCell(entity: CommerceEntity): string | null {
  const gift = orderGiftOfEntity(entity);
  return gift === null ? null : orderGiftSummary(gift, portalLanguage());
}

function renderOrderGiftCell(entity: CommerceEntity): React.ReactNode {
  return orderGiftCell(entity) ?? COMMERCE_VALUE_ABSENT;
}

/** Narrow columns for short values, so a five-column table fits 920 pixels. */
function columnWidth(value: AttributeValue | undefined): number {
  switch (value?.kind) {
    // "Dec 23, 2026, 12:10 PM" on one line.
    case "timestamp":
      return 200;
    case "money":
      return 120;
    default:
      return 180;
  }
}

function entityAttributeValues(
  attributeId: string,
  entity: CommerceEntity,
): AttributeValue[] {
  const attribute = findEntityAttribute(entity, attributeId);
  return attribute === undefined ? [] : [attribute.value];
}

/** The currency of a money column, or null when it holds other values or mixes currencies. */
function singleCurrency(values: readonly AttributeValue[]): string | null {
  let currency: string | null = null;
  for (const value of values) {
    if (value.kind !== "money") return null;
    const next = String(value.value.currency);
    if (currency !== null && currency !== next) return null;
    currency = next;
  }
  return currency;
}

function entityMoneyAmount(
  attributeId: string,
  entity: CommerceEntity,
): number | null {
  const value = findEntityAttribute(entity, attributeId)?.value;
  return value?.kind === "money" ? value.value.amountMinor : null;
}

function formatAmountIn(currency: string, amountMinor: number): string {
  return formatMoneyMinor(amountMinor, currency);
}

function entityTimestamp(
  attributeId: string,
  entity: CommerceEntity,
): string | null {
  const value = findEntityAttribute(entity, attributeId)?.value;
  return value?.kind === "timestamp" ? value.value : null;
}

export function commerceEntityAttributeValue(
  attributeId: string,
  entity: CommerceEntity,
): string | null {
  const attribute = findEntityAttribute(entity, attributeId);
  return attribute === undefined
    ? null
    : formatCommerceAttributeValue(attribute.value, undefined);
}

function renderCommerceEntityAttribute(
  attributeId: string,
  entity: CommerceEntity,
): React.ReactNode {
  const attribute = findEntityAttribute(entity, attributeId);
  const chip =
    attribute === undefined
      ? null
      : commerceStatusChip(attribute.value, undefined);
  if (chip !== null) return <StatusChip status={chip} />;
  return (
    commerceEntityAttributeValue(attributeId, entity) ?? COMMERCE_VALUE_ABSENT
  );
}
