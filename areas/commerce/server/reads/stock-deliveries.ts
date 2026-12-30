import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import {
  parseCommerceGraphQuery,
  REPLENISHMENT_QUEUE_LIST_ID,
} from "@kiji-kinetics/commerce-client";
import type { CommerceListEntry } from "@kiji-kinetics/commerce-contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { Type } from "typebox";
import { isCommerceListPublished } from "../entity-plane/published-resources";
import { readMemberCommerceGraph } from "./graph";

const DELIVERIES = 60;

export const stockDeliveriesRead = defineRead({
  id: "stock_deliveries.read",
  title: { en: "Deliveries of stock", ja: "仕入れの納品" },
  description:
    "Read the purchases of the shop with their delivery: the item, the place, the supplier, how much was ordered and how much arrived, and the day that it is expected. of open gives the ones that have not fully arrived, the nearest delivery first and those with no date last; of received gives the last ones that arrived. status needs_review means that the shop has not ordered it yet: ordered is then the quantity that the shop needs, orderedAt is when Pantry found the need, and a person places the order with the supplier (purchase_request_update then records it). requested means that the shop ordered it and the supplier has not confirmed a day, expected that the supplier gave a day, late that the day passed, and partial that a part arrived. purchasing false means that an admin has not turned purchasing on. supplier_read gives the name of a supplierId.",
  words: {
    en: "when does the flour arrive, deliveries this week, supplier delivery, what is on order, what do we need to order from a supplier, purchases that wait for an order, purchase order, did the butter come, late delivery, goods received, restock",
    ja: "納品、入荷予定、小麦粉はいつ届きますか、今週の納品、発注済み、まだ発注していないもの、仕入先に注文するもの、注文した材料、バターは届きましたか、納品の遅れ、仕入れ、検品",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object(
    { of: oneOf(["open", "received"]) },
    { additionalProperties: false },
  ),
  subject: () => ({ type: "stock_deliveries", id: null }),
  view: Type.Object({
    purchasing: Type.Boolean(),
    ...boundedList(
      "deliveries",
      Type.Object({
        deliveryId: RECORD_ID,
        inventoryItemId: orNull(RECORD_ID),
        item: orNull(writtenText("member", 160)),
        place: orNull(writtenText("member", 120)),
        supplierId: orNull(writtenText("member", 256)),
        status: CODE_WORD,
        ordered: orNull(Type.Number()),
        arrived: orNull(Type.Number()),
        unit: orNull(writtenText("member", 40)),
        orderedAt: orNull(ISO_TIME),
        expectedAt: orNull(ISO_TIME),
      }),
      DELIVERIES,
    ),
  }),
  run: async (context: ReadContext<Env>, input) => {
    const merchant = await openMemberMerchant(context.env, readerOf(context));
    if (!merchant.ok) return { kind: "unavailable" };
    const received = {
      kind: "attribute",
      filter: {
        operator: "equals",
        attributeId: "status",
        value: { kind: "status", value: "received" },
      },
    };
    const [page, stock] = await Promise.all([
      readMemberCommerceGraph(
        context,
        parseCommerceGraphQuery({
          kind: "commerce_list_page",
          listId: REPLENISHMENT_QUEUE_LIST_ID,
          filter:
            input.of === "received"
              ? received
              : { kind: "not", filter: received },
          sorts: [
            {
              field: {
                kind: "attribute",
                attributeId:
                  input.of === "received"
                    ? "opened_at"
                    : "expected_delivery_at",
              },
              direction: input.of === "received" ? "descending" : "ascending",
            },
          ],
          pagination: { limit: 100, cursor: null },
        }),
      ),
      merchant.value.client.readStockSnapshot(merchant.value.merchantId),
    ]);
    if (!page.ok)
      return (await isCommerceListPublished({
        env: context.env,
        organisationId: context.scope.organisationId,
        listId: REPLENISHMENT_QUEUE_LIST_ID,
      })) === false
        ? {
            kind: "found",
            view: { purchasing: false, deliveries: [], more: false },
          }
        : { kind: "unavailable" };
    if (!stock.ok) return { kind: "unavailable" };
    const { inventoryItems, locations } = stock.value.commerce.resources;
    const names = new Map(
      [...inventoryItems, ...locations].map(({ id, name }) => [
        String(id),
        name,
      ]),
    );
    const deliveries = page.value.listEntries.map((entry) => {
      const { text, number, time } = attributesOf(entry);
      const itemId = text("inventory_item_id");
      const locationId = text("location_id");
      return {
        deliveryId: String(entry.entryId),
        inventoryItemId: itemId,
        item: itemId === null ? null : (names.get(itemId) ?? null),
        place: locationId === null ? null : (names.get(locationId) ?? null),
        supplierId: text("supplier_id"),
        status: text("status") ?? "requested",
        ordered: number("required_quantity"),
        arrived: number("received_quantity"),
        unit: text("quantity_unit"),
        orderedAt: time("opened_at"),
        expectedAt: time("expected_delivery_at"),
      };
    });
    return {
      kind: "found",
      view: {
        purchasing: true,
        deliveries:
          input.of === "received"
            ? deliveries
            : deliveries.toSorted(nearestFirst),
        more: page.value.nextCursor !== null,
      },
    };
  },
});

function nearestFirst(
  left: Readonly<{ expectedAt: string | null }>,
  right: Readonly<{ expectedAt: string | null }>,
): number {
  if (left.expectedAt === right.expectedAt) return 0;
  if (left.expectedAt === null) return 1;
  if (right.expectedAt === null) return -1;
  return left.expectedAt < right.expectedAt ? -1 : 1;
}

function attributesOf(entry: CommerceListEntry) {
  const values = new Map(
    entry.attributeValues.map(({ attributeId, value }) => [
      String(attributeId),
      value,
    ]),
  );
  return {
    text: (id: string): string | null => {
      const value = values.get(id);
      return (value?.kind === "short_text" || value?.kind === "status") &&
        value.value !== ""
        ? String(value.value)
        : null;
    },
    number: (id: string): number | null => {
      const value = values.get(id);
      return value?.kind === "decimal"
        ? Number(value.value.unscaled) / 10 ** value.value.scale
        : null;
    },
    time: (id: string): string | null => {
      const value = values.get(id);
      return value?.kind === "timestamp"
        ? isoTime(Date.parse(String(value.value)))
        : null;
    },
  };
}
