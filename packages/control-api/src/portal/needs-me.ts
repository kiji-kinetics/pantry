import { literalUnion } from "@kiji-kinetics/contract-schema";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

/**
 * "What needs me" (FND-12): the read `needs_me.read`, as Today and the agent
 * get it. The order of the kinds is the order of the answer.
 */
export const NEEDS_ME_KINDS = [
  "action_approval",
  "held_step",
  "permission_request",
  "operation",
  "card_draft",
  "device_fault",
  "integration_fault",
  "order_to_pack",
  "failed_payment",
  "delayed_shipment",
  "bake_proposal",
  "whatsapp_chat",
  "email_reply",
  "low_stock",
  "purchase_to_order",
  "books_draft",
] as const;
export type NeedsMeKind = (typeof NEEDS_ME_KINDS)[number];

/** The Portal pages that show the records of a kind and take the answer. */
export const NEEDS_ME_PAGES = [
  "overview",
  "access",
  "chat",
  "devices",
  "integrations",
  "orders",
  "payments",
  "bakes",
  "inbox",
  "inventory",
  "suppliers",
  "books",
] as const;

const needsMeKind = literalUnion(NEEDS_ME_KINDS);

/** What a page reads of the answer: the kinds, with no record of them. */
const needsMeViewSchema = Type.Object({
  waiting: Type.Array(
    Type.Object({
      kind: needsMeKind,
      page: literalUnion(NEEDS_ME_PAGES),
      /** False: another person must do it. */
      youMayAct: Type.Boolean(),
      count: Type.Integer({ minimum: 0 }),
      /** True: more wait than `count` says. */
      atLeast: Type.Boolean(),
    }),
  ),
  /** The kinds whose store did not answer: nobody knows if they wait. */
  notRead: Type.Array(needsMeKind),
});

export type NeedsMeView = Static<typeof needsMeViewSchema>;
export type NeedsMeWaiting = NeedsMeView["waiting"][number];

export function parseNeedsMeView(raw: unknown): NeedsMeView {
  if (!Value.Check(needsMeViewSchema, raw))
    throw new Error("What needs the person is unavailable.");
  return raw;
}
