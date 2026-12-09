import {
  parseCommerceCueEvent,
  type CommerceCueEvent,
} from "@kiji-kinetics/agent/cues/engine";
import {
  assertRequiredColumns,
  runSchemaMigrations,
  type SchemaMigrationPlan,
  type SchemaTransaction,
} from "@kiji-kinetics/actor-runtime/actors/schema-migrations";
import {
  parseIntegrationAccountId,
  type IntegrationAccountId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { isNonNegativeInteger, parseJsonOrNull } from "@kiji-kinetics/std";

/**
 * The commerce cue outbox of the Organisation Actor (COM-01). The feed drain
 * records each low-stock fact of the engine feed here one time, sends it to
 * the cue queue, and sends it again until the queue settles it.
 */

/** A low-stock crossing of the engine feed (`low-stock-cues.ts`). */
export type CommerceLowStockCueFact = Readonly<{
  kind: "inventory_low_stock";
  stockPolicyId: string;
  stockPolicyRevision: number;
  crossingMovementId: string;
  inventoryPositionId: string;
  inventoryItemId: string;
  merchantCode: string;
  itemName: string;
  available: Readonly<{ amount: number; scale: number; unit: string }>;
  reorderPoint: Readonly<{ amount: number; scale: number; unit: string }>;
  locationId: string;
}>;

/** Where a set of cue facts comes from: one feed delivery. */
export type CommerceCueFactSource = Readonly<{
  organisationId: OrganisationId;
  integrationAccountId: IntegrationAccountId;
  /** The id of the feed delivery. */
  eventId: string;
  /** When the facts happened. */
  occurredAt: string;
  createdAt: number;
}>;

export type PendingCommerceCue = Readonly<{
  organisationId: OrganisationId;
  nativeId: string;
  eventId: string;
  integrationAccountId: IntegrationAccountId;
  event: CommerceCueEvent;
  state: "pending" | "enqueued";
  createdAt: number;
  enqueuedAt: number | null;
}>;

export type CommerceCueError =
  | Readonly<{ code: "commerce_cue_invalid"; field: string }>
  | Readonly<{ code: "commerce_cue_outbox_corrupt" }>;

type CueRow = Record<string, SqlStorageValue> & {
  readonly nativeId: string;
  readonly eventId: string;
  readonly integrationAccountId: string;
  readonly eventType: string;
  readonly eventJson: string;
  readonly state: string;
  readonly createdAt: number;
  readonly enqueuedAt: number | null;
};

/**
 * The tables of the read copy of commerce records that Refactor 19 step 5
 * removed: the projection and its receipts, the relations that the
 * Platform's query read, the lab's state and the Shopify locations. The views
 * go first, because they read the tables.
 */
const RETIRED_VIEWS = [
  "commerce_entity",
  "commerce_relationship_relation",
  "commerce_entity_attribute_relation",
] as const;
const RETIRED_TABLES = [
  "commerce_projection",
  "commerce_projection_tombstone",
  "commerce_projection_watermark",
  "commerce_projection_sync",
  "commerce_projection_relation_text",
  "commerce_event_receipt",
  "commerce_delivery_receipt",
  "commerce_lab_state",
  "commerce_relationship_relation_index",
  "commerce_entity_attribute_relation_index",
  "shopify_location_observation",
] as const;
const RETIRED_PLAN_KEYS = ["commerce_projection", "commerce_query"] as const;

/**
 * Version 1 is the outbox that the commerce projection kept before Refactor
 * 19 step 5. On an Actor from before, the same step drops the read copy and
 * the lab's column of the outbox, and it keeps every outbox row.
 */
const COMMERCE_CUE_SCHEMA_PLAN: SchemaMigrationPlan = {
  key: "commerce_cue",
  currentVersion: 1,
  preservedTables: ["commerce_cue_outbox", "commerce_cue_settlement"],
  baseline: {
    version: 1,
    apply: createCommerceCueSchemaVersionOne,
    validate: validateCommerceCueSchema,
  },
  steps: [],
};

export function createCommerceCueSchema(
  sql: SqlStorage,
  transaction: SchemaTransaction,
): void {
  runSchemaMigrations(sql, COMMERCE_CUE_SCHEMA_PLAN, transaction);
}

function createCommerceCueSchemaVersionOne(sql: SqlStorage): void {
  for (const view of RETIRED_VIEWS) sql.exec(`DROP VIEW IF EXISTS ${view}`);
  for (const table of RETIRED_TABLES)
    sql.exec(`DROP TABLE IF EXISTS ${table}`);
  for (const key of RETIRED_PLAN_KEYS) {
    sql.exec("DELETE FROM do_schema_meta WHERE key = ?", key);
    sql.exec("DELETE FROM do_schema_migration WHERE key = ?", key);
  }
  if (tableHasColumn(sql, "commerce_cue_outbox", "lab_run_id"))
    sql.exec("ALTER TABLE commerce_cue_outbox DROP COLUMN lab_run_id");
  sql.exec(`CREATE TABLE IF NOT EXISTS commerce_cue_outbox (
      organisation_id TEXT NOT NULL,
      native_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      integration_account_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      fact_json TEXT NOT NULL CHECK (json_valid(fact_json)),
      event_json TEXT NOT NULL CHECK (json_valid(event_json)),
      state TEXT NOT NULL CHECK (state IN ('pending', 'enqueued')),
      created_at INTEGER NOT NULL CHECK (created_at >= 0),
      enqueued_at INTEGER,
      PRIMARY KEY (organisation_id, native_id)
    )`);
  sql.exec(`CREATE TABLE IF NOT EXISTS commerce_cue_settlement (
      organisation_id TEXT NOT NULL,
      native_id TEXT NOT NULL,
      settled_at INTEGER NOT NULL CHECK (settled_at >= 0),
      PRIMARY KEY (organisation_id, native_id)
    )`);
  sql.exec(`CREATE INDEX IF NOT EXISTS commerce_cue_outbox_pending
    ON commerce_cue_outbox (organisation_id, state, created_at)`);
}

function validateCommerceCueSchema(sql: SqlStorage): void {
  assertRequiredColumns(sql, "commerce_cue_outbox", [
    "organisation_id",
    "native_id",
    "event_id",
    "integration_account_id",
    "event_type",
    "fact_json",
    "event_json",
    "state",
    "created_at",
    "enqueued_at",
  ]);
  assertRequiredColumns(sql, "commerce_cue_settlement", [
    "organisation_id",
    "native_id",
    "settled_at",
  ]);
}

function tableHasColumn(
  sql: SqlStorage,
  table: "commerce_cue_outbox",
  column: string,
): boolean {
  return sql
    .exec(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`, column)
    .toArray()
    .some(Boolean);
}

/**
 * Writes each fact to `commerce_cue_outbox` as `pending`, one time for each
 * native id, and answers the cues that it wrote now, for the caller to send.
 */
export function insertCueFacts(
  sql: SqlStorage,
  source: CommerceCueFactSource,
  facts: readonly CommerceLowStockCueFact[],
): readonly PendingCommerceCue[] {
  const cues: PendingCommerceCue[] = [];
  for (const fact of facts) {
    const event = lowStockCueEvent(source, fact);
    const inserted = sql.exec(
      `INSERT OR IGNORE INTO commerce_cue_outbox (
         organisation_id, native_id, event_id, integration_account_id,
         event_type, fact_json, event_json, state, created_at,
         enqueued_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL)`,
      source.organisationId,
      event.nativeId,
      source.eventId,
      source.integrationAccountId,
      event.eventType,
      JSON.stringify(fact),
      JSON.stringify(event),
      source.createdAt,
    );
    // A fact that is already in the outbox is sent again only by the sweep
    // of pending cues: a replayed delivery adds no message.
    if (inserted.rowsWritten === 0) continue;
    cues.push({
      organisationId: source.organisationId,
      nativeId: event.nativeId,
      eventId: source.eventId,
      integrationAccountId: source.integrationAccountId,
      event,
      state: "pending",
      createdAt: source.createdAt,
      enqueuedAt: null,
    });
  }
  return cues;
}

function lowStockCueEvent(
  source: CommerceCueFactSource,
  fact: CommerceLowStockCueFact,
): CommerceCueEvent {
  return {
    organisationId: source.organisationId,
    integrationAccountId: source.integrationAccountId,
    source: "commerce",
    nativeId: `commerce:inventory-low-stock:${fact.stockPolicyId}:${fact.stockPolicyRevision}:${fact.crossingMovementId}`,
    at: Date.parse(source.occurredAt),
    eventType: fact.kind,
    payload: {
      stockPolicyId: fact.stockPolicyId,
      stockPolicyRevision: fact.stockPolicyRevision,
      crossingMovementId: fact.crossingMovementId,
      inventoryPositionId: fact.inventoryPositionId,
      inventoryItemId: fact.inventoryItemId,
      merchantCode: fact.merchantCode,
      itemName: fact.itemName,
      available: fact.available,
      reorderPoint: fact.reorderPoint,
      locationId: fact.locationId,
    },
  };
}

/** The cues that wait for the queue, or that the queue has not settled in time. */
export function readRecoverableCommerceCues(
  sql: SqlStorage,
  input: Readonly<{
    organisationId: OrganisationId;
    limit: number;
    retryBefore: number;
  }>,
): Result<readonly PendingCommerceCue[], CommerceCueError> {
  if (
    !Number.isSafeInteger(input.limit) ||
    input.limit < 1 ||
    input.limit > 100
  )
    return cueInvalid("limit");
  if (!isNonNegativeInteger(input.retryBefore))
    return cueInvalid("retryBefore");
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

/** Records that the queue has each cue now. */
export function markCommerceCuesEnqueued(
  sql: SqlStorage,
  input: Readonly<{
    organisationId: OrganisationId;
    nativeIds: readonly string[];
    enqueuedAt: number;
  }>,
): Result<null, CommerceCueError> {
  if (!isNonNegativeInteger(input.enqueuedAt)) return cueInvalid("enqueuedAt");
  if (input.nativeIds.some(isEmpty)) return cueInvalid("nativeIds");
  for (const nativeId of input.nativeIds)
    sql.exec(
      `UPDATE commerce_cue_outbox
       SET state = 'enqueued', enqueued_at = ?
       WHERE organisation_id = ? AND native_id = ?`,
      input.enqueuedAt,
      input.organisationId,
      nativeId,
    );
  return { ok: true, value: null };
}

/** Records that the queue is done with each cue, so recovery stops sending it. */
export function settleCommerceCues(
  sql: SqlStorage,
  input: Readonly<{
    organisationId: OrganisationId;
    nativeIds: readonly string[];
    settledAt: number;
  }>,
): Result<null, CommerceCueError> {
  if (!isNonNegativeInteger(input.settledAt)) return cueInvalid("settledAt");
  if (input.nativeIds.some(isEmpty)) return cueInvalid("nativeIds");
  for (const nativeId of input.nativeIds)
    sql.exec(
      `INSERT OR IGNORE INTO commerce_cue_settlement (
         organisation_id, native_id, settled_at
       ) VALUES (?, ?, ?)`,
      input.organisationId,
      nativeId,
      input.settledAt,
    );
  return { ok: true, value: null };
}

function parseCueRows(
  organisationId: OrganisationId,
  rows: readonly CueRow[],
): Result<readonly PendingCommerceCue[], CommerceCueError> {
  const cues: PendingCommerceCue[] = [];
  for (const row of rows) {
    if (
      typeof row.nativeId !== "string" ||
      typeof row.eventId !== "string" ||
      typeof row.eventType !== "string" ||
      typeof row.eventJson !== "string"
    )
      return { ok: false, error: { code: "commerce_cue_outbox_corrupt" } };
    const integrationAccountId = parseIntegrationAccountId(
      row.integrationAccountId,
    );
    const event = parseCommerceCueEvent(parseJsonOrNull(row.eventJson));
    if (
      !integrationAccountId.ok ||
      integrationAccountId.value !== row.integrationAccountId ||
      !event.ok ||
      event.value.organisationId !== organisationId ||
      event.value.integrationAccountId !== integrationAccountId.value ||
      event.value.nativeId !== row.nativeId ||
      event.value.eventType !== row.eventType ||
      (row.state !== "pending" && row.state !== "enqueued") ||
      !isNonNegativeInteger(row.createdAt) ||
      (row.enqueuedAt !== null && !isNonNegativeInteger(row.enqueuedAt))
    )
      return { ok: false, error: { code: "commerce_cue_outbox_corrupt" } };
    cues.push({
      organisationId,
      nativeId: row.nativeId,
      eventId: row.eventId,
      integrationAccountId: integrationAccountId.value,
      event: event.value,
      state: row.state,
      createdAt: row.createdAt,
      enqueuedAt: row.enqueuedAt,
    });
  }
  return { ok: true, value: cues };
}

function cueInvalid(field: string): Result<never, CommerceCueError> {
  return { ok: false, error: { code: "commerce_cue_invalid", field } };
}

function isEmpty(value: string): boolean {
  return value.length === 0;
}
