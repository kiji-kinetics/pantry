import type { BuyerRoute, CommerceRoute } from "../../http-routes.ts";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { ApiAccess, CredentialCommandResult } from "../../api-access.ts";
import { isRecord } from "@kiji-kinetics/std";
import {
  refusePantryWrite,
  type WebhookSubscriptionWrite,
} from "../admission.ts";
import type { HttpRouteContext } from "../context.ts";
import { hasMerchantId, readJsonBody } from "../request-body.ts";
import { jsonResponse } from "../responses.ts";

export async function credentialRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<
    CommerceRoute,
    "install_app" | "read_app_installation" | "uninstall_app"
  >,
): Promise<Response> {
  const access = ctx.access;
  if (access === undefined)
    return jsonResponse(409, {
      message: "API credentials are not available",
    });
  let body: unknown;
  if (route.kind === "install_app") {
    const read = await readJsonBody(request);
    if (!read.ok) return read.response;
    body = read.value;
  }
  const result = await credentialCommand(request, route, access, body);
  return result.kind === "ok"
    ? jsonResponse(result.status, result.value)
    : jsonResponse(result.status, { message: result.message });
}

async function credentialCommand(
  request: Request,
  route: Parameters<typeof credentialRoute>[2],
  access: ApiAccess,
  body: unknown,
): Promise<CredentialCommandResult<unknown>> {
  switch (route.kind) {
    case "uninstall_app":
      return access.uninstallApp(route.merchantId, route.appId);
    case "read_app_installation":
      return access.readAppInstallation(
        route.merchantId,
        route.appId,
        new URL(request.url).searchParams.get("externalReference"),
      );
    case "install_app":
      return access.installApp(route.merchantId, route.appId, body);
  }
}

export async function feedConsumerRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: Variant<
    Exclude<CommerceRoute, BuyerRoute>,
    "read_feed_consumer" | "advance_feed_consumer"
  >,
): Promise<Response> {
  const consumers = ctx.feedConsumers;
  if (consumers === undefined)
    return jsonResponse(409, {
      message: "Feed consumers are not available",
    });
  let result;
  if (route.kind === "read_feed_consumer") {
    result = consumers.read(route.merchantId, route.consumerId);
  } else {
    const body = await readJsonBody(request);
    if (!body.ok) return body.response;
    const refused = refusePantryWrite(ctx, request, route, body.value);
    if (refused !== undefined) return refused;
    result = consumers.advance(route.merchantId, route.consumerId, body.value);
  }
  return result.kind === "ok"
    ? jsonResponse(200, result.value)
    : jsonResponse(result.status, { message: result.message });
}

/**
 * Every write of a webhook subscription, so that each one passes the check of
 * who may write it.
 */
export async function webhookSubscriptionRoute(
  ctx: HttpRouteContext,
  request: Request,
  route: WebhookSubscriptionWrite,
): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const { value } = body;
  const refused = refusePantryWrite(ctx, request, route, value);
  if (refused !== undefined) return refused;
  switch (route.kind) {
    case "create_webhook_subscription":
      return createWebhookSubscription(ctx, route, value);
    case "restart_webhook_subscription":
    case "rotate_webhook_secret":
    case "delete_webhook_subscription":
      return changeWebhookSubscription(ctx, route, value);
  }
}

function createWebhookSubscription(
  ctx: HttpRouteContext,
  route: Variant<WebhookSubscriptionWrite, "create_webhook_subscription">,
  body: unknown,
): Response {
  if (!hasMerchantId(body, route.merchantId))
    return jsonResponse(400, {
      message: "Merchant path and command must match",
    });
  return jsonResponse(200, {
    schemaVersion: "commerce.webhook-subscription-created.v1",
    ...ctx.authority.createWebhookSubscription(body),
  });
}

function changeWebhookSubscription(
  ctx: HttpRouteContext,
  route: Variant<
    WebhookSubscriptionWrite,
    | "restart_webhook_subscription"
    | "rotate_webhook_secret"
    | "delete_webhook_subscription"
  >,
  body: unknown,
): Response {
  const schemaVersion =
    route.kind === "restart_webhook_subscription"
      ? "commerce.restart-webhook-subscription.v1"
      : route.kind === "rotate_webhook_secret"
        ? "commerce.rotate-webhook-secret.v1"
        : "commerce.delete-webhook-subscription.v1";
  if (
    !hasMerchantId(body, route.merchantId) ||
    !isRecord(body) ||
    body.subscriptionId !== route.subscriptionId ||
    body.schemaVersion !== schemaVersion
  )
    return jsonResponse(400, {
      message: "The path and the command must name the same change",
    });
  if (route.kind === "rotate_webhook_secret")
    return jsonResponse(200, {
      schemaVersion: "commerce.webhook-secret-rotated.v1",
      ...ctx.authority.rotateWebhookSecret(body),
    });
  return jsonResponse(200, ctx.authority.changeWebhookSubscription(body));
}

export async function listWebhookSubscriptionsRoute(
  ctx: HttpRouteContext,
  route: Variant<
    Exclude<CommerceRoute, BuyerRoute>,
    "list_webhook_subscriptions"
  >,
): Promise<Response> {
  return jsonResponse(200, {
    schemaVersion: "commerce.webhook-subscriptions.v1",
    subscriptions: ctx.authority.listWebhookSubscriptions(route.merchantId),
  });
}
