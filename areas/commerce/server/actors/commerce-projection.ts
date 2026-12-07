import type {
  CanonicalCommerceDelivery,
  CommerceCueFact,
  CommerceProjection,
  CommerceSource,
} from "@kiji-kinetics/commerce-contracts";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  assertRequiredColumns,
  runSchemaMigrations,
  type SchemaTransaction,
} from "@kiji-kinetics/actor-runtime/actors/schema-migrations";
import {
  COMMERCE_PROJECTION_SCHEMA_V16,
  execSchemaStatements,
} from "./commerce-schema-baseline";
import {
  createCommerceQuerySchema,
  refreshCommerceRelationsForOwner,
} from "./commerce-query-schema";
import { isNonNegativeInteger, parseJsonOrNull } from "@kiji-kinetics/std";
import type { CommerceObservationDisposition } from "@kiji-kinetics/commerce-control-api";
import {
  advanceCommerceProjectionWatermark,
  deleteProjection,
  deleteProjectionTombstone,
  insertCueFacts,
  insertDeliveryReceipt,
  insertObservationReceipt,
  isAppliedObservationOutcome,
  parseCueRows,
  readCuesForEvent,
  upsertProjection,
  upsertProjectionTombstone,
} from "./commerce-projection/cues";
import {
  PositionStockTracker,
  type InventoryStockChange,
} from "./commerce-projection/stock-changes";
import {
  invalidEvent,
  isReadLimit,
  sameRevisionContent,
  terminalLifecycleOrThrow,
} from "./commerce-projection/records";
import {
  inspectCanonicalDelivery,
  matchesCommerceSystemAuthority,
  parseCommerceCueFact,
  parseProjectionIdentity,
  readDeliveryReceipt,
  readObservationResultsForDelivery,
  readProjection,
  readProjectionTombstone,
  validateCommerceProjectionTables,
} from "./commerce-projection/validation";
import type {
  AppliedCommerceDeliveryResult,
  ApplyCommerceDeliveryInput,
  CommerceProjectionError,
  CommerceProjectionKind,
  CommerceSystemStorageAuthority,
  PendingCommerceCue,
} from "@kiji-kinetics/area-commerce-contract/server/commerce-projection";

export type {
  ApplyCommerceDeliveryInput,
  CommerceSystemStorageAuthority,
  PendingCommerceCue,
} from "@kiji-kinetics/area-commerce-contract/server/commerce-projection";

export type CommerceLowStockCueFact = {
  readonly kind: "inventory_low_stock";
  readonly stockPolicyId: string;
  readonly stockPolicyRevision: number;
  readonly crossingMovementId: string;
  readonly inventoryPositionId: string;
  readonly inventoryItemId: string;
  readonly merchantCode: string;
  readonly itemName: string;
  readonly available: Readonly<{ amount: number; scale: number; unit: string }>;
  readonly reorderPoint: Readonly<{
    amount: number;
    scale: number;
    unit: string;
  }>;
  readonly locationId: string;
};

export type CommerceCueFactForProjection =
  CommerceCueFact | CommerceLowStockCueFact;

export type ReadCurrentCommerceProjectionInput = {
  readonly organisationId: OrganisationId;
  readonly kind: CommerceProjectionKind;
  readonly canonicalId: string;
};

export type ProjectionIdentity = {
  readonly kind: CommerceProjectionKind;
  readonly canonicalId: string;
  readonly organisationId: string;
  readonly integrationAccountId: string;
  readonly source: CommerceSource;
  readonly revision: number;
  readonly occurredAt: string;
};

export type UpsertProjectionIdentity = ProjectionIdentity & {
  readonly lifecycle: string;
};

type InspectedCommerceUpsert = {
  readonly kind: "upsert";
  readonly observationId: string;
  readonly observationJson: string;
  readonly projection: CommerceProjection;
  readonly projectionJson: string;
  readonly identity: UpsertProjectionIdentity;
};

export type InspectedCommerceDelete = {
  readonly kind: "delete";
  readonly observationId: string;
  readonly observationJson: string;
  readonly provenanceJson: string;
  readonly identity: ProjectionIdentity;
};

export type InspectedCommerceObservation =
  InspectedCommerceUpsert | InspectedCommerceDelete;

export type InspectedCommerceDelivery = {
  readonly providerDeliveryId: string;
  readonly deliveryJson: string;
  readonly observations: readonly InspectedCommerceObservation[];
};

