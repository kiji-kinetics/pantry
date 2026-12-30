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

const ORDER_GIFT_ATTRIBUTE = "gift";
const ORDER_GIFT_PARTS: ReadonlySet<string> = new Set([
  "gift_message",
  "gift_noshi",
  "gift_noshi_name",
]);

export function isOrderGiftAttribute(attributeId: string): boolean {
  return (
    attributeId === ORDER_GIFT_ATTRIBUTE || ORDER_GIFT_PARTS.has(attributeId)
  );
}

export function orderGiftOfEntity(
  entity: CommerceEntity,
): OrderGiftFacts | null {
  if (findEntityAttribute(entity, ORDER_GIFT_ATTRIBUTE) === undefined)
    return null;
  const code = entityText(entity, "gift_noshi");
  const known = NOSHI_OMOTEGAKI.find((candidate) => candidate === code);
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

function orderGiftCell(entity: CommerceEntity): string | null {
  const gift = orderGiftOfEntity(entity);
  return gift === null ? null : orderGiftSummary(gift, portalLanguage());
}

function renderOrderGiftCell(entity: CommerceEntity): React.ReactNode {
  return orderGiftCell(entity) ?? COMMERCE_VALUE_ABSENT;
}

function columnWidth(value: AttributeValue | undefined): number {
  switch (value?.kind) {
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
