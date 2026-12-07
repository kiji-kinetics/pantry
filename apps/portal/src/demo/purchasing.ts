import type { DatedSupplierPayout } from "@kiji-kinetics/control-api/portal/payouts";
import type { InventoryDelivery } from "@kiji-kinetics/kitchen-control-api";
import { defineMessages } from "@kiji-kinetics/std/language";

import {
  LOCATIONS,
  SUPPLIERS,
  SUPPLIES,
  supplierName,
  type DemoSupply,
  type SupplierId,
} from "./catalogue";
import { DAY, HOUR, MINUTE, iso } from "./clock";
import { quantity as amountText } from "./generate/stock";
import { demoText } from "./language";
import { DEMO_PERSON } from "./shop";
import { ORGANISATION_ID } from "./workspace";

/*
 * The supplier directory, the replenishment board and the supplier payouts
 * of the demo shop.
 */

/*
 * The names of the published lists. In a real shop the purchasing preset
 * publishes them in English; the demo shop names them in its own language.
 */
const TEXT = demoText(
  defineMessages({
    en: {
      suppliers: "Supplier Directory",
      queue: "Replenishment Queue",
      orderDesk: "Order desk",
      legalName: (name: string) => `${name} (example)`,
      fields: {
        contact_name: "Contact",
        email: "Email",
        phone: "Phone",
        lead_time_days: "Lead time (days)",
        minimum_order_quantity: "Minimum order",
        minimum_order_unit: "Minimum order unit",
        purchasing_notes: "Purchasing notes",
        status: "Status",
        supplier_id: "Supplier",
        owner: "Owner",
        inventory_item_id: "Inventory item",
        location_id: "Location",
        opened_at: "Opened",
        available_quantity: "Available",
        reorder_point: "Reorder point",
        target_quantity: "Target",
        required_quantity: "Required",
        received_quantity: "Received quantity",
        quantity_unit: "Unit",
        purchase_request_id: "Purchase request",
        expected_delivery_at: "Expected delivery",
        closed_at: "Closed",
        notes: "Notes",
      },
      statuses: {
        needs_review: "Needs review",
        requested: "Requested",
        expected: "Expected",
        partial: "Partial",
        late: "Late",
        received: "Received",
      },
    },
    ja: {
      suppliers: "仕入れ先一覧",
      queue: "補充リスト",
      orderDesk: "受注窓口",
      legalName: (name) => `${name}（見本）`,
      fields: {
        contact_name: "担当者",
        email: "メール",
        phone: "電話",
        lead_time_days: "リードタイム（日）",
        minimum_order_quantity: "最小発注量",
        minimum_order_unit: "最小発注の単位",
        purchasing_notes: "仕入れのメモ",
        status: "状態",
        supplier_id: "仕入れ先",
        owner: "担当者",
        inventory_item_id: "在庫品目",
        location_id: "場所",
        opened_at: "開始",
        available_quantity: "利用可能",
        reorder_point: "発注点",
        target_quantity: "目標",
        required_quantity: "必要数",
        received_quantity: "入荷数",
        quantity_unit: "単位",
        purchase_request_id: "発注依頼",
        expected_delivery_at: "納品予定",
        closed_at: "完了",
        notes: "メモ",
      },
      statuses: {
        needs_review: "要確認",
        requested: "依頼済み",
        expected: "納品待ち",
        partial: "一部入荷",
        late: "遅延",
        received: "入荷済み",
      },
    },
  }),
);

const SUPPLIER_LIST = "supplier_directory";
const QUEUE_LIST = "replenishment_queue";

const supplierScope = {
  kind: "custom",
  entityTypeId: "trade_partner",
  typeRevision: 1,
};
const queueScope = {
  kind: "system",
  entityTypeId: "stock_policy",
  schemaRevision: 1,
};

type AttributeKind = Readonly<Record<string, unknown>>;
const text = (maxLength: number): AttributeKind => ({
  kind: "short_text",
  maxLength,
});
const decimal = (scale: number): AttributeKind => ({
  kind: "decimal",
  scale,
  minimum: null,
  maximum: null,
});
const long: AttributeKind = { kind: "long_text", maxLength: 1_000 };
const time: AttributeKind = { kind: "timestamp" };

type Field = readonly [
  attributeId: keyof typeof TEXT.fields,
  kind: AttributeKind,
  required: boolean,
];

