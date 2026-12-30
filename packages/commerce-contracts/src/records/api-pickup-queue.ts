import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
} from "@kiji-kinetics/contract-schema";
import { normalizedTextSchema, utcTimestampSchema } from "./fields.ts";
import { orderChannelSchema } from "./order-channel.ts";
import { orderDetailsSchema } from "./order-details.ts";
import {
  ImmutableArray,
  ReadonlyOpenObject,
  ReadonlyStrictObject,
  wireRecordParser,
} from "./wire-objects.ts";

const text = normalizedTextSchema;
const revision = PositiveInteger;

export function commercePickupCode(orderId: string): string {
  let hash = 0;
  for (const character of orderId)
    hash = (hash * 31 + (character.codePointAt(0) ?? 0)) >>> 0;
  const letter = String.fromCharCode(65 + (hash % 26));
  const digits = String(Math.floor(hash / 26) % 1000).padStart(3, "0");
  return `${letter}-${digits}`;
}

export function normalizeCommercePickupCode(text: string): string | null {
  const match = /^\s*([a-z])[\s\p{Pd}ー]*(\d{3})\s*$/iu.exec(
    text.normalize("NFKC"),
  );
  return match === null
    ? null
    : `${(match[1] as string).toUpperCase()}-${match[2] as string}`;
}

export function commercePickupTicketId(
  orderId: string,
  fulfillmentId: string,
): string {
  return `preparation_ticket_${orderId}_${fulfillmentId}`;
}

const preparationSchema = Type.Union([
  ReadonlyStrictObject({ state: Type.Literal("not_needed") }),
  ReadonlyStrictObject({
    state: Type.Literal("not_started"),
    ticketId: text,
    stationId: Type.Union([text, Type.Null()]),
  }),
  ReadonlyStrictObject({
    state: Type.Union([
      Type.Literal("queued"),
      Type.Literal("preparing"),
      Type.Literal("completed"),
    ]),
    ticketId: text,
    ticketRevision: revision,
  }),
]);

const entryFields = {
  orderId: text,
  orderRevision: revision,
  fulfillmentId: text,
  fulfillmentRevision: revision,
  locationId: text,
  code: text,
  channel: orderChannelSchema,
  stage: Type.Union([Type.Literal("preparing"), Type.Literal("ready")]),
  since: text,
  payment: Type.Union([
    ReadonlyStrictObject({ paymentId: text, paymentRevision: revision }),
    Type.Null(),
  ]),
  lines: ImmutableArray(
    ReadonlyStrictObject({
      title: text,
      quantity: NonNegativeInteger,
      modifiers: ImmutableArray(text),
      variantId: Type.Optional(text),
    }),
  ),
  preparation: preparationSchema,
};

const commercePickupQueueEntryV2Schema = ReadonlyOpenObject({
  ...entryFields,
  placedAt: utcTimestampSchema,
  expectedBy: Type.Union([utcTimestampSchema, Type.Null()]),
  pickupChosen: Type.Boolean(),
  orderDetails: Type.Optional(orderDetailsSchema),
});
export type CommercePickupQueueEntryV2 = Static<
  typeof commercePickupQueueEntryV2Schema
>;

const commercePickupQueueV2Schema = ReadonlyOpenObject({
  schemaVersion: Type.Literal("commerce.pickup-queue.v2"),
  merchantId: text,
  merchantRevision: NonNegativeInteger,
  entries: ImmutableArray(commercePickupQueueEntryV2Schema),
});
export type CommercePickupQueueV2 = Static<typeof commercePickupQueueV2Schema>;

const parseCommercePickupQueueV2 = wireRecordParser(
  commercePickupQueueV2Schema,
);

const parseCommercePickupQueueV1 = wireRecordParser(
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.pickup-queue.v1"),
    merchantId: text,
    merchantRevision: NonNegativeInteger,
    entries: ImmutableArray(ReadonlyStrictObject(entryFields)),
  }),
);

export function parseCommercePickupQueue(
  value: unknown,
): ReturnType<typeof parseCommercePickupQueueV2> {
  const first = parseCommercePickupQueueV1(value);
  if (!first.ok) return parseCommercePickupQueueV2(value);
  return {
    ok: true,
    value: {
      ...first.value,
      schemaVersion: "commerce.pickup-queue.v2",
      entries: first.value.entries.map((entry) => ({
        ...entry,
        placedAt: entry.since,
        expectedBy: null,
        pickupChosen: false,
      })),
    },
  };
}
