import { runScheduledPayoutReconciliation } from "@kiji-kinetics/area-commerce/server/payouts/recovery";
import type { Track } from "@kiji-kinetics/contracts";
import { handleControlRequest } from "./control-router";
import type { GatewayRoute } from "@kiji-kinetics/surface-webhooks/server/gateway-routing/domain";
import { matchGatewayRoute } from "@kiji-kinetics/surface-webhooks/server/gateway-routing/match";
import { handleSlackInteractions } from "@kiji-kinetics/surface-slack/server/interactions";
import { runScheduledOnboardingReconciliation } from "./onboarding-reconciliation-runner";
import { retryRevokedVoiceMacNames } from "@kiji-kinetics/surface-voice/server/dns";
import {
  handleCommerceLabRoute,
  matchCommerceLabRoute,
} from "@kiji-kinetics/area-commerce/server/commerce-lab/router";
import { processCueQueueBatch } from "@kiji-kinetics/agent/cues/queue-consumer";
import { runScheduleDispatch } from "@kiji-kinetics/agent/schedules/dispatch";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  errorResponse,
  jsonResponse,
  methodNotAllowed,
  notFound,
} from "@kiji-kinetics/kernel/http";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { startIsolateLocationRead } from "@kiji-kinetics/kernel/isolate-location";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { runScheduledCommerceOutboxReconciliation } from "@kiji-kinetics/area-commerce/server/outbox-worker";
import { runScheduledPaidReceiptDelivery } from "@kiji-kinetics/area-commerce/server/paid-receipt";
import { runFileContextReconciliation } from "@kiji-kinetics/agent/context/files/index";
import { runAttachmentCollection } from "@kiji-kinetics/conversation/messages/attachment-collection";
import { ORGANISATION_DAILY_STEPS } from "./organisation-daily-steps";
import { runWeeklyChatGptLoginRefresh } from "@kiji-kinetics/agent/models/codex-connection";
import { runScheduledActorRegistryReconciliation } from "@kiji-kinetics/actor-runtime/actors/actor-registry-sweep";
import { handleCommerceWebhook } from "@kiji-kinetics/area-commerce/server/webhooks";
import { handleMenuScreenRequest } from "@kiji-kinetics/area-cafe/server/control/routes/menu-screens";
import { handleVoiceMacRequest } from "@kiji-kinetics/surface-voice/server/mac-routes";
import { handleDeviceGatewayRequest } from "@kiji-kinetics/area-devices/server/gateway-routes";
import { assertNever } from "@kiji-kinetics/std";
import {
  handleAdministerActorRegistry,
  handleInspectRetainedVaultRootClosure,
} from "@kiji-kinetics/surface-webhooks/server/gateway/admin/actor-registry";
import {
  handleAdministerActorRelocation,
  handleAdministerActorRestore,
} from "@kiji-kinetics/surface-webhooks/server/gateway/admin/actor-relocation";
import { handleAdministerCodeModePlatformCutover } from "@kiji-kinetics/surface-webhooks/server/gateway/admin/code-mode-cutover";
import { handleMachineCensus } from "@kiji-kinetics/surface-webhooks/server/gateway/admin/machine-census";
import {
  handleCafeCommerceAcceptance,
  handleCreateOrganisationInstall,
  handleOnboardingActivationAcceptance,
  handleOrganisationPing,
  handleResolveInstall,
} from "@kiji-kinetics/surface-webhooks/server/gateway/admin/organisation-install";
import { handleAdministerPersonRoles } from "@kiji-kinetics/surface-webhooks/server/gateway/admin/person-roles";
import {
  authorizeQueuedCueDelivery,
  deliverMatchedCueSubscriptions,
  settleQueuedCue,
} from "@kiji-kinetics/surface-webhooks/server/gateway/cue-delivery";
import { handleCueStatus } from "@kiji-kinetics/surface-webhooks/server/gateway/cue-status";
import {
  handleConfigureDiscordInteraction,
  handleDiscordInteraction,
} from "@kiji-kinetics/area-integrations/server/gateway/discord";
import { handleDropboxWebhook } from "@kiji-kinetics/area-integrations/server/gateway/dropbox-webhook";
import { handleStripeBillingWebhook } from "@kiji-kinetics/area-organisation/server/gateway/stripe-billing-webhook";
import { handleEventQueueMessage } from "@kiji-kinetics/surface-webhooks/server/gateway/event-queue";
import {
  handleConfigureExternalRecordsCredential,
  handleReadExternalRecords,
} from "@kiji-kinetics/area-integrations/server/gateway/external-records";
import {
  handleCompleteIdentityLink,
  handleIdentityLinkChallenge,
  handleIssueIdentityLink,
} from "@kiji-kinetics/surface-webhooks/server/gateway/identity-link";
import { handleListIntegrationAccounts } from "@kiji-kinetics/area-integrations/server/gateway/integration-accounts";
import { handleEmailGoogleWebhook } from "@kiji-kinetics/surface-email/server/gateway/mail-webhooks";
import {
  EVENT_QUEUE_RETRY_DELAY_SECONDS,
  type HealthBody,
} from "@kiji-kinetics/surface-webhooks/server/gateway/support";
import { SHOPIFY_GATEWAY_ROUTES } from "@kiji-kinetics/area-integrations/shopify/gateway-routes";
import { handleSlackEvents } from "@kiji-kinetics/surface-slack/server/slack-ingress/events";
import {
  handleSlackInstall,
  handleSlackInstallLiveness,
  handleSlackInstallStart,
} from "@kiji-kinetics/surface-slack/server/slack-ingress/install";
import {
  handleConfigureStripeConnector,
  handleConfigureStripeFailureCues,
} from "@kiji-kinetics/area-commerce/server/stripe/admin";
import {
  handleConfigureStripeTestCredential,
  handleTriggerStripeTestFailure,
} from "@kiji-kinetics/area-commerce/server/stripe/test-admin";
import {
  handleStripeConnectWebhook,
  handleStripeWebhook,
} from "@kiji-kinetics/area-commerce/server/stripe/webhooks";
import { handleWhatsAppWebhook } from "@kiji-kinetics/surface-whatsapp/server/webhook-route";
// The Worker registers the ports of the lower modules (`worker-ports.ts`)
// before it serves a request or starts an Actor.
import "./worker-ports";

