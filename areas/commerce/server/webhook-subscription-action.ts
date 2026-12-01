// The governed action that adds, restarts or deletes a webhook subscription of
// the shop, or changes its secret (Plan 98 Slice 4). The proposal freezes the
// subscription at the revision that was read. The approved action holds no
// secret: an admin reads a new one on the Webhooks page, one time.
import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import {
  webhookSubscriptionChangeSchema,
  type WebhookSubscriptionChange,
} from "@kiji-kinetics/control-api/portal/webhook-change";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { ChangeWebhookSubscriptionAction } from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import type { Result } from "@kiji-kinetics/kernel/result";
import { Value } from "typebox/value";
import {
  definitionActionPath,
  parseDefinitionActionPath,
} from "./definition-path";
import { failedEngineCall, type EngineChangeOutcome } from "./engine-receipt";
import {
  changeMerchantWebhook,
  listMerchantWebhooks,
  merchantWebhookId,
} from "./merchant-webhooks";

const VERB_PREFIX = "commerce.webhook.";

type ParseError = Readonly<{ code: "commerce_action_invalid"; field: string }>;

/** A refusal that the agent can act on, returned as the tool's words. */
class WebhookRequestError extends ToolRequestError {}

/** What the agent asks, by the id and the revision that it read. */
export type WebhookChangeRequest =
  | Readonly<{ operation: "add"; url: string; topics: string[] }>
  | Readonly<{
      operation: "restart" | "delete";
      subscriptionId: string;
      expectedRevision: number;
    }>
  | Readonly<{
      operation: "rotate_secret";
      subscriptionId: string;
      expectedRevision: number;
      keepPreviousSecretHours: number;
    }>;

/** The verb names the operation, for example `commerce.webhook.rotate_secret`. */
export function webhookChangeVerb(
  operation: WebhookSubscriptionChange["operation"],
): string {
  return `${VERB_PREFIX}${operation}`;
}

export function isWebhookChangeVerb(verb: string): boolean {
  return verb.startsWith(VERB_PREFIX);
}

export function parseChangeWebhookAction(
  raw: Record<string, unknown>,
): Result<ChangeWebhookSubscriptionAction, ParseError> {
  return Value.Check(webhookSubscriptionChangeSchema, raw.change)
    ? {
        ok: true,
        value: { kind: "change_webhook_subscription", change: raw.change },
      }
    : {
        ok: false,
        error: { code: "commerce_action_invalid", field: "change" },
      };
}

function webhookPathname(action: ChangeWebhookSubscriptionAction): string {
  return `/webhooks/${encodeURIComponent(action.change.subscriptionId)}/${action.change.operation}`;
}

export function webhookActionPath(
  action: ChangeWebhookSubscriptionAction,
): string {
  return definitionActionPath(webhookPathname(action), action);
}

export function parseWebhookActionPath(
  verb: string,
  url: URL,
): Result<ChangeWebhookSubscriptionAction, ParseError> {
  const parsed = parseDefinitionActionPath(
    url,
    "change_webhook_subscription",
    parseChangeWebhookAction,
    webhookPathname,
  );
  return !parsed.ok || verb === webhookChangeVerb(parsed.value.change.operation)
    ? parsed
    : { ok: false, error: { code: "commerce_action_invalid", field: "path" } };
}

/**
 * Freezes a change against the subscriptions of now. It refuses, in words the
 * agent can act on, a subscription that is not in the list, one that changed
 * since it was read, and a change that the engine would refuse.
 */
export async function planWebhookChange(
  client: CommerceAdminClient,
  merchantId: string,
  request: WebhookChangeRequest,
): Promise<ChangeWebhookSubscriptionAction> {
  const listed = await listMerchantWebhooks(client, merchantId);
  if (!listed.ok) throw new Error("webhook subscriptions unavailable");
  if (request.operation === "add") {
    const subscriptionId = await merchantWebhookId(request.url, request.topics);
    if (listed.value.some((subscription) => subscription.id === subscriptionId))
      throw new WebhookRequestError(
        "A webhook already sends these events to this address. Nothing needs approval.",
      );
    return frozen({
      operation: "add",
      subscriptionId,
      url: request.url,
      topics: request.topics,
    });
  }
  const subscription = listed.value.find(
    (candidate) => candidate.id === request.subscriptionId,
  );
  if (subscription === undefined)
    throw new WebhookRequestError(
      "No webhook of the shop has this id. Read them with commerce_webhooks_read.",
    );
  if (subscription.revision !== request.expectedRevision)
    throw new WebhookRequestError(
      `This webhook changed since that read: it is now at revision ${subscription.revision}. Read it again with commerce_webhooks_read.`,
    );
  if (request.operation === "restart" && subscription.state !== "failing")
    throw new WebhookRequestError(
      "This webhook is active, so there is nothing to restart. Pantry tries its waiting posts again by itself.",
    );
  return frozen({
    ...request,
    url: subscription.url,
    topics: [...subscription.topics],
  });
}

/** The action of a change that the contract admits. */
function frozen(
  change: WebhookSubscriptionChange,
): ChangeWebhookSubscriptionAction {
  const action = parseChangeWebhookAction({ change });
  if (!action.ok)
    throw new WebhookRequestError(
      "The address must be a full https address, and each event a name such as order.created, order.* or *.",
    );
  return action.value;
}

/**
 * Runs the change that the approval signed, or, in `reconcile` mode, only
 * reads whether it ran. The engine keeps the receipt under the action's key.
 */
export async function runWebhookChange(
  client: CommerceAdminClient,
  input: Readonly<{
    merchantId: string;
    action: ChangeWebhookSubscriptionAction;
    idempotencyKey: string;
    mode: "execute" | "reconcile";
  }>,
): Promise<EngineChangeOutcome> {
  const resourceId = input.action.change.subscriptionId;
  if (input.mode === "reconcile") {
    const receipt = await client.readMutationReceipt(
      input.merchantId,
      input.idempotencyKey,
    );
    if (!receipt.ok) return { kind: "indeterminate" };
    return receipt.value === null
      ? { kind: "absent" }
      : { kind: "settled", receipt: receipt.value, resourceId };
  }
  const changed = await changeMerchantWebhook(client, {
    merchantId: input.merchantId,
    idempotencyKey: input.idempotencyKey,
    change: input.action.change,
  });
  switch (changed.kind) {
    case "applied":
      return { kind: "settled", receipt: changed.receipt, resourceId };
    case "refused":
      return { kind: "absent" };
    case "failed":
      return failedEngineCall(changed.error);
  }
}
