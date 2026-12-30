import type { CommerceMutationActorV1 } from "@kiji-kinetics/commerce-client";
import type { BuyerRoute, CommerceRoute } from "../http-routes.ts";
import { adminRouteAccess, sameSecret } from "../api-access.ts";
import { CLOSED_MERCHANT_REFUSED_ROUTES } from "../merchant-closure.ts";
import {
  PANTRY_COMMERCE_APP_ID,
  PANTRY_FEED_CONSUMER_ID,
  isPantryWebhookSubscription,
} from "@kiji-kinetics/commerce-contracts/records/pantry-app";
import { isRecord } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { HttpRouteContext } from "./context.ts";
import {
  SERVER_COMMAND_FIELDS,
  bearerToken,
  readJsonBody,
} from "./request-body.ts";
import { actorRefused, jsonResponse } from "./responses.ts";

export const FOOD_SERVICE_ROUTES: ReadonlySet<CommerceRoute["kind"]> = new Set([
  "create_preparation_station",
  "create_modifier_group_revision",
  "create_recipe_revision",
  "configure_stock_policy",
  "publish_menu",
  "mark_sold_out",
  "record_sell_out_ask",
  "close_shop_day",
  "manage_preparation_ticket",
  "complete_production_batch",
]);

export async function commandRequest(
  ctx: HttpRouteContext,
  request: Request,
  route: Exclude<CommerceRoute, BuyerRoute>,
  schemaVersion: string,
): Promise<Request | Response> {
  const idempotencyKey = request.headers.get("idempotency-key")?.trim();
  if (
    idempotencyKey === undefined ||
    idempotencyKey.length === 0 ||
    idempotencyKey.length > 255
  )
    return jsonResponse(400, {
      message: "A write needs an Idempotency-Key header of 1 to 255 characters",
      field: "Idempotency-Key",
    });
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const fields = body.value;
  if (!isRecord(fields))
    return jsonResponse(400, { message: "The body must be a JSON object" });
  const pathFields = Object.fromEntries(
    Object.entries(route).filter(([name]) => name !== "kind"),
  );
  const given = [...SERVER_COMMAND_FIELDS, ...Object.keys(pathFields)].find(
    (name) => name in fields,
  );
  if (given !== undefined)
    return jsonResponse(400, {
      message: `The body must not name ${given}: the path, the Idempotency-Key header or the server gives it`,
      field: given,
    });
  const context = ctx.authority.commandContext();
  const headers = new Headers(request.headers);
  headers.set("content-type", "application/json");
  return new Request(request.url, {
    method: request.method,
    headers,
    body: JSON.stringify({
      ...fields,
      ...pathFields,
      schemaVersion,
      idempotencyKey,
      requestedAt: context.requestedAt,
    }),
  });
}

export function pausedPlugin(
  ctx: HttpRouteContext,
  route: CommerceRoute,
): Response | undefined {
  if (!("merchantId" in route)) return undefined;
  const plugin = ctx.authority.inactivePluginOfRoute(
    route.merchantId,
    route.kind,
  );
  return plugin === undefined
    ? undefined
    : jsonResponse(404, {
        message: `The ${plugin.title} plugin is paused`,
        code: "plugin_paused",
      });
}

export function admitAdminRequest(
  ctx: HttpRouteContext,
  request: Request,
  route: Exclude<CommerceRoute, BuyerRoute>,
): CommerceMutationActorV1 | Response {
  const person = request.headers.get("commerce-actor") ?? undefined;
  if (ctx.access === undefined) {
    const token = bearerToken(request);
    if (token === undefined || !sameSecret(token, ctx.serviceToken))
      return jsonResponse(401, { message: "Unauthorized" });
    return person === undefined
      ? { kind: "operator" }
      : actorRefused(
          "Only an app installation may name the person it acts for",
        );
  }
  const decision = ctx.access.authorize(
    request,
    route.merchantId,
    adminRouteAccess(route.kind),
  );
  if (
    decision.kind === "allowed" &&
    CLOSED_MERCHANT_REFUSED_ROUTES.has(route.kind) &&
    ctx.access.isClosed(route.merchantId)
  )
    return jsonResponse(409, {
      message: "The merchant is closed",
      code: "merchant_closed",
    });
  if (decision.kind === "allowed") {
    const { caller } = decision;
    if (caller.kind === "operator")
      return person === undefined
        ? { kind: "operator" }
        : actorRefused(
            "Only an app installation may name the person it acts for",
          );
    if (person === undefined) return { kind: "app", appId: caller.appId };
    const trimmed = person.trim();
    return trimmed.length === 0 || trimmed.length > 200
      ? actorRefused("Commerce-Actor has 1 to 200 characters")
      : { kind: "app", appId: caller.appId, person: trimmed };
  }
  return jsonResponse(decision.status, {
    message:
      decision.code === "missing_scope"
        ? "This credential does not allow this route"
        : "Unauthorized",
    code: decision.code,
  });
}

export type WebhookSubscriptionWrite = Variant<
  Exclude<CommerceRoute, BuyerRoute>,
  | "create_webhook_subscription"
  | "restart_webhook_subscription"
  | "rotate_webhook_secret"
  | "delete_webhook_subscription"
>;

type PantryWrite =
  | WebhookSubscriptionWrite
  | Variant<
      Exclude<CommerceRoute, BuyerRoute>,
      "advance_feed_consumer" | "acknowledge_delivery"
    >;

export function refusePantryWrite(
  ctx: HttpRouteContext,
  request: Request,
  route: PantryWrite,
  body: unknown,
): Response | undefined {
  if (ctx.access === undefined || !isPantryWrite(route, body)) return undefined;
  const decision = ctx.access.identify(request, route.merchantId);
  return decision.kind === "allowed" &&
    (decision.caller.kind === "operator" ||
      (decision.caller.kind === "app_installation" &&
        decision.caller.appId === PANTRY_COMMERCE_APP_ID))
    ? undefined
    : jsonResponse(403, {
        message: "Only Pantry may make this change",
        code: "reserved_for_pantry",
      });
}

function isPantryWrite(route: PantryWrite, body: unknown): boolean {
  switch (route.kind) {
    case "create_webhook_subscription":
      return isRecord(body) && isPantryWebhookSubscription(body.subscriptionId);
    case "restart_webhook_subscription":
    case "rotate_webhook_secret":
    case "delete_webhook_subscription":
      return isPantryWebhookSubscription(route.subscriptionId);
    case "advance_feed_consumer":
      return route.consumerId === PANTRY_FEED_CONSUMER_ID;
    case "acknowledge_delivery":
      return true;
  }
}
