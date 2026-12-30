import { literalUnion } from "@kiji-kinetics/contract-schema";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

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

const needsMeViewSchema = Type.Object({
  waiting: Type.Array(
    Type.Object({
      kind: needsMeKind,
      page: literalUnion(NEEDS_ME_PAGES),
      youMayAct: Type.Boolean(),
      count: Type.Integer({ minimum: 0 }),
      atLeast: Type.Boolean(),
    }),
  ),
  notRead: Type.Array(needsMeKind),
});

export type NeedsMeView = Static<typeof needsMeViewSchema>;
export type NeedsMeWaiting = NeedsMeView["waiting"][number];

export function parseNeedsMeView(raw: unknown): NeedsMeView {
  if (!Value.Check(needsMeViewSchema, raw))
    throw new Error("What needs the person is unavailable.");
  return raw;
}