function definitions(scope: object, fields: readonly Field[]): object[] {
  return fields.map(([attributeId, kind, required]) => ({
    attributeId,
    definition: {
      id: attributeId,
      scope,
      label: TEXT.fields[attributeId],
      helpText: null,
      required,
      sensitivity: "internal",
      kind,
      revision: 1,
    },
  }));
}

const STATUSES = [
  "needs_review",
  "requested",
  "expected",
  "partial",
  "late",
  "received",
] as const;

const LISTS = [
  {
    listId: SUPPLIER_LIST,
    entityTypeId: { origin: "custom", typeId: "trade_partner" },
    name: TEXT.suppliers,
    membership: "unique_entity",
    entryAttributeDefinitions: definitions(supplierScope, [
      ["contact_name", text(160), false],
      ["email", text(254), false],
      ["phone", text(80), false],
      ["lead_time_days", { kind: "integer", minimum: 0, maximum: 365 }, true],
      ["minimum_order_quantity", decimal(3), false],
      ["minimum_order_unit", text(40), false],
      ["purchasing_notes", long, false],
    ]),
    publishedRevision: 1,
  },
  {
    listId: QUEUE_LIST,
    entityTypeId: { origin: "system", typeId: "stock_policy" },
    name: TEXT.queue,
    membership: "unique_entity",
    entryAttributeDefinitions: definitions(queueScope, [
      [
        "status",
        {
          kind: "status",
          options: STATUSES.map((id) => ({ id, label: TEXT.statuses[id] })),
        },
        true,
      ],
      ["supplier_id", text(256), true],
      ["owner", text(160), true],
      ["inventory_item_id", text(256), true],
      ["location_id", text(256), true],
      ["opened_at", time, true],
      ["available_quantity", decimal(6), true],
      ["reorder_point", decimal(6), true],
      ["target_quantity", decimal(6), true],
      ["required_quantity", decimal(6), true],
      ["received_quantity", decimal(6), true],
      ["quantity_unit", text(40), true],
      ["purchase_request_id", text(256), false],
      ["expected_delivery_at", time, false],
      ["closed_at", time, false],
      ["notes", long, false],
    ]),
    publishedRevision: 1,
  },
];

const CARD = [
  "supplier_id",
  "owner",
  "required_quantity",
  "received_quantity",
  "quantity_unit",
  "expected_delivery_at",
];

const VIEW = {
  viewId: QUEUE_LIST,
  name: TEXT.queue,
  source: { kind: "commerce_list", listId: QUEUE_LIST },
  filter: {
    kind: "attribute",
    filter: {
      attributeId: "status",
      operator: "not_equals",
      value: { kind: "status", value: "received" },
    },
  },
  sorts: [
    {
      field: { kind: "attribute", attributeId: "opened_at" },
      direction: "ascending",
    },
  ],
  visibleAttributeIds: ["status", ...CARD],
  relationshipColumns: [],
  grouping: { attributeId: "status", descending: false },
  presentation: {
    kind: "board",
    configuration: { laneAttributeId: "status", cardAttributeIds: CARD },
  },
  revision: 1,
};

/** What the commerce pages may read: the two lists and the board. */
export function publishedResources(): object {
  return {
    metadata: {
      kind: "enumerated",
      organisationId: ORGANISATION_ID,
      merchantId: "merchant_demo",
      merchantRevision: 174,
      entityTypes: [],
      lists: LISTS,
      views: [VIEW],
    },
  };
}

type Values = Readonly<Record<string, unknown>>;

function attributes(scope: object, values: Values): object[] {
  return Object.entries(values).map(([attributeId, value]) => ({
    attributeId,
    scope,
    definitionRevision: 1,
    sensitivity: "internal",
    value,
  }));
}

const shortText = (value: string) => ({ kind: "short_text", value });
const quantity = (value: number, scale: number) => ({
  kind: "decimal",
  value: { unscaled: Math.round(value * 10 ** scale), scale },
});
const timestamp = (at: number) => ({ kind: "timestamp", value: iso(at) });

const LEAD_DAYS = [2, 4, 7, 3, 1, 6];

function supplierEntities(): object[] {
  return SUPPLIERS.map(({ id, name }) => ({
    reference: { origin: "custom", typeId: "trade_partner", entityId: id },
    revision: 1,
    displayName: name,
    attributes: attributes(supplierScope, {
      legal_name: shortText(TEXT.legalName(name)),
      country_code: shortText("JP"),
    }),
    typeRevision: 1,
    state: { state: "active" },
    sensitivity: "internal",
  }));
}

