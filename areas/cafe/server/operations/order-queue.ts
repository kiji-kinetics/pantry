import {
  advanceOrderQueueEntry,
  orderQueueMoveOfNow,
  type OrderQueueContext,
} from "@kiji-kinetics/area-cafe-contract/server/order-queue-commands";
import { operationMerchant } from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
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
import { heardKey } from "@kiji-kinetics/operations/spoken";
import { sha256Hex } from "@kiji-kinetics/std";
import { Type } from "typebox";
import { signalShopScreens } from "../menu-screen-signal";

/**
 * The step of an order in the shop's order queue, as an operation (FND-12):
 * staff start an order, mark it ready and hand it over. The page, the agent
 * and a spoken command run the same commands of the queue (CAFE-01).
 */

const RECORD_ID = "^[A-Za-z0-9_:-]{1,128}$";
const ACTIONS = ["start", "ready", "hand_over"] as const;

type AdvanceRefusal =
  | "order_queue_changed"
  | "order_queue_payment_missing"
  | "order_queue_busy"
  | "order_queue_stock_expired"
  | "order_queue_refused"
  | "order_queue_code_unknown"
  | "order_queue_step_unknown";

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

/** The words that a person says for each step, in one spoken form. */
const HEARD_STEPS: Readonly<Record<OrderQueueAction, readonly string[]>> = {
  start: ["started", "in preparation", "開始", "準備開始", "準備中"],
  ready: ["ready", "done", "準備完了", "できました", "完成"],
  hand_over: [
    "handed over",
    "picked up",
    "collected",
    "お渡し",
    "お渡し済み",
    "渡しました",
  ],
};

export const orderQueueAdvance = defineOperation({
  id: "order_queue.advance",
  title: { en: "Move an order in the order queue", ja: "注文を進める" },
  description:
    "Move one order through the shop's order queue, as staff do on the order queue page. Give the fulfillmentId of the order from order_queue_read, which finds an order by its pickup code. " +
    "action start: staff begin to prepare the order. ready: the order waits for pickup. hand_over: the buyer has the order, and it leaves the queue. " +
    "An order must be ready before it is handed over. Hand over only when the person says that the buyer has the order. It moves no money. The order queue page and the pickup board show the step.",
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
      /** False: the order was at the step or past it already. */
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
        "Call order_queue_read and tell the person what the queue shows now. Do not call the tool again in this turn.",
    },
    order_queue_payment_missing: {
      status: 409,
      words: {
        en: "That order has no payment, so it cannot be handed over. Nothing changed.",
        ja: "その注文は支払いが確認できないため、お渡しにできません。変更していません。",
      },
      agent: "Tell the person. Do not call the tool again in this turn.",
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
      agent: "Tell the person. Do not call the tool again in this turn.",
    },
    order_queue_refused: {
      status: 422,
      words: {
        en: "The shop refused this step of the order.",
        ja: "この注文の操作は受け付けられませんでした。",
      },
      agent:
        "The detail gives the step and the code of the shop. Tell the person. Do not call the tool again in this turn.",
    },
    order_queue_code_unknown: {
      status: 404,
      words: {
        en: "The order queue has no order with that code.",
        ja: "その番号の注文は一覧にありません。",
      },
      agent: "Call order_queue_read for the open orders.",
    },
    order_queue_step_unknown: {
      status: 422,
      words: {
        en: "Say if the order is started, ready or handed over.",
        ja: "注文が「開始」「準備完了」「お渡し」のどれかを言ってください。",
      },
    },
  },
  subject: ({ fulfillmentId }) => ({ type: "pickup", id: fulfillmentId }),
  authority: {
    capability: CAPABILITY_KEYS.commerceOrderQueueAdvance,
    role: "operator",
    readRole: "operator",
  },
  // An id and a step: the input holds no text.
  content: {
    scope: "order-queue:cafe",
    reaches: "organisation",
    readers: "asker",
  },
  // The buyer sees the step on the pickup board, and no step takes it back.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "order_queue_read",
  card: async (
    context: OperationCardContext<Env>,
    { fulfillmentId, action },
  ): Promise<OperationCard<AdvanceRefusal>> => {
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
      en: ["order {code} is {step}"],
      ja: ["注文{code}は{step}", "注文{code}を{step}"],
    },
    read: async (context, { code = "", step = "" }) => {
      const action = ACTIONS.find((each) =>
        HEARD_STEPS[each].some((word) => heardKey(word) === heardKey(step)),
      );
      if (action === undefined) return refused("order_queue_step_unknown");
      const named = (await openQueue(context)).entries.filter(
        (each) => heardKey(each.code) === heardKey(code),
      );
      // Two open orders with one code: the person names the order on the page.
      return named.length !== 1 || named[0] === undefined
        ? refused("order_queue_code_unknown")
        : {
            kind: "input",
            input: { fulfillmentId: named[0].fulfillmentId, action },
          };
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
    // The pickup board and the open pages read the queue again: a step that
    // nobody confirmed possibly moved the order too.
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
        // The gate records "not known", and the agent reads the queue.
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

/** The open pickups of now. An error: a card with no read shows nothing. */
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
