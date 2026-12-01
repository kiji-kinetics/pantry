// The webhook subscriptions of a merchant's own systems (Plan 98). The
// Webhooks page, Sous Chef and an approved proposal read and change them here.
// An add and a rotation ask the engine to show the secret later, so no answer
// of a change holds one: only `showMerchantWebhookSecret` reads it, one time.
// Pantry's own subscription (webhooks.ts) is not in the list and not changed.
import type {
  CommerceAdminClient,
  CommerceClientError,
  CommerceClientResult,
  CommerceMutationErrorV1,
  CommerceMutationReceiptV1,
  CommerceMutationResultV1,
  CommerceWebhookSubscriptionV1,
} from "@kiji-kinetics/commerce-client";
import type { Result } from "@kiji-kinetics/kernel/result";
import { sha256Hex } from "@kiji-kinetics/std";

/** Pantry's own subscription id on every merchant (webhooks.ts). */
export const PANTRY_WEBHOOK_SUBSCRIPTION_ID = "pantry";

const HOUR_SECONDS = 3_600;

export type WebhookRefusal =
  | "webhook_url_refused"
  | "webhook_exists"
  | "webhook_changed"
  | "webhook_not_found"
  | "webhook_not_failing"
  | "webhook_refused";

/** A change as the engine takes it. A frozen change of a proposal fits it. */
type WebhookChangeCommand =
  | Readonly<{
      operation: "add";
      subscriptionId: string;
      url: string;
      topics: readonly string[];
    }>
  | (WebhookTarget & Readonly<{ operation: "restart" | "delete" }>)
  | (WebhookTarget &
      Readonly<{
        operation: "rotate_secret";
        keepPreviousSecretHours: number;
      }>);

type WebhookTarget = Readonly<{
  subscriptionId: string;
  expectedRevision: number;
}>;

type WebhookChangeOutcome =
  | Readonly<{ kind: "applied"; receipt: CommerceMutationReceiptV1 }>
  | Readonly<{ kind: "refused"; code: WebhookRefusal }>
  | Readonly<{ kind: "failed"; error: CommerceClientError }>;

/** The subscriptions of the merchant's own systems, with no secret. */
export async function listMerchantWebhooks(
  client: Pick<CommerceAdminClient, "listWebhookSubscriptions">,
  merchantId: string,
): Promise<CommerceClientResult<readonly CommerceWebhookSubscriptionV1[]>> {
  const listed = await client.listWebhookSubscriptions(merchantId);
  return listed.ok
    ? {
        ok: true,
        value: listed.value.filter(
          (subscription) => subscription.id !== PANTRY_WEBHOOK_SUBSCRIPTION_ID,
        ),
      }
    : listed;
}

/**
 * The id of a new subscription. It comes from the address and the events, so
 * the same subscription is added once, whoever asks and however often.
 */
export async function merchantWebhookId(
  url: string,
  topics: readonly string[],
): Promise<string> {
  const digest = await sha256Hex(JSON.stringify([url, [...topics].sort()]));
  return `webhook_${digest.slice(0, 24)}`;
}

/** Runs one change of a subscription; a repeated key gets the first receipt. */
export async function changeMerchantWebhook(
  client: CommerceAdminClient,
  input: Readonly<{
    merchantId: string;
    idempotencyKey: string;
    change: WebhookChangeCommand;
  }>,
): Promise<WebhookChangeOutcome> {
  if (input.change.subscriptionId === PANTRY_WEBHOOK_SUBSCRIPTION_ID)
    return { kind: "refused", code: "webhook_not_found" };
  const changed = await submitChange(client, input);
  if (!changed.ok)
    return changed.error.kind === "rejected"
      ? { kind: "refused", code: refusalCode(changed.error.error) }
      : { kind: "failed", error: changed.error };
  return changed.value.outcome === "rejected"
    ? { kind: "refused", code: refusalCode(changed.value.error) }
    : { kind: "applied", receipt: changed.value.receipt };
}

async function submitChange(
  client: CommerceAdminClient,
  {
    merchantId,
    idempotencyKey,
    change,
  }: Parameters<typeof changeMerchantWebhook>[1],
): Promise<CommerceClientResult<CommerceMutationResultV1>> {
  const command = {
    merchantId,
    idempotencyKey,
    subscriptionId: change.subscriptionId,
  };
  switch (change.operation) {
    case "add": {
      const created = await client.createWebhookSubscription({
        ...command,
        url: change.url,
        topics: change.topics,
        showSecret: "later",
      });
      return created.ok ? { ok: true, value: created.value.mutation } : created;
    }
    case "rotate_secret": {
      const rotated = await client.rotateWebhookSecret({
        ...command,
        expectedRevision: change.expectedRevision,
        keepPreviousSecretSeconds:
          change.keepPreviousSecretHours * HOUR_SECONDS,
        showSecret: "later",
      });
      return rotated.ok ? { ok: true, value: rotated.value.mutation } : rotated;
    }
    case "restart":
      return client.restartWebhookSubscription({
        ...command,
        expectedRevision: change.expectedRevision,
      });
    case "delete":
      return client.deleteWebhookSubscription({
        ...command,
        expectedRevision: change.expectedRevision,
      });
  }
}

function refusalCode(error: CommerceMutationErrorV1): WebhookRefusal {
  switch (error.code) {
    case "resource_relationship_invalid":
    case "invalid_command":
      return "webhook_url_refused";
    case "resource_already_exists":
      return "webhook_exists";
    case "stale_resource_revision":
      return "webhook_changed";
    case "resource_not_found":
      return "webhook_not_found";
    case "invalid_transition":
      return "webhook_not_failing";
    default:
      return "webhook_refused";
  }
}

/**
 * Shows the secret of a subscription one time. Null: somebody read it before,
 * or the subscription changed since the list was read. The caller puts the
 * value in its one answer and nowhere else.
 */
export async function showMerchantWebhookSecret(
  client: Pick<CommerceAdminClient, "showWebhookSecret">,
  merchantId: string,
  subscriptionId: string,
  expectedRevision: number,
): Promise<Result<string | null, CommerceClientError>> {
  if (subscriptionId === PANTRY_WEBHOOK_SUBSCRIPTION_ID)
    return { ok: true, value: null };
  const shown = await client.showWebhookSecret({
    merchantId,
    subscriptionId,
    expectedRevision,
  });
  return shown.ok ? { ok: true, value: shown.value.secret } : shown;
}
