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
import { useMessages } from "@kiji-kinetics/ui/language";
import {
  commerceEntityAttributeValue,
  findEntityAttribute,
} from "./entity-plane/entity-attribute-columns";
import { commerceEntityName } from "./entity-plane/entity-plane-shared";
import { TODAY_MESSAGES, type TodayText } from "./today-messages";

/**
 * The Pack row of the To do list of Today: the customer orders that are not
 * fulfilled and not cancelled, as one row with their number. The note names
 * the order that waited longest. With one order the row opens that order;
 * with more it opens Orders.
 *
 * A page of the list comes newest first, and only the engine can sort it by
 * the placed time (Shopify cannot). So the source reads one page and sorts it
 * here: with more than 50 open orders, the oldest are only on Orders.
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
  const messages = useMessages(TODAY_MESSAGES);
  return (
    <WorkRows
      kind={messages.orders.kind}
      name={messages.orders.name}
      content={ordersContent(
        loaded,
        props.ordersHref,
        props.orderHref,
        messages,
      )}
    />
  );
}

function ordersContent(
  loaded: ReturnType<typeof useLatestRead<CommerceGraphQueryResult>>["read"],
  ordersHref: string,
  orderHref: (orderId: string) => string,
  messages: TodayText,
): WorkListContent {
  if (loaded.kind === "loading") return { kind: "loading" };
  if (loaded.kind === "failed") return { kind: "unavailable" };
  const orders = [...loaded.value.entities].sort(byPlacedTime);
  const oldest = orders[0];
  if (oldest === undefined) return { kind: "ready", rows: [] };
  const more = loaded.value.nextCursor !== null;
  const placed = commerceEntityAttributeValue("placed_at", oldest);
  const name = commerceEntityName(oldest);
  return {
    kind: "ready",
    rows: [
      {
        id: "orders",
        title: messages.orders.toPack(orders.length, more),
        note:
          orders.length === 1 && !more
            ? orderNote(oldest, name, messages)
            : messages.orders.oldest(name, placed),
        amount: null,
        quiet: false,
        action: {
          kind: "open",
          label: messages.open,
          to:
            orders.length === 1 && !more
              ? orderHref(String(oldest.reference.entityId))
              : ordersHref,
        },
        problem: null,
      },
    ],
  };
}

/** Oldest first. An order with no placed time comes after the others. */
function byPlacedTime(left: CommerceEntity, right: CommerceEntity): number {
  return placedTime(left) - placedTime(right);
}

function placedTime(entity: CommerceEntity): number {
  const value = findEntityAttribute(entity, "placed_at")?.value;
  return value?.kind === "timestamp"
    ? Date.parse(value.value)
    : Number.MAX_SAFE_INTEGER;
}

/** The name, the total and the time of the one open order. */
function orderNote(
  entity: CommerceEntity,
  name: string,
  messages: TodayText,
): string {
  const facts = [name];
  for (const attributeId of ["total", "placed_at"]) {
    const value = commerceEntityAttributeValue(attributeId, entity);
    if (value !== null) facts.push(value);
  }
  return messages.list(facts);
}
