import { createCommerceOutboxReconcileQueueMessage } from "@kiji-kinetics/area-commerce-contract/server/queue-messages";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  newRequestId,
  type IntegrationAccountId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import {
  sendTraced,
  traceWarn,
  type TraceLinkEnv,
} from "@kiji-kinetics/kernel/observability";

/**
 * Asks for one read of the engine's feed after a change in Commerce, so that
 * the projections and the open pages follow at once. The engine's own outbox
 * is durable: a scheduled recovery drains it when this message is lost.
 */
export async function queueCommerceFeed(
  env: Pick<Env, "EVENT_Q"> & TraceLinkEnv,
  shop: Readonly<{
    organisationId: OrganisationId;
    integrationAccountId: IntegrationAccountId;
  }>,
): Promise<void> {
  const message = createCommerceOutboxReconcileQueueMessage({
    requestId: newRequestId(),
    receivedAt: Date.now(),
    ...shop,
  });
  try {
    await sendTraced(env, env.EVENT_Q, message, { contentType: "json" });
  } catch {
    traceWarn("commerce.feed_read_pending", {
      requestId: message.requestId,
      organisation_id: shop.organisationId,
      integration_account_id: shop.integrationAccountId,
    });
  }
}