export { CodeModePlatformGovernorActor } from "@kiji-kinetics/agent/actors/code-mode-platform-governor";

export { ConversationResidencyActor } from "@kiji-kinetics/actor-runtime/actors/conversation-residency";

export { DeviceFleetActor } from "@kiji-kinetics/area-devices/server/actors/device-fleet";
export { BakeRunActor } from "./actors/bake-run";
export { BakePlanActor } from "./actors/bake-plan";
export { SimulationJobActor } from "./actors/simulation-job";

export { SessionDO } from "./actors/agent-session";

export { OrganisationDO } from "./actors/organisation";

export { CaseDO } from "./actors/case";

export { ConnectorDO } from "./actors/connector";

export { WorkspaceExecutorContainer } from "@kiji-kinetics/agent/workspace-executor-container";

export { MessageLinkFetchContainer } from "@kiji-kinetics/agent/messages/link-fetch-container";

export { CustomConnectorFetchContainer } from "@kiji-kinetics/area-integrations/server/custom-connectors/fetch-container";

export { BakerySimulationContainer } from "@kiji-kinetics/area-kitchen/server/simulation/container";

const SUPPORTED_TRACKS = [
  "managed-agents",
  "byo",
] as const satisfies readonly Track[];

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    startIsolateLocationRead(env, ctx);
    return handleRequest(request, env, ctx).catch(handleRequestFailure);
  },
  queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    return handleQueue(batch, env);
  },
  scheduled(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): void {
    if (controller.cron === "* * * * *") {
      ctx.waitUntil(
        runScheduledPaidReceiptDelivery(env, controller.scheduledTime),
      );
      return;
    }
    // Commerce posts each event as it happens; this read is the backstop
    // for a lost post. Every five minutes keeps the sync time inside
    // COMMERCE_PROJECTION_STALE_AFTER_MS, and each read wakes the merchant's
    // Durable Object.
    if (controller.cron === "*/5 * * * *") {
      ctx.waitUntil(
        runScheduledCommerceOutboxReconciliation(env, controller.scheduledTime),
      );
      return;
    }
    ctx.waitUntil(
      runScheduledOnboardingReconciliation(env, controller.scheduledTime),
    );
    ctx.waitUntil(
      runScheduleDispatch({
        env,
        queue: env.EVENT_Q,
        now: controller.scheduledTime,
      }),
    );
    ctx.waitUntil(runFileContextReconciliation(env, controller.scheduledTime));
    ctx.waitUntil(
      runAttachmentCollection(
        env,
        controller.scheduledTime,
        ORGANISATION_DAILY_STEPS,
      ),
    );
    ctx.waitUntil(
      runScheduledPayoutReconciliation(env, controller.scheduledTime),
    );
    ctx.waitUntil(runWeeklyChatGptLoginRefresh(env, controller.scheduledTime));
    ctx.waitUntil(
      runScheduledActorRegistryReconciliation(env, controller.scheduledTime),
    );
    ctx.waitUntil(retryRevokedVoiceMacNames(env));
  },
} satisfies ExportedHandler<Env, unknown>;

