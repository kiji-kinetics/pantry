import type {
  CommerceEntity,
  CommerceEntityRef,
  CommerceGraphQuery,
  CommerceGraphQueryResult,
  CommerceQueryCapabilityProfile,
  CommerceReadWatermark,
  CommerceRelationship,
} from "@kiji-kinetics/commerce-contracts";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { CommerceWasmError } from "@kiji-kinetics/area-commerce-contract/server/delivery-intake";
import { commerceBlotterSystemAttributeIds } from "../actors/commerce-query-schema";
import { buildCommerceGraphQueryPlanRequest } from "./planner";
import { planCommerceGraphQuery } from "../commerce-wasm";
import {
  enforceCommerceGraphReadAuthority,
  filterCommerceGraphSensitivity,
} from "./authority";
import type {
  CommerceGraphCapabilityMetadata,
  CommerceGraphPlannedSourceResult,
  CommerceGraphQueryReader,
  CommerceGraphReadAuthority,
  CommerceGraphReadInput,
  CommerceGraphRelationshipStepInput,
  CommerceGraphRelationshipStepResult,
  CommerceGraphSource as CommerceGraphQuerySource,
  CommerceGraphSourceQueryOptions,
} from "@kiji-kinetics/area-commerce-contract/server/graph-reads";
import type {
  CommerceGraphReaderError,
  CommerceGraphSourceError,
} from "@kiji-kinetics/area-commerce-contract/server/read-errors";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";

const SQLITE_TEXT_ENCODER = new TextEncoder();

/** A reader of the built-in engine: one source, the engine. */
type CommerceGraphReaderOptions = Readonly<{
  organisationId: string;
  merchantId: string;
  commerce: CommerceGraphCommerceSource;
}>;

export type CommerceGraphCommerceSource = CommerceGraphQuerySource &
  Readonly<{
    source: "commerce";
    readSnapshotRevision: NonNullable<
      CommerceGraphQuerySource["readSnapshotRevision"]
    >;
    readCapabilityMetadata?: (
      query: CommerceGraphQuery,
    ) => Promise<
      Result<CommerceGraphCapabilityMetadata, CommerceGraphSourceError>
    >;
    queryPlanned: (
      request: import("@kiji-kinetics/commerce-contracts").CommerceGraphQueryPlanRequest,
    ) => Promise<CommerceGraphPlannedSourceResult>;
    readRelationshipStep?: (
      input: CommerceGraphRelationshipStepInput,
      options?: CommerceGraphSourceQueryOptions,
    ) => Promise<CommerceGraphRelationshipStepResult>;
  }>;

/**
 * Composes the merchant extension source with the one selected system source.
 * Callers never choose an adapter or receive an authority-specific DTO.
 */
export class CommerceGraphReader implements CommerceGraphQueryReader {
  readonly #organisationId: string;
  readonly #merchantId: string;
  readonly #commerce: CommerceGraphCommerceSource;

  constructor(options: CommerceGraphReaderOptions) {
    this.#organisationId = options.organisationId;
    this.#merchantId = options.merchantId;
    this.#commerce = options.commerce;
  }