export type ProjectionRow = Record<string, SqlStorageValue> & {
  readonly projectionKind: string;
  readonly canonicalId: string;
  readonly integrationAccountId: string;
  readonly revision: number;
  readonly lifecycle: string;
  readonly projectionJson: string;
  readonly updatedAt: number;
  readonly validatedAt: number;
};

export type ProjectionTombstoneRow = Record<string, SqlStorageValue> & {
  readonly projectionKind: string;
  readonly canonicalId: string;
  readonly integrationAccountId: string;
  readonly revision: number;
  readonly provenanceJson: string;
  readonly updatedAt: number;
};

export type ReceiptRow = Record<string, SqlStorageValue> & {
  readonly eventId: string;
  readonly providerDeliveryId: string;
  readonly disposition: string;
  readonly projectionKind: string;
  readonly canonicalId: string;
  readonly revision: number;
  readonly deliveryCount: number;
  readonly commerceSystemKind: string;
  readonly commerceSystemRevision: number | null;
};

export type DeliveryReceiptRow = Record<string, SqlStorageValue> & {
  readonly providerDeliveryId: string;
  readonly deliveryJson: string;
  readonly deliveryCount: number;
  readonly commerceSystemKind: string;
  readonly commerceSystemRevision: number | null;
};

export type CueRow = Record<string, SqlStorageValue> & {
  readonly nativeId: string;
  readonly eventId: string;
  readonly integrationAccountId: string;
  readonly eventType: string;
  readonly eventJson: string;
  readonly state: string;
  readonly createdAt: number;
  readonly enqueuedAt: number | null;
};

export type FulfillmentKind =
  "shipping" | "pickup" | "local_delivery" | "immediate_handoff" | "on_premise";

/**
 * Version 17 records each completed sync once for its integration account,
 * not on every projection row, and records each cue whose queue message is
 * done, so that recovery stops sending it. Durable Object SQLite bills every
 * written row: the earlier per-row stamp rewrote the whole catalog each
 * minute.
 */
const COMMERCE_PROJECTION_SCHEMA_V17: readonly string[] = [
  `CREATE TABLE commerce_projection_sync (
      organisation_id TEXT NOT NULL,
      integration_account_id TEXT NOT NULL,
      validated_at INTEGER NOT NULL CHECK (validated_at >= 0),
      PRIMARY KEY (organisation_id, integration_account_id)
    )`,
  `CREATE TABLE commerce_cue_settlement (
      organisation_id TEXT NOT NULL,
      native_id TEXT NOT NULL,
      settled_at INTEGER NOT NULL CHECK (settled_at >= 0),
      PRIMARY KEY (organisation_id, native_id)
    )`,
];

const COMMERCE_SCHEMA_PLAN = {
  key: "commerce_projection",
  currentVersion: 17,
  preservedTables: [] as const,
  baseline: {
    version: 16,
    apply: (sql: SqlStorage) =>
      execSchemaStatements(sql, COMMERCE_PROJECTION_SCHEMA_V16),
    validate: validateCommerceProjectionTextFolds,
  },
  steps: [
    {
      version: 17,
      apply: (sql: SqlStorage) =>
        execSchemaStatements(sql, COMMERCE_PROJECTION_SCHEMA_V17),
      validate: (sql: SqlStorage) => {
        validateCommerceProjectionTextFolds(sql);
        assertRequiredColumns(sql, "commerce_projection_sync", [
          "organisation_id",
          "integration_account_id",
          "validated_at",
        ]);
        assertRequiredColumns(sql, "commerce_cue_settlement", [
          "organisation_id",
          "native_id",
          "settled_at",
        ]);
      },
    },
  ],
} as const;

const TERMINAL_LIFECYCLES = new Set(["delivered", "returned"]);

export function createCommerceProjectionSchema(sql: SqlStorage): void;

export function createCommerceProjectionSchema(
  sql: SqlStorage,
  transaction: SchemaTransaction,
): void;

export function createCommerceProjectionSchema(
  sql: SqlStorage,
  transaction?: SchemaTransaction,
): void {
  const execute = transaction ?? transactionFromSql(sql);
  runSchemaMigrations(sql, COMMERCE_SCHEMA_PLAN, execute);
  createCommerceQuerySchema(sql, execute);
}

function transactionFromSql(sql: SqlStorage): SchemaTransaction {
  if (
    !("transactionSync" in sql) ||
    typeof sql.transactionSync !== "function"
  ) {
    throw new Error("commerce_projection_schema_transaction_missing");
  }
  return sql.transactionSync.bind(sql);
}

