import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import {
  commerceCanonicalResourceId,
  commerceProviderResourceId,
} from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import type { CommerceChangeV1 } from "@kiji-kinetics/commerce-client";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  NO_ACTIVITY_EVENTS,
  type ActivityEvent,
  type ActivityEventSource,
  type EventAuthor,
} from "@kiji-kinetics/operations/activity-events";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { roleMayOperate } from "@kiji-kinetics/tenancy/data/control-plane";
import { readDeclinedPayments } from "../declined-payments";

const SHOP_RECORDS: Readonly<
  Record<string, Readonly<{ viewer: boolean; readWith: string | null }>>
> = {
  product: { viewer: true, readWith: "commerce_entity_context" },
  sellable_variant: { viewer: true, readWith: "commerce_entity_context" },
  offer: { viewer: true, readWith: "commerce_entity_context" },
  collection: { viewer: true, readWith: null },
  menu: { viewer: true, readWith: "menu_publication_read" },
  media: { viewer: true, readWith: null },
  market: { viewer: true, readWith: null },
  location: { viewer: true, readWith: null },
  storefront: { viewer: true, readWith: null },
  sold_out_mark: { viewer: true, readWith: null },
  discount: { viewer: false, readWith: "discounts_read" },
  order: { viewer: false, readWith: "commerce_entity_context" },
  fulfillment: { viewer: false, readWith: "order_queue_read" },
  shipment: { viewer: false, readWith: "commerce_entity_context" },
  payment: { viewer: false, readWith: "payments_read" },
  payment_dispute: { viewer: false, readWith: "payments_read" },
  refund_attempt: { viewer: false, readWith: "payments_read" },
  return: { viewer: false, readWith: null },
  customer: { viewer: false, readWith: null },
  inventory_item: { viewer: false, readWith: "commerce_entity_context" },
  inventory_position: { viewer: false, readWith: "commerce_entity_context" },
  shop_day_close: { viewer: false, readWith: "shop_day_read" },
};
const MAX_CHANGES = 100;

export const shopChanges: ActivityEventSource<Env> = {
  about: "the changes of the shop",
  read: async (context, query) => {
    const record =
      query.subject === null ? null : SHOP_RECORDS[query.subject.type];
    if (record === undefined) return NO_ACTIVITY_EVENTS;
    if (!roleMayOperate(context.member.role) && record?.viewer !== true)
      return NO_ACTIVITY_EVENTS;
    const merchant = await openMemberMerchant(context.env, readerOf(context));
    if (!merchant.ok)
      return merchant.error === "commerce_binding_missing"
        ? NO_ACTIVITY_EVENTS
        : null;
    const { client, merchantId } = merchant.value;
    const { subject, personId } = query;
    const read = await client.readChanges(merchantId, {
      from: new Date(query.from).toISOString(),
      to: new Date(query.to).toISOString(),
      limit: Math.min(query.limit, MAX_CHANGES),
      ...(subject === null
        ? {}
        : {
            resource: {
              kind: subject.type,
              id:
                subject.id === null
                  ? null
                  : (commerceProviderResourceId(merchantId, subject.id) ??
                    subject.id),
            },
          }),
      ...(personId === null ? {} : { person: personId }),
    });
    if (!read.ok) return null;
    return {
      events: read.value.changes.map((change) => shopEvent(merchantId, change)),
      more: read.value.more,
    };
  },
};

function shopEvent(
  merchantId: string,
  { eventId, receiptId, kind, occurredAt, resources, actor }: CommerceChangeV1,
): ActivityEvent {
  const first =
    resources.find(({ kind }) => SHOP_RECORDS[kind] !== undefined) ??
    resources[0];
  const personId = actor?.kind === "app" ? (actor.person ?? null) : null;
  return {
    eventId,
    at: Date.parse(occurredAt),
    by: personId === null ? shopAuthor(kind) : "person",
    personId,
    event: kind,
    subject: {
      type: first?.kind ?? "merchant",
      id: commerceCanonicalResourceId(merchantId, first?.id ?? merchantId),
    },
    readWith: SHOP_RECORDS[first?.kind ?? ""]?.readWith ?? null,
    receiptId,
  };
}

function shopAuthor(kind: string): EventAuthor {
  return /^(?:payment|dispute|refund|shipment)\./u.test(kind)
    ? "provider"
    : "app";
}

export const failedPaymentEvents: ActivityEventSource<Env> = {
  about: "the declined payments",
  read: async (context, { from, to, limit, subject, personId }) => {
    if (
      !roleMayOperate(context.member.role) ||
      personId !== null ||
      (subject !== null && subject.type !== "payment")
    )
      return NO_ACTIVITY_EVENTS;
    const merchant = await openMemberMerchant(context.env, readerOf(context));
    if (!merchant.ok)
      return merchant.error === "commerce_binding_missing"
        ? NO_ACTIVITY_EVENTS
        : null;
    const { client, merchantId } = merchant.value;
    const failed = await readDeclinedPayments(client, merchantId, { from, to });
    if (failed === null) return null;
    const declined = failed.payments
      .filter(
        ({ paymentAttemptId }) =>
          subject === null ||
          subject.id === null ||
          subject.id === paymentAttemptId,
      )
      .map(({ paymentAttemptId, at }): ActivityEvent => ({
        eventId: `declined:${paymentAttemptId}`,
        at,
        by: "provider",
        personId: null,
        event: "payment.declined",
        subject: { type: "payment", id: paymentAttemptId },
        readWith: "payments_read",
        receiptId: null,
      }))
      .sort((left, right) => right.at - left.at);
    return {
      events: declined.slice(0, limit),
      more: declined.length > limit || failed.truncated,
    };
  },
};
