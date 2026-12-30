import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import { expectedCountMinor } from "@kiji-kinetics/kitchen-control-api";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { Type, type Static } from "typebox";
import type { KitchenOrganisationActor } from "../actors/organisation-kitchen-rpc";
import { changeCounterStock, counterChangeMade } from "../bakes/counter-stock";
import {
  closeShopDayFromSheet,
  readShopDayView,
  type ShopDayErrorCode,
} from "../bakes/shop-day";
import { RECORD_ID } from "./stock-parts";
import { bakeWords as words, moneyText, piecesText } from "./texts";

/**
 * The Close the day sheet (Plan 106, Plan 110 phase 2, KIT-05), as operations
 * (FND-12): the close of the shop's day with its cash count, and the discard
 * of the pieces that are left on the counter.
 */

const MINOR = Type.Integer({ minimum: 0, maximum: 1_000_000_000_000 });

const closeInput = Type.Object(
  {
    /** The date of the open day that the person saw. */
    businessDate: Type.String({ pattern: "^\\d{4}-\\d\\d-\\d\\d$" }),
    /** The expected cash that the person saw, before the cash paid out. */
    expectedBeforePaidOutMinor: Type.Integer({
      minimum: -1_000_000_000_000,
      maximum: 1_000_000_000_000,
    }),
    countedCashMinor: MINOR,
    cashPaidOutMinor: MINOR,
    nextFloatMinor: MINOR,
    /** The float that the drawer started with: only on the first close. */
    openingFloatMinor: Type.Union([MINOR, Type.Null()]),
  },
  { additionalProperties: false },
);

type CloseInput = Static<typeof closeInput>;

const closeOutcome = Type.Object(
  {
    businessDate: Type.String({ pattern: "^\\d{4}-\\d\\d-\\d\\d$" }),
    closeId: Type.String({ pattern: RECORD_ID }),
    expectedCashMinor: Type.Integer(),
    countedCashMinor: Type.Integer(),
    /** Below zero: the drawer is short. */
    differenceMinor: Type.Integer(),
    currency: Type.String({ pattern: "^[A-Z]{3}$" }),
  },
  { additionalProperties: false },
);

type CloseRefusal =
  Exclude<ShopDayErrorCode, "commerce_unavailable"> | "shop_day_float_missing";

const READ_DAY = "Call shop_day_read, and tell the person what it shows.";

function day409(sentence: Parameters<typeof words>[0], agent: string) {
  return { status: 409, words: words(sentence), agent } as const;
}

/** The engine's record of the person who acts. */
function callerOf({ actor }: Pick<OperationCardContext<Env>, "actor">): string {
  return actor.kind === "person" ? actor.member.userId : actor.workflowId;
}

/** The fetch of the engine, which a turn that lost its lease cannot use. */
function commerceFetch({
  env,
  guard,
}: Pick<OperationCardContext<Env>, "env" | "guard">): typeof fetch {
  return guard(env.COMMERCE.fetch.bind(env.COMMERCE));
}

type OpenDay = Extract<
  Awaited<ReturnType<typeof readShopDayView>> & { ok: true },
  { ok: true }
>["value"] & { state: "open" };

/**
 * The open day that the close names, or its refusal of today. Null: Commerce
 * gave no answer.
 */
async function openDayOf(
  context: OperationCardContext<Env>,
  input: CloseInput,
): Promise<OpenDay | OperationRefused<CloseRefusal> | null> {
  const view = await readShopDayView({
    env: context.env,
    scope: context.scope,
    actor: callerOf(context),
    fetcher: commerceFetch(context),
  });
  if (!view.ok)
    return view.error.code === "commerce_unavailable"
      ? null
      : refused(view.error.code);
  const day = view.value;
  if (day.state === "closed") return refused("day_already_closed");
  if (day.state === "shop_hours_not_set") return refused("shop_hours_not_set");
  if (day.state === "not_connected") return refused("commerce_not_connected");
  if (
    day.summary.businessDate !== input.businessDate ||
    day.expectedBeforePaidOutMinor !== input.expectedBeforePaidOutMinor
  )
    return refused("shop_day_changed", {
      businessDate: day.summary.businessDate,
      expectedBeforePaidOutMinor: day.expectedBeforePaidOutMinor,
    });
  if (day.firstClose && input.openingFloatMinor === null)
    return refused("shop_day_float_missing");
  if (!day.firstClose && input.openingFloatMinor !== null)
    return refused("shop_day_float_fixed");
  return day;
}