export function parseCanonicalCommerceDelivery(
  raw: unknown,
): Result<CanonicalCommerceDelivery, CommerceProjectionError> {
  const parsed = inspectCanonicalDelivery(raw);
  if (!parsed.ok) {
    return parsed;
  }
  return { ok: true, value: raw as CanonicalCommerceDelivery };
}

export function parseCommerceCueFacts(
  raw: unknown,
): Result<readonly CommerceCueFact[], CommerceProjectionError> {
  if (!Array.isArray(raw)) {
    return invalidEvent("cueFacts");
  }
  const facts: CommerceCueFact[] = [];
  for (const value of raw) {
    const fact = parseCommerceCueFact(value);
    if (!fact.ok) {
      return fact;
    }
    facts.push(fact.value);
  }
  return { ok: true, value: facts };
}

/**
 * Applies one canonical delivery. When `stockChanges` is given, each applied
 * change of an inventory position's available stock is added to it, with the
 * stock before and after the change (Plan 24: the bake stock levels).
 */
export function applyCommerceDelivery(
  sql: SqlStorage,
  input: ApplyCommerceDeliveryInput,
  commerceSystem: CommerceSystemStorageAuthority,
  stockChanges?: InventoryStockChange[],
): Result<AppliedCommerceDeliveryResult, CommerceProjectionError> {
  if (!isNonNegativeInteger(input.processedAt)) {
    return invalidEvent("processedAt");
  }

  const parsed = inspectCanonicalDelivery(input.delivery);
  if (!parsed.ok) {
    return parsed;
  }
  if (
    !matchesCommerceSystemAuthority(
      parsed.value,
      commerceSystem,
      input.integrationAccountId,
    )
  ) {
    return { ok: false, error: { code: "commerce_system_authority_mismatch" } };
  }
  for (const observation of parsed.value.observations) {
    if (observation.identity.organisationId !== input.organisationId) {
      return {
        ok: false,
        error: { code: "commerce_event_organisation_mismatch" },
      };
    }
    if (
      observation.identity.integrationAccountId !== input.integrationAccountId
    ) {
      return {
        ok: false,
        error: { code: "commerce_event_integration_account_mismatch" },
      };
    }
  }
  const firstObservation = parsed.value.observations[0];
  if (firstObservation === undefined) {
    throw new Error("validated commerce delivery lost its observations");
  }
  if (firstObservation.kind === "delete" && input.cueFacts.length > 0) {
    return invalidEvent("cueFacts.delete");
  }

  const existingDelivery = readDeliveryReceipt(
    sql,
    input.organisationId,
    parsed.value.providerDeliveryId,
  );
  if (existingDelivery !== null) {
    if (existingDelivery.deliveryJson !== parsed.value.deliveryJson) {
      return { ok: false, error: { code: "commerce_delivery_conflict" } };
    }
    sql.exec(
      `UPDATE commerce_delivery_receipt
       SET delivery_count = delivery_count + 1,
           last_seen_at = MAX(last_seen_at, ?)
       WHERE organisation_id = ? AND provider_delivery_id = ?`,
      input.processedAt,
      input.organisationId,
      parsed.value.providerDeliveryId,
    );
    return {
      ok: true,
      value: {
        disposition: "duplicate",
        providerDeliveryId: parsed.value.providerDeliveryId,
        observations: readObservationResultsForDelivery(
          sql,
          input.organisationId,
          parsed.value.providerDeliveryId,
        ),
        pendingCues: readCuesForEvent(
          sql,
          input.organisationId,
          parsed.value.providerDeliveryId,
        ),
      },
    };
  }

  const outcomes: Array<{
    readonly parsed: InspectedCommerceObservation;
    readonly disposition: CommerceObservationDisposition;
  }> = [];
  const positions = new PositionStockTracker();
  for (const observation of parsed.value.observations) {
    const current = readProjection(
      sql,
      input.organisationId,
      observation.identity.kind,
      observation.identity.canonicalId,
    );
    const tombstone = readProjectionTombstone(
      sql,
      input.organisationId,
      observation.identity.kind,
      observation.identity.canonicalId,
    );
    const currentRevision = Math.max(
      current?.revision ?? 0,
      tombstone?.revision ?? 0,
    );
    if (observation.identity.revision < currentRevision) {
      outcomes.push({ parsed: observation, disposition: "out_of_order" });
      continue;
    }
    if (observation.identity.revision === currentRevision) {
      const replayMatches =
        observation.kind === "upsert"
          ? current !== null &&
            tombstone === null &&
            sameRevisionContent(
              current.projectionJson,
              observation.projectionJson,
              "upsert",
            )
          : current === null &&
            tombstone !== null &&
            sameRevisionContent(
              tombstone.provenanceJson,
              observation.provenanceJson,
              "delete",
            );
      if (!replayMatches) {
        return {
          ok: false,
          error: {
            code: "commerce_revision_conflict",
            projectionKind: observation.identity.kind,
            canonicalId: observation.identity.canonicalId,
            currentIntegrationAccountId:
              current?.integrationAccountId ??
              tombstone?.integrationAccountId ??
              "",
            receivedIntegrationAccountId:
              observation.identity.integrationAccountId,
            currentRevision,
            receivedRevision: observation.identity.revision,
          },
        };
      }
      outcomes.push({ parsed: observation, disposition: "duplicate" });
      continue;
    }
    if (
      observation.kind === "upsert" &&
      current !== null &&
      TERMINAL_LIFECYCLES.has(current.lifecycle) &&
      current.lifecycle !== observation.identity.lifecycle
    ) {
      return {
        ok: false,
        error: {
          code: "commerce_terminal_state_regression",
          currentLifecycle: terminalLifecycleOrThrow(current.lifecycle),
        },
      };
    }
    outcomes.push({ parsed: observation, disposition: "applied" });
    const change = positions.change(current, observation);
    if (change !== null) stockChanges?.push(change);
  }

  insertDeliveryReceipt(sql, input, parsed.value, commerceSystem);
  for (const outcome of outcomes) {
    if (outcome.disposition === "applied") {
      switch (outcome.parsed.kind) {
        case "upsert":
          upsertProjection(sql, input, outcome.parsed);
          deleteProjectionTombstone(
            sql,
            input.organisationId,
            outcome.parsed.identity,
          );
          break;
        case "delete":
          deleteProjection(sql, input.organisationId, outcome.parsed.identity);
          upsertProjectionTombstone(sql, input, outcome.parsed);
          break;
      }
    }
    insertObservationReceipt(
      sql,
      input,
      parsed.value.providerDeliveryId,
      outcome.parsed,
      outcome.disposition,
      commerceSystem,
    );
  }
  if (outcomes.some(isAppliedObservationOutcome)) {
    refreshCommerceRelationsForOwner(sql, input.integrationAccountId);
    advanceCommerceProjectionWatermark(sql, input);
  }
  // The low-stock rule reads the engine feed itself (low-stock-cues.ts).
  const cues =
    firstObservation.kind === "upsert"
      ? insertCueFacts(
          sql,
          {
            organisationId: input.organisationId,
            integrationAccountId: input.integrationAccountId,
            eventId: parsed.value.providerDeliveryId,
            occurredAt: firstObservation.identity.occurredAt,
            createdAt: input.processedAt,
          },
          input.cueFacts,
        )
      : [];

  return {
    ok: true,
    value: {
      disposition: "accepted",
      providerDeliveryId: parsed.value.providerDeliveryId,
      observations: outcomes.map(({ parsed: observation, disposition }) => ({
        disposition,
        observationId: observation.observationId,
        projectionKind: observation.identity.kind,
        canonicalId: observation.identity.canonicalId,
        revision: observation.identity.revision,
      })),
      pendingCues: cues,
    },
  };
}

