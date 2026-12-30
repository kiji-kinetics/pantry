import type { GlobalDatabase } from "@kiji-kinetics/kernel/database-handles";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import {
  parseActorRegistryId,
  type ActorRegistryEntry,
} from "./actor-registry";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import { isNonEmptyString, isNonNegativeInteger } from "@kiji-kinetics/std";

type QuarantinedRegistryEntry = VariantBy<
  ActorRegistryEntry,
  "lifecycleStatus",
  "quarantined"
>;

export type ActorRelocationExclusion = Readonly<{
  sourceRegistryId: ActorRegistryEntry["registryId"];
  objectKind: ActorRegistryEntry["identity"]["objectKind"];
  logicalObjectId: string;
  quarantinedAt: number;
  quarantineReason: string;
  excludedAt: number;
}>;

export function isMovedRegistryEntry(entry: ActorRegistryEntry): boolean {
  return (
    entry.lifecycleStatus !== "retired" &&
    entry.lifecycleStatus !== "quarantined"
  );
}

function isQuarantinedRegistryEntry(
  entry: ActorRegistryEntry,
): entry is QuarantinedRegistryEntry {
  return entry.lifecycleStatus === "quarantined";
}

export function prepareRelocationExclusions(
  directory: GlobalDatabase,
  relocationId: string,
  entries: readonly ActorRegistryEntry[],
  now: number,
): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = [];
  for (const entry of entries) {
    if (!isQuarantinedRegistryEntry(entry)) continue;
    statements.push(
      directory
        .prepare(
          `INSERT OR IGNORE INTO state_object_relocation_exclusion (
             relocation_id, source_registry_id, object_kind, logical_object_id,
             quarantined_at, quarantine_reason, excluded_at
           ) SELECT ?, ?, ?, ?, ?, ?, ?
           WHERE EXISTS (SELECT 1 FROM state_object_relocation
             WHERE relocation_id = ? AND status IN ('reserved', 'frozen')
               AND source_quiesced_at IS NULL)`,
        )
        .bind(
          relocationId,
          entry.registryId,
          entry.identity.objectKind,
          entry.identity.logicalObjectId,
          entry.quarantinedAt,
          entry.quarantineReason,
          now,
          relocationId,
        ),
      directory
        .prepare(
          `DELETE FROM state_object_relocation_item
           WHERE relocation_id = ? AND source_registry_id = ? AND status = 'pending'
             AND EXISTS (SELECT 1 FROM state_object_relocation
               WHERE relocation_id = ? AND status IN ('reserved', 'frozen')
                 AND source_quiesced_at IS NULL)`,
        )
        .bind(relocationId, entry.registryId, relocationId),
    );
  }
  return statements;
}

type ExclusionRow = Readonly<Record<keyof ActorRelocationExclusion, unknown>>;

export async function readRelocationExclusions(
  directory: GlobalDatabase,
  relocationId: string,
): Promise<readonly ActorRelocationExclusion[] | null> {
  const rows = await directory
    .prepare(
      `SELECT source_registry_id AS sourceRegistryId, object_kind AS objectKind,
         logical_object_id AS logicalObjectId, quarantined_at AS quarantinedAt,
         quarantine_reason AS quarantineReason, excluded_at AS excludedAt
       FROM state_object_relocation_exclusion
       WHERE relocation_id = ?
       ORDER BY object_kind, logical_object_id`,
    )
    .bind(relocationId)
    .all<ExclusionRow>();
  const exclusions: ActorRelocationExclusion[] = [];
  for (const row of rows.results) {
    const registryId = parseActorRegistryId(row.sourceRegistryId);
    if (
      !registryId.ok ||
      !isActorObjectKind(row.objectKind) ||
      !isNonEmptyString(row.logicalObjectId) ||
      !isNonNegativeInteger(row.quarantinedAt) ||
      !isNonEmptyString(row.quarantineReason) ||
      !isNonNegativeInteger(row.excludedAt)
    )
      return null;
    exclusions.push({
      sourceRegistryId: registryId.value,
      objectKind: row.objectKind,
      logicalObjectId: row.logicalObjectId,
      quarantinedAt: row.quarantinedAt,
      quarantineReason: row.quarantineReason,
      excludedAt: row.excludedAt,
    });
  }
  return exclusions;
}

function isActorObjectKind(
  value: unknown,
): value is ActorRelocationExclusion["objectKind"] {
  return (
    value === "organisation" ||
    value === "session" ||
    value === "case" ||
    value === "connector"
  );
}

export function warnRelocationExclusions(
  organisationId: string,
  relocationId: string,
  entries: readonly ActorRegistryEntry[],
): void {
  for (const entry of entries) {
    if (!isQuarantinedRegistryEntry(entry)) continue;
    traceWarn("organisation.relocation_actor_excluded", {
      requestId: newRequestId(),
      organisation_id: organisationId,
      relocation_id: relocationId,
      object_kind: entry.identity.objectKind,
      quarantine_reason: entry.quarantineReason,
    });
  }
}
