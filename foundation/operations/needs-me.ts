import {
  NEEDS_ME_KINDS,
  NEEDS_ME_PAGES,
  type NeedsMeKind,
} from "@kiji-kinetics/control-api/portal/needs-me";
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

const NEEDS_ME_ITEMS = 8;

const needsMePartView = Type.Object({
  page: oneOf(NEEDS_ME_PAGES),
  youMayAct: Type.Boolean(),
  count: Type.Integer({ minimum: 0 }),
  atLeast: Type.Boolean(),
  ...boundedList(
    "items",
    Type.Object({
      id: RECORD_ID,
      what: writtenText("member", 200),
      since: orNull(ISO_TIME),
      due: orNull(ISO_DAY),
    }),
    NEEDS_ME_ITEMS,
  ),
});
type NeedsMePartView = Static<typeof needsMePartView>;

const KIND_WORDS: Readonly<
  Record<NeedsMeKind, Readonly<{ one: string; many: string; ja: string }>>
> = {
  action_approval: {
    one: "action to approve",
    many: "actions to approve",
    ja: "承認待ちの操作",
  },
  held_step: { one: "held step", many: "held steps", ja: "保留中の手順" },
  permission_request: {
    one: "permission request",
    many: "permission requests",
    ja: "権限の依頼",
  },
  operation: {
    one: "card to decide",
    many: "cards to decide",
    ja: "決定待ちのカード",
  },
  card_draft: {
    one: "draft to confirm",
    many: "drafts to confirm",
    ja: "確認待ちの下書き",
  },
  device_fault: {
    one: "device fault",
    many: "device faults",
    ja: "デバイスの異常",
  },
  integration_fault: {
    one: "connection fault",
    many: "connection faults",
    ja: "連携の異常",
  },
  order_to_pack: {
    one: "order to pack",
    many: "orders to pack",
    ja: "梱包する注文",
  },
  failed_payment: {
    one: "failed payment",
    many: "failed payments",
    ja: "失敗した支払い",
  },
  delayed_shipment: {
    one: "late shipment",
    many: "late shipments",
    ja: "遅れている配送",
  },
  bake_proposal: {
    one: "bake to decide",
    many: "bakes to decide",
    ja: "決定待ちの焼成",
  },
  whatsapp_chat: {
    one: "WhatsApp chat",
    many: "WhatsApp chats",
    ja: "WhatsAppの会話",
  },
  email_reply: {
    one: "email reply",
    many: "email replies",
    ja: "メールの返信",
  },
  low_stock: {
    one: "item low in stock",
    many: "items low in stock",
    ja: "在庫が少ない品目",
  },
  purchase_to_order: {
    one: "purchase to order",
    many: "purchases to order",
    ja: "発注する品目",
  },
  books_draft: {
    one: "draft of the books",
    many: "drafts of the books",
    ja: "帳簿の下書き",
  },
};

const needsMeView = Type.Object({
  ...boundedList(
    "waiting",
    Type.Object({
      kind: oneOf(NEEDS_ME_KINDS),
      ...needsMePartView.properties,
    }),
    NEEDS_ME_KINDS.length,
  ),
  notRead: Type.Array(oneOf(NEEDS_ME_KINDS), {
    maxItems: NEEDS_ME_KINDS.length,
  }),
  notShownHere: orNull(writtenText("pantry", 200)),
});

export type NeedsMePart<Bindings> = ReadPart<NeedsMePartView, Bindings> &
  Readonly<{ id: NeedsMeKind }>;

type NeedsMeItem = Readonly<{
  id: string;
  what: string;
  since?: number | null;
  due?: string | null;
}>;