export function readRecoverableCommerceCues(
  sql: SqlStorage,
  input: {
    readonly organisationId: OrganisationId;
    readonly limit: number;
    readonly retryBefore: number;
  },
): Result<readonly PendingCommerceCue[], CommerceProjectionError> {
  if (
    !isReadLimit(input.limit, 100) ||
    !isNonNegativeInteger(input.retryBefore)
  ) {
    return { ok: false, error: { code: "commerce_read_limit_invalid" } };
  }
  const rows = sql
    .exec<CueRow>(
      `SELECT native_id AS nativeId,
              event_id AS eventId,
              integration_account_id AS integrationAccountId,
              event_type AS eventType,
              event_json AS eventJson,
              state,
              created_at AS createdAt,
              enqueued_at AS enqueuedAt
       FROM commerce_cue_outbox o
       WHERE organisation_id = ?
         AND (state = 'pending' OR (state = 'enqueued' AND enqueued_at <= ?))
         AND NOT EXISTS (
           SELECT 1 FROM commerce_cue_settlement s
           WHERE s.organisation_id = o.organisation_id
             AND s.native_id = o.native_id
         )
       ORDER BY created_at, native_id
       LIMIT ?`,
      input.organisationId,
      input.retryBefore,
      input.limit,
    )
    .toArray();

  return parseCueRows(input.organisationId, rows);
}