/** The count of the person, as `expectedCountMinor` and the sheet take it. */
function countOf(input: CloseInput) {
  const { businessDate: _date, openingFloatMinor, ...count } = input;
  return openingFloatMinor === null ? count : { ...count, openingFloatMinor };
}

function differenceWords(differenceMinor: number, currency: string): Words {
  if (differenceMinor === 0) return { en: "Matches", ja: "一致" };
  const amount = moneyText(Math.abs(differenceMinor), currency);
  return differenceMinor > 0
    ? { en: `${amount} over`, ja: `${amount}の過剰` }
    : { en: `${amount} short`, ja: `${amount}の不足` };
}

async function closeCard(
  context: OperationCardContext<Env>,
  input: CloseInput,
): Promise<OperationCard<CloseRefusal>> {
  const day = await openDayOf(context, input);
  if (day === null) throw new Error("Commerce gave no day of the shop");
  if ("kind" in day) return day;
  const { currency } = day.summary;
  const money = (minor: number) => moneyText(minor, currency);
  const expected = expectedCountMinor(countOf(input));
  const fact = (
    label: Words,
    value: OperationFact["after"],
  ): OperationFact => ({
    label,
    before: null,
    after: value,
  });
  return {
    kind: "card",
    facts: [
      fact({ en: "Day", ja: "営業日" }, input.businessDate),
      ...(input.openingFloatMinor === null
        ? []
        : [
            fact(
              { en: "Float at the start", ja: "開始時の釣り銭" },
              money(input.openingFloatMinor),
            ),
          ]),
      fact(
        { en: "Counted cash", ja: "数えた現金" },
        money(input.countedCashMinor),
      ),
      fact(
        { en: "Cash paid out", ja: "支払った現金" },
        money(input.cashPaidOutMinor),
      ),
      fact(
        { en: "Float for tomorrow", ja: "翌日の釣り銭" },
        money(input.nextFloatMinor),
      ),
      fact(
        { en: "The drawer should hold", ja: "あるはずの現金" },
        money(expected),
      ),
      fact(
        { en: "Difference", ja: "過不足" },
        differenceWords(input.countedCashMinor - expected, currency),
      ),
    ],
  };
}

