import {
  advanceOrderQueueEntry,
  orderQueueMoveOfNow,
  type OrderQueueContext,
} from "@kiji-kinetics/area-cafe-contract/server/order-queue-commands";
import {
  hasMerchant,
  operationMerchant,
} from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { CommercePickupQueueEntryV2 } from "@kiji-kinetics/commerce-client";
import type {
  OrderQueueAction,
  OrderQueueAdvanceInput,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import {
  holdsDigit,
  NOT_HEARD,
  oneCode,
} from "@kiji-kinetics/operations/spoken";
import { sha256Hex } from "@kiji-kinetics/std";
import { Type } from "typebox";
import { signalShopScreens } from "../menu-screen-signal";

const RECORD_ID = "^[A-Za-z0-9_:-]{1,128}$";
const ACTIONS = ["start", "ready", "hand_over"] as const;

type AdvanceRefusal =
  | "order_queue_changed"
  | "order_queue_payment_missing"
  | "order_queue_busy"
  | "order_queue_stock_expired"
  | "order_queue_refused";

type AdvanceOutcome = Readonly<{
  fulfillmentId: string;
  action: OrderQueueAction;
  moved: boolean;
}>;

const LABELS = {
  order: { en: "Order", ja: "注文" },
  items: { en: "Items", ja: "商品" },
  stage: { en: "Stage", ja: "状況" },
} as const satisfies Readonly<Record<string, Words>>;

const STAGE = {
  waiting: { en: "waits", ja: "受付済み" },
  preparing: { en: "in preparation", ja: "準備中" },
  ready: { en: "ready for pickup", ja: "受け取り可能" },
  handed_over: { en: "handed over", ja: "お渡し済み" },
} as const satisfies Readonly<Record<string, Words>>;

const AFTER: Readonly<Record<OrderQueueAction, keyof typeof STAGE>> = {
  start: "preparing",
  ready: "ready",
  hand_over: "handed_over",
};

export const orderQueueAdvance = defineOperation({
  id: "order_queue.advance",
  title: { en: "Move an order in the order queue", ja: "注文を進める" },
  words: {
    en: "started to prepare the order, the order is ready, the order was handed over, picked up, start order",
    ja: "注文の準備を始めました、注文ができました、準備完了、お渡ししました、受け取り済み、注文を開始",
  },
  description:
    "Move one order through the shop's order queue, as staff do on the order queue page. Give the fulfillmentId of the order from order_queue_read, which finds an order by its pickup code. " +
    "action start: staff begin to prepare the order. ready: the order waits for pickup. hand_over: the buyer has the order, and it leaves the queue. " +
    "Start and ready run immediately. Only mark an order ready when the person says it is ready. The pickup board shows the step. " +
    "Hand over only when the person says that the buyer has the order. This needs a ready order and a confirmation card. It moves no money.",
  input: Type.Unsafe<OrderQueueAdvanceInput>({
    type: "object",
    properties: {
      fulfillmentId: { type: "string", pattern: RECORD_ID },
      action: { type: "string", enum: ACTIONS },
    },
    required: ["fulfillmentId", "action"],
    additionalProperties: false,
  }),
  outcome: Type.Object(
    {
      fulfillmentId: Type.String({ pattern: RECORD_ID }),
      action: Type.Unsafe<OrderQueueAction>({ type: "string", enum: ACTIONS }),
      moved: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {
    order_queue_changed: {
      status: 409,
      words: {
        en: "That order is not at that step now, or it left the queue. An order must be ready before it is handed over. Nothing changed.",
        ja: "その注文は今その段階にないか、すでに一覧にありません。お渡しの前に「受け取り可能」にしてください。変更していません。",
      },
      agent:
        "Read the queue again. If the order is unambiguous and the requested step is now valid, retry that step once. Otherwise tell the person what the queue shows.",
    },
    order_queue_payment_missing: {
      status: 409,
      words: {
        en: "That order has no payment, so it cannot be handed over. Nothing changed.",
        ja: "その注文は支払いが確認できないため、お渡しにできません。変更していません。",
      },
      agent:
        "Explain the problem. Leave this hand-over pending and continue with other orders.",
    },
    order_queue_busy: {
      status: 409,
      words: {
        en: "The shop is too busy to finish this step now. Look at the order and try again.",
        ja: "ただいま混み合っているため、この操作を完了できませんでした。注文を確認して、もう一度お試しください。",
      },
      agent:
        "Call order_queue_read before you try again: the order possibly moved a part of the way.",
    },
    order_queue_stock_expired: {
      status: 422,
      words: {
        en: "The shop refused the hand-over because the stock of this order has expired. Receive fresh stock, or cancel the order in Orders.",
        ja: "この注文の在庫は期限切れのため、お渡しにできません。新しい在庫を入荷するか、「注文」でキャンセルしてください。",
      },
      agent:
        "Explain the problem. Leave this hand-over pending and continue with other orders.",
    },
    order_queue_refused: {
      status: 422,
      words: {
        en: "The shop refused this step of the order.",
        ja: "この注文の操作は受け付けられませんでした。",
      },
      agent:
        "Report the refused step and the shop code. Continue with other orders.",
    },
  },
  subject: ({ fulfillmentId }) => ({ type: "pickup", id: fulfillmentId }),
  authority: {
    capability: CAPABILITY_KEYS.commerceOrderQueueAdvance,
    role: "operator",
    readRole: "operator",
  },
  content: {
    scope: "order-queue:cafe",
    reaches: "organisation",
    readers: "asker",
  },
  level: ({ action }) =>
    action === "start" || action === "ready" ? "immediate" : 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "order_queue_read",
  card: async (
    context: OperationCardContext<Env>,
    { fulfillmentId, action },
  ): Promise<OperationCard<AdvanceRefusal, AdvanceOutcome>> => {
    const queue = await openQueue(context);
    const entry = queue.entries.find(
      (each) => each.fulfillmentId === fulfillmentId,
    );
    if (entry === undefined) return refused("order_queue_changed");
    const move = orderQueueMoveOfNow(queue.merchant.client, entry, action);
    if (move === "changed") return refused("order_queue_changed");
    if (move === "no_payment") return refused("order_queue_payment_missing");
    const facts: readonly OperationFact[] = [
      { label: LABELS.order, before: null, after: entry.code },
      {
        label: LABELS.items,
        before: null,
        after: entry.lines
          .map(({ quantity, title }) => `${String(quantity)} × ${title}`)
          .join(", "),
        written: true,
      },
      {
        label: LABELS.stage,
        before: STAGE[stageOf(entry)],
        after: STAGE[move === "done" ? stageOf(entry) : AFTER[action]],
      },
    ];
    if (move === "done")
      return {
        kind: "unchanged",
        facts,
        outcome: { fulfillmentId, action, moved: false },
      };
    return { kind: "card", facts };
  },
  say: {
    en: ({ action, moved }) =>
      moved
        ? `The order is ${STAGE[AFTER[action]].en}.`
        : `The order was ${STAGE[AFTER[action]].en} already.`,
    ja: ({ action, moved }) =>
      `注文は${moved ? "" : "すでに"}${STAGE[AFTER[action]].ja}です。`,
  },
  spoken: {
    forms: {
      en: [
        "start [order ]{start}",
        "[order ]{ready} [is ]ready",
        "ready [order ]{ready}",
        "hand over [order ]{out}",
        "[order ]{out} (is|was) (handed over|collected|picked up)",
        "[order ]{out} (handed over|collected|picked up)",
      ],
      ja: [
        "[注文]{start}[番][の準備](を開始|開始)[しました|します]",
        "[注文]{ready}[番][は|が](できました|できた|出来ました|準備完了|準備できました|完成)",
        "[注文]{out}[番][を|は](お渡し|お渡ししました|お渡し済み|渡しました|受け取り済み|受取済み)",
      ],
    },
    read: async (context, { start, ready, out }) => {
      const code = start ?? ready ?? out ?? "";
      if (!holdsDigit(code) || !(await hasMerchant(context))) return NOT_HEARD;
      const { entries } = await openQueue(context);
      const action: OrderQueueAction =
        start !== undefined
          ? "start"
          : ready !== undefined
            ? "ready"
            : "hand_over";
      return (
        oneCode(entries, code, ({ fulfillmentId }) => ({
          fulfillmentId,
          action,
        })) ?? NOT_HEARD
      );
    },
  },
  run: async (
    context: OperationContext<Env>,
    { fulfillmentId, action },
  ): Promise<OperationRun<AdvanceOutcome, AdvanceRefusal>> => {
    const merchant = await operationMerchant(context);
    if (merchant === null) return { kind: "unavailable" };
    const moved = await advanceOrderQueueEntry(
      merchant,
      fulfillmentId,
      action,
      `queue_${(await sha256Hex(context.key)).slice(0, 32)}`,
    );
    if (moved.ok ? moved.moved : moved.code !== "order_queue_changed")
      await signalShopScreens(
        context.env,
        context.scope.organisationId,
        "orders",
      );
    if (moved.ok)
      return {
        kind: "done",
        outcome: { fulfillmentId, action, moved: moved.moved },
      };
    switch (moved.code) {
      case "commerce_unavailable":
        if (moved.nothingChanged) return { kind: "unavailable" };
        throw new Error("Commerce did not confirm the step of the order");
      case "order_queue_refused":
        return moved.field === "pickupCompletion.lotAvailability"
          ? refused("order_queue_stock_expired")
          : refused("order_queue_refused", {
              step: moved.step,
              code: moved.detail,
            });
      default:
        return refused(moved.code);
    }
  },
});

type Queue = Readonly<{
  merchant: OrderQueueContext;
  entries: readonly CommercePickupQueueEntryV2[];
}>;

async function openQueue(context: OperationCardContext<Env>): Promise<Queue> {
  const merchant = await operationMerchant(context);
  const queue =
    merchant === null
      ? null
      : await merchant.client.readPickupQueue(merchant.merchantId);
  if (merchant === null || queue === null || !queue.ok)
    throw new Error("Commerce gave no order queue");
  return { merchant, entries: queue.value.entries };
}

function stageOf(entry: CommercePickupQueueEntryV2): keyof typeof STAGE {
  if (entry.stage === "ready") return "ready";
  return entry.preparation.state === "preparing" ? "preparing" : "waiting";
}
