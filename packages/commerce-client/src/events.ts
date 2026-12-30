import type { CommerceEngineTimestamp } from "./commerce-resources.ts";
import {
  type CommerceDeliveryV1,
  type CommerceMutationResultV1,
  type CommerceReceivedDeliveryV1,
} from "./mutations.ts";
import type {
  CommerceChangesV1,
  CommerceResourceEventsV1,
} from "@kiji-kinetics/commerce-contracts/records/api-events";
import {
  parseCreateCommerceWebhookSubscriptionV1 as parseCreateCommerceWebhookSubscriptionV1Record,
  parseCommerceFeedConsumerV1 as parseCommerceFeedConsumerV1Record,
  parseCommerceReceivedEventPageV1 as parseCommerceReceivedEventPageV1Record,
  parseCommerceChangesV1 as parseCommerceChangesV1Record,
  parseCommerceResourceEventsV1 as parseCommerceResourceEventsV1Record,
  parseCommerceWebhookEventV1 as parseCommerceWebhookEventV1Record,
  parseCommerceWebhookSecretRotatedV1 as parseCommerceWebhookSecretRotatedV1Record,
  parseCommerceWebhookSubscriptionCommandV1 as parseCommerceWebhookSubscriptionCommandV1Record,
  parseCommerceWebhookSubscriptionCreatedV1 as parseCommerceWebhookSubscriptionCreatedV1Record,
  parseCommerceWebhookSubscriptionsV1 as parseCommerceWebhookSubscriptionsV1Record,
} from "@kiji-kinetics/commerce-contracts/records/api-events";
import { decodeRecord } from "./entity-plane/record-decoding.ts";

export type CommerceEventResourceV1 = Readonly<{
  kind: string;
  id: string;
  revision: number;
}>;

export type CommerceEventV1 = Readonly<{
  eventId: string;
  cursor: string;
  kind: string;
  merchantRevision: number;
  occurredAt: CommerceEngineTimestamp;
  resources: readonly CommerceEventResourceV1[];
  delivery: CommerceDeliveryV1;
}>;

export type CommerceEventPageV1 = Readonly<{
  schemaVersion: "commerce.events.v1";
  events: readonly CommerceEventV1[];
  nextCursor: string | null;
}>;

export type CommerceReceivedEventV1 = Omit<CommerceEventV1, "delivery"> &
  Readonly<{ delivery: CommerceReceivedDeliveryV1 }>;

export type CommerceReceivedEventPageV1 = Omit<
  CommerceEventPageV1,
  "events"
> &
  Readonly<{ events: readonly CommerceReceivedEventV1[] }>;

export type CommerceFeedConsumerV1 = Readonly<{
  consumerId: string;
  cursor: string;
  updatedAt: string | null;
}>;

export function parseFeedConsumer(value: unknown): CommerceFeedConsumerV1 {
  return decodeRecord(parseCommerceFeedConsumerV1Record, value);
}

export type CommerceWebhookEventV1 = Readonly<{
  schemaVersion: "commerce.webhook-event.v1";
  eventId: string;
  kind: string;
  merchantId: string;
  merchantRevision: number;
  occurredAt: CommerceEngineTimestamp;
  resources: readonly CommerceEventResourceV1[];
}>;

export type CommerceWebhookSubscriptionV1 = Readonly<{
  id: string;
  revision: number;
  url: string;
  topics: readonly string[];
  state: "active" | "failing";
  failedEvents: number;
  delivered: number;
  pending: number;
  previousSecretExpiresAt: CommerceEngineTimestamp | null;
  secretUnshown: boolean;
  createdAt: CommerceEngineTimestamp;
  occurredAt: CommerceEngineTimestamp;
}>;

export type CreateCommerceWebhookSubscriptionV1 = Readonly<{
  schemaVersion: "commerce.create-webhook-subscription.v1";
  merchantId: string;
  idempotencyKey: string;
  requestedAt: CommerceEngineTimestamp;
  subscriptionId: string;
  url: string;
  topics: readonly string[];
}>;

export type CommerceWebhookSubscriptionCreatedV1 = Readonly<{
  schemaVersion: "commerce.webhook-subscription-created.v1";
  mutation: CommerceMutationResultV1;
  secret: string | null;
}>;

type WebhookSubscriptionCommandBase = Readonly<{
  merchantId: string;
  idempotencyKey: string;
  requestedAt: CommerceEngineTimestamp;
  subscriptionId: string;
  expectedRevision: number;
}>;

export type RestartCommerceWebhookSubscriptionV1 =
  WebhookSubscriptionCommandBase &
    Readonly<{ schemaVersion: "commerce.restart-webhook-subscription.v1" }>;

export type RotateCommerceWebhookSecretV1 = WebhookSubscriptionCommandBase &
  Readonly<{
    schemaVersion: "commerce.rotate-webhook-secret.v1";
    keepPreviousSecretSeconds: number;
  }>;

export type DeleteCommerceWebhookSubscriptionV1 =
  WebhookSubscriptionCommandBase &
    Readonly<{ schemaVersion: "commerce.delete-webhook-subscription.v1" }>;

export type CommerceWebhookSubscriptionCommandV1 =
  | RestartCommerceWebhookSubscriptionV1
  | RotateCommerceWebhookSecretV1
  | DeleteCommerceWebhookSubscriptionV1;

export type CommerceWebhookSecretRotatedV1 = Readonly<{
  schemaVersion: "commerce.webhook-secret-rotated.v1";
  mutation: CommerceMutationResultV1;
  secret: string | null;
}>;

export function parseCreateWebhookSubscriptionCommand(value: unknown): CreateCommerceWebhookSubscriptionV1 {
  return decodeRecord(parseCreateCommerceWebhookSubscriptionV1Record, value);
}

export function parseWebhookSubscriptionCommand(value: unknown): CommerceWebhookSubscriptionCommandV1 {
  return decodeRecord(parseCommerceWebhookSubscriptionCommandV1Record, value);
}

export function webhookTopicMatches(topic: string, kind: string): boolean {
  if (topic === "*") return true;
  if (topic.endsWith(".*")) return kind.startsWith(topic.slice(0, -1));
  return topic === kind;
}

export function parseEventPage(value: unknown): CommerceReceivedEventPageV1 {
  return decodeRecord(parseCommerceReceivedEventPageV1Record, value);
}

export type {
  CommerceChangesV1,
  CommerceChangeV1,
  CommerceResourceEventsV1,
  CommerceResourceEventV1,
} from "@kiji-kinetics/commerce-contracts/records/api-events";

export function parseResourceEvents(value: unknown): CommerceResourceEventsV1 {
  return decodeRecord(parseCommerceResourceEventsV1Record, value);
}

export function parseChanges(value: unknown): CommerceChangesV1 {
  return decodeRecord(parseCommerceChangesV1Record, value);
}

export function parseWebhookEvent(value: unknown): CommerceWebhookEventV1 {
  return decodeRecord(parseCommerceWebhookEventV1Record, value);
}

export function parseWebhookSubscriptions(
  value: unknown,
): readonly CommerceWebhookSubscriptionV1[] {
  return decodeRecord(parseCommerceWebhookSubscriptionsV1Record, value);
}

export function parseWebhookSubscriptionCreated(
  value: unknown,
): CommerceWebhookSubscriptionCreatedV1 {
  return decodeRecord(parseCommerceWebhookSubscriptionCreatedV1Record, value);
}

export function parseWebhookSecretRotated(
  value: unknown,
): CommerceWebhookSecretRotatedV1 {
  return decodeRecord(parseCommerceWebhookSecretRotatedV1Record, value);
}