  async query(
    input: CommerceGraphReadInput,
  ): Promise<Result<CommerceGraphQueryResult, CommerceGraphReaderError>> {
    const authorized = enforceCommerceGraphReadAuthority({
      organisationId: this.#organisationId,
      query: input.query,
      authority: input.authority,
      now: input.now,
    });
    if (!authorized.ok) return authorized;
    const sourceOptions: CommerceGraphSourceQueryOptions = {
      sensitivityCeiling: input.authority.context.sensitivityCeiling,
    };
    if (input.query.kind === "relationship_traversal") {
      return this.#readRelationshipTraversal(
        input.query,
        input.authority,
        sourceOptions,
      );
    }
    const metadata = await this.#readCapabilityMetadata(input.query);
    if (!metadata.ok) return metadata;
    const result = await this.#readCommerceOwnedQuery(
      input.query,
      metadata.value,
    );
    if (!result.ok) return result;
    const allowedAttributes =
      input.query.kind === "commerce_context"
        ? input.query.allowedAttributeIds
        : undefined;
    return {
      ok: true,
      value: filterCommerceGraphSensitivity(
        result.value,
        input.authority,
        allowedAttributes,
      ),
    };
  }

  read(
    input: CommerceGraphReadInput,
  ): Promise<Result<CommerceGraphQueryResult, CommerceGraphReaderError>> {
    return this.query(input);
  }

  async #readRelationshipTraversal(
    query: Variant<CommerceGraphQuery, "relationship_traversal">,
    authority: CommerceGraphReadAuthority,
    options: CommerceGraphSourceQueryOptions,
  ): Promise<Result<CommerceGraphQueryResult, CommerceGraphReaderError>> {
    const metadata = await this.#readCapabilityMetadata(query);
    if (!metadata.ok) return metadata;
    const revision = metadata.value.merchantRevision;
    const watermark = metadata.value.watermark;
    const request = buildCommerceGraphQueryPlanRequest({
      query,
      organisationId: this.#organisationId,
      merchantId: this.#merchantId,
      watermark,
      capabilities: publicCommerceCapabilities(metadata.value.capabilities),
      projection: metadata.value.projection,
    });
    if (!request.ok)
      return {
        ok: false,
        error: { code: "commerce_query_surface_unsupported" },
      };
    const planned = planCommerceGraphQuery(request.value);
    if (!planned.ok) return sourceWasmFailure(planned.error.code);
    if (planned.value.kind === "cursor_mismatch") {
      return {
        ok: false,
        error: {
          code: "commerce_cursor_mismatch",
          reason: planned.value.reason,
        },
      };
    }
    if (planned.value.kind === "cursor_stale") {
      return staleReaderError(
        query,
        planned.value.expected,
        planned.value.received,
      );
    }
    if (planned.value.kind === "unsupported_query") {
      return {
        ok: false,
        error: {
          code: "commerce_query_unsupported",
          capability: planned.value.capability,
        },
      };
    }
    if (planned.value.kind === "invalid")
      return { ok: false, error: { code: "invalid_query" } };
    const plan = planned.value.plan;
    if (
      plan.operation.kind !== "relationship_traversal" ||
      plan.predicate.kind !== "all"
    ) {
      return {
        ok: false,
        error: {
          code: "commerce_query_unsupported",
          capability: { kind: "source_mapping" },
        },
      };
    }
    const seeds = [...plan.operation.seeds];
    const entities = new Map<string, CommerceEntity>();
    const relationships = new Map<string, CommerceRelationship>();
    let frontier = [...seeds];
    const limit = Number(plan.limit);
    const maxDepth = plan.operation.traversal.maxDepth;
    for (
      let depth = 0;
      depth <= maxDepth && frontier.length > 0 && entities.size < limit;
      depth += 1
    ) {
      const remaining = limit - entities.size;
      if (this.#commerce.readRelationshipStep === undefined) {
        return {
          ok: false,
          error: {
            code: "source_invalid",
            source: "commerce",
            message: "Relationship step source is unavailable",
          },
        };
      }
      const step = await this.#commerce.readRelationshipStep(
        { planRequest: request.value, plan, frontier, remaining },
        options,
      );
      if (!step.ok) return relationshipStepReaderFailure(query, step.error);
      const stepEntities = new Map<string, CommerceEntity>();
      for (const entity of step.value.entities) {
        const key = entityKey(entity.reference);
        const existing = stepEntities.get(key);
        stepEntities.set(
          key,
          existing === undefined ? entity : mergeEntity(existing, entity),
        );
      }
      const stepRelationships = new Map<string, CommerceRelationship>();
      for (const relationship of step.value.relationships) {
        const key = relationshipKey(relationship);
        if (!stepRelationships.has(key))
          stepRelationships.set(key, relationship);
      }
      const orderedStepEntities = [
        ...frontier.flatMap((reference) => {
          const key = entityKey(reference);
          const entry = stepEntities.get(key);
          return entry === undefined ? [] : [[key, entry] as const];
        }),
        ...[...stepEntities.entries()]
          .filter(
            ([key]) =>
              !frontier.some((reference) => entityKey(reference) === key),
          )
          .sort(compareKeyedEntries),
      ];
      for (const [key, entity] of orderedStepEntities) {
        if (entities.has(key)) continue;
        if (maxDepth === 0 && !seeds.some((seed) => entityKey(seed) === key))
          continue;
        if (entities.size >= limit) break;
        entities.set(key, entity);
      }
      const nextFrontier: CommerceEntityRef[] = [];
      for (const [key, relationship] of [...stepRelationships.entries()].sort(
        compareKeyedEntries,
      )) {
        if (maxDepth === 0) continue;
        const sourceKey = entityKey(relationship.source);
        const targetKey = entityKey(relationship.target);
        const next = frontier.some(
          (reference) => entityKey(reference) === sourceKey,
        )
          ? relationship.target
          : frontier.some((reference) => entityKey(reference) === targetKey)
            ? relationship.source
            : undefined;
        if (
          next !== undefined &&
          !entities.has(entityKey(next)) &&
          entities.size >= limit
        )
          continue;
        if (!entities.has(sourceKey) || !entities.has(targetKey)) continue;
        relationships.set(key, relationship);
        if (
          next !== undefined &&
          !frontier.some(
            (reference) => entityKey(reference) === entityKey(next),
          )
        ) {
          nextFrontier.push(next);
        }
      }
      frontier = [
        ...new Map(
          nextFrontier
            .sort(compareEntityReferences)
            .map((reference) => [entityKey(reference), reference]),
        ).values(),
      ];
      if (depth === maxDepth) break;
    }
    const result: CommerceGraphQueryResult = {
      merchantRevision: revision,
      entities: [...entities.values()],
      relationships: [...relationships.values()],
      listEntries: [],
      aggregations: [],
      nextCursor: null,
      provenance: [...entities.values()]
        .filter(
          (
            entity,
          ): entity is Extract<
            CommerceEntity,
            { reference: { origin: "system" } }
          > => entity.reference.origin === "system",
        )
        .map((entity) => entity.provenance),
      freshness: [...entities.values()]
        .filter(
          (
            entity,
          ): entity is Extract<
            CommerceEntity,
            { reference: { origin: "system" } }
          > => entity.reference.origin === "system",
        )
        .map((entity) => entity.freshness),
    };
    return {
      ok: true,
      value: filterCommerceGraphSensitivity(result, authority),
    };
  }

  async #readCapabilityMetadata(
    query: CommerceGraphQuery,
  ): Promise<
    Result<CommerceGraphCapabilityMetadata, CommerceGraphReaderError>
  > {
    if (this.#commerce.readCapabilityMetadata === undefined) {
      return {
        ok: false,
        error: {
          code: "source_invalid",
          source: "commerce",
          message: "Commerce capability metadata is unavailable",
        },
      };
    }
    const metadata = await this.#commerce.readCapabilityMetadata(query);
    if (
      !metadata.ok &&
      metadata.error.code === "commerce_query_surface_unsupported"
    ) {
      return {
        ok: false,
        error: { code: "commerce_query_surface_unsupported" },
      };
    }
    return metadata;
  }

  async #readCommerceOwnedQuery(
    query: CommerceGraphQuery,
    metadata: CommerceGraphCapabilityMetadata,
  ): Promise<Result<CommerceGraphQueryResult, CommerceGraphReaderError>> {
    const revision = metadata.merchantRevision;
    const watermark: CommerceReadWatermark = metadata.watermark;
    const request = buildCommerceGraphQueryPlanRequest({
      query,
      organisationId: this.#organisationId,
      merchantId: this.#merchantId,
      watermark,
      capabilities: publicCommerceCapabilities(metadata.capabilities),
      projection: metadata.projection,
    });
    if (!request.ok) {
      return request.error.code === "commerce_query_surface_unsupported"
        ? { ok: false, error: { code: "commerce_query_surface_unsupported" } }
        : sourceWasmFailure(request.error.code);
    }
    const response = await this.#commerce.queryPlanned(request.value);
    if (!response.ok) return response;
    if (response.value.kind === "cursor_mismatch") {
      return {
        ok: false,
        error: {
          code: "commerce_cursor_mismatch",
          reason: response.value.reason,
        },
      };
    }
    if (response.value.kind === "cursor_stale") {
      return staleReaderError(
        query,
        response.value.expected,
        response.value.received,
      );
    }
    if (response.value.kind === "unsupported_query") {
      return {
        ok: false,
        error: {
          code: "commerce_query_unsupported",
          capability: response.value.capability,
        },
      };
    }
    if (response.value.kind === "invalid")
      return { ok: false, error: { code: "invalid_query" } };
    const planned = response.value;
    if (
      planned.plan.watermark.kind !== "commerce_native" ||
      planned.plan.watermark.merchantRevision !== revision ||
      planned.merchantRevision !== revision ||
      planned.result.merchantRevision !== revision
    ) {
      return {
        ok: false,
        error: {
          code: "source_invalid",
          source: "commerce",
          message:
            "Commerce planned query revision does not match its accepted snapshot",
        },
      };
    }
    return { ok: true, value: planned.result };
  }
}

