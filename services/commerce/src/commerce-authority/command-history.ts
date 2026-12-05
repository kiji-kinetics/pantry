// The history of a merchant in the snapshot that a command plans against:
// the orders, payments, fulfillments and shipments grow with every sale, so a
// command reads only the records that it names. The lists of the snapshot
// still hold every record, read on the first walk of a list, so a planner that
// walks a list stays correct; a planner that names one record asks
// `commandHistory` and reads it by id.
import type {
  CommerceFulfillmentV1,
  CommerceOrderV1,
  CommercePaymentV1,
  CommerceResourcesV1,
  CommerceShipmentV1,
} from "@kiji-kinetics/commerce-client";

import type { CommerceDatabase } from "../database.ts";
import {
  listFulfillments,
  listOrders,
  listPayments,
  listShipments,
  readHistoryRecords,
  type CommerceHistoryKind,
  type CommerceHistoryRecords,
} from "../commerce-persistence.ts";

/** The history records that a command names, by id or by their order. */
export type CommandHistory = Readonly<{
  order: (id: string) => CommerceOrderV1 | undefined;
  payment: (id: string) => CommercePaymentV1 | undefined;
  fulfillment: (id: string) => CommerceFulfillmentV1 | undefined;
  shipment: (id: string) => CommerceShipmentV1 | undefined;
  paymentsOf: (orderId: string) => readonly CommercePaymentV1[];
  fulfillmentsOf: (orderId: string) => readonly CommerceFulfillmentV1[];
  shipmentsOf: (orderId: string) => readonly CommerceShipmentV1[];
}>;

type CatalogResources = Omit<CommerceResourcesV1, CommerceHistoryKind>;

const HISTORY = Symbol("commerce.command-history");

type WithHistory = Readonly<{ [HISTORY]?: CommandHistory }>;

const LISTS: Readonly<{
  [Kind in CommerceHistoryKind]: (
    database: CommerceDatabase,
    merchantId: string,
  ) => readonly CommerceHistoryRecords[Kind][];
}> = {
  orders: listOrders,
  payments: listPayments,
  fulfillments: listFulfillments,
  shipments: listShipments,
};

const KINDS: readonly CommerceHistoryKind[] = [
  "orders",
  "payments",
  "fulfillments",
  "shipments",
];

/**
 * The history records of a merchant, read from the database by id or by their
 * order. Each lookup reads only the rows that it names.
 */
export function readHistory(
  database: CommerceDatabase,
  merchantId: string,
): CommandHistory {
  return historyFrom((kind, column, value) =>
    readHistoryRecords(database, merchantId, kind, { column, value }),
  );
}

/**
 * The resources of a command snapshot: the catalog as read, and the history
 * read from the database when a planner asks for it.
 */
export function withCommandHistory(
  catalog: CatalogResources,
  database: CommerceDatabase,
  merchantId: string,
): CommerceResourcesV1 {
  const loaded: {
    [Kind in CommerceHistoryKind]?: readonly CommerceHistoryRecords[Kind][];
  } = {};
  const list = <Kind extends CommerceHistoryKind>(
    kind: Kind,
  ): readonly CommerceHistoryRecords[Kind][] => {
    const known = loaded[kind];
    if (known !== undefined) return known;
    const records = LISTS[kind](database, merchantId);
    loaded[kind] = records as (typeof loaded)[Kind];
    return records;
  };
  // A list that a planner walked answers from memory.
  const history = historyFrom((kind, column, value) => {
    const known = loaded[kind];
    if (known === undefined)
      return readHistoryRecords(database, merchantId, kind, { column, value });
    return known.filter((record) =>
      column === "resource_id"
        ? record.id === value
        : (record as Readonly<{ orderId: string }>).orderId === value,
    );
  });
  const resources = { ...catalog } as CommerceResourcesV1 & WithHistory;
  for (const kind of KINDS)
    Object.defineProperty(resources, kind, {
      enumerable: true,
      get: () => list(kind),
    });
  Object.defineProperty(resources, HISTORY, { value: history });
  return Object.freeze(resources);
}

type HistoryRead = <Kind extends CommerceHistoryKind>(
  kind: Kind,
  column: "resource_id" | "order_id",
  value: string,
) => readonly CommerceHistoryRecords[Kind][];

function historyFrom(read: HistoryRead): CommandHistory {
  return {
    order: (id) => read("orders", "resource_id", id)[0],
    payment: (id) => read("payments", "resource_id", id)[0],
    fulfillment: (id) => read("fulfillments", "resource_id", id)[0],
    shipment: (id) => read("shipments", "resource_id", id)[0],
    paymentsOf: (orderId) => read("payments", "order_id", orderId),
    fulfillmentsOf: (orderId) => read("fulfillments", "order_id", orderId),
    shipmentsOf: (orderId) => read("shipments", "order_id", orderId),
  };
}

/**
 * The history records that a planner names. A command snapshot reads each by
 * id; any other snapshot looks in its lists.
 */
export function commandHistory(resources: CommerceResourcesV1): CommandHistory {
  const attached = (resources as WithHistory)[HISTORY];
  if (attached !== undefined) return attached;
  const byId = <T extends Readonly<{ id: string }>>(
    records: readonly T[],
    id: string,
  ): T | undefined => records.find((record) => record.id === id);
  const ofOrder = <T extends Readonly<{ orderId: string }>>(
    records: readonly T[],
    orderId: string,
  ): readonly T[] => records.filter((record) => record.orderId === orderId);
  return {
    order: (id) => byId(resources.orders, id),
    payment: (id) => byId(resources.payments, id),
    fulfillment: (id) => byId(resources.fulfillments, id),
    shipment: (id) => byId(resources.shipments, id),
    paymentsOf: (orderId) => ofOrder(resources.payments, orderId),
    fulfillmentsOf: (orderId) => ofOrder(resources.fulfillments, orderId),
    shipmentsOf: (orderId) => ofOrder(resources.shipments, orderId),
  };
}
