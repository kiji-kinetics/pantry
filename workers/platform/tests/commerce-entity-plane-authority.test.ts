import { describe, expect, it } from "vitest";
import {
  parseCommerceGraphQuery,
  parseCommerceGraphResponse,
  parseCommerceSnapshotRevision,
  parseEntityPlaneCapabilityMetadataResponse,
} from "@kiji-kinetics/commerce-client";

import {
  buildSavedSelectorCommerceReadAuthority,
  filterCommerceGraphSensitivity,
  type CommerceGraphReadAuthority,
} from "@kiji-kinetics/area-commerce/server/entity-plane/authority";
import {
  CommerceGraphReader,
  type CommerceGraphCommerceSource,
} from "@kiji-kinetics/area-commerce/server/entity-plane/graph-reader";
import { commerceGraphQueryProjection } from "@kiji-kinetics/area-commerce/server/entity-plane/planner";
import type {
  CommerceEntityTypeId,
  CommerceEntityRef,
  CommerceGraphQuery,
  CommerceGraphQueryResult,
  CommerceQueryCapabilityProfile,
  CommerceSensitivity,
  CommerceSnapshotRevision,
} from "@kiji-kinetics/commerce-contracts";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import { requireOrganisationId } from "./test-ids";

describe("commerce entity-plane authority", () => {
  it("rejects a value-revealing aggregation below the complete sensitivity ceiling before source execution", async () => {
    const organisationId = requireOrganisationId(
      "organisation_graph_aggregate_sensitivity",
    );
    // A sum reports an attribute value rather than a population size, so it
    // stays behind the complete ceiling even over system records.
    const query = parseCommerceGraphQuery({
      kind: "aggregation",
      source: {
        kind: "entity_type",
        entityTypeId: { origin: "system", typeId: "order" },
      },
      filter: { kind: "all" },
      aggregation: { kind: "sum", attributeId: "total_minor" },
    });
    let sourceReads = 0;
    const source: CommerceGraphCommerceSource = {
      ...commerceSourceStub(),
      readCapabilityMetadata: async () => {
        sourceReads += 1;
        return capabilityMetadata(query, merchantRevision(1));
      },
    };
    const reader = new CommerceGraphReader({
      organisationId,
      merchantId: "merchant_graph",
      commerce: source,
    });
    expect(
      await reader.query({
        query,
        authority: authority(
          organisationId,
          query,
          "2099-01-01T00:00:00.000Z",
          "internal",
        ),
        now: "2026-08-26T00:00:00.000Z",
      }),
    ).toEqual({ ok: false, error: { code: "sensitivity_denied" } });
    expect(sourceReads).toBe(0);
  });

  it("allows a plain count of system records under an internal ceiling", async () => {
    const organisationId = requireOrganisationId(
      "organisation_graph_aggregate_count",
    );
    // The same authority may already page through this population row by row,
    // so refusing to tell it how many rows there are hid nothing. A scheduled
    // brief needs exactly this.
    const query = parseCommerceGraphQuery({
      kind: "aggregation",
      source: {
        kind: "entity_type",
        entityTypeId: { origin: "system", typeId: "order" },
      },
      filter: {
        kind: "attribute",
        filter: {
          operator: "equals",
          attributeId: "lifecycle",
          value: { kind: "status", value: "open" },
        },
      },
      aggregation: { kind: "count" },
    });
    let sourceReads = 0;
    const source: CommerceGraphCommerceSource = {
      ...commerceSourceStub(),
      readCapabilityMetadata: async () => {
        sourceReads += 1;
        return capabilityMetadata(query, merchantRevision(1));
      },
    };
    const reader = new CommerceGraphReader({
      organisationId,
      merchantId: "merchant_graph",
      commerce: source,
    });
    const result = await reader.query({
      query,
      authority: authority(
        organisationId,
        query,
        "2099-01-01T00:00:00.000Z",
        "internal",
      ),
      now: "2026-08-26T00:00:00.000Z",
    });
    // The ceiling no longer refuses it; whatever the source says next is the
    // source's answer, not an authority refusal.
    expect(result.ok || result.error.code !== "sensitivity_denied").toBe(true);
    expect(sourceReads).toBeGreaterThan(0);
  });

  it("checks authority before touching a source", async () => {
    const organisationId = requireOrganisationId(
      "organisation_graph_authority",
    );
    const query = entityQuery("order_1");
    let reads = 0;
    const source: CommerceGraphCommerceSource = {
      ...commerceSourceStub(),
      readSnapshotRevision: async () => {
        reads += 1;
        return { ok: true, value: merchantRevision(1) };
      },
      readCapabilityMetadata: async (query) => {
        reads += 1;
        return capabilityMetadata(query, merchantRevision(1));
      },
      queryPlanned: async () => {
        reads += 1;
        return { ok: true, value: { kind: "invalid" } };
      },
    };
    const reader = new CommerceGraphReader({
      organisationId,
      merchantId: "merchant_graph",
      commerce: source,
    });
    const result = await reader.query({
      query,
      authority: authority(organisationId, query, new Date(1).toISOString()),
      now: new Date(2).toISOString(),
    });

    expect(result).toEqual({ ok: false, error: { code: "authority_expired" } });
    expect(reads).toBe(0);
  });

  it("filters over-ceiling custom entities after source traversal", () => {
    const authorityValue = authority(
      "organisation_graph_sensitivity",
      entityQuery("order_1"),
      "2099-01-01T00:00:00.000Z",
    );
    const result = parseCommerceGraphResponse({
      ...emptyResult().value,
      entities: [
        {
          reference: {
            origin: "custom",
            typeId: "trade_partner",
            entityId: "partner_1",
          },
          revision: 1,
          displayName: "Partner",
          attributes: [],
          typeRevision: 1,
          state: { state: "active" },
          sensitivity: "restricted",
        },
      ],
    });
    const filtered = filterCommerceGraphSensitivity(result, authorityValue);
    expect(filtered.entities).toHaveLength(0);
  });

  it("filters attributes by owner type and field sensitivity", () => {
    const authorityValue = authority(
      "organisation_graph_attribute_sensitivity",
      entityQuery("order_1"),
      "2099-01-01T00:00:00.000Z",
    );
    const result = parseCommerceGraphResponse({
      ...emptyResult().value,
      entities: [
        {
          reference: { origin: "system", typeId: "order", entityId: "order_1" },
          revision: 1,
          displayName: "Order",
          attributes: [
            {
              attributeId: "buyer",
              scope: {
                kind: "system",
                entityTypeId: "order",
                schemaRevision: 1,
              },
              definitionRevision: 1,
              sensitivity: "internal",
              value: { kind: "short_text", value: "Guest" },
            },
            {
              attributeId: "private_note",
              scope: {
                kind: "system",
                entityTypeId: "order",
                schemaRevision: 1,
              },
              definitionRevision: 1,
              sensitivity: "restricted",
              value: { kind: "short_text", value: "secret" },
            },
          ],
          provenance: {
            organisationId: "organisation_graph_attribute_sensitivity",
            integrationAccountId: "integration_commerce_graph",
            source: "commerce",
            resourceType: "commerce_order",
            resourceId: "order_1",
            revision: 1,
            occurredAt: "2026-08-25T00:00:00.000Z",
            observedAt: "2026-08-25T00:00:00.000Z",
          },
          freshness: {
            state: "current",
            observedAt: "2026-08-25T00:00:00.000Z",
          },
        },
      ],
    });

    const filtered = filterCommerceGraphSensitivity(result, authorityValue);
    expect(
      filtered.entities[0]?.attributes.map(
        (attribute) => attribute.attributeId,
      ),
    ).toEqual(["buyer"]);

    expect(() =>
      parseCommerceGraphResponse({
        ...emptyResult().value,
        entities: [
          {
            reference: {
              origin: "system",
              typeId: "order",
              entityId: "order_1",
            },
            revision: 1,
            displayName: "Order",
            attributes: [
              {
                attributeId: "wrong_owner",
                scope: {
                  kind: "system",
                  entityTypeId: "product",
                  schemaRevision: 1,
                },
                definitionRevision: 1,
                sensitivity: "public",
                value: { kind: "short_text", value: "leak" },
              },
            ],
            provenance: {
              organisationId: "organisation_graph_attribute_sensitivity",
              integrationAccountId: "integration_commerce_graph",
              source: "commerce",
              resourceType: "commerce_order",
              resourceId: "order_1",
              revision: 1,
              occurredAt: "2026-08-25T00:00:00.000Z",
              observedAt: "2026-08-25T00:00:00.000Z",
            },
            freshness: {
              state: "current",
              observedAt: "2026-08-25T00:00:00.000Z",
            },
          },
        ],
      }),
    ).toThrow(/attribute_definition_mismatch/u);
  });

  it("treats an explicit empty context allow-list as allow-none", () => {
    const authorityValue = authority(
      "organisation_graph_empty_attributes",
      entityQuery("order_1"),
      "2099-01-01T00:00:00.000Z",
    );
    const result = parseCommerceGraphResponse({
      ...emptyResult().value,
      entities: [
        {
          reference: { origin: "system", typeId: "order", entityId: "order_1" },
          revision: 1,
          displayName: "Order",
          attributes: [
            {
              attributeId: "buyer",
              scope: {
                kind: "system",
                entityTypeId: "order",
                schemaRevision: 1,
              },
              definitionRevision: 1,
              sensitivity: "internal",
              value: { kind: "short_text", value: "Guest" },
            },
          ],
          provenance: {
            organisationId: "organisation_graph_empty_attributes",
            integrationAccountId: "integration_commerce_graph",
            source: "commerce",
            resourceType: "commerce_order",
            resourceId: "order_1",
            revision: 1,
            occurredAt: "2026-08-25T00:00:00.000Z",
            observedAt: "2026-08-25T00:00:00.000Z",
          },
          freshness: {
            state: "current",
            observedAt: "2026-08-25T00:00:00.000Z",
          },
        },
      ],
    });

    expect(
      filterCommerceGraphSensitivity(result, authorityValue, []).entities[0]
        ?.attributes,
    ).toEqual([]);
  });

  it("keeps a validated hybrid custom/system relationship at its sensitivity ceiling", () => {
    const query = entityQuery("order_hybrid");
    const result = parseCommerceGraphResponse({
      ...emptyResult().value,
      entities: [
        {
          reference: {
            origin: "custom",
            typeId: "trade_partner",
            entityId: "partner_1",
          },
          revision: 1,
          displayName: "Partner",
          attributes: [],
          typeRevision: 1,
          state: { state: "active" },
          sensitivity: "internal",
        },
        systemOrderEntity("order_hybrid"),
      ],
      relationships: [
        {
          origin: "custom",
          relationshipId: "trade_partner_order",
          definition: {
            origin: "custom",
            definitionId: "trade_partner_order",
            revision: 1,
          },
          sensitivity: "internal",
          source: {
            origin: "custom",
            typeId: "trade_partner",
            entityId: "partner_1",
          },
          target: {
            origin: "system",
            typeId: "order",
            entityId: "order_hybrid",
          },
          revision: 1,
        },
      ],
    });

    expect(
      filterCommerceGraphSensitivity(
        result,
        authority(
          "organisation_graph_hybrid",
          query,
          "2099-01-01T00:00:00.000Z",
          "internal",
        ),
      ).relationships,
    ).toHaveLength(1);
    expect(
      filterCommerceGraphSensitivity(
        result,
        authority(
          "organisation_graph_hybrid",
          query,
          "2099-01-01T00:00:00.000Z",
          "public",
        ),
      ).relationships,
    ).toHaveLength(0);
  });

  it("bounds saved-selector entity authority to the selector query", async () => {
    const organisationId = requireOrganisationId("organisation_graph_selector");
    let sourceReads = 0;
    const source: CommerceGraphCommerceSource = {
      ...commerceSourceStub(),
      readCapabilityMetadata: async (query) => {
        sourceReads += 1;
        return capabilityMetadata(query, merchantRevision(1));
      },
      queryPlanned: async () => {
        sourceReads += 1;
        return { ok: true, value: { kind: "invalid" } };
      },
    };
    const reader = new CommerceGraphReader({
      organisationId,
      merchantId: "merchant_graph",
      commerce: source,
    });

    expect(
      await reader.query({
        query: entityQuery("order_2"),
        authority: authority(
          organisationId,
          entityQuery("order_1"),
          "2099-01-01T00:00:00.000Z",
        ),
        now: "2026-08-26T00:00:00.000Z",
      }),
    ).toEqual({ ok: false, error: { code: "authority_out_of_scope" } });
    expect(sourceReads).toBe(0);
  });

  it("resolves stale presentation pages and scan reads to distinct typed outcomes", async () => {
    const organisationId = requireOrganisationId(
      "organisation_graph_stale_operation",
    );
    const pageQuery = entityQuery("order_stale_presentation");
    const aggregationQuery = parseCommerceGraphQuery({
      kind: "aggregation",
      source: {
        kind: "entity_type",
        entityTypeId: { origin: "system", typeId: "order" },
      },
      filter: { kind: "all" },
      aggregation: { kind: "count" },
    });
    const stale = {
      kind: "cursor_stale" as const,
      expected: {
        kind: "commerce_native" as const,
        merchantRevision: merchantRevision(2),
      },
      received: {
        kind: "commerce_native" as const,
        merchantRevision: merchantRevision(1),
      },
    };
    const source: CommerceGraphCommerceSource = {
      source: "commerce",
      readSnapshotRevision: async () => ({
        ok: true,
        value: merchantRevision(2),
      }),
      readCapabilityMetadata: async (query) =>
        capabilityMetadata(query, merchantRevision(1)),
      queryPlanned: async () => ({ ok: true, value: stale }),
    };
    const reader = new CommerceGraphReader({
      organisationId,
      merchantId: "merchant_graph",
      commerce: source,
    });
    const presentation = await reader.query({
      query: pageQuery,
      authority: authority(
        organisationId,
        pageQuery,
        "2099-01-01T00:00:00.000Z",
      ),
      now: "2026-08-26T00:00:00.000Z",
    });
    const scan = await reader.query({
      query: aggregationQuery,
      authority: authority(
        organisationId,
        aggregationQuery,
        "2099-01-01T00:00:00.000Z",
        "restricted",
      ),
      now: "2026-08-26T00:00:00.000Z",
    });
    expect(presentation).toEqual({
      ok: false,
      error: {
        code: "commerce_results_changed",
        expected: stale.expected,
        received: stale.received,
      },
    });
    expect(scan).toEqual({
      ok: false,
      error: {
        code: "commerce_read_stale",
        expected: stale.expected,
        received: stale.received,
        restart: true,
      },
    });
  });

  it("plans and reads an all-custom initial dossier through Commerce", async () => {
    const organisationId = requireOrganisationId(
      "organisation_graph_custom_seed",
    );
    const seed = customGraphEntity(
      "trade_partner",
      "partner_seed",
      "Seed partner",
    );
    const document = customGraphEntity(
      "export_document",
      "document_seed",
      "Export document",
    );
    const query = parseCommerceGraphQuery({
      kind: "relationship_traversal",
      seeds: [seed.reference],
      relationshipDefinition: {
        origin: "custom",
        definitionId: "partner_export_document",
        revision: 1,
      },
      traversal: { maxDepth: 1, resultLimit: 10 },
      filter: null,
    });
    let steps = 0;
    const commerceEngine: CommerceGraphCommerceSource = {
      source: "commerce",
      readSnapshotRevision: async () => ({
        ok: true,
        value: merchantRevision(4),
      }),
      readCapabilityMetadata: async (query) =>
        capabilityMetadata(query, merchantRevision(4)),
      queryPlanned: async () => ({ ok: true, value: { kind: "invalid" } }),
      readRelationshipStep: async ({ frontier, planRequest }) => {
        expect(planRequest.capabilities.kind).toBe("commerce_custom");
        if (steps++ > 0) return { ok: true, value: emptyResult().value };
        expect(frontier).toEqual([seed.reference]);
        return {
          ok: true,
          value: hybridStepValue(
            4,
            [seed, document],
            [
              customGraphRelationship(
                "partner_export_document",
                seed.reference,
                document.reference,
              ),
            ],
          ),
        };
      },
    };
    const reader = new CommerceGraphReader({
      organisationId,
      merchantId: "merchant_graph",
      commerce: commerceEngine,
    });

    const result = await reader.query({
      query,
      authority: authority(organisationId, query, "2099-01-01T00:00:00.000Z"),
      now: "2026-08-26T00:00:00.000Z",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(
      result.value.entities.map((entity) => entity.reference.entityId),
    ).toEqual(["partner_seed", "document_seed"]);
    expect(
      result.value.relationships.map(
        (relationship) => relationship.relationshipId,
      ),
    ).toEqual(["partner_export_document"]);
  });
});

function entityQuery(entityId: string): CommerceGraphQuery {
  return parseCommerceGraphQuery({
    kind: "entity_by_ref",
    reference: { origin: "system", typeId: "order", entityId },
    traversal: { maxDepth: 0, resultLimit: 10 },
    filter: null,
  });
}

function authority(
  organisationId: string,
  query: CommerceGraphQuery,
  expiresAt: string,
  sensitivityCeiling: CommerceSensitivity = "internal",
): CommerceGraphReadAuthority {
  const built = buildSavedSelectorCommerceReadAuthority({
    organisationId,
    merchantId: "merchant_graph",
    principalId: "principal_graph",
    sensitivityCeiling,
    expiresAt,
    commandId: "request_graph",
    selectorId: "selector_graph",
    selectorRevision: 1,
    query,
  });
  if (!built.ok)
    throw new Error(`authority fixture is invalid: ${built.error.code}`);
  return built.value;
}

function commerceSourceStub(): CommerceGraphCommerceSource {
  return {
    source: "commerce",
    readSnapshotRevision: async () => ({
      ok: true as const,
      value: merchantRevision(1),
    }),
    readCapabilityMetadata: async (query) =>
      capabilityMetadata(query, merchantRevision(1)),
    queryPlanned: async () => ({ ok: true, value: { kind: "invalid" } }),
  };
}

function capabilityMetadata(
  query: CommerceGraphQuery,
  revision: CommerceSnapshotRevision,
) {
  return {
    ok: true as const,
    value: {
      organisationId: "organisation_graph",
      merchantId: "merchant_graph",
      merchantRevision: revision,
      watermark: {
        kind: "commerce_native" as const,
        merchantRevision: revision,
      },
      capabilities: capabilityProfile(query),
      projection: commerceGraphQueryProjection(query),
    },
  };
}

function capabilityProfile(
  query: CommerceGraphQuery,
): CommerceQueryCapabilityProfile {
  switch (query.kind) {
    case "entity_by_ref":
      return profileForEntityType(query.reference);
    case "entity_type_page":
    case "search":
      if (query.entityTypeId === null)
        throw new Error("authority fixture requires an entity type");
      return profileForEntityType(query.entityTypeId);
    case "relationship_traversal": {
      const seed = query.seeds[0];
      if (
        seed === undefined ||
        query.seeds.some(
          (candidate) =>
            candidate.origin !== seed.origin ||
            candidate.typeId !== seed.typeId,
        )
      ) {
        throw new Error(
          "authority fixture requires uniform relationship seeds",
        );
      }
      return profileForEntityType(seed);
    }
    case "commerce_list_page":
      return parseCapabilityProfile({
        kind: "commerce_list",
        listId: query.listId,
        listRevision: 1,
        capability: emptyCapabilityMatrix(),
      });
    case "saved_commerce_view":
      return parseCapabilityProfile({
        kind: "saved_commerce_view",
        viewId: query.viewId,
        viewRevision: 1,
        source: capabilitySourceForEntityType({
          origin: "system",
          typeId: "order",
        }),
        filter: { kind: "all" },
        sorts: [],
      });
    case "aggregation":
      return query.source.kind === "commerce_list"
        ? parseCapabilityProfile({
            kind: "commerce_list",
            listId: query.source.listId,
            listRevision: 1,
            capability: emptyCapabilityMatrix(),
          })
        : profileForEntityType(query.source.entityTypeId);
    case "commerce_context":
      if (query.selection.kind === "entity_seeds") {
        const seed = query.selection.seeds[0];
        const entityType: CommerceEntityTypeId =
          seed === undefined
            ? { origin: "system", typeId: "order" }
            : seed.origin === "system"
              ? { origin: "system", typeId: seed.typeId }
              : { origin: "custom", typeId: seed.typeId };
        return profileForEntityType(entityType);
      }
      return capabilityProfile(query.selection.selector.query);
    default:
      return assertNever(query, "Unexpected authority query fixture");
  }
}

function profileForEntityType(
  entityType: CommerceEntityTypeId,
): CommerceQueryCapabilityProfile {
  const capabilities =
    entityType.origin === "system"
      ? {
          kind: "system_mapped",
          systemEntityKind: entityType.typeId,
          systemSchemaRevision: 1,
          capability: emptyCapabilityMatrix(),
        }
      : {
          kind: "commerce_custom",
          entityTypeId: entityType.typeId,
          publishedRevision: 1,
          capability: emptyCapabilityMatrix(),
        };
  return parseEntityPlaneCapabilityMetadataResponse({
    kind: "capability_metadata",
    organisationId: "organisation_graph",
    merchantId: "merchant_graph",
    merchantRevision: 1,
    watermark: { kind: "commerce_native", merchantRevision: 1 },
    capabilities,
    projection: commerceGraphQueryProjection(
      entityQuery("order_projection_fixture"),
    ),
  }).capabilities;
}

function capabilitySourceForEntityType(
  entityType: CommerceEntityTypeId,
): Variant<CommerceQueryCapabilityProfile, "saved_commerce_view">["source"] {
  const profile = profileForEntityType(entityType);
  if (
    profile.kind === "system_mapped" ||
    profile.kind === "commerce_custom" ||
    profile.kind === "commerce_list"
  )
    return profile;
  throw new Error("authority fixture produced an invalid saved-view source");
}

function parseCapabilityProfile(
  capabilities: unknown,
): CommerceQueryCapabilityProfile {
  return parseEntityPlaneCapabilityMetadataResponse({
    kind: "capability_metadata",
    organisationId: "organisation_graph",
    merchantId: "merchant_graph",
    merchantRevision: 1,
    watermark: { kind: "commerce_native", merchantRevision: 1 },
    capabilities,
    projection: commerceGraphQueryProjection(
      entityQuery("order_projection_fixture"),
    ),
  }).capabilities;
}

function emptyCapabilityMatrix() {
  return {
    filterableAttributeIds: [],
    sortableAttributeIds: [],
    aggregation: { kind: "count_only" as const },
  };
}

function emptyResult(): { ok: true; value: CommerceGraphQueryResult } {
  return {
    ok: true,
    value: parseCommerceGraphResponse({
      merchantRevision: 1,
      entities: [],
      relationships: [],
      listEntries: [],
      aggregations: [],
      nextCursor: null,
      provenance: [],
      freshness: [],
    }),
  };
}

function merchantRevision(value: number): CommerceSnapshotRevision {
  if (!Number.isSafeInteger(value) || value < 1)
    throw new Error("invalid merchant revision fixture");
  return parseCommerceSnapshotRevision(value, "merchantRevision");
}

function systemOrderEntity(
  entityId: string,
): CommerceGraphQueryResult["entities"][number] {
  return (
    parseCommerceGraphResponse({
      ...emptyResult().value,
      entities: [
        {
          reference: { origin: "system", typeId: "order", entityId },
          revision: 1,
          displayName: "Order",
          attributes: [],
          provenance: {
            organisationId: "organisation_graph_sidecar",
            integrationAccountId: "integration_commerce_graph",
            source: "commerce",
            resourceType: "commerce_order",
            resourceId: entityId,
            revision: 1,
            occurredAt: "2026-08-25T00:00:00.000Z",
            observedAt: "2026-08-25T00:00:00.000Z",
          },
          freshness: {
            state: "current",
            observedAt: "2026-08-25T00:00:00.000Z",
          },
        },
      ],
    }).entities[0] ??
    (() => {
      throw new Error("missing order entity fixture");
    })()
  );
}

function customGraphEntity(
  typeId: string,
  entityId: string,
  displayName: string,
): CommerceGraphQueryResult["entities"][number] {
  return (
    parseCommerceGraphResponse({
      ...emptyResult().value,
      entities: [
        {
          reference: { origin: "custom", typeId, entityId },
          revision: 1,
          displayName,
          attributes: [],
          typeRevision: 1,
          state: { state: "active" },
          sensitivity: "internal",
        },
      ],
    }).entities[0] ??
    (() => {
      throw new Error("missing custom entity fixture");
    })()
  );
}

function customGraphRelationship(
  relationshipId: string,
  source: CommerceEntityRef,
  target: CommerceEntityRef,
): CommerceGraphQueryResult["relationships"][number] {
  return (
    parseCommerceGraphResponse({
      ...emptyResult().value,
      relationships: [
        {
          origin: "custom",
          relationshipId,
          definition: {
            origin: "custom",
            definitionId: relationshipId,
            revision: 1,
          },
          sensitivity: "internal",
          source,
          target,
          revision: 1,
        },
      ],
    }).relationships[0] ??
    (() => {
      throw new Error("missing relationship fixture");
    })()
  );
}

function hybridStepValue(
  merchantRevisionValue: number,
  entities: readonly CommerceGraphQueryResult["entities"][number][],
  relationships: readonly CommerceGraphQueryResult["relationships"][number][],
): CommerceGraphQueryResult {
  return {
    merchantRevision: merchantRevision(merchantRevisionValue),
    entities: [...entities],
    relationships: [...relationships],
    listEntries: [],
    aggregations: [],
    nextCursor: null,
    provenance: [],
    freshness: [],
  };
}