function handleRequestFailure(error: unknown): Response {
  console.error("integration_gateway_request_failed", error);
  return errorResponse("internal_error", "Request failed.", 500);
}

async function handleRequest(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);
  const commerceLabRoute = matchCommerceLabRoute(url);

  if (commerceLabRoute !== null) {
    return handleCommerceLabRoute(request, env, commerceLabRoute);
  }

  const route: GatewayRoute = matchGatewayRoute(url.pathname);

  try {
    switch (route.kind) {
      case "health":
        return handleHealth(request);
      case "control":
        return handleControlRequest(request, env, ctx);
      case "menuScreen":
        return handleMenuScreenRequest(request, env);
      case "voiceMac":
        return handleVoiceMacRequest(request, env);
      case "deviceGateway":
        return handleDeviceGatewayRequest(request, env);
      case "slackEvents":
        return handleSlackEvents(request, env, ctx);
      case "slackInteractions":
        return handleSlackInteractions(request, env, ctx);
      case "slackInstallStart":
        return handleSlackInstallStart(request, env);
      case "slackInstall":
        return handleSlackInstall(request, env);
      case "slackInstallLiveness":
        return handleSlackInstallLiveness(request, env, url);
      case "createOrganisationInstall":
        return handleCreateOrganisationInstall(request, env);
      case "issueIdentityLink":
        return handleIssueIdentityLink(request, env);
      case "administerPersonRoles":
        return handleAdministerPersonRoles(request, env);
      case "administerCodeModePlatformCutover":
        return handleAdministerCodeModePlatformCutover(request, env);
      case "administerActorRegistry":
        return handleAdministerActorRegistry(request, env);
      case "machineCensus":
        return handleMachineCensus(request, env);
      case "inspectRetainedVaultRootClosure":
        return handleInspectRetainedVaultRootClosure(request, env);
      case "administerActorRelocation":
        return handleAdministerActorRelocation(request, env);
      case "administerActorRestore":
        return handleAdministerActorRestore(request, env);
      case "configureStripeTestCredential":
        return handleConfigureStripeTestCredential(request, env);
      case "triggerStripeTestFailure":
        return handleTriggerStripeTestFailure(request, env);
      case "cueStatus":
        return handleCueStatus(request, env);
      case "configureShopifyCredential":
        return SHOPIFY_GATEWAY_ROUTES.admin.configureShopifyCredential(
          request,
          env,
        );
      case "configureExternalRecordsCredential":
        return handleConfigureExternalRecordsCredential(request, env);
      case "readExternalRecords":
        return handleReadExternalRecords(request, env);
      case "configureShopifyConnector":
        return SHOPIFY_GATEWAY_ROUTES.admin.configureShopifyConnector(
          request,
          env,
        );
      case "configureShopifyCues":
        return SHOPIFY_GATEWAY_ROUTES.admin.configureShopifyCues(request, env);
      case "triggerShopifyTestOrder":
        return SHOPIFY_GATEWAY_ROUTES.admin.triggerShopifyTestOrder(
          request,
          env,
        );
      case "configureStripeConnector":
        return handleConfigureStripeConnector(request, env);
      case "configureStripeFailureCues":
        return handleConfigureStripeFailureCues(request, env);
      case "listIntegrationAccounts":
        return handleListIntegrationAccounts(request, env);
      case "configureDiscordInteraction":
        return handleConfigureDiscordInteraction(request, env);
      case "stripeConnectWebhook":
        return handleStripeConnectWebhook(request, env);
      case "commerceWebhook":
        return handleCommerceWebhook(request, env, route.organisationIdRaw);
      case "stripeWebhook":
        return handleStripeWebhook(request, env, route.organisationIdRaw);
      case "stripeBillingWebhook":
        return handleStripeBillingWebhook(request, env);
      case "shopifyWebhook":
        return SHOPIFY_GATEWAY_ROUTES.webhooks.shopifyWebhook(
          request,
          env,
          route.organisationIdRaw,
        );
      case "dropboxWebhook":
        return handleDropboxWebhook(request, env);
      case "discordInteraction":
        return handleDiscordInteraction(request, env, route.organisationIdRaw);
      case "emailGoogleWebhook":
        return handleEmailGoogleWebhook(request, env);
      case "whatsappWebhook":
        return handleWhatsAppWebhook(request, env);
      case "identityLinkChallenge":
        return handleIdentityLinkChallenge(request, env, route.tokenRaw);
      case "completeIdentityLink":
        return handleCompleteIdentityLink(request, env, route.tokenRaw);
      case "resolveInstall":
        return handleResolveInstall(
          request,
          env,
          route.surfaceKindRaw,
          route.workspaceIdRaw,
        );
      case "organisationPing":
        return handleOrganisationPing(request, env, route.organisationIdRaw);
      case "onboardingActivationAcceptance":
        return handleOnboardingActivationAcceptance(
          request,
          env,
          route.organisationIdRaw,
        );
      case "cafeCommerceAcceptance":
        return handleCafeCommerceAcceptance(
          request,
          env,
          route.organisationIdRaw,
        );
      case "notFound":
        return notFound();
      default:
        return assertNever(route);
    }
  } catch (error) {
    console.error("integration_gateway_request_failed", error);
    return errorResponse("internal_error", "Request failed.", 500);
  }
}

function handleHealth(request: Request): Response {
  if (request.method !== "GET") {
    return methodNotAllowed(["GET"]);
  }

  const body: HealthBody = {
    ok: true,
    service: "integration-gateway",
    tracks: SUPPORTED_TRACKS,
  };

  return jsonResponse(body);
}

async function handleQueue(
  batch: MessageBatch<unknown>,
  env: Env,
): Promise<void> {
  switch (batch.queue) {
    case "pantry-events":
      for (const message of batch.messages) {
        await handleEventQueueMessage(message, env);
      }
      return;
    case "pantry-cues":
      await processCueQueueBatch({
        messages: batch.messages,
        kv: env.POLICY_KV,
        deliveryContext: env,
        authorizeMutation: authorizeQueuedCueDelivery,
        deliverMatched: deliverMatchedCueSubscriptions,
        settle: settleQueuedCue,
        retryDelaySeconds: EVENT_QUEUE_RETRY_DELAY_SECONDS,
        now: Date.now,
      });
      return;
    default:
      traceWarn("event_queue.unsupported_queue", {
        requestId: newRequestId(),
        queue: batch.queue,
      });
      batch.retryAll({ delaySeconds: EVENT_QUEUE_RETRY_DELAY_SECONDS });
      return;
  }
}
