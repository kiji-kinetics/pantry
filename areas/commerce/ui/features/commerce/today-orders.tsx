import React from "react";
import type {
  CommerceEntity,
  CommerceGraphQueryResult,
} from "@kiji-kinetics/commerce-contracts";
import {
  openOrdersPageQuery,
  readCommerceGraph,
} from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/api";

import {
  WorkRows,
  useLatestRead,
  type WorkListContent,
} from "@kiji-kinetics/ui/index";
import { orderGiftLine } from "@kiji-kinetics/area-commerce-contract/ui/features/orders/order-gift";
import type { Language } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import {
  commerceEntityAttributeValue,
  findEntityAttribute,
  orderGiftOfEntity,
} from "./entity-plane/entity-attribute-columns";
import { commerceEntityName } from "./entity-plane/entity-plane-shared";
import { TODAY_MESSAGES, type TodayText } from "./today-messages";

/**
 * The Pack row of the To do list of Today: the customer orders that are not
 * fulfilled and not cancelled, as one row with their number. The note names
 * the parcel that ships first, else the order that waited longest, and says
 * how many of the orders are gifts (Plan 190). With one order the row opens
 * that order; with more it opens Orders.
 *
 * A page of the list comes newest first. So the source reads one page and
 * sorts it here by the ship day, then by the placed time: with more than 50
 * open orders, the oldest are only on Orders.
 *
 * The source reads again each minute while the page is on screen.
 */

const REFRESH_MS = 60_000;
const READ_ORDERS = 50;

export function TodayOrders(
  props: Readonly<{
    organisationId: string;
    ordersHref: string;
    orderHref: (orderId: string) => string;
  }>,
): React.ReactNode {
  const { organisationId } = props;
  const read = React.useCallback(
    () =>
      readCommerceGraph(
        organisationId,
        openOrdersPageQuery({ limit: READ_ORDERS, cursor: null }),
      ),
    [organisationId],
  );
  const { read: loaded } = useLatestRead(read, {
    everyMs: REFRESH_MS,
    pauseWhenHidden: true,
  });
  const language = useLanguage();
  const messages = TODAY_MESSAGES[language];
  return (
    <WorkRows
      kind={messages.orders.kind}
      name={messages.orders.name}
      content={ordersContent(
        loaded,
        props.ordersHref,
        props.orderHref,
        messages,
        language,
      )}
    />
  );
}

function ordersContent(
  loaded: ReturnType<typeof useLatestRead<CommerceGraphQueryResult>>["read"],
  ordersHref: string,
  orderHref: (orderId: string) => string,
  messages: TodayText,
  language: Language,
): WorkListContent {
  if (loaded.kind === "loading") return { kind: "loading" };
  if (loaded.kind === "failed") return { kind: "unavailable" };
  const orders = [...loaded.value.entities].sort(byShipDay);
  const first = orders[0];
  if (first === undefined) return { kind: "ready", rows: [] };
  const more = loaded.value.nextCursor !== null;
  const placed = commerceEntityAttributeValue("placed_at", first);
  const shipOn = commerceEntityAttributeValue("ship_on", first);
  const name = commerceEntityName(first);
  // A gift needs wrapping and a noshi, so the row says how many there are.
  const gifts = orders.filter(isGift).length;
  const firstToPack =
    shipOn === null
      ? messages.orders.oldest(name, placed)
      : messages.orders.shipsFirst(name, shipOn);
  return {
    kind: "ready",
    rows: [
      {
        id: "orders",
        title: messages.orders.toPack(orders.length, more),
        note:
          orders.length === 1 && !more
            ? orderNote(first, name, messages, language)
            : gifts === 0
              ? firstToPack
              : messages.list([firstToPack, messages.orders.gifts(gifts)]),
        amount: null,
        quiet: false,
        action: {
          kind: "open",
          label: messages.open,
          to:
            orders.length === 1 && !more
              ? orderHref(String(first.reference.entityId))
              : ordersHref,
        },
        problem: null,
      },
    ],
  };
}

/**
 * The order to pack first: by the ship day, then by the placed time. An order
 * with no ship day waits since it was placed, so that day is its day.
 */
function byShipDay(left: CommerceEntity, right: CommerceEntity): number {
  return dueTime(left) - dueTime(right) || placedTime(left) - placedTime(right);
}

function dueTime(entity: CommerceEntity): number {
  const value = findEntityAttribute(entity, "ship_on")?.value;
  return value?.kind === "date" ? Date.parse(value.value) : placedTime(entity);
}

/** An order with no placed time comes after the others. */
function placedTime(entity: CommerceEntity): number {
  const value = findEntityAttribute(entity, "placed_at")?.value;
  return value?.kind === "timestamp"
    ? Date.parse(value.value)
    : Number.MAX_SAFE_INTEGER;
}

function isGift(entity: CommerceEntity): boolean {
  return orderGiftOfEntity(entity) !== null;
}

/** The name, the gift, the total and the time of the one open order. */
function orderNote(
  entity: CommerceEntity,
  name: string,
  messages: TodayText,
  language: Language,
): string {
  const facts = [name];
  const gift = orderGiftOfEntity(entity);
  if (gift !== null) facts.push(orderGiftLine(gift, language));
  const shipOn = commerceEntityAttributeValue("ship_on", entity);
  if (shipOn !== null) facts.push(messages.orders.shipOn(shipOn));
  for (const attributeId of ["total", "placed_at"]) {
    const value = commerceEntityAttributeValue(attributeId, entity);
    if (value !== null) facts.push(value);
  }
  return messages.list(facts);
}
