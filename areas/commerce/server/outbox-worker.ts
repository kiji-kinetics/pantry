import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import {
  createCommerceClient,
  createCommerceEntityPlaneClient,
} from "@kiji-kinetics/area-commerce-contract/server/client";
import {
  configuredOrganisationDatabases,
  OrganisationExecutionScope,
} from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { PANTRY_FEED_CONSUMER_ID } from "@kiji-kinetics/commerce-contracts/records/pantry-app";
import type {
  CommerceAdminClient,
  CommerceAggregateObservationV1,
  CommerceClientResult,
  CommerceEventResourceV1,
  CommerceReceivedDeliveryV1,
} from "@kiji-kinetics/commerce-client";

import { requireActiveOrganisationActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { wakeDeclinedPaymentWatches } from "./declined-payments";
import type { PendingCommerceCue } from "./actors/commerce-cues";
import type { InventoryPositionStock } from "@kiji-kinetics/area-commerce-contract/server/stock-positions";
import { commerceCanonicalResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import type { CommerceOutboxReconcileResult } from "@kiji-kinetics/area-commerce-contract/server/delivery-intake";
import { resolveCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import {
  ensureCommerceWebhookSubscription,
  startCommerceWebhookRead,
} from "./webhooks";
import { resolveOrganisationCommerceSystemAuthority } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import {
  createCommerceEntityPlaneCueEvents,
  createCueQueueMessage,
  refreshCueSnapshot,
} from "@kiji-kinetics/agent/cues/engine";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type { OrganisationMenuBoardRpc } from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import type { OrganisationCommerceRpc } from "./actors/organisation/organisation-commerce";

type OutboxOrganisationActor = PlacedActorRpc &
  OrganisationCommerceRpc &
  Pick<OrganisationMenuBoardRpc, "signalMenuScreens">;
import {
  createCommerceOutboxReconcileQueueMessage,
  createCommerceOutboxSweepQueueMessage,
  type CommerceOutboxReconcileQueueMessage,
  type CommerceOutboxSweepQueueMessage,
} from "@kiji-kinetics/area-commerce-contract/server/queue-messages";
import { createBooksDayCloseQueueMessage } from "@kiji-kinetics/area-books-contract/server/day-close-queue";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import {
  sendTraced,
  traceWarn,
  type TraceLinkEnv,
} from "@kiji-kinetics/kernel/observability";
import {
  parseOrganisationId,
  parseIntegrationAccountId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import {
  createCommerceEd25519Verifier,
  verifyCommerceEngineDelivery,
} from "./provider";
import { touchesOrderQueue } from "./order-queue-events";
import { recordPaidReceipts } from "./paid-receipt";
import {
  lowStockCueFacts,
  readLowStockRules,
  stockDecreases,
  type LowStockRules,
} from "./low-stock-cues";
import { assertNever } from "@kiji-kinetics/std";
import { CUE_CLAIM_ABANDONED_AFTER_MS } from "@kiji-kinetics/agent/actors/cue-delivery.machine";

const COMMERCE_CUE_RESEND_AFTER_MS = CUE_CLAIM_ABANDONED_AFTER_MS + 5 * 60_000;
const SHOPS_PER_SWEEP = 50;

export async function runScheduledCommerceOutboxReconciliation(
  env: Env,
  now: number,
): Promise<readonly CommerceOutboxReconcileResult[]> {
  const results: CommerceOutboxReconcileResult[] = [];
  for (const databasePosition of configuredOrganisationDatabases(env).keys())
    results.push(
      ...(await sweepCommerceOutboxes({
        env,
        message: createCommerceOutboxSweepQueueMessage({
          requestId: newRequestId(),
          receivedAt: now,
          databasePosition,
          afterBindingId: null,
        }),
      })),
    );
  return results;
}

export async function sweepCommerceOutboxes({
  env,
  message: sweep,
}: Readonly<{
  env: Env;
  message: CommerceOutboxSweepQueueMessage;
}>): Promise<readonly CommerceOutboxReconcileResult[]> {
  const database = configuredOrganisationDatabases(env)[sweep.databasePosition];
  if (database === undefined) return [];
  const now = sweep.receivedAt;
  const results: CommerceOutboxReconcileResult[] = [];
  const rows = await database
    .withSession("first-primary")
    .prepare(
      `SELECT b.binding_id AS bindingId, b.organisation_id AS organisationId,
                b.integration_account_id AS integrationAccountId
         FROM commerce_merchant_binding b
         JOIN organisation t ON t.organisation_id = b.organisation_id AND t.status = 'active'
         JOIN organisation_commerce_system s ON s.organisation_id = b.organisation_id
           AND s.system_kind = 'builtin_commerce' AND s.commerce_binding_id = b.binding_id
         LEFT JOIN integration_account a ON a.integration_account_id = b.integration_account_id
           AND a.organisation_id = b.organisation_id
         WHERE b.binding_id > ? AND (a.integration_account_id IS NULL OR a.lifecycle = 'active')
         ORDER BY b.binding_id LIMIT ?`,
    )
    .bind(sweep.afterBindingId ?? "", SHOPS_PER_SWEEP)
    .all<Record<string, unknown>>();
  const last = rows.results.at(SHOPS_PER_SWEEP - 1)?.bindingId;
  if (typeof last === "string")
    await env.EVENT_Q.send(
      createCommerceOutboxSweepQueueMessage({
        ...sweep,
        requestId: newRequestId(),
        afterBindingId: last,
      }),
    );
  for (const row of rows.results) {
    if (
      typeof row.bindingId !== "string" ||
      typeof row.organisationId !== "string" ||
      typeof row.integrationAccountId !== "string"
    )
      throw new Error("Invalid Commerce binding identity");
    const organisationId = parseOrganisationId(row.organisationId);
    const integrationAccountId = parseIntegrationAccountId(
      row.integrationAccountId,
    );
    if (!organisationId.ok || !integrationAccountId.ok)
      throw new Error("Invalid Commerce binding scope");
    const execution = await OrganisationExecutionScope.resolve(
      env,
      organisationId.value,
    );
    if (execution.ok && execution.value.database !== database) continue;
    const message = createCommerceOutboxReconcileQueueMessage({
      requestId: newRequestId(),
      receivedAt: now,
      organisationId: organisationId.value,
      integrationAccountId: integrationAccountId.value,
    });
    await subscribeToCommerceWebhooks(env, database, message, now);
    try {
      const result = await reconcileCommerceOutbox({ env, message, now });
      results.push(result);
      if (result.kind !== "drained")
        traceWarn("commerce.scheduled_recovery_pending", {
          requestId: message.requestId,
          organisation_id: message.organisationId,
          code: result.code,
        });
    } catch {
      results.push({
        kind: "retry",
        deliveryId: null,
        code: "commerce_scheduled_reconciliation_failed",
      });
      traceWarn("commerce.scheduled_recovery_failed", {
        requestId: message.requestId,
        organisation_id: message.organisationId,
      });
    }
  }
  return results;
}

async function subscribeToCommerceWebhooks(
  env: Env,
  database: OrganisationDatabase,
  message: CommerceOutboxReconcileQueueMessage,
  now: number,
): Promise<void> {
  const binding = await resolveCommerceMerchantBinding({
    db: database,
    organisationId: message.organisationId,
    integrationAccountId: message.integrationAccountId,
  });
  if (!binding.ok) return;
  const client = createCommerceClient(env, undefined, {
    kind: "organisation",
    organisationId: String(message.organisationId),
  });
  if (client === null) return;
  try {
    await ensureCommerceWebhookSubscription({
      env,
      db: database,
      client,
      binding: binding.value,
      now,
      requestId: message.requestId,
    });
  } catch {
    traceWarn("commerce.webhook_subscription_failed", {
      requestId: message.requestId,
      organisation_id: message.organisationId,
    });
  }
}

export async function reconcileCommerceOutbox(
  input: Readonly<{
    env: Env;
    message: CommerceOutboxReconcileQueueMessage;
    fetcher?: typeof fetch;
    now?: number;
  }>,
): Promise<CommerceOutboxReconcileResult> {
  const execution = await OrganisationExecutionScope.resolve(
    input.env,
    input.message.organisationId,
  );
  if (!execution.ok) {
    return { kind: "retry", deliveryId: null, code: execution.error.code };
  }
  const scope = execution.value;
  const binding = await resolveCommerceMerchantBinding({
    db: scope.database,
    organisationId: input.message.organisationId,
    integrationAccountId: input.message.integrationAccountId,
  });
  if (!binding.ok)
    return { kind: "rejected", deliveryId: null, code: binding.error.code };
  const commerceAuthority = await resolveOrganisationCommerceSystemAuthority({
    db: scope.database,
    organisationId: input.message.organisationId,
  });
  const client = createCommerceClient(input.env, input.fetcher, {
    kind: "organisation",
    organisationId: String(input.message.organisationId),
  });
  if (client === null) {
    return {
      kind: "retry",
      deliveryId: null,
      code: "commerce_client_unconfigured",
    };
  }
  await startCommerceWebhookRead(scope.database, binding.value.bindingId);
  const pending = await readCommerceFeed(client, binding.value.merchantId);
  if (!pending.ok) {
    return {
      kind: "retry",
      deliveryId: null,
      code: `commerce_delivery_read_${pending.error.kind}`,
    };
  }
  const now = input.now ?? Date.now();
  const organisation =
    await requireActiveOrganisationActorAtPlacement<OutboxOrganisationActor>({
      env: input.env,
      organisationId: input.message.organisationId,
      placement: scope.placement,
      now,
    });
  try {
    await refreshCueSnapshot({
      db: scope.database,
      kv: input.env.POLICY_KV,
      organisationId: input.message.organisationId,
      now,
    });
  } catch {
    return {
      kind: "retry",
      deliveryId: null,
      code: "commerce_cue_snapshot_refresh_failed",
    };
  }
  const storedCues = await organisation.readRecoverableCommerceCues({
    organisationId: input.message.organisationId,
    limit: 100,
    retryBefore: Math.max(0, now - COMMERCE_CUE_RESEND_AFTER_MS),
  });
  if (!storedCues.ok) {
    return { kind: "retry", deliveryId: null, code: storedCues.error.code };
  }
  const recovered = await enqueueRecoverableCues({
    env: input.env,
    message: input.message,
    organisation,
    recoverableCues: storedCues.value.filter(
      (cue) => cue.integrationAccountId === input.message.integrationAccountId,
    ),
    enqueuedAt: now,
  });
  if (!recovered.ok) {
    return { kind: "retry", deliveryId: null, code: recovered.code };
  }
  if (
    !commerceAuthority.ok ||
    commerceAuthority.value.provider !== "commerce" ||
    commerceAuthority.value.integrationAccountId !==
      input.message.integrationAccountId
  ) {
    return {
      kind: "rejected",
      deliveryId: null,
      code: "commerce_system_mismatch",
    };
  }
  if (pending.value.length === 0)
    return { kind: "drained", acknowledged: 0, replayed: 0, rejected: 0 };
  const verifier = createCommerceEd25519Verifier({
    expectedKeyId: binding.value.deliverySigningKeyId,
    publicKey: binding.value.deliverySigningPublicKey,
  });

  let acknowledged = 0;
  let replayed = 0;
  let rejected = 0;
  const stockRules = lazyLowStockRules(client, binding.value.merchantId);
  let purchasingReconciled = false;
  for (const { delivery, cursor, resources } of pending.value) {
    const verified = await verifyCommerceEngineDelivery({
      delivery,
      organisationId: input.message.organisationId,
      merchantId: binding.value.merchantId,
      verifier,
    });
    if (!verified.ok) {
      traceWarn("commerce_outbox.delivery_rejected", {
        requestId: input.message.requestId,
        organisation_id: input.message.organisationId,
        delivery_id: delivery.deliveryId,
        code: verified.error,
      });
      const retired = await retireCommerceDelivery({
        client,
        cursor,
        organisationId: input.message.organisationId,
        merchantId: binding.value.merchantId,
        deliveryId: delivery.deliveryId,
        reason: verified.error,
        acknowledgedAt: new Date(now).toISOString(),
      });
      if (retired.kind === "retry") return retired;
      rejected += 1;
      continue;
    }
    if (verified.kind === "entity_plane") {
      const events = createCommerceEntityPlaneCueEvents({
        organisationId: input.message.organisationId,
        integrationAccountId: input.message.integrationAccountId,
        deliveryId: verified.admission.deliveryId,
        merchantId: verified.admission.merchantId,
        merchantRevision: verified.admission.merchantRevision,
        observedAt: verified.admission.observedAt,
        observations: verified.admission.observations,
        at: now,
      });
      for (const event of events) {
        try {
          await sendTraced(
            input.env,
            input.env.CUE_Q,
            createCueQueueMessage({
              requestId: input.message.requestId,
              receivedAt: input.message.receivedAt,
              event,
            }),
          );
        } catch {
          return {
            kind: "retry",
            deliveryId: delivery.deliveryId,
            code: "commerce_entity_plane_cue_enqueue_failed",
          };
        }
      }
    } else {
      const engineFacts = await recordEngineFacts({
        env: input.env,
        scope,
        organisation,
        message: input.message,
        delivery,
        merchantId: binding.value.merchantId,
        stockRules,
        now,
      });
      if (!engineFacts.ok)
        return {
          kind: "retry",
          deliveryId: delivery.deliveryId,
          code: engineFacts.code,
        };
      if (
        !purchasingReconciled &&
        verified.observations.some(affectsPurchasing)
      ) {
        const reconciled = await reconcilePurchasingAfterCommerceDelivery({
          env: input.env,
          fetcher: input.fetcher,
          organisationId: input.message.organisationId,
          merchantId: binding.value.merchantId,
        });
        if (!reconciled.ok) {
          return {
            kind: "retry",
            deliveryId: delivery.deliveryId,
            code: reconciled.code,
          };
        }
        purchasingReconciled = true;
      }
    }
    const closedDays = await enqueueClosedDays({
      env: input.env,
      message: input.message,
      resources,
      now,
    });
    if (!closedDays.ok)
      return {
        kind: "retry",
        deliveryId: delivery.deliveryId,
        code: "books_day_close_enqueue_failed",
      };
    const acknowledgement = await acknowledgeCommerceDelivery({
      client,
      cursor,
      organisationId: input.message.organisationId,
      merchantId: binding.value.merchantId,
      deliveryId: delivery.deliveryId,
      acknowledgedAt: new Date(now).toISOString(),
    });
    switch (acknowledgement.kind) {
      case "acknowledged":
        acknowledged += 1;
        break;
      case "already_acknowledged":
        replayed += 1;
        break;
      case "rejected":
      case "already_rejected":
        rejected += 1;
        break;
      case "retry":
        return acknowledgement;
      default:
        return assertNever(
          acknowledgement,
          "Unexpected Commerce outbox result",
        );
    }
  }
  await wakeDeclinedPaymentWatches({
    env: input.env,
    scope,
    client,
    merchantId: binding.value.merchantId,
    events: pending.value,
    now,
  });
  if (acknowledged > 0)
    await organisation
      .signalMenuScreens({
        organisationId: input.message.organisationId,
        ...(pending.value.some(({ resources }) => touchesOrderQueue(resources))
          ? { orderQueue: "orders" as const }
          : {}),
      })
      .catch(ignoreScreenSignalFailure);
  return { kind: "drained", acknowledged, replayed, rejected };
}

function ignoreScreenSignalFailure(): number {
  return 0;
}

function affectsPurchasing(
  observation: CommerceAggregateObservationV1,
): boolean {
  switch (observation.kind) {
    case "inventory_movement":
    case "inventory_position":
    case "stock_policy":
      return true;
    default:
      return false;
  }
}

async function reconcilePurchasingAfterCommerceDelivery(
  input: Readonly<{
    env: Env;
    fetcher: typeof fetch | undefined;
    organisationId: OrganisationId;
    merchantId: string;
  }>,
): Promise<Readonly<{ ok: true }> | Readonly<{ ok: false; code: string }>> {
  const client = createCommerceEntityPlaneClient(input.env, input.fetcher, {
    kind: "organisation",
    organisationId: String(input.organisationId),
  });
  if (client === null)
    return { ok: false, code: "commerce_purchasing_reconcile_unconfigured" };
  const reconciled = await client.reconcilePurchasing({
    organisationId: input.organisationId,
    merchantId: input.merchantId,
  });
  if (!reconciled.ok) {
    return {
      ok: false,
      code: `commerce_purchasing_reconcile_${reconciled.error.kind}`,
    };
  }
  if (
    reconciled.value.organisationId !== input.organisationId ||
    reconciled.value.merchantId !== input.merchantId
  ) {
    return {
      ok: false,
      code: "commerce_purchasing_reconcile_scope_mismatch",
    };
  }
  return { ok: true };
}

function lazyLowStockRules(
  client: CommerceAdminClient,
  merchantId: string,
): () => Promise<LowStockRules | null> {
  let rules: Promise<LowStockRules | null> | undefined;
  return () => (rules ??= readLowStockRules(client, merchantId));
}

async function enqueueClosedDays(
  input: Readonly<{
    env: Pick<Env, "EVENT_Q"> & TraceLinkEnv;
    message: CommerceOutboxReconcileQueueMessage;
    resources: readonly CommerceEventResourceV1[];
    now: number;
  }>,
): Promise<Readonly<{ ok: boolean }>> {
  for (const resource of input.resources) {
    if (resource.kind !== "shop_day_close") continue;
    try {
      await sendTraced(
        input.env,
        input.env.EVENT_Q,
        createBooksDayCloseQueueMessage({
          requestId: input.message.requestId,
          receivedAt: input.now,
          organisationId: input.message.organisationId,
          closeId: resource.id,
        }),
      );
    } catch {
      return { ok: false };
    }
  }
  return { ok: true };
}

async function recordEngineFacts(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    organisation: DurableObjectStub<OutboxOrganisationActor>;
    message: CommerceOutboxReconcileQueueMessage;
    delivery: CommerceReceivedDeliveryV1;
    merchantId: string;
    stockRules: () => Promise<LowStockRules | null>;
    now: number;
  }>,
): Promise<Readonly<{ ok: true }> | Readonly<{ ok: false; code: string }>> {
  if (stockDecreases(input.delivery).length > 0) {
    const rules = await input.stockRules();
    if (rules === null)
      return { ok: false, code: "commerce_stock_rules_unavailable" };
    const facts = lowStockCueFacts({
      delivery: input.delivery,
      rules,
      merchantId: input.merchantId,
    });
    if (facts.length > 0) {
      const recorded = await input.organisation.recordCommerceCues({
        source: {
          organisationId: input.message.organisationId,
          integrationAccountId: input.message.integrationAccountId,
          eventId: input.delivery.deliveryId,
          occurredAt: input.delivery.observedAt,
          createdAt: input.now,
        },
        facts,
      });
      if (!recorded.ok) return { ok: false, code: recorded.error.code };
      const sent = await enqueueRecoverableCues({
        env: input.env,
        message: input.message,
        organisation: input.organisation,
        recoverableCues: recorded.value,
        enqueuedAt: input.now,
      });
      if (!sent.ok) return sent;
    }
  }
  const positions = stockPositions(input.delivery, input.merchantId);
  if (positions.length > 0) {
    const followed = await input.organisation.followStockPositions({
      organisationId: input.message.organisationId,
      positions,
    });
    if (!followed.ok) return { ok: false, code: followed.error.code };
  }
  const receipts = await recordPaidReceipts({
    env: input.env,
    scope: input.scope,
    delivery: input.delivery,
    merchantId: input.merchantId,
    addressedAt: input.message.receivedAt,
    now: input.now,
  });
  return receipts.ok ? { ok: true } : { ok: false, code: receipts.error.code };
}

function stockPositions(
  delivery: CommerceReceivedDeliveryV1,
  merchantId: string,
): readonly InventoryPositionStock[] {
  const canonical = commerceCanonicalResourceId.bind(null, merchantId);
  const positions: InventoryPositionStock[] = [];
  for (const observation of delivery.observations)
    if (observation.kind === "inventory_position")
      positions.push({
        inventoryItemId: canonical(observation.resource.inventoryItemId),
        locationId: canonical(observation.resource.locationId),
        revision: observation.resource.revision,
        available: observation.resource.balance.available,
      });
  return positions;
}

async function enqueueRecoverableCues(
  input: Readonly<{
    env: Env;
    message: CommerceOutboxReconcileQueueMessage;
    organisation: DurableObjectStub<OutboxOrganisationActor>;
    recoverableCues: readonly PendingCommerceCue[];
    enqueuedAt: number;
  }>,
): Promise<Readonly<{ ok: true }> | Readonly<{ ok: false; code: string }>> {
  for (const cue of input.recoverableCues) {
    try {
      await sendTraced(
        input.env,
        input.env.CUE_Q,
        createCueQueueMessage({
          requestId: input.message.requestId,
          receivedAt: input.message.receivedAt,
          event: cue.event,
        }),
      );
    } catch {
      return { ok: false, code: "commerce_cue_enqueue_failed" };
    }
    const marked = await input.organisation.markCommerceCuesEnqueued({
      organisationId: input.message.organisationId,
      nativeIds: [cue.nativeId],
      enqueuedAt: input.enqueuedAt,
    });
    if (!marked.ok) return { ok: false, code: marked.error.code };
  }
  return { ok: true };
}

async function acknowledgeCommerceDelivery(
  input: Readonly<{
    client: CommerceAdminClient;
    cursor: string;
    organisationId: string;
    merchantId: string;
    deliveryId: string;
    acknowledgedAt: string;
    rejection?: Readonly<{ reason: string }>;
  }>,
): Promise<CommerceDeliveryAcknowledgementResult> {
  let outcome: Exclude<CommerceDeliveryAcknowledgementResult["kind"], "retry"> =
    "acknowledged";
  if (input.rejection !== undefined) {
    const rejected = await input.client.acknowledgeDelivery({
      schemaVersion: "commerce.acknowledge-commerce-delivery.v2",
      merchantId: input.merchantId,
      deliveryId: input.deliveryId,
      acknowledgedAt: input.acknowledgedAt,
      rejection: input.rejection,
    });
    if (!rejected.ok)
      return {
        kind: "retry",
        deliveryId: input.deliveryId,
        code: `commerce_delivery_ack_${rejected.error.kind}`,
      };
    outcome = rejected.value.outcome;
  }
  const advanced = await input.client.advanceFeedConsumer(
    input.merchantId,
    PANTRY_FEED_CONSUMER_ID,
    input.cursor,
  );
  if (
    advanced.ok &&
    outcome === "acknowledged" &&
    advanced.value.cursor !== input.cursor
  )
    outcome = "already_acknowledged";
  return advanced.ok
    ? { kind: outcome, deliveryId: input.deliveryId }
    : {
        kind: "retry",
        deliveryId: input.deliveryId,
        code:
          advanced.error.kind === "http"
            ? `commerce_feed_cursor_http_${advanced.error.status}`
            : `commerce_feed_cursor_${advanced.error.kind}`,
      };
}

const FEED_PAGE = 100;
const FEED_PAGES_PER_RUN = 10;

type FeedEvent = Readonly<{
  kind: string;
  occurredAt: string;
  delivery: CommerceReceivedDeliveryV1;
  cursor: string;
  resources: readonly CommerceEventResourceV1[];
}>;

async function readCommerceFeed(
  client: CommerceAdminClient,
  merchantId: string,
): Promise<CommerceClientResult<readonly FeedEvent[]>> {
  const consumer = await client.readFeedConsumer(
    merchantId,
    PANTRY_FEED_CONSUMER_ID,
  );
  if (!consumer.ok) return consumer;
  const events: FeedEvent[] = [];
  let after = consumer.value.cursor;
  for (let page = 0; page < FEED_PAGES_PER_RUN; page += 1) {
    const read = await client.readEvents(merchantId, {
      after,
      limit: FEED_PAGE,
    });
    if (!read.ok) return read;
    for (const event of read.value.events)
      events.push({
        kind: event.kind,
        occurredAt: event.occurredAt,
        delivery: event.delivery,
        cursor: event.cursor,
        resources: event.resources,
      });
    if (read.value.nextCursor === null || read.value.events.length < FEED_PAGE)
      break;
    after = read.value.nextCursor;
  }
  return { ok: true, value: events };
}

async function retireCommerceDelivery(
  input: Readonly<{
    client: CommerceAdminClient;
    cursor: string;
    organisationId: string;
    merchantId: string;
    deliveryId: string;
    reason: string;
    acknowledgedAt: string;
  }>,
): Promise<
  | Readonly<{ kind: "retired" }>
  | Readonly<{ kind: "retry"; deliveryId: string; code: string }>
> {
  const acknowledgement = await acknowledgeCommerceDelivery({
    client: input.client,
    cursor: input.cursor,
    organisationId: input.organisationId,
    merchantId: input.merchantId,
    deliveryId: input.deliveryId,
    acknowledgedAt: input.acknowledgedAt,
    rejection: { reason: input.reason },
  });
  return acknowledgement.kind === "retry"
    ? acknowledgement
    : { kind: "retired" };
}

type CommerceDeliveryAcknowledgementResult =
  | Readonly<{
      kind:
        | "acknowledged"
        | "already_acknowledged"
        | "rejected"
        | "already_rejected";
      deliveryId: string;
    }>
  | Readonly<{ kind: "retry"; deliveryId: string; code: string }>;
