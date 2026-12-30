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
  calendarDay,
  useLatestRead,
  type WorkListContent,
} from "@kiji-kinetics/ui/index";
import { GlanceTile, StateDots } from "@kiji-kinetics/ui/charts";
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

const REFRESH_MS = 60_000;
const READ_ORDERS = 50;

type OpenOrders = ReturnType<
  typeof useLatestRead<CommerceGraphQueryResult>
>["read"];

const OpenOrdersContext = React.createContext<OpenOrders | null>(null);

function useOpenOrders(): OpenOrders {
  const orders = React.useContext(OpenOrdersContext);
  if (orders === null)
    throw new Error("A Today orders block needs TodayOpenOrders above it.");
  return orders;
}

export function TodayOpenOrders(
  props: Readonly<{ organisationId: string; children: React.ReactNode }>,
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
    <OpenOrdersContext.Provider value={loaded}>
      {props.children}
    </OpenOrdersContext.Provider>
  );
}

export function TodayOrders(
  props: Readonly<{
    ordersHref: string;
    orderHref: (orderId: string) => string;
  }>,
): React.ReactNode {
  const loaded = useOpenOrders();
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

export function TodayPackTile(
  props: Readonly<{ ordersHref: string }>,
): React.ReactNode {
  const loaded = useOpenOrders();
  const messages = TODAY_MESSAGES[useLanguage()];
  const text = messages.now.pack;
  if (loaded.kind !== "ready")
    return (
      <GlanceTile
        title={text.title}
        to={props.ordersHref}
        value={null}
        note={
          loaded.kind === "loading" ? messages.loading : messages.now.failed
        }
      >
        <StateDots marks={[]} empty={6} />
      </GlanceTile>
    );
  const orders = [...loaded.value.entities].sort(byShipDay);
  const more = loaded.value.nextCursor !== null;
  const today = calendarDay(Date.now());
  const now = orders.filter((order) => shipsNow(order, today)).length;
  return (
    <GlanceTile
      title={text.title}
      to={props.ordersHref}
      value={`${orders.length}${more ? "+" : ""}`}
      unit={text.unit(orders.length)}
      note={
        orders.length === 0 ? text.none : text.parts(now, orders.length - now)
      }
      oldSince={loaded.oldSince}
    >
      <StateDots
        marks={orders.map((order) =>
          shipsNow(order, today) ? "warn" : "muted",
        )}
        empty={6}
      />
    </GlanceTile>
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

function byShipDay(left: CommerceEntity, right: CommerceEntity): number {
  return dueTime(left) - dueTime(right) || placedTime(left) - placedTime(right);
}

function shipsNow(entity: CommerceEntity, today: string): boolean {
  const value = findEntityAttribute(entity, "ship_on")?.value;
  return value?.kind !== "date" || value.value.slice(0, 10) <= today;
}

function dueTime(entity: CommerceEntity): number {
  const value = findEntityAttribute(entity, "ship_on")?.value;
  return value?.kind === "date" ? Date.parse(value.value) : placedTime(entity);
}

function placedTime(entity: CommerceEntity): number {
  const value = findEntityAttribute(entity, "placed_at")?.value;
  return value?.kind === "timestamp"
    ? Date.parse(value.value)
    : Number.MAX_SAFE_INTEGER;
}

function isGift(entity: CommerceEntity): boolean {
  return orderGiftOfEntity(entity) !== null;
}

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