export const shopDayClose = defineOperation({
  id: "shop_day.close",
  title: { en: "Close the day", ja: "レジを締める" },
  description:
    "Close the shop's open day with the cash that the person counted, as staff do on the Close the day sheet. The day closes one time, and the books post it. " +
    "Call shop_day_read first: give businessDate (summary.businessDate) and expectedBeforePaidOutMinor from it, so that a sale or a refund since the read refuses the close. " +
    "Give the cash that the person counted in the drawer (countedCashMinor), the cash paid from the drawer during the day (cashPaidOutMinor) and the cash that stays in the drawer as the float for tomorrow (nextFloatMinor). Give openingFloatMinor, the float that the drawer started with, only when shop_day_read says firstClose true; else null. " +
    "Each amount is in the minor unit of the currency. Do not guess a count: ask the person. The card shows the cash that the drawer should hold and the difference.",
  input: closeInput,
  outcome: closeOutcome,
  refusals: {
    shop_day_changed: {
      ...day409(
        "The cash of the day changed since you looked. Nothing was closed. Count again.",
        "The detail gives the day and the expected cash of now. Tell the person the new figure, and ask for a new count.",
      ),
    },
    shop_day_float_fixed: {
      ...day409(
        "The day opens with the float that the last close left. Nothing was closed.",
        "Give openingFloatMinor null.",
      ),
    },
    shop_day_float_missing: {
      status: 422,
      words: {
        en: "This is the first close of the shop: give the float that the drawer started with.",
        ja: "初めてのレジ締めです。開始時の釣り銭を入力してください。",
      },
      agent:
        "Ask the person for the float that the drawer started with, and give it as openingFloatMinor.",
    },
    shop_currency_unknown: {
      ...day409(
        "The shop sells nothing yet, so its day has no currency.",
        "Tell the person. Nothing closes before the first sale.",
      ),
    },
    shop_hours_not_set: {
      ...day409(
        "The shop has no opening hours, so its day has no time zone. Set the hours first.",
        "Tell the person to set the hours on the Hours & roster page first.",
      ),
    },
    day_already_closed: {
      ...day409("The shop closed this day already.", READ_DAY),
    },
    commerce_not_connected: {
      ...day409(
        "The shop has no commerce connection for its sales.",
        "Tell the person to connect the shop first.",
      ),
    },
  },
  subject: ({ businessDate }) => ({ type: "shop_day", id: businessDate }),
  authority: {
    capability: CAPABILITY_KEYS.shopDayClose,
    // An operator or a higher role closes the day on the sheet.
    role: "operator",
    readRole: "operator",
  },
  // The input holds a date and amounts, and no text of a person.
  content: {
    scope: "shop:day",
    reaches: "organisation",
    readers: "asker",
  },
  // The books post a closed day, and no step opens it again.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "shop_day_read",
  card: closeCard,
  say: {
    en: ({ differenceMinor, currency, businessDate }) =>
      `The day of ${businessDate} is closed. Cash: ${differenceWords(differenceMinor, currency).en.toLowerCase()}.`,
    ja: ({ differenceMinor, currency, businessDate }) =>
      `${businessDate}のレジを締めました。現金：${differenceWords(differenceMinor, currency).ja}。`,
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof closeOutcome>, CloseRefusal>> => {
    // A closed day goes to the engine: it answers a repeat of this close
    // with its key, or `day_already_closed`.
    const day = await openDayOf(context, input);
    if (day === null) return { kind: "unavailable" };
    if ("kind" in day && day.code !== "day_already_closed") return day;
    const closed = await closeShopDayFromSheet(
      {
        env: context.env,
        scope: context.scope,
        actor: context.actor.member.userId,
        fetcher: commerceFetch(context),
      },
      countOf(input),
      `shop_day_${context.key}`,
      input.businessDate,
    );
    if (!closed.ok) {
      // Nobody knows if the day closed: the same call again finishes it.
      if (closed.error.code === "commerce_unavailable")
        throw new Error("Commerce did not confirm the close of the day");
      return refused(closed.error.code);
    }
    const { close } = closed.value;
    return {
      kind: "done",
      outcome: {
        businessDate: close.businessDate,
        closeId: close.closeId,
        expectedCashMinor: close.expectedCash.amountMinor,
        countedCashMinor: close.countedCash.amountMinor,
        differenceMinor: close.difference.amountMinor,
        currency: close.countedCash.currency,
      },
    };
  },
});

const discardInput = Type.Object(
  {
    inventoryItemId: Type.String({ pattern: RECORD_ID }),
    /** The pieces on the counter that the person saw. */
    pieces: Type.Integer({ minimum: 1, maximum: 10_000 }),
  },
  { additionalProperties: false },
);

type DiscardInput = Static<typeof discardInput>;

const discardOutcome = Type.Object(
  { discardedPieces: Type.Integer({ minimum: 1 }) },
  { additionalProperties: false },
);

type DiscardRefusal = "close_day_changed" | "bake_stock_refused";

type CounterProduct = Readonly<{ inventoryItemId: string; name: string }>;

/**
 * The product with exactly these pieces on the counter, or the refusal. Null:
 * the Bakes page gave no answer.
 */
async function leftoverOf(
  { env, scope }: OperationCardContext<Env>,
  input: DiscardInput,
): Promise<CounterProduct | OperationRefused<DiscardRefusal> | null> {
  const organisation =
    await requireActiveOrganisationActor<KitchenOrganisationActor>({
      env,
      organisationId: scope.organisationId,
      now: Date.now(),
    });
  const board = await organisation.readBakeBoard({
    organisationId: scope.organisationId,
  });
  if (!board.ok) return null;
  const product = board.value.products.find(
    (candidate) => candidate.inventoryItemId === input.inventoryItemId,
  );
  return product === undefined || product.counterPieces !== input.pieces
    ? refused("close_day_changed", {
        counterPieces: product?.counterPieces ?? null,
      })
    : { inventoryItemId: product.inventoryItemId, name: product.name };
}

export const counterLeftoversDiscard = defineOperation({
  id: "counter_leftovers.discard",
  title: {
    en: "Discard the pieces left on the counter",
    ja: "残った商品を廃棄",
  },
  description:
    "Discard the pieces of one product that are left on the counter at the end of the day, as staff do on the Close the day sheet. The stock records them as waste. " +
    "Give inventoryItemId and pieces: the counter stock of the product now (counterPieces of bake_read products). All of them leave the counter. A sale since the read refuses the discard, and nothing changes. " +
    "For a part of the pieces, or for stock that is not on the counter, use stock_adjust.",
  input: discardInput,
  outcome: discardOutcome,
  refusals: {
    close_day_changed: {
      status: 409,
      words: words(
        "The counter stock changed since you looked. Nothing was discarded. Look again.",
      ),
      agent:
        "The detail gives the pieces on the counter now. Tell the person, and ask before you call again.",
    },
    bake_stock_refused: {
      status: 409,
      words: {
        en: "The stock refused the discard. Nothing changed.",
        ja: "在庫が廃棄を受け付けませんでした。何も変更していません。",
      },
      agent: "Call bake_read, and tell the person what the counter holds.",
    },
  },
  subject: ({ inventoryItemId }) => ({
    type: "inventory_item",
    id: inventoryItemId,
  }),
  authority: {
    capability: CAPABILITY_KEYS.commerceStockChange,
    role: "operator",
    readRole: "viewer",
  },
  // The input holds an id and a number.
  content: {
    scope: "kitchen:bakes",
    reaches: "organisation",
    readers: "asker",
  },
  // Waste leaves the stock, and no step puts it back as it was.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "bake_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<DiscardRefusal>> => {
    const product = await leftoverOf(context, input);
    if (product === null) throw new Error("The Bakes page gave no answer");
    if ("kind" in product) return product;
    return {
      kind: "card",
      facts: [
        {
          label: { en: "Product", ja: "商品" },
          before: null,
          after: product.name,
          written: true,
        },
        {
          label: { en: "Discard as waste", ja: "廃棄する数" },
          before: null,
          after: piecesText(input.pieces),
        },
      ],
    };
  },
  say: {
    en: ({ discardedPieces }) =>
      `${String(discardedPieces)} pieces left the counter as waste.`,
    ja: ({ discardedPieces }) =>
      `${String(discardedPieces)}個を廃棄として記録しました。`,
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof discardOutcome>, DiscardRefusal>> => {
    const key = `close_day_${context.key}`;
    const product = await leftoverOf(context, input);
    if (product === null) return { kind: "unavailable" };
    if ("kind" in product) {
      // A second run of the call that discarded them finds them gone.
      const made = await counterChangeMade(context.env, context.scope, key);
      if (made === null) return { kind: "unavailable" };
      return made
        ? { kind: "done", outcome: { discardedPieces: input.pieces } }
        : product;
    }
    const discarded = await changeCounterStock(context.env, context.scope, {
      // The counted item has one position in the shop.
      product: {
        inventoryItemId: product.inventoryItemId,
        productName: product.name,
        stockLocationId: null,
      },
      pieces: -input.pieces,
      key,
      reason: `Close the day: ${String(input.pieces)} pieces of ${product.name} left on the counter.`,
      changedBy: context.actor.member.userId,
      movement: "waste",
    });
    if (discarded.ok)
      return { kind: "done", outcome: { discardedPieces: input.pieces } };
    if (discarded.error.code === "bake_stock_refused")
      return refused("bake_stock_refused");
    // Nobody knows if the stock changed: the same call again finishes it.
    throw new Error("Commerce did not confirm the discard");
  },
});
