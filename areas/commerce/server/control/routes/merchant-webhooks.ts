import type { CommerceClientError } from "@kiji-kinetics/commerce-client";
import { authorizeMerchantRead } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import {
  WEBHOOK_PREVIOUS_SECRET_HOURS,
  isWebhookUrl,
  webhookTopicsSchema,
} from "@kiji-kinetics/control-api/portal/webhook-change";
import type { Env } from "@kiji-kinetics/kernel/env";
import { hasExactKeys, isPositiveInteger } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import { Value } from "typebox/value";
import {
  changeMerchantWebhook,
  listMerchantWebhooks,
  merchantWebhookId,
  showMerchantWebhookSecret,
  type WebhookRefusal,
} from "../../merchant-webhooks";
import { merchantMutation } from "./merchant-mutation";

/**
 * The webhook subscriptions of the shop's own systems (Plan 98): an owner or
 * an admin lists them, adds one, restarts a failing one, changes a secret and
 * deletes one. A new secret is in one answer only, the first one of
 * `secret-display`; no receipt, list or second answer holds it.
 */
type WebhookChangeRoute = "restart" | "secret-rotation" | "deletion";

export type MerchantWebhookControlRoute =
  | Readonly<{ kind: "merchantWebhooks"; organisationIdRaw: string }>
  | Readonly<{
      kind: "merchantWebhookChange";
      change: WebhookChangeRoute | "secret-display";
      organisationIdRaw: string;
      subscriptionId: string;
    }>;

export function matchMerchantWebhookControlRoute(
  pathname: string,
): MerchantWebhookControlRoute | null {
  const change =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/webhooks\/([^/]+)\/(restart|secret-rotation|deletion|secret-display)$/u.exec(
      pathname,
    );
  if (change !== null)
    return {
      kind: "merchantWebhookChange",
      change: change[3] as WebhookChangeRoute | "secret-display",
      organisationIdRaw: decodeURIComponent(change[1] ?? ""),
      subscriptionId: decodeURIComponent(change[2] ?? ""),
    };
  const list =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/webhooks$/u.exec(
      pathname,
    );
  return list === null
    ? null
    : {
        kind: "merchantWebhooks",
        organisationIdRaw: decodeURIComponent(list[1] ?? ""),
      };
}

export async function handleMerchantWebhookControlRoute(
  request: Request,
  env: Env,
  route: MerchantWebhookControlRoute,
): Promise<Response> {
  if (route.kind === "merchantWebhooks" && request.method === "GET")
    return listWebhooks(request, env, route.organisationIdRaw);
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  if (route.kind === "merchantWebhooks")
    return addWebhook(request, env, route.organisationIdRaw);
  return route.change === "secret-display"
    ? showSecret(request, env, route)
    : changeWebhook(request, env, route, route.change);
}

async function listWebhooks(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const read = await authorizeMerchantRead(
    request,
    env,
    organisationIdRaw,
    "admin",
  );
  if (read instanceof Response) return read;
  const listed = await listMerchantWebhooks(
    read.context.client,
    read.context.merchantId,
  );
  return listed.ok
    ? controlJson({
        ok: true,
        webhooks: {
          schemaVersion: "commerce.webhook-subscriptions.v1",
          subscriptions: listed.value,
        },
      })
    : failureResponse(listed.error);
}

function addWebhook(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  return merchantMutation(request, env, {
    organisationIdRaw,
    operation: "commerce_webhook.add",
    invalid: "webhook_request_invalid",
    parse: (body) =>
      hasExactKeys(body, ["url", "topics"]) &&
      typeof body.url === "string" &&
      body.url.length <= 2_000 &&
      isWebhookUrl(body.url) &&
      Value.Check(webhookTopicsSchema, body.topics)
        ? { url: body.url, topics: body.topics }
        : null,
    change: async ({ client, merchantId }, input, idempotencyKey) =>
      changeResult(
        await changeMerchantWebhook(client, {
          merchantId,
          idempotencyKey,
          change: {
            operation: "add",
            subscriptionId: await merchantWebhookId(input.url, input.topics),
            ...input,
          },
        }),
      ),
  });
}

function changeWebhook(
  request: Request,
  env: Env,
  route: Variant<MerchantWebhookControlRoute, "merchantWebhookChange">,
  change: WebhookChangeRoute,
): Promise<Response> {
  return merchantMutation(request, env, {
    organisationIdRaw: route.organisationIdRaw,
    operation: `commerce_webhook.${change}`,
    invalid: "webhook_request_invalid",
    parse: (body) => parseChange(body, change),
    change: async ({ client, merchantId }, input, idempotencyKey) =>
      changeResult(
        await changeMerchantWebhook(client, {
          merchantId,
          idempotencyKey,
          change: { ...input, subscriptionId: route.subscriptionId },
        }),
      ),
  });
}

function parseChange(
  body: Readonly<Record<string, unknown>>,
  change: WebhookChangeRoute,
) {
  const { expectedRevision, keepPreviousSecretHours: hours } = body;
  if (!isPositiveInteger(expectedRevision)) return null;
  if (change !== "secret-rotation")
    return hasExactKeys(body, ["expectedRevision"])
      ? {
          operation:
            change === "restart" ? ("restart" as const) : ("delete" as const),
          expectedRevision,
        }
      : null;
  return hasExactKeys(body, ["expectedRevision", "keepPreviousSecretHours"]) &&
    typeof hours === "number" &&
    Number.isInteger(hours) &&
    hours >= 0 &&
    hours <= WEBHOOK_PREVIOUS_SECRET_HOURS
    ? {
        operation: "rotate_secret" as const,
        expectedRevision,
        keepPreviousSecretHours: hours,
      }
    : null;
}

function showSecret(
  request: Request,
  env: Env,
  route: Variant<MerchantWebhookControlRoute, "merchantWebhookChange">,
): Promise<Response> {
  return merchantMutation(request, env, {
    organisationIdRaw: route.organisationIdRaw,
    operation: "commerce_webhook.secret_display",
    invalid: "webhook_request_invalid",
    parse: (body) =>
      hasExactKeys(body, ["expectedRevision"]) &&
      isPositiveInteger(body.expectedRevision)
        ? body.expectedRevision
        : null,
    change: async ({ client, merchantId }, expectedRevision) => {
      const shown = await showMerchantWebhookSecret(
        client,
        merchantId,
        route.subscriptionId,
        expectedRevision,
      );
      if (!shown.ok) return { response: failureResponse(shown.error) };
      // The receipt keeps no secret, so a replay of this request shows none.
      const { subscriptionId } = route;
      return {
        body: { ok: true, subscriptionId, secret: null },
        firstBody: { ok: true, subscriptionId, secret: shown.value },
      };
    },
  });
}

function changeResult(
  changed: Awaited<ReturnType<typeof changeMerchantWebhook>>,
) {
  switch (changed.kind) {
    case "applied":
      return {
        body: {
          ok: true,
          subscriptionId: changed.receipt.resource.id,
          revision: changed.receipt.resource.revision,
        },
      };
    case "refused":
      return {
        response: controlError(changed.code, refusalStatus(changed.code)),
      };
    case "failed":
      return { response: failureResponse(changed.error) };
  }
}

function refusalStatus(code: WebhookRefusal): number {
  switch (code) {
    case "webhook_url_refused":
      return 422;
    case "webhook_not_found":
      return 404;
    default:
      return 409;
  }
}

function failureResponse(error: CommerceClientError): Response {
  return error.kind === "http" && error.status === 400
    ? controlError("webhook_request_invalid", 422)
    : controlError("commerce_unavailable", 503);
}
