import { Type, type Static } from "typebox";
import {
  boundedList,
  defineComposedRead,
  ISO_DAY,
  ISO_TIME,
  isoTimeOrNull,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type Read,
  type ReadPart,
} from "./read";

/**
 * What needs a person now (FND-12): one list over the areas. Each area gives
 * its part, with the role and the readers of its own page, so this file names
 * no area. The order here is the order of the answer.
 */
const NEEDS_ME_KINDS = [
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
type NeedsMeKind = (typeof NEEDS_ME_KINDS)[number];

/** The most records of one kind in the answer. */
const NEEDS_ME_ITEMS = 8;

const needsMePartView = Type.Object({
  /** The Portal page that shows the records and takes the answer. */
  page: oneOf([
    "overview",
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
  ]),
  /** False: another person must do it, because this role may only read it. */
  youMayAct: Type.Boolean(),
  /** How many the read found. It is the whole number only if `more` is false. */
  count: Type.Integer({ minimum: 0 }),
  ...boundedList(
    "items",
    Type.Object({
      id: RECORD_ID,
      /** What waits, in a few words. It holds no text of an outside person. */
      what: writtenText("member", 200),
      since: orNull(ISO_TIME),
      due: orNull(ISO_DAY),
    }),
    NEEDS_ME_ITEMS,
  ),
});
type NeedsMePartView = Static<typeof needsMePartView>;

const needsMeView = Type.Object({
  ...boundedList(
    "waiting",
    Type.Object({
      kind: oneOf(NEEDS_ME_KINDS),
      ...needsMePartView.properties,
    }),
    NEEDS_ME_KINDS.length,
  ),
  /** The kinds whose store did not answer: nobody knows if they wait. */
  notRead: Type.Array(oneOf(NEEDS_ME_KINDS), {
    maxItems: NEEDS_ME_KINDS.length,
  }),
  /** Set when a kind stays out: other people read the chat, or it is outside. */
  notShownHere: orNull(writtenText("pantry", 200)),
});

/** The part of one area. */
export type NeedsMePart<Bindings> = ReadPart<NeedsMePartView, Bindings> &
  Readonly<{ id: NeedsMeKind }>;

type NeedsMeItem = Readonly<{
  id: string;
  what: string;
  since?: number | null;
  /** A calendar day. */
  due?: string | null;
}>;

/** The answer of one part. The gate cuts the list and says `more`. */
export function needsMe(
  page: NeedsMePartView["page"],
  youMayAct: boolean,
  items: readonly NeedsMeItem[],
  more = false,
): Readonly<{ kind: "found"; view: NeedsMePartView }> {
  return {
    kind: "found",
    view: {
      page,
      youMayAct,
      count: items.length,
      items: items.map(({ id, what, since, due }) => ({
        id,
        what,
        since: isoTimeOrNull(since),
        due: due ?? null,
      })),
      more,
    },
  };
}

/**
 * The part of a shop whose merchant does not open. In a shop that never set
 * Commerce up nothing waits there; any other error means that nobody knows.
 */
export function partOfNoMerchant(
  error: string,
  page: NeedsMePartView["page"],
): ReturnType<typeof needsMe> | Readonly<{ kind: "unavailable" }> {
  return error === "commerce_binding_missing"
    ? needsMe(page, false, [])
    : { kind: "unavailable" };
}

export function defineNeedsMeRead<Bindings>(
  parts: readonly NeedsMePart<Bindings>[],
): Read<Bindings, "needs_me.read"> {
  return defineComposedRead({
    id: "needs_me.read",
    title: { en: "What needs me", ja: "対応が必要なこと" },
    description:
      "List what waits for a person now, over the whole shop: actions, held steps and permissions to decide, cards of the person's chats, faults of devices and integrations, orders to pack, failed payments, late shipments, bake proposals, WhatsApp chats and email replies, low stock, purchases to order and drafts of the books. " +
      "Use it for the questions what needs me, what is open and what to do first. youMayAct false means that another person must do it. A kind in notRead could not be read, so do not say that nothing waits there. It does not hold new mail of a mailbox that has no agent.",
    words: {
      en: "what needs me today, what waits for me, what is waiting, my to-do list, open tasks, pending approvals, decisions, anything urgent, what must I do before the shop opens, what should I do first, what is wrong",
      ja: "今日やること、開店前にやること、対応が必要、承認待ち、確認待ち、未対応、保留中、判断待ち、緊急の問題、最初に何をすべき、残っている仕事、用件、私の承認を待っているもの",
    },
    view: needsMeView,
    partView: needsMePartView,
    parts,
    compose: (answers) => {
      const byKind = new Map(answers.map((answer) => [answer.id, answer]));
      return {
        waiting: NEEDS_ME_KINDS.flatMap((kind) => {
          const answer = byKind.get(kind);
          return answer?.kind === "found" && answer.view.count > 0
            ? [{ kind, ...answer.view }]
            : [];
        }),
        more: false,
        notRead: NEEDS_ME_KINDS.filter(
          (kind) => byKind.get(kind)?.kind === "unavailable",
        ),
        notShownHere: answers.some(({ kind }) => kind === "left_out")
          ? "Some kinds are not in this list, because other people read this chat or it is outside Pantry. The person sees all kinds on the Today page, or in a private chat with Sous Chef."
          : null,
      };
    },
  });
}
