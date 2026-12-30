import { errorMessage } from "@kiji-kinetics/std";

import { errorResponse, jsonResponse } from "@kiji-kinetics/kernel/http";
import { newRequestId, type RequestId } from "@kiji-kinetics/kernel/ids";
import { traceLog, traceWarn } from "@kiji-kinetics/kernel/observability";
import { setSlackThreadStatus } from "../messages";
import { SLACK_INTERACTIONS_PATH } from "../gateway-routing/slack";
import { isSlackCaseRoutingCandidate } from "../case-routing";
import {
  decideSlackCaseAtConnector,
  type ConnectorSlackIngressBindings,
} from "../connector-ingress";
import {
  parseSlackEnvelope,
  slackAuthoredText,
  type SlackMessageEvent,
} from "../events";
import {
  resolveSlackCaseIngressRoute,
  type PendingSlackIngressCredential,
} from "../ingress-admission";
import {
  resolveConfiguredSlackInstallationIdentity,
  type SlackInstallationIdentity,
} from "@kiji-kinetics/connections/slack/installation-identity";
import type { ResolvedSlackThreadRoute } from "../organisation-routing";
import { verifySlackSignature } from "../signature";
import { isSlackStopCommand } from "../stop-command";
import { parseSupplierPayoutQuery } from "../supplier-payout-command";

export type SlackIngressEnv = ConnectorSlackIngressBindings & {
  readonly SLACK_SIGNING_SECRET?: string;
  readonly PANTRY_DEPLOYMENT_PROFILE?: string;
  readonly SLACK_APP_ID?: string;
  readonly PLATFORM: Pick<Fetcher, "fetch">;
};

export async function handleSlackIngress(
  request: Request,
  env: SlackIngressEnv,
  ctx: Pick<ExecutionContext, "waitUntil">,
): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (path === SLACK_INTERACTIONS_PATH) return env.PLATFORM.fetch(request);
  if (path !== "/slack/events")
    return errorResponse("not_found", "Not found.", 404);
  if (request.method !== "POST") return env.PLATFORM.fetch(request);

  const receivedAt = Date.now();
  const rawBody = await request.text();
  const signingSecret = env.SLACK_SIGNING_SECRET?.trim() ?? "";
  if (signingSecret.length === 0) return passToPlatform(env, request, rawBody);

  const requestId = newRequestId();
  const verified = await verifySlackSignature(
    request.headers,
    rawBody,
    signingSecret,
    receivedAt,
  );
  if (!verified.ok) {
    traceWarn("integration_gateway.slack.ingress_signature_unverified", {
      requestId,
      reason: verified.reason,
    });
    return passToPlatform(env, request, rawBody);
  }

  const event = fastPathEvent(rawBody);
  const installationIdentity = resolveConfiguredSlackInstallationIdentity({
    deploymentProfile: env.PANTRY_DEPLOYMENT_PROFILE,
    appId: env.SLACK_APP_ID,
  });
  if (event === null || !installationIdentity.ok)
    return passToPlatform(env, request, rawBody);

  const fast = await acceptAtConnector(
    env,
    event,
    requestId,
    receivedAt,
    installationIdentity.value,
  );
  if (fast === null) return passToPlatform(env, request, rawBody);

  ctx.waitUntil(
    showSlackProgress(event, requestId, receivedAt, fast.slackCredential),
  );
  traceLog("integration_gateway.slack.case_accepted", {
    requestId,
    organisation_id: fast.route.organisationId,
    workspace_id: event.workspaceId,
    channel_id: event.channelId,
    event_id: event.eventId,
    case_id: fast.route.caseId,
    disposition: fast.disposition,
    admitted_by: "connector",
    ingress_worker: "slack_ingress",
    elapsed_ms: Date.now() - receivedAt,
  });
  traceLog("integration_gateway.slack.ack", {
    requestId,
    workspace_id: event.workspaceId,
    channel_id: event.channelId,
    event_id: event.eventId,
    durable_mode: "case_accepted",
  });
  return jsonResponse({
    ok: true,
    requestId,
    durableMode: "case_accepted",
  });
}

type FastAcceptance = {
  readonly route: ResolvedSlackThreadRoute;
  readonly disposition: "accepted" | "duplicate";
  readonly slackCredential: PendingSlackIngressCredential;
};

async function acceptAtConnector(
  env: SlackIngressEnv,
  event: SlackMessageEvent,
  requestId: RequestId,
  receivedAt: number,
  installationIdentity: SlackInstallationIdentity,
): Promise<FastAcceptance | null> {
  try {
    const routing = await resolveSlackCaseIngressRoute({
      db: env.DB,
      event,
      occurredAt: receivedAt,
      installationIdentity,
    });
    if (routing.kind !== "routed") return null;
    const decided = await decideSlackCaseAtConnector(
      env,
      event,
      requestId,
      receivedAt,
      routing.route,
    );
    if (decided === null) return null;
    const disposition = decided.outcome.kind;
    return disposition === "accepted" || disposition === "duplicate"
      ? {
          route: routing.route,
          disposition,
          slackCredential: decided.slackCredential,
        }
      : null;
  } catch (error) {
    traceWarn("integration_gateway.slack.ingress_fast_path_failed", {
      requestId,
      workspace_id: event.workspaceId,
      channel_id: event.channelId,
      event_id: event.eventId,
      detail: errorMessage(error),
    });
    return null;
  }
}

function fastPathEvent(rawBody: string): SlackMessageEvent | null {
  const parsed = parseSlackEnvelope(rawBody);
  if (!parsed.ok || parsed.value.kind !== "message") return null;
  const event = parsed.value.event;
  const authored = {
    trigger: event.trigger,
    text: slackAuthoredText(event.authored),
  };
  return isSlackCaseRoutingCandidate(event) &&
    !isSlackStopCommand(authored) &&
    parseSupplierPayoutQuery(authored) === null
    ? event
    : null;
}

function passToPlatform(
  env: SlackIngressEnv,
  request: Request,
  rawBody: string,
): Promise<Response> {
  return env.PLATFORM.fetch(
    new Request(request.url, {
      method: request.method,
      headers: request.headers,
      body: rawBody,
    }),
  );
}

async function showSlackProgress(
  event: SlackMessageEvent,
  requestId: RequestId,
  receivedAt: number,
  pending: PendingSlackIngressCredential,
): Promise<void> {
  const admissionStartedAt = Date.now();
  const slackCredential = await pending;
  const credentialResolvedAt = Date.now();
  if (slackCredential.kind !== "ready") {
    traceWarn("integration_gateway.slack_progress_unavailable", {
      requestId,
      channel_id: event.channelId,
      elapsed_ms: credentialResolvedAt - receivedAt,
      admission_elapsed_ms: credentialResolvedAt - admissionStartedAt,
      detail: slackCredential.reason,
    });
    return;
  }
  const status = await setSlackThreadStatus({
    token: slackCredential.token,
    channelId: event.channelId,
    threadTs: event.threadTs,
    status: "is thinking…",
  });
  const trace = {
    requestId,
    workspace_id: event.workspaceId,
    channel_id: event.channelId,
    elapsed_ms: Date.now() - receivedAt,
    admission_elapsed_ms: credentialResolvedAt - admissionStartedAt,
    slack_api_elapsed_ms: Date.now() - credentialResolvedAt,
  };
  if (status.ok) traceLog("integration_gateway.slack_progress_visible", trace);
  else
    traceWarn("integration_gateway.slack_progress_unavailable", {
      ...trace,
      detail: status.error.detail,
    });
}
