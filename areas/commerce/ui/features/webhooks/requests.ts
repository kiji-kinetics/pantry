import { isRecord } from "@kiji-kinetics/std";
import type { CommerceWebhookSubscriptionV1 } from "@kiji-kinetics/commerce-client";
import { parseCommerceWebhookSubscriptionsV1 } from "@kiji-kinetics/commerce-contracts/records/api-events";
import {
  ControlApiError,
  controlMutation,
  controlRead,
  controlSecretMutation,
} from "@kiji-kinetics/control/portal/control-client";
import { unexpected } from "@kiji-kinetics/control-api/portal/api-keys";

function webhooksPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/webhooks`;
}

export async function readWebhooks(
  organisationId: string,
): Promise<readonly CommerceWebhookSubscriptionV1[]> {
  const raw = await controlRead(webhooksPath(organisationId));
  const list = parseCommerceWebhookSubscriptionsV1(
    isRecord(raw) ? raw.webhooks : undefined,
  );
  if (!list.ok) throw unexpected();
  return list.value;
}

/** A subscription at the revision that a change made. */
export type ChangedWebhook = Readonly<{
  subscriptionId: string;
  revision: number;
}>;

export type WebhookDraft = Readonly<{ url: string; topics: readonly string[] }>;

/** Adds a subscription. The answer holds no secret. */
export async function addWebhook(
  organisationId: string,
  draft: WebhookDraft,
  idempotencyKey: string,
): Promise<ChangedWebhook> {
  return changed(
    await controlMutation(
      webhooksPath(organisationId),
      "POST",
      draft,
      undefined,
      { kind: "prepared", idempotencyKey },
    ),
  );
}

export type WebhookChange =
  | Readonly<{ change: "restart" | "deletion" }>
  | Readonly<{ change: "secret-rotation"; keepPreviousSecretHours: number }>;

/** Restarts or deletes a subscription, or makes a new secret for it. */
export async function changeWebhook(
  organisationId: string,
  webhook: ChangedWebhook,
  { change, ...details }: WebhookChange,
  idempotencyKey: string,
): Promise<ChangedWebhook> {
  return changed(
    await controlMutation(
      `${webhooksPath(organisationId)}/${encodeURIComponent(webhook.subscriptionId)}/${change}`,
      "POST",
      { expectedRevision: webhook.revision, ...details },
      undefined,
      { kind: "prepared", idempotencyKey },
    ),
  );
}

/**
 * Reads the secret of a subscription, one time. Null: somebody read it
 * before, or the subscription changed. The tab keeps no copy of the answer
 * outside the drawer that shows it.
 */
export async function showWebhookSecret(
  organisationId: string,
  webhook: ChangedWebhook,
): Promise<string | null> {
  const raw = await controlSecretMutation(
    `${webhooksPath(organisationId)}/${encodeURIComponent(webhook.subscriptionId)}/secret-display`,
    "POST",
    { expectedRevision: webhook.revision },
  );
  if (!isRecord(raw) || raw.ok !== true) throw unexpected();
  if (raw.secret !== null && typeof raw.secret !== "string") throw unexpected();
  return raw.secret;
}

function changed(raw: unknown): ChangedWebhook {
  if (
    !isRecord(raw) ||
    raw.ok !== true ||
    typeof raw.subscriptionId !== "string" ||
    typeof raw.revision !== "number"
  )
    throw unexpected();
  return { subscriptionId: raw.subscriptionId, revision: raw.revision };
}

export function webhookErrorMessage(error: unknown): string {
  const code =
    error instanceof ControlApiError &&
    isRecord(error.details) &&
    typeof error.details.error === "string"
      ? error.details.error
      : null;
  switch (code) {
    case "webhook_request_invalid":
      return "Give a full https address and choose at least one event.";
    case "webhook_url_refused":
      return "The shop cannot post to this address. Use a public https address.";
    case "webhook_exists":
      return "A webhook already sends these events to this address.";
    case "webhook_changed":
      return "Another person changed this webhook. Close it and open it again.";
    case "webhook_not_found":
      return "This webhook is no longer listed.";
    case "webhook_not_failing":
      return "This webhook is active, so there is nothing to restart.";
    case "webhook_refused":
      return "The shop refused this change.";
    case "organisation_role_insufficient":
      return "Only an owner or an admin can change webhooks.";
    case "commerce_binding_missing":
      return "This workspace has no shop yet.";
    default:
      return "Pantry could not reach the shop. Try again.";
  }
}
