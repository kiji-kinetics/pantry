// The pickup queue (Plan 40B phase 3): the open pickups of a merchant, oldest
// first, as staff work through them and as a pickup board shows them. It
// names no buyer: an order's code and its lines are enough at the counter.
// A gift order adds the card message and the noshi that staff prepare.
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

/**
 * The code that a buyer sees for an order and that staff call out, such as
 * F-062. It comes from the order's ID alone, so that every surface agrees
 * with no stored number. Two open orders can share a code, about once in
 * 26,000 pairs.
 */
export function commercePickupCode(orderId: string): string {
  let hash = 0;
  for (const character of orderId)
    hash = (hash * 31 + (character.codePointAt(0) ?? 0)) >>> 0;
  const letter = String.fromCharCode(65 + (hash % 26));
  const digits = String(Math.floor(hash / 26) % 1000).padStart(3, "0");
  return `${letter}-${digits}`;
}

/**
 * The code as `commercePickupCode` writes it, from what a person typed or
 * said: `e-857`, `E857` and `Ｅ－８５７` are all `E-857`. Null when the text
 * is no code.
 */
export function normalizeCommercePickupCode(text: string): string | null {
  const match = /^\s*([a-z])[\s\p{Pd}ー]*(\d{3})\s*$/iu.exec(
    text.normalize("NFKC"),
  );
  return match === null
    ? null
    : `${(match[1] as string).toUpperCase()}-${match[2] as string}`;
}

/** The ticket of a pickup's made-to-order lines. A pickup has one ticket. */
export function commercePickupTicketId(
  orderId: string,
  fulfillmentId: string,
): string {
  return `preparation_ticket_${orderId}_${fulfillmentId}`;
}

const preparationSchema = Type.Union([
  /** No line is made to order: staff only mark the pickup ready. */
  ReadonlyStrictObject({ state: Type.Literal("not_needed") }),
  /** Null when the pickup's location has no active preparation station. */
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
  /** `marketplace` and `agent` only in an answer to `channels=1`. */
  channel: orderChannelSchema,
  stage: Type.Union([Type.Literal("preparing"), Type.Literal("ready")]),
  /** When the pickup entered its stage. */
  since: text,
  /** The order's captured payment; null when another tender paid for it. */
  payment: Type.Union([
    ReadonlyStrictObject({ paymentId: text, paymentRevision: revision }),
    Type.Null(),
  ]),
  lines: ImmutableArray(
    ReadonlyStrictObject({
      title: text,
      quantity: NonNegativeInteger,
      modifiers: ImmutableArray(text),
      /** The variant that the line sells, so an app can show its photo. */
      variantId: Type.Optional(text),
    }),
  ),
  preparation: preparationSchema,
};

/**
 * Version 2 adds the times of an order. Its objects are open: a reader drops a
 * field that it does not know, so a later field needs no release order.
 */
const commercePickupQueueEntryV2Schema = ReadonlyOpenObject({
  ...entryFields,
  /** When the buyer placed the order. The wait of an order starts here. */
  placedAt: utcTimestampSchema,
  /** When the shop said that it is ready; null in an answer of version 1. */
  expectedBy: Type.Union([utcTimestampSchema, Type.Null()]),
  /** True when the buyer chose the time, such as 15:00. */
  pickupChosen: Type.Boolean(),
  /**
   * The gift of the order (Plan 190), so that staff wrap it; absent: none.
   * Its message and its noshi name are text that the buyer wrote.
   */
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

// Version 1 stays until the engine that sends version 2 is in production: the
// Platform is released first (Plan 97).
const parseCommercePickupQueueV1 = wireRecordParser(
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.pickup-queue.v1"),
    merchantId: text,
    merchantRevision: NonNegativeInteger,
    entries: ImmutableArray(ReadonlyStrictObject(entryFields)),
  }),
);

/** Reads either version, as version 2. */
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