function supplierEntries(): object[] {
  return SUPPLIERS.map(({ id }, index) => ({
    entryId: `entry_${id}`,
    listId: SUPPLIER_LIST,
    listRevision: 1,
    entityRef: { origin: "custom", typeId: "trade_partner", entityId: id },
    attributeValues: attributes(supplierScope, {
      contact_name: shortText(TEXT.orderDesk),
      email: shortText(`orders@${id.replaceAll("_", "-")}.example`),
      lead_time_days: { kind: "integer", value: LEAD_DAYS[index] ?? 3 },
    }),
    revision: 1,
  }));
}

/** The supplies on the board: the low ones, and what is on its way. */
const ON_BOARD: readonly (readonly [
  item: string,
  status: (typeof STATUSES)[number],
  daysToDelivery: number | null,
])[] = [
  ["inventory_cultured_butter", "needs_review", null],
  ["inventory_matcha_powder", "needs_review", null],
  ["inventory_egg_white", "requested", 2],
  ["inventory_candied_citrus", "requested", 1],
  ["inventory_orchard_fruit", "expected", 1],
  ["inventory_espresso_beans", "expected", 3],
  // Due at 08:20 of the demo's day, so that the week of the Stock timeline
  // shows the late delivery also on a Monday.
  ["inventory_cup_sleeve", "late", -0.25],
];

function boardSupplies(): readonly (readonly [
  DemoSupply,
  (typeof ON_BOARD)[number],
])[] {
  return ON_BOARD.flatMap((card) => {
    const supply = SUPPLIES.find(
      (found) => found.supply.inventoryItemId === card[0],
    );
    return supply === undefined ? [] : [[supply, card] as const];
  });
}

function policyId(supply: DemoSupply): string {
  return `policy_${supply.supply.inventoryItemId}`;
}

function queueEntities(): object[] {
  const observedAt = iso(Date.now());
  return boardSupplies().map(([supply]) => ({
    reference: {
      origin: "system",
      typeId: "stock_policy",
      entityId: policyId(supply),
    },
    revision: 1,
    displayName: supply.name,
    attributes: [],
    provenance: {
      organisationId: ORGANISATION_ID,
      integrationAccountId: "intacc_commerce",
      source: "commerce",
      resourceType: "stock_policy",
      resourceId: policyId(supply),
      revision: 1,
      occurredAt: observedAt,
      observedAt,
    },
    freshness: { state: "current", observedAt },
  }));
}

function queueEntries(): object[] {
  return boardSupplies().map(([entry, [, status, days]], index) => ({
    entryId: `entry_${policyId(entry)}`,
    listId: QUEUE_LIST,
    listRevision: 1,
    entityRef: {
      origin: "system",
      typeId: "stock_policy",
      entityId: policyId(entry),
    },
    attributeValues: attributes(queueScope, {
      status: { kind: "status", value: status },
      supplier_id: shortText(entry.supplierId),
      owner: shortText(DEMO_PERSON.displayName),
      inventory_item_id: shortText(entry.supply.inventoryItemId),
      location_id: shortText(LOCATIONS.shop.id),
      opened_at: timestamp(Date.now() - (index + 2) * 5 * HOUR),
      available_quantity: quantity(entry.available, 6),
      reorder_point: quantity(entry.reorderPoint, 6),
      target_quantity: quantity(entry.target, 6),
      required_quantity: quantity(entry.target - entry.available, 6),
      received_quantity: quantity(0, 6),
      quantity_unit: shortText(entry.supply.unit),
      ...(days === null
        ? {}
        : {
            purchase_request_id: shortText(`request_${String(index + 1)}`),
            expected_delivery_at: timestamp(Date.now() + days * DAY),
          }),
    }),
    revision: 1,
  }));
}

/** The purchases of the board that are on their way, for the stock pages. */
export function openDeliveries(): readonly InventoryDelivery[] {
  return boardSupplies().flatMap(([entry, [, status, days]], index) =>
    days === null
      ? []
      : [
          {
            id: `request_${String(index + 1)}`,
            inventoryItemId: entry.supply.inventoryItemId,
            locationId: LOCATIONS.shop.id,
            supplier: supplierName(entry.supplierId),
            status,
            required: amountText(
              entry.target - entry.available,
              entry.supply.unit,
            ),
            received: amountText(0, entry.supply.unit),
            expectedAt: iso(Date.now() + days * DAY),
          },
        ],
  );
}

