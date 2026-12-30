import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { resolveOrganisationCommerceSystem } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import { PANTRY_FEED_CONSUMER_ID } from "@kiji-kinetics/commerce-contracts/records/pantry-app";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { createCommerceClient } from "./client";

const COMMERCE_SYNC_DELAYED_AFTER_MS = 15 * 60_000;

export type CommerceSystemSyncStatus =
  | Readonly<{ kind: "syncing" }>
  | Readonly<{ kind: "ready"; lastSyncedAt: number }>
  | Readonly<{ kind: "delayed"; lastSyncedAt: number }>;

export async function readCommerceSystemSyncStatus(
  input: Readonly<{
    env: Env;
    organisationId: OrganisationId;
    now: number;
  }>,
): Promise<Result<CommerceSystemSyncStatus, { readonly code: string }>> {
  const scope = await OrganisationExecutionScope.resolve(
    input.env,
    input.organisationId,
  );
  if (!scope.ok) return scope;
  const system = await resolveOrganisationCommerceSystem({
    db: scope.value.database,
    organisationId: input.organisationId,
  });
  if (!system.ok) return system;
  const client = createCommerceClient(input.env, undefined, {
    kind: "organisation",
    organisationId: String(input.organisationId),
  });
  if (client === null) return syncUnavailable();
  const merchantId = system.value.merchantId;
  const consumer = await client.readFeedConsumer(
    merchantId,
    PANTRY_FEED_CONSUMER_ID,
  );
  if (!consumer.ok) return syncUnavailable();
  const next = await client.readEvents(merchantId, {
    after: consumer.value.cursor,
    limit: 1,
  });
  if (!next.ok) return syncUnavailable();
  const waiting = next.value.events[0];
  if (waiting === undefined)
    return { ok: true, value: { kind: "ready", lastSyncedAt: input.now } };
  if (consumer.value.updatedAt === null)
    return { ok: true, value: { kind: "syncing" } };
  const lastSyncedAt = Date.parse(consumer.value.updatedAt);
  return {
    ok: true,
    value: {
      kind:
        input.now - Date.parse(waiting.occurredAt) >
        COMMERCE_SYNC_DELAYED_AFTER_MS
          ? "delayed"
          : "ready",
      lastSyncedAt,
    },
  };
}

function syncUnavailable(): Result<never, { readonly code: string }> {
  return { ok: false, error: { code: "commerce_system_sync_unavailable" } };
}

export async function commerceSystemReadiness(
  env: Env,
  organisationId: OrganisationId,
  now: number,
): Promise<"ready" | "syncing"> {
  const sync = await readCommerceSystemSyncStatus({ env, organisationId, now });
  return sync.ok && sync.value.kind === "ready" ? "ready" : "syncing";
}