function sourceWasmFailure(
  code: CommerceWasmError["code"],
): Result<never, CommerceGraphReaderError> {
  return {
    ok: false,
    error: {
      code: "source_invalid",
      source: "commerce",
      message: `Lexicon planner failure: ${code}`,
    },
  };
}

function staleReaderError(
  query: CommerceGraphQuery,
  expected: CommerceReadWatermark,
  received: CommerceReadWatermark,
): Result<never, CommerceGraphReaderError> {
  switch (query.kind) {
    case "aggregation":
    case "commerce_context":
      return {
        ok: false,
        error: {
          code: "commerce_read_stale",
          expected,
          received,
          restart: true,
        },
      };
    case "entity_by_ref":
    case "entity_type_page":
    case "search":
    case "relationship_traversal":
    case "commerce_list_page":
    case "saved_commerce_view":
      return {
        ok: false,
        error: { code: "commerce_results_changed", expected, received },
      };
    default:
      return assertNever(query);
  }
}

function relationshipStepReaderFailure(
  query: CommerceGraphQuery,
  error: import("@kiji-kinetics/area-commerce-contract/server/graph-reads").CommerceGraphRelationshipStepError,
): Result<never, CommerceGraphReaderError> {
  switch (error.code) {
    case "source_unavailable":
    case "source_invalid":
      return { ok: false, error };
    case "commerce_query_surface_unsupported":
      return {
        ok: false,
        error: { code: "commerce_query_surface_unsupported" },
      };
    case "commerce_cursor_mismatch":
    case "commerce_query_unsupported":
    case "invalid_query":
      return { ok: false, error };
    case "commerce_cursor_stale":
      return staleReaderError(query, error.expected, error.received);
    default:
      return assertNever(error);
  }
}

