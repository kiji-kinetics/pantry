import React from "react";
import type {
  CommerceEntity,
  CommerceGraphQueryResult,
} from "@purin-labs/commerce-contracts";
import {
  openOrdersPageQuery,
  readCommerceGraph,
} from "@purin-labs/area-commerce-contract/ui/features/commerce/entity-plane/api";

import {
  WorkList,
  useLatestRead,
  type WorkListContent,
  type WorkListRow,
} from "@purin-labs/ui/index";
import {
  commerceEntityAttributeValue,
  findEntityAttribute,
} from "./entity-plane/entity-attribute-columns";
import { commerceEntityName } from "./entity-plane/entity-plane-shared";

/**
 * The Pack and ship block of the Today page: the customer orders that are not
 * fulfilled and not cancelled. The oldest order comes first, because it waited
 * longest. A row opens the order. With more orders than the block shows, the
 * last row opens Orders.
 *
 * A page of the list comes newest first, and only the engine can sort it by
 * the placed time (Shopify cannot). So the block reads one page and sorts it
 * here: with more than 50 open orders, the oldest are only on Orders.
 *
 * The block reads again each minute while the page is on screen.
 */

const REFRESH_MS = 60_000;
const READ_ORDERS = 50;
const SHOWN_ORDERS = 8;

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
  return (
    <WorkList
      title="Pack and ship"
      content={ordersContent(loaded, props.ordersHref, props.orderHref)}
      empty="No open orders."
    />
  );
}

function ordersContent(
  loaded: ReturnType<typeof useLatestRead<CommerceGraphQueryResult>>["read"],
  ordersHref: string,
  orderHref: (orderId: string) => string,
): WorkListContent {
  if (loaded.kind === "loading") return { kind: "loading" };
  if (loaded.kind === "failed") return { kind: "unavailable" };
  const orders = [...loaded.value.entities].sort(byPlacedTime);
  const rows = orders
    .slice(0, SHOWN_ORDERS)
    .map(orderRow.bind(null, orderHref));
  if (orders.length > SHOWN_ORDERS || loaded.value.nextCursor !== null)
    rows.push({
      id: "more",
      title: "More open orders",
      note: null,
      amount: null,
      quiet: false,
      action: { kind: "open", label: "Open", to: ordersHref },
      problem: null,
    });
  return { kind: "ready", rows };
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

function orderRow(
  orderHref: (orderId: string) => string,
  entity: CommerceEntity,
): WorkListRow {
  const orderId = String(entity.reference.entityId);
  return {
    id: orderId,
    title: commerceEntityName(entity),
    note: orderNote(entity),
    amount: null,
    quiet: false,
    action: { kind: "open", label: "Open", to: orderHref(orderId) },
    problem: null,
  };
}

/** The state, the total and the time of the order, as the Orders page words them. */
function orderNote(entity: CommerceEntity): string | null {
  const facts: string[] = [];
  for (const attributeId of ["lifecycle", "total", "placed_at"]) {
    const value = commerceEntityAttributeValue(attributeId, entity);
    if (value !== null) facts.push(value);
  }
  return facts.length === 0 ? null : facts.join(", ");
}