/** The answer to a read of a published list or view. */
export function collection(
  query: Readonly<Record<string, unknown>>,
): Readonly<{ entities: object[]; listEntries: object[] }> {
  return query.kind === "commerce_list_page" && query.listId === SUPPLIER_LIST
    ? { entities: supplierEntities(), listEntries: supplierEntries() }
    : { entities: queueEntities(), listEntries: queueEntries() };
}

/**
 * The payouts of the last weeks: the supplier, the amount in yen, the state,
 * the days since the proposal and the hours since the last change. One payout
 * waits for approval, some are on their way, and one came back.
 */
const PAYOUTS = [
  ["hinata_dairy", 184_600, "approval_pending", 0.1, 2],
  ["komorebi_mills", 96_800, "approved", 0.5, 5],
  ["orizuru_packaging", 61_500, "provider_action_required", 2, 20],
  ["asagiri_tea", 42_300, "provider_pending", 1, 9],
  ["minato_roasters", 128_000, "settled", 5, 96],
  ["tsubame_produce", 37_900, "settled", 8, 170],
  ["hinata_dairy", 176_200, "settled", 13, 290],
  ["komorebi_mills", 88_400, "returned", 17, 380],
  ["asagiri_tea", 39_800, "settled", 22, 500],
] as const satisfies readonly (readonly [
  SupplierId,
  number,
  DatedSupplierPayout["state"],
  number,
  number,
])[];

function payouts(): readonly DatedSupplierPayout[] {
  const now = Date.now();
  return PAYOUTS.map(([supplierId, amount, state, days, hours], index) => {
    const supplier = supplierName(supplierId);
    const createdAt = now - days * DAY;
    return {
      payoutId: `payout_demo_${String(index + 1)}`,
      payableId: `INV-${String(2_041 - index * 7)}`,
      // The page shows this text as the name of the supplier.
      supplierId: supplier,
      rail: "gmo_aozora_private",
      destinationRevisionId: `destination_${supplierId}`,
      currency: "JPY",
      recipientAmountMinor: amount,
      feeCeilingMinor: 330,
      state,
      approved: state !== "approval_pending",
      revision: state === "approval_pending" ? 1 : 2,
      createdAt,
      updatedAt: Math.max(createdAt, now - hours * HOUR),
    };
  });
}

/**
 * The bank records that contradict a settled payout: the bank reports that
 * one transfer came back, and it reports another amount for a second one.
 */
const CONFLICTS = [
  ["minato_roasters", "returned", 128_000, 30],
  ["tsubame_produce", "settled", 39_700, 52],
] as const satisfies readonly (readonly [
  (typeof PAYOUTS)[number][0],
  string,
  number,
  number,
])[];

function payoutConflicts(): readonly object[] {
  const now = Date.now();
  return CONFLICTS.map(([supplierId, kind, amountMinor, hours], index) => {
    const occurredAt = now - hours * HOUR;
    const serial = String(4_180 + index * 37);
    return {
      cursor: index + 1,
      providerEventId: `ga-event-${serial}`,
      rail: "gmo_aozora_private",
      integrationAccountId: "account_demo_bank",
      environment: "production",
      targetKind: "transfer",
      targetId: `GA-${supplierId.split("_")[0]?.toUpperCase() ?? ""}-${serial}`,
      payloadDigest: String(index + 1).repeat(64),
      amountMinor,
      currency: "JPY",
      observation: { kind },
      occurredAt,
      receivedAt: occurredAt + 2 * MINUTE,
      status: "conflict",
    };
  });
}

/** The answer to a read of the supplier payouts, for each of its views. */
export function supplierPayouts(query: URLSearchParams): object {
  switch (query.get("view")) {
    case "exceptions":
      return { events: payoutConflicts(), nextCursor: null };
    case "timeline": {
      const from = Number(query.get("from"));
      const to = Number(query.get("to"));
      return {
        truncated: false,
        supplierPayouts: payouts().filter(
          (payout) => payout.createdAt < to && payout.updatedAt >= from,
        ),
      };
    }
    default:
      return {
        supplierPayouts: payouts().map(
          ({ createdAt: _created, updatedAt: _updated, ...payout }) => payout,
        ),
      };
  }
}