export function readCurrentCommerceProjection(
  sql: SqlStorage,
  input: ReadCurrentCommerceProjectionInput,
): Result<CommerceProjection | null, CommerceProjectionError> {
  if (input.canonicalId.length === 0 || input.canonicalId.length > 256) {
    return { ok: false, error: { code: "commerce_read_query_invalid" } };
  }
  const row = readProjection(
    sql,
    input.organisationId,
    input.kind,
    input.canonicalId,
  );
  if (row === null) {
    return { ok: true, value: null };
  }
  const raw = parseJsonOrNull(row.projectionJson);
  const identity = parseProjectionIdentity(raw);
  if (!identity.ok) {
    return { ok: false, error: { code: "commerce_projection_corrupt" } };
  }
  if (
    identity.value.organisationId !== input.organisationId ||
    identity.value.kind !== input.kind ||
    identity.value.canonicalId !== input.canonicalId
  ) {
    return { ok: false, error: { code: "commerce_projection_corrupt" } };
  }
  return { ok: true, value: raw as CommerceProjection };
}

export function settleCommerceCues(
  sql: SqlStorage,
  input: {
    readonly organisationId: OrganisationId;
    readonly nativeIds: readonly string[];
    readonly settledAt: number;
  },
): Result<null, CommerceProjectionError> {
  if (!isNonNegativeInteger(input.settledAt)) {
    return invalidEvent("settledAt");
  }
  for (const nativeId of input.nativeIds) {
    if (nativeId.length === 0) {
      return invalidEvent("nativeIds");
    }
    sql.exec(
      `INSERT OR IGNORE INTO commerce_cue_settlement (
         organisation_id, native_id, settled_at
       ) VALUES (?, ?, ?)`,
      input.organisationId,
      nativeId,
      input.settledAt,
    );
  }
  return { ok: true, value: null };
}

export function markCommerceCuesEnqueued(
  sql: SqlStorage,
  input: {
    readonly organisationId: OrganisationId;
    readonly nativeIds: readonly string[];
    readonly enqueuedAt: number;
  },
): Result<null, CommerceProjectionError> {
  if (!isNonNegativeInteger(input.enqueuedAt)) {
    return invalidEvent("enqueuedAt");
  }
  for (const nativeId of input.nativeIds) {
    if (nativeId.length === 0) {
      return invalidEvent("nativeIds");
    }
    sql.exec(
      `UPDATE commerce_cue_outbox
       SET state = 'enqueued', enqueued_at = ?
       WHERE organisation_id = ? AND native_id = ?`,
      input.enqueuedAt,
      input.organisationId,
      nativeId,
    );
  }
  return { ok: true, value: null };
}

function validateCommerceProjectionTextFolds(sql: SqlStorage): void {
  validateCommerceProjectionTables(sql);
  assertRequiredColumns(sql, "commerce_projection", [
    "organisation_id",
    "projection_kind",
    "canonical_id",
  ]);
  const missing = sql
    .exec<Readonly<{ readonly count: number }>>(
      `SELECT COUNT(*) AS count
       FROM commerce_projection AS projection
       LEFT JOIN commerce_projection_relation_text AS relation_text
         ON relation_text.organisation_id = projection.organisation_id
        AND relation_text.projection_kind = projection.projection_kind
        AND relation_text.canonical_id = projection.canonical_id
      WHERE relation_text.organisation_id IS NULL`,
    )
    .toArray()[0]?.count;
  if (missing !== 0)
    throw new Error("commerce_projection_relation_text_missing");
  const orphaned = sql
    .exec<Readonly<{ readonly count: number }>>(
      `SELECT COUNT(*) AS count
       FROM commerce_projection_relation_text AS relation_text
       LEFT JOIN commerce_projection AS projection
        ON projection.organisation_id = relation_text.organisation_id
        AND projection.projection_kind = relation_text.projection_kind
        AND projection.canonical_id = relation_text.canonical_id
      WHERE projection.organisation_id IS NULL
         OR projection.integration_account_id <> relation_text.integration_account_id`,
    )
    .toArray()[0]?.count;
  if (orphaned !== 0)
    throw new Error("commerce_projection_relation_text_orphaned");
}

export function isFulfillmentKind(value: unknown): value is FulfillmentKind {
  return (
    value === "shipping" ||
    value === "pickup" ||
    value === "local_delivery" ||
    value === "immediate_handoff" ||
    value === "on_premise"
  );
}