function publicCommerceCapabilities(
  capabilities: CommerceQueryCapabilityProfile,
): CommerceQueryCapabilityProfile {
  switch (capabilities.kind) {
    case "system_mapped":
      return blotterSystemCapabilities(capabilities);
    case "saved_commerce_view":
      return {
        kind: "saved_commerce_view",
        viewId: capabilities.viewId,
        viewRevision: capabilities.viewRevision,
        filter: capabilities.filter,
        sorts: capabilities.sorts,
        source:
          capabilities.source.kind === "system_mapped"
            ? blotterSystemCapabilities(capabilities.source)
            : capabilities.source,
      };
    case "commerce_custom":
    case "commerce_list":
      return capabilities;
    default:
      return assertNever(capabilities);
  }
}

function blotterSystemCapabilities(
  capabilities: Variant<CommerceQueryCapabilityProfile, "system_mapped">,
): Variant<CommerceQueryCapabilityProfile, "system_mapped"> {
  const supported = commerceBlotterSystemAttributeIds(
    capabilities.systemEntityKind,
  );
  return {
    kind: "system_mapped",
    systemEntityKind: capabilities.systemEntityKind,
    systemSchemaRevision: capabilities.systemSchemaRevision,
    capability: {
      ...capabilities.capability,
      filterableAttributeIds:
        capabilities.capability.filterableAttributeIds.filter((attributeId) =>
          supported.includes(attributeId),
        ),
      sortableAttributeIds: capabilities.capability.sortableAttributeIds.filter(
        (attributeId) => supported.includes(attributeId),
      ),
    },
  };
}

function mergeAttributes(
  systemAttributes: readonly CommerceEntity["attributes"][number][],
  extensionAttributes: readonly CommerceEntity["attributes"][number][],
): CommerceEntity["attributes"] {
  const attributes = new Map<string, CommerceEntity["attributes"][number]>();
  for (const attribute of systemAttributes)
    attributes.set(attributeKey(attribute), attribute);
  for (const attribute of extensionAttributes) {
    if (attribute.scope.kind !== "merchant_extension") continue;
    if (!attributes.has(attributeKey(attribute)))
      attributes.set(attributeKey(attribute), attribute);
  }
  return [...attributes.values()];
}

function attributeKey(attribute: CommerceEntity["attributes"][number]): string {
  switch (attribute.scope.kind) {
    case "system":
    case "merchant_extension":
      return `${attribute.scope.kind}:${attribute.scope.entityTypeId}:${String(attribute.scope.schemaRevision)}:${String(attribute.definitionRevision)}:${String(attribute.attributeId)}`;
    case "custom":
      return `${attribute.scope.kind}:${attribute.scope.entityTypeId}:${String(attribute.scope.typeRevision)}:${String(attribute.definitionRevision)}:${String(attribute.attributeId)}`;
  }
}

function mergeEntity(
  left: CommerceEntity,
  right: CommerceEntity,
): CommerceEntity {
  return {
    ...left,
    attributes: mergeAttributes(left.attributes, right.attributes),
  };
}

function entityKey(reference: CommerceEntityRef): string {
  return `${reference.origin}:${reference.typeId}:${reference.entityId}`;
}

function relationshipKey(relationship: CommerceRelationship): string {
  return `${relationship.origin}:${relationship.relationshipId}`;
}

function compareKeyedEntries<T>(
  left: readonly [string, T],
  right: readonly [string, T],
): number {
  return compareSqliteText(left[0], right[0]);
}

function compareEntityReferences(
  left: CommerceEntityRef,
  right: CommerceEntityRef,
): number {
  return compareSqliteText(entityKey(left), entityKey(right));
}

function compareSqliteText(left: string, right: string): number {
  const leftBytes = SQLITE_TEXT_ENCODER.encode(left);
  const rightBytes = SQLITE_TEXT_ENCODER.encode(right);
  const sharedLength = Math.min(leftBytes.length, rightBytes.length);
  for (let index = 0; index < sharedLength; index += 1) {
    const difference = leftBytes[index]! - rightBytes[index]!;
    if (difference !== 0) return difference;
  }
  return leftBytes.length - rightBytes.length;
}
