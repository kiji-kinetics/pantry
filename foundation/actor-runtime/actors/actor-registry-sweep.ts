import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId, parseOrganisationId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import {
  configuredOrganisationDatabases,
  OrganisationExecutionScope,
} from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { reconcileOrganisationActorRegistry } from "./actor-registry-reconciliation";

const ACTOR_RESERVATION_STALE_MS = 15 * 60_000;

const ORGANISATION_PAGE = 50;

export async function runScheduledActorRegistryReconciliation(
  env: Env,
  now: number,
): Promise<void> {
  for (const database of configuredOrganisationDatabases(env)) {
    let organisations: readonly unknown[];
    try {
      organisations = await staleReservationOrganisations(database, now);
    } catch {
      traceWarn("actor_registry.reserved_sweep_read_failed", {
        requestId: newRequestId(),
      });
      continue;
    }
    for (const value of organisations) {
      if (typeof value !== "string") continue;
      const organisationId = parseOrganisationId(value);
      if (!organisationId.ok) continue;
      try {
        const scope = await OrganisationExecutionScope.resolve(
          env,
          organisationId.value,
        );
        if (!scope.ok || scope.value.database !== database) continue;
        const reconciled = await reconcileOrganisationActorRegistry({
          db: scope.value.database,
          namespaces: {
            organisation: env.ORGANISATION,
            session: env.SESSION,
            case: env.CASE,
            connector: env.CONNECTOR,
          },
          organisationId: organisationId.value,
          now,
          staleReservationAgeMs: ACTOR_RESERVATION_STALE_MS,
        });
        if (!reconciled.ok)
          traceWarn("actor_registry.reserved_sweep_refused", {
            requestId: newRequestId(),
            organisation_id: organisationId.value,
            error_code: reconciled.error.code,
          });
      } catch {
        traceWarn("actor_registry.reserved_sweep_failed", {
          requestId: newRequestId(),
          organisation_id: organisationId.value,
        });
      }
    }
  }
}

async function staleReservationOrganisations(
  database: OrganisationDatabase,
  now: number,
): Promise<readonly unknown[]> {
  const rows = await database
    .prepare(
      `SELECT DISTINCT organisation_id AS organisationId FROM durable_object_registry
       WHERE lifecycle_status = 'reserved' AND reserved_at <= ?
       ORDER BY organisation_id LIMIT ?`,
    )
    .bind(now - ACTOR_RESERVATION_STALE_MS, ORGANISATION_PAGE)
    .all<{ organisationId: unknown }>();
  return rows.results.map((row) => row.organisationId);
}