export function needsMe(
  page: NeedsMePartView["page"],
  youMayAct: boolean,
  items: readonly NeedsMeItem[],
  atLeast = false,
): Readonly<{ kind: "found"; view: NeedsMePartView }> {
  return {
    kind: "found",
    view: {
      page,
      youMayAct,
      count: items.length,
      atLeast,
      items: items.map(({ id, what, since, due }) => ({
        id,
        what,
        since: isoTimeOrNull(since),
        due: due ?? null,
      })),
      more: atLeast,
    },
  };
}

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
      "Use it for the questions what needs me, what is open and what to do first. youMayAct false means that another person must do it. atLeast true means that more wait than count says. A kind in notRead could not be read, so do not say that nothing waits there. It does not hold new mail of a mailbox that has no agent.",
    words: {
      en: "what needs me today, what waits for me, what is waiting, my to-do list, open tasks, pending approvals, decisions, anything urgent, what must I do before the shop opens, what should I do first, what is wrong",
      ja: "今日やること、開店前にやること、対応が必要、承認待ち、確認待ち、未対応、保留中、判断待ち、緊急の問題、最初に何をすべき、残っている仕事、用件、私の承認を待っているもの",
    },
    spoken: {
      forms: {
        en: [
          "what (needs me|needs doing|do i need to do|must i do|should i do|is waiting for me|is waiting)[ today| first| this morning]",
          "(read|tell me) my (list|to do list)",
        ],
        ja: [
          "[今日|本日|今]{need:やること|やるべきこと|対応が必要なこと|対応が必要なもの}は[何|なに|何ですか|なんですか]",
          "[今日|今日は|今]何を{need:すればいい|すればいいですか|しますか}",
        ],
      },
      say: { en: needsMeInEnglish, ja: needsMeInJapanese },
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

type NeedsMeSpoken = Readonly<{
  waiting: readonly Readonly<{
    kind: NeedsMeKind;
    youMayAct: boolean;
    count: number;
  }>[];
  notRead: readonly NeedsMeKind[];
  notShownHere: string | null;
}>;

function countsOf(view: NeedsMeSpoken) {
  const { waiting } = view;
  const total = (list: NeedsMeSpoken["waiting"]) =>
    list.reduce((sum, { count }) => sum + count, 0);
  const mine = waiting.filter(({ youMayAct }) => youMayAct);
  return {
    mine,
    wholeShop: view.notRead.length === 0 && view.notShownHere === null,
    count: total(mine),
    others: total(waiting.filter(({ youMayAct }) => !youMayAct)),
  };
}

function needsMeInEnglish(view: NeedsMeSpoken): string {
  const { mine, count, others, wholeShop } = countsOf(view);
  const kinds = mine.map(
    ({ kind, count: each }) =>
      `${String(each)} ${KIND_WORDS[kind][each === 1 ? "one" : "many"]}`,
  );
  return [
    count === 0
      ? wholeShop
        ? "Nothing waits for you now."
        : "I found nothing for you in the lists that I can read here."
      : `${count === 1 ? "1 thing waits" : `${String(count)} things wait`} for you: ${new Intl.ListFormat("en").format(kinds)}.`,
    ...(others === 0 ? [] : [`${String(others)} more for other people.`]),
    ...(view.notRead.length === 0
      ? []
      : ["Pantry could not read each list, so more can wait."]),
    ...(view.notShownHere === null ? [] : ["More can be on the Today page."]),
  ].join(" ");
}

function needsMeInJapanese(view: NeedsMeSpoken): string {
  const { mine, count, others, wholeShop } = countsOf(view);
  const kinds = mine.map(
    ({ kind, count: each }) => `${KIND_WORDS[kind].ja}${String(each)}件`,
  );
  return [
    count === 0
      ? wholeShop
        ? "今、対応が必要なものはありません。"
        : "ここで読める一覧には、対応が必要なものはありません。"
      : `対応が必要なものは${String(count)}件です。${kinds.join("、")}。`,
    ...(others === 0
      ? []
      : [`ほかの人の対応待ちが${String(others)}件あります。`]),
    ...(view.notRead.length === 0
      ? []
      : ["読み取れない一覧があるため、ほかにもある可能性があります。"]),
    ...(view.notShownHere === null
      ? []
      : ["ほかにも「今日」のページにある可能性があります。"]),
  ].join("");
}
