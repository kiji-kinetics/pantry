import {
  parseCommerceCueEvent,
  type CommerceCueEvent,
} from "@kiji-kinetics/agent/cues/engine";
import {
  parseIntegrationAccountId,
  type IntegrationAccountId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { materializeCommerceRelationText } from "../commerce-query-schema";
import { isNonNegativeInteger, parseJsonOrNull } from "@kiji-kinetics/std";
import type { CommerceObservationDisposition } from "@kiji-kinetics/commerce-control-api";
import type {
  CommerceCueFactForProjection,
  CueRow,
  InspectedCommerceDelete,
  InspectedCommerceDelivery,
  InspectedCommerceObservation,
  ProjectionIdentity,
  UpsertProjectionIdentity,
} from "../commerce-projection";
import {
  isCueState,
  isNullableNonNegativeInteger,
  projectionBody,
} from "./records";
import type {
  ApplyCommerceDeliveryInput,
  CommerceProjectionError,
  CommerceSystemStorageAuthority,
  PendingCommerceCue,
} from "@kiji-kinetics/area-commerce-contract/server/commerce-projection";

export function upsertProjection(
  sql: SqlStorage,
  input: ApplyCommerceDeliveryInput,
  parsed: {
    readonly projectionJson: string;
    readonly identity: UpsertProjectionIdentity;
  },
): void {
  const body = projectionBody(parsed.projectionJson);
  if (body === null) {
    throw new Error("commerce_projection_relation_text_source_invalid");
  }
  const displayName = relationDisplayName(body, parsed.identity.canonicalId);
  const relationText = materializeCommerceRelationText(
    displayName,
    displayName,
  );
  if (!relationText.ok) {
    throw new Error(relationText.error.code);
  }
  sql.exec(
    `INSERT INTO commerce_projection (
       organisation_id, projection_kind, canonical_id, integration_account_id,
       revision, lifecycle, projection_json, updated_at, validated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (organisation_id, projection_kind, canonical_id) DO UPDATE SET
       integration_account_id = excluded.integration_account_id,
       revision = excluded.revision,
       lifecycle = excluded.lifecycle,
       projection_json = excluded.projection_json,
       updated_at = excluded.updated_at,
       validated_at = excluded.validated_at`,
    input.organisationId,
    parsed.identity.kind,
    parsed.identity.canonicalId,
    input.integrationAccountId,
    parsed.identity.revision,
    parsed.identity.lifecycle,
    parsed.projectionJson,
    input.processedAt,
    input.processedAt,
  );
  sql.exec(
    `INSERT INTO commerce_projection_relation_text (
       organisation_id, projection_kind, canonical_id, integration_account_id,
       display_name_folded, search_text_folded
     ) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (organisation_id, projection_kind, canonical_id) DO UPDATE SET
       integration_account_id = excluded.integration_account_id,
       display_name_folded = excluded.display_name_folded,
       search_text_folded = excluded.search_text_folded`,
    input.organisationId,
    parsed.identity.kind,
    parsed.identity.canonicalId,
    input.integrationAccountId,
    relationText.value.displayNameFolded,
    relationText.value.searchTextFolded,
  );
}

function relationDisplayName(
  projection: Record<string, unknown>,
  canonicalId: string,
): string {
  const title = projection.title;
  if (typeof title === "string" && title.length > 0) return title;
  const name = projection.name;
  if (typeof name === "string" && name.length > 0) return name;
  return canonicalId;
}

export function deleteProjection(
  sql: SqlStorage,
  organisationId: OrganisationId,
  identity: ProjectionIdentity,
): void {
  sql.exec(
    `DELETE FROM commerce_projection
     WHERE organisation_id = ? AND projection_kind = ? AND canonical_id = ?`,
    organisationId,
    identity.kind,
    identity.canonicalId,
  );
  sql.exec(
    `DELETE FROM commerce_projection_relation_text
     WHERE organisation_id = ? AND projection_kind = ? AND canonical_id = ?`,
    organisationId,
    identity.kind,
    identity.canonicalId,
  );
}

export function deleteProjectionTombstone(
  sql: SqlStorage,
  organisationId: OrganisationId,
  identity: ProjectionIdentity,
): void {
  sql.exec(
    `DELETE FROM commerce_projection_tombstone
     WHERE organisation_id = ? AND projection_kind = ? AND canonical_id = ?`,
    organisationId,
    identity.kind,
    identity.canonicalId,
  );
}

export function upsertProjectionTombstone(
  sql: SqlStorage,
  input: ApplyCommerceDeliveryInput,
  parsed: InspectedCommerceDelete,
): void {
  sql.exec(
    `INSERT INTO commerce_projection_tombstone (
       organisation_id, projection_kind, canonical_id, integration_account_id,
       revision, provenance_json, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (organisation_id, projection_kind, canonical_id) DO UPDATE SET
       integration_account_id = excluded.integration_account_id,
       revision = excluded.revision,
       provenance_json = excluded.provenance_json,
       updated_at = excluded.updated_at`,
    input.organisationId,
    parsed.identity.kind,
    parsed.identity.canonicalId,
    input.integrationAccountId,
    parsed.identity.revision,
    parsed.provenanceJson,
    input.processedAt,
  );
}

export function isAppliedObservationOutcome(
  outcome: Readonly<{ disposition: CommerceObservationDisposition }>,
): boolean {
  return outcome.disposition === "applied";
}

export function advanceCommerceProjectionWatermark(
  sql: SqlStorage,
  input: ApplyCommerceDeliveryInput,
): void {
  sql.exec(
    `INSERT INTO commerce_projection_watermark (
       organisation_id, integration_account_id, accepted_projection_sequence, updated_at
     ) VALUES (?, ?, 1, ?)
     ON CONFLICT (organisation_id, integration_account_id) DO UPDATE SET
       accepted_projection_sequence = accepted_projection_sequence + 1,
       updated_at = excluded.updated_at`,
    input.organisationId,
    input.integrationAccountId,
    input.processedAt,
  );
}

export function insertDeliveryReceipt(
  sql: SqlStorage,
  input: ApplyCommerceDeliveryInput,
  parsed: InspectedCommerceDelivery,
  commerceSystem: CommerceSystemStorageAuthority,
): void {
  sql.exec(
    `INSERT INTO commerce_delivery_receipt (
       organisation_id, provider_delivery_id, integration_account_id, delivery_json,
       processed_at, last_seen_at, delivery_count,
       commerce_system_kind, commerce_system_revision
     ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    input.organisationId,
    parsed.providerDeliveryId,
    input.integrationAccountId,
    parsed.deliveryJson,
    input.processedAt,
    input.processedAt,
    commerceSystem.kind,
    commerceSystem.revision,
  );
}

export function insertObservationReceipt(
  sql: SqlStorage,
  input: ApplyCommerceDeliveryInput,
  providerDeliveryId: string,
  parsed: InspectedCommerceObservation,
  disposition: CommerceObservationDisposition,
  commerceSystem: CommerceSystemStorageAuthority,
): void {
  sql.exec(
    `INSERT INTO commerce_event_receipt (
       organisation_id, event_id, integration_account_id, projection_kind,
       canonical_id, revision, disposition, event_json, occurred_at,
       processed_at, last_seen_at, delivery_count,
       provider_delivery_id, observation_index,
       commerce_system_kind, commerce_system_revision
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
    input.organisationId,
    parsed.observationId,
    input.integrationAccountId,
    parsed.identity.kind,
    parsed.identity.canonicalId,
    parsed.identity.revision,
    disposition,
    parsed.observationJson,
    parsed.identity.occurredAt,
    input.processedAt,
    input.processedAt,
    providerDeliveryId,
    input.delivery.observations.findIndex(
      (observation) => observation.observationId === parsed.observationId,
    ),
    commerceSystem.kind,
    commerceSystem.revision,
  );
}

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

/**
 * Writes each fact to `commerce_cue_outbox` as `pending`, one time for each
 * native id, and answers the cues that it wrote now, for the caller to send.
 */
export function insertCueFacts(
  sql: SqlStorage,
  source: CommerceCueFactSource,
  facts: readonly CommerceCueFactForProjection[],
): readonly PendingCommerceCue[] {
  const cues: PendingCommerceCue[] = [];
  for (const [index, fact] of facts.entries()) {
    const event = commerceCueEvent(source, fact, index);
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

function commerceCueEvent(
  source: CommerceCueFactSource,
  fact: CommerceCueFactForProjection,
  index: number,
): CommerceCueEvent {
  const nativeId =
    fact.kind === "inventory_low_stock"
      ? `commerce:inventory-low-stock:${fact.stockPolicyId}:${fact.stockPolicyRevision}:${fact.crossingMovementId}`
      : `commerce:${source.eventId}:${fact.kind}:${index + 1}`;
  const common = {
    organisationId: source.organisationId,
    integrationAccountId: source.integrationAccountId,
    source: "commerce" as const,
    nativeId,
    at: Date.parse(source.occurredAt),
  };

  switch (fact.kind) {
    case "payment_failed":
      return {
        ...common,
        eventType: fact.kind,
        payload: {
          orderId: fact.orderId,
          paymentId: fact.paymentId,
          amountMinor: fact.amountMinor,
          currency: fact.currency,
          reason: fact.reason,
        },
      };
    case "inventory_shortage":
      return {
        ...common,
        eventType: fact.kind,
        payload: {
          orderId: fact.orderId,
          sku: fact.sku,
          requested: fact.requested,
          available: fact.available,
          locationId: fact.locationId,
        },
      };
    case "inventory_low_stock":
      return {
        ...common,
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
    case "order_unshipped":
      return {
        ...common,
        eventType: fact.kind,
        payload: {
          orderId: fact.orderId,
          fulfillmentId: fact.fulfillmentId,
          expectedBy: Date.parse(fact.expectedBy),
        },
      };
    case "tracking_stalled":
      return {
        ...common,
        eventType: fact.kind,
        payload: {
          orderId: fact.orderId,
          shipmentId: fact.shipmentId,
          trackingNumber: fact.trackingNumber,
          lastEventAt: Date.parse(fact.lastEventAt),
        },
      };
    case "delivery_exception":
      return {
        ...common,
        eventType: fact.kind,
        payload: {
          orderId: fact.orderId,
          shipmentId: fact.shipmentId,
          trackingNumber: fact.trackingNumber,
          status: fact.status,
          reason: fact.reason,
        },
      };
    case "cancellation_refund_proposed":
      return {
        ...common,
        eventType: fact.kind,
        payload: {
          orderId: fact.orderId,
          paymentId: fact.paymentId,
          amountMinor: fact.amountMinor,
          currency: fact.currency,
          reason: fact.reason,
        },
      };
  }
}

export function readCuesForEvent(
  sql: SqlStorage,
  organisationId: OrganisationId,
  eventId: string,
): readonly PendingCommerceCue[] {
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
       FROM commerce_cue_outbox
       WHERE organisation_id = ? AND event_id = ?
       ORDER BY native_id`,
      organisationId,
      eventId,
    )
    .toArray();
  const parsed = parseCueRows(organisationId, rows);
  if (!parsed.ok) {
    throw new Error(parsed.error.code);
  }
  return parsed.value;
}

export function parseCueRows(
  organisationId: OrganisationId,
  rows: readonly CueRow[],
): Result<readonly PendingCommerceCue[], CommerceProjectionError> {
  const cues: PendingCommerceCue[] = [];
  for (const row of rows) {
    if (
      typeof row.nativeId !== "string" ||
      typeof row.eventId !== "string" ||
      typeof row.integrationAccountId !== "string" ||
      typeof row.eventType !== "string" ||
      typeof row.eventJson !== "string" ||
      typeof row.state !== "string"
    ) {
      return { ok: false, error: { code: "commerce_projection_corrupt" } };
    }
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
      !isCueState(row.state) ||
      !isNonNegativeInteger(row.createdAt) ||
      !isNullableNonNegativeInteger(row.enqueuedAt)
    ) {
      return { ok: false, error: { code: "commerce_projection_corrupt" } };
    }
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
