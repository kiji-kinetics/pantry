import { parseCommerceGraphQuery } from "@kiji-kinetics/commerce-client";
import type {
  CommerceEntityRef,
  CommerceEntityTypeId,
  CommerceFilter,
  CommerceGraphQuery,
  CommercePagination,
  CommerceTraversalLimits,
  CustomCommerceEntityRef,
  SystemCommerceEntityKind,
} from "@kiji-kinetics/commerce-contracts";
import { assertNever } from "@kiji-kinetics/std";
import type { CommerceCollectionSelectionInput } from "./api";

/** The graph queries of the commerce pages and of the reads of the agent. */

const TABLE_TRAVERSAL: CommerceTraversalLimits = {
  maxDepth: 0,
  resultLimit: 100,
};

const DOSSIER_TRAVERSAL: CommerceTraversalLimits = {
  maxDepth: 2,
  resultLimit: 20,
};

/**
 * The customer orders that a shop still has to pack, ship or hand over: not
 * fulfilled and not cancelled. One rule for the Today
 * page and for the agent.
 */
export function openOrdersPageQuery(
  pagination: CommercePagination,
): CommerceGraphQuery {
  return parseCommerceGraphQuery({
    kind: "entity_type_page",
    entityTypeId: systemEntityTypeId("order"),
    filter: {
      kind: "not",
      filter: {
        kind: "any",
        filters: [lifecycleFilter("fulfilled"), lifecycleFilter("cancelled")],
      },
    },
    sorts: [],
    pagination,
    traversal: TABLE_TRAVERSAL,
  });
}

export function entityTypePageQuery(
  typeId: SystemCommerceEntityKind,
  pagination: CommercePagination = { limit: 50, cursor: null },
): CommerceGraphQuery {
  return parseCommerceGraphQuery({
    kind: "entity_type_page",
    entityTypeId: systemEntityTypeId(typeId),
    filter: allFilter(),
    sorts: [],
    pagination,
    traversal: TABLE_TRAVERSAL,
  });
}

export function searchEntityTypeQuery(
  text: string,
  typeId: SystemCommerceEntityKind,
  pagination: CommercePagination = { limit: 50, cursor: null },
): CommerceGraphQuery {
  return parseCommerceGraphQuery({
    kind: "search",
    text,
    entityTypeId: systemEntityTypeId(typeId),
    pagination,
    traversal: TABLE_TRAVERSAL,
  });
}

export function entityDossierQuery(
  reference: CommerceEntityRef,
): CommerceGraphQuery {
  return relationshipTraversalQuery(reference);
}

export function commerceCollectionQuery(
  selection: CommerceCollectionSelectionInput,
  pagination: CommercePagination = { limit: 50, cursor: null },
): CommerceGraphQuery {
  switch (selection.kind) {
    case "commerce_list":
      return parseCommerceGraphQuery({
        kind: "commerce_list_page",
        listId: selection.listId,
        filter: allFilter(),
        sorts: [],
        pagination,
      });
    case "saved_commerce_view":
      return parseCommerceGraphQuery({
        kind: "saved_commerce_view",
        viewId: selection.viewId,
        pagination,
      });
    default:
      return assertNever(selection, "Unhandled commerce activity value");
  }
}

export function systemEntityRef(
  typeId: SystemCommerceEntityKind,
  entityId: string,
): CommerceEntityRef {
  const query = parseCommerceGraphQuery({
    kind: "entity_by_ref",
    reference: { origin: "system", typeId, entityId },
    traversal: { maxDepth: 0, resultLimit: 1 },
    filter: null,
  });
  if (query.kind !== "entity_by_ref")
    throw new Error("Commerce reference query changed shape.");
  return query.reference;
}

export function customEntityRef(
  typeId: string,
  entityId: string,
): CustomCommerceEntityRef {
  const query = parseCommerceGraphQuery({
    kind: "entity_by_ref",
    reference: { origin: "custom", typeId, entityId },
    traversal: { maxDepth: 0, resultLimit: 1 },
    filter: null,
  });
  if (query.kind !== "entity_by_ref" || query.reference.origin !== "custom") {
    throw new Error("Commerce custom reference query changed shape.");
  }
  return query.reference;
}

function relationshipTraversalQuery(
  seed: CommerceEntityRef,
): CommerceGraphQuery {
  return parseCommerceGraphQuery({
    kind: "relationship_traversal",
    seeds: [seed],
    relationshipDefinition: null,
    traversal: DOSSIER_TRAVERSAL,
    filter: null,
  });
}

function commerceAggregationQuery(
  typeId: SystemCommerceEntityKind,
  filter: CommerceFilter = allFilter(),
): CommerceGraphQuery {
  return parseCommerceGraphQuery({
    kind: "aggregation",
    source: { kind: "entity_type", entityTypeId: systemEntityTypeId(typeId) },
    filter,
    aggregation: { kind: "count" },
  });
}

/** The count of the shipments that a carrier reports as late or lost. */
export function delayedShipmentsQuery(): CommerceGraphQuery {
  return commerceAggregationQuery("shipment", delayedShipmentFilter());
}

/** The same shipments, one page of them. */
export function delayedShipmentsPageQuery(
  pagination: CommercePagination,
): CommerceGraphQuery {
  return parseCommerceGraphQuery({
    kind: "entity_type_page",
    entityTypeId: systemEntityTypeId("shipment"),
    filter: delayedShipmentFilter(),
    sorts: [],
    pagination,
    traversal: TABLE_TRAVERSAL,
  });
}

function delayedShipmentFilter(): CommerceFilter {
  return lifecycleFilter("delivery_exception");
}

function systemEntityTypeId(
  typeId: SystemCommerceEntityKind,
): CommerceEntityTypeId {
  return { origin: "system", typeId };
}

function allFilter(): CommerceFilter {
  return { kind: "all" };
}

function lifecycleFilter(
  value: "fulfilled" | "cancelled" | "delivery_exception",
): CommerceFilter {
  return attributeFilter("lifecycle", { kind: "status", value });
}

function attributeFilter(
  attributeId: string,
  value: Readonly<
    { kind: "boolean"; value: boolean } | { kind: "status"; value: string }
  >,
): CommerceFilter {
  const query = parseCommerceGraphQuery({
    kind: "aggregation",
    source: { kind: "entity_type", entityTypeId: systemEntityTypeId("order") },
    filter: {
      kind: "attribute",
      filter: { operator: "equals", attributeId, value },
    },
    aggregation: { kind: "count" },
  });
  if (query.kind !== "aggregation")
    throw new Error("Commerce aggregation filter changed shape.");
  return query.filter;
}
