import type {
  CommerceFilter,
  CommerceGraphQuery,
  SystemCommerceEntityKind,
} from "@kiji-kinetics/commerce-contracts";

import { assertCommerceGraphQueryWithLexicon } from "../commerce-wasm";
import { assertNever } from "@kiji-kinetics/std";
export type MerchantReportName =
  | "open_orders"
  | "low_stock_exposure"
  | "payment_failures"
  | "fulfillment_exceptions"
  | "product_sales";

const MERCHANT_REPORT_NAMES: readonly MerchantReportName[] = [
  "open_orders",
  "low_stock_exposure",
  "payment_failures",
  "fulfillment_exceptions",
  "product_sales",
];

export function isMerchantReportName(
  value: unknown,
): value is MerchantReportName {
  return (
    typeof value === "string" &&
    MERCHANT_REPORT_NAMES.includes(value as MerchantReportName)
  );
}

type MerchantReportWindow = Readonly<{ kind: "current_state" }>;

type MerchantReportUnit =
  | Readonly<{ kind: "entity_count"; entityType: SystemCommerceEntityKind }>
  | Readonly<{ kind: "money"; currency: string }>;

export type MerchantReportUnsupported = Readonly<{
  kind: "unsupported";
  reason:
    | "event_time_window_filter_required"
    | "money_sum_aggregation_required"
    | "authorized_product_sales_route_required"
    | "authorized_stock_snapshot_route_required";
  dependency: string;
}>;

type MerchantReportQueries = Readonly<{
  kind: "supported";
  headline: CommerceGraphQuery;
  population: CommerceGraphQuery;
}>;

type MerchantReportDefinition = Readonly<{
  name: MerchantReportName;
  metric: string;
  entityType: SystemCommerceEntityKind;
  window: MerchantReportWindow;
  unit: MerchantReportUnit;
  supportsDecision: string;
  queries: MerchantReportQueries | MerchantReportUnsupported;
}>;

export const POPULATION_LIMIT = 25;

export function merchantReportDefinition(
  name: MerchantReportName,
): MerchantReportDefinition {
  switch (name) {
    case "open_orders":
      return {
        name,
        metric: "Customer orders that are neither fulfilled nor cancelled.",
        entityType: "order",
        window: { kind: "current_state" },
        unit: { kind: "entity_count", entityType: "order" },
        supportsDecision:
          "Whether order work is accumulating faster than it is being cleared.",
        queries: statePair("order", openOrderFilter()),
      };
    case "low_stock_exposure":
      return {
        name,
        metric:
          "Stock rows that are low or out, the same rows that the Products and Ingredients pages count as shortages.",
        entityType: "inventory_position",
        window: { kind: "current_state" },
        unit: { kind: "entity_count", entityType: "inventory_position" },
        supportsDecision:
          "Which items need replenishment attention before they block fulfillment.",
        queries: {
          kind: "unsupported",
          reason: "authorized_stock_snapshot_route_required",
          dependency: "authorized_stock_snapshot_read",
        },
      };
    case "payment_failures":
      return {
        name,
        metric: "Payments whose lifecycle is failed.",
        entityType: "payment",
        window: { kind: "current_state" },
        unit: { kind: "entity_count", entityType: "payment" },
        supportsDecision:
          "Which failed attempts need investigation against linked orders and later payment outcomes before identifying unresolved payment problems.",
        queries: statePair("payment", lifecycleFilter("failed")),
      };
    case "fulfillment_exceptions":
      return {
        name,
        metric: "Shipments whose lifecycle is a delivery exception.",
        entityType: "shipment",
        window: { kind: "current_state" },
        unit: { kind: "entity_count", entityType: "shipment" },
        supportsDecision:
          "Which shipments need an operator to resolve a delivery problem.",
        queries: statePair("shipment", lifecycleFilter("delivery_exception")),
      };
    case "product_sales":
      return {
        name,
        metric: "Order value by product over an operating window.",
        entityType: "order",
        window: { kind: "current_state" },
        unit: { kind: "money", currency: "unknown" },
        supportsDecision:
          "Which products are selling well enough to prioritise or discount.",
        queries: {
          kind: "unsupported",
          reason: "authorized_product_sales_route_required",
          dependency: "authorized_product_sales_read",
        },
      };
    default:
      return assertNever(name);
  }
}

function statePair(
  typeId: SystemCommerceEntityKind,
  filter: CommerceFilter,
): MerchantReportQueries {
  return {
    kind: "supported",
    headline: checked({
      kind: "aggregation",
      source: {
        kind: "entity_type",
        entityTypeId: { origin: "system", typeId },
      },
      filter,
      aggregation: { kind: "count" },
    }),
    population: checked({
      kind: "entity_type_page",
      entityTypeId: { origin: "system", typeId },
      filter,
      sorts: [],
      pagination: { limit: POPULATION_LIMIT, cursor: null },
      traversal: { maxDepth: 0, resultLimit: POPULATION_LIMIT },
    }),
  };
}

function openOrderFilter(): CommerceFilter {
  return brandedFilter({
    kind: "not",
    filter: {
      kind: "any",
      filters: [lifecycleClause("fulfilled"), lifecycleClause("cancelled")],
    },
  });
}

function lifecycleFilter(value: string): CommerceFilter {
  return brandedFilter(lifecycleClause(value));
}

function lifecycleClause(value: string): unknown {
  return {
    kind: "attribute",
    filter: {
      operator: "equals",
      attributeId: "lifecycle",
      value: { kind: "status", value },
    },
  };
}

function brandedFilter(filter: unknown): CommerceFilter {
  const query = checked({
    kind: "aggregation",
    source: {
      kind: "entity_type",
      entityTypeId: { origin: "system", typeId: "order" },
    },
    filter,
    aggregation: { kind: "count" },
  });
  if (query.kind !== "aggregation")
    throw new Error("merchant report filter must be an aggregation");
  return query.filter;
}

function checked(value: unknown): CommerceGraphQuery {
  assertCommerceGraphQueryWithLexicon(value);
  return value;
}

export type MerchantReportResult =
  | import("./product-sales-report").MerchantProductSalesResult
  | Readonly<{
      kind: "reported";
      name: MerchantReportName;
      metric: string;
      entityType: SystemCommerceEntityKind;
      window: MerchantReportWindow;
      unit: MerchantReportUnit;
      supportsDecision: string;
      value: number;
      population: readonly MerchantReportRecord[];
      populationTruncated: boolean;
      merchantRevision: unknown;
      provenance: readonly unknown[];
      freshness: readonly unknown[];
    }>
  | Readonly<{
      kind: "unavailable";
      name: MerchantReportName;
      metric: string;
      reason: string;
      dependency: string;
    }>;

export type MerchantReportRecord = Readonly<{
  entityType: string;
  entityId: string;
  revision: number;
  displayName: string | null;
}>;
