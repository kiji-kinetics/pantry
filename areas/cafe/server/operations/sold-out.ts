import {
  readCafeSoldOutMenu,
  setSoldOutMark,
  type CafeSoldOutMenu,
  type OrderQueueContext,
} from "@kiji-kinetics/area-cafe-contract/server/order-queue-commands";
import {
  SELL_OUT_ASK_ID,
  recordSellOutAsk,
  type SellOutAskRequest,
} from "@kiji-kinetics/area-cafe-contract/server/sell-outs";
import {
  hasMerchant,
  operationMerchant,
} from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { isIanaTimezone, type SoldOutItem } from "@kiji-kinetics/control-api";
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
import { orNull } from "@kiji-kinetics/operations/read";
import { NOT_HEARD, oneNamed } from "@kiji-kinetics/operations/spoken";
import { sha256Hex } from "@kiji-kinetics/std";
import { Type, type Static } from "typebox";
import { readShopTimeZone } from "../data/shop-hours";
import { signalShopScreens } from "../menu-screen-signal";

const RECORD_ID = "^[A-Za-z0-9_:-]{1,128}$";
const TIME_ZONE = "^[A-Za-z0-9_+/-]{1,64}$";
const ASK_ID = SELL_OUT_ASK_ID.source;

const LABELS = {
  item: { en: "Item", ja: "商品" },
  soldOut: { en: "Sold out today", ja: "本日売り切れ" },
  asked: { en: "Customers who asked", ja: "尋ねたお客様" },
} as const satisfies Readonly<Record<string, Words>>;

const YES: Words = { en: "yes", ja: "はい" };
const NO: Words = { en: "no", ja: "いいえ" };

const NOT_ON_MENU = {
  status: 404,
  words: {
    en: "That item is not on the published café menu. Nothing changed.",
    ja: "その商品は公開中のカフェメニューにありません。変更していません。",
  },
  agent:
    "Call sold_out_read for the items of the menu. Do not guess a variantId.",
} as const;

const BUSY = {
  status: 409,
  words: {
    en: "The shop is too busy to take this now. Try again in a moment.",
    ja: "ただいま混み合っているため、受け付けられませんでした。少ししてからもう一度お試しください。",
  },
} as const;

type MarkRefusal =
  | "sold_out_item_not_on_menu"
  | "sold_out_no_clock"
  | "sold_out_refused"
  | "sold_out_busy";

type MarkOutcome = Readonly<{
  variantId: string;
  soldOut: boolean;
  changed: boolean;
}>;

export const soldOutMark = defineOperation({
  id: "sold_out.mark",
  title: { en: "Mark an item sold out today", ja: "本日売り切れにする" },
  words: {
    en: "is sold out, we sold out of, we ran out of, none left, the last one is gone, back on sale, we have it again",
    ja: "売り切れました、売り切れです、完売しました、品切れです、なくなりました、もうありません、販売を再開、また出せます",
  },
  description:
    "Mark one menu item sold out for today, or put it back on sale, as staff do on the order queue page. Give a variantId from sold_out_read. " +
    "soldOut true: the item is sold out until the shop's next midnight. soldOut false: the mark is gone, and the item is on sale again. " +
    "deviceTimeZone: null. Pantry knows the time zone of the shop, so do not ask the person for one. " +
    "Screens and the order page show the mark, and checkout refuses the item. The stock count and the price do not change.",
  input: Type.Object(
    {
      variantId: Type.String({ pattern: RECORD_ID }),
      soldOut: Type.Boolean(),
      deviceTimeZone: orNull(Type.String({ pattern: TIME_ZONE })),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      variantId: Type.String({ pattern: RECORD_ID }),
      soldOut: Type.Boolean(),
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {
    sold_out_item_not_on_menu: NOT_ON_MENU,
    sold_out_no_clock: {
      status: 409,
      words: {
        en: "The shop has no opening hours yet, so the mark has no midnight to end at. Set the hours on the Hours & roster page first. Nothing changed.",
        ja: "営業時間がまだ登録されていないため、売り切れの表示を終える時刻が決まりません。先に「営業時間とシフト」で登録してください。変更していません。",
      },
      agent: "Tell the person. Do not call the tool again in this turn.",
    },
    sold_out_refused: {
      status: 409,
      words: {
        en: "The shop refused this mark. Nothing changed.",
        ja: "売り切れの表示は受け付けられませんでした。変更していません。",
      },
      agent: "Tell the person. Do not call the tool again in this turn.",
    },
    sold_out_busy: BUSY,
  },
  subject: ({ variantId }) => ({ type: "menu_item", id: variantId }),
  authority: {
    capability: CAPABILITY_KEYS.commerceSoldOutMark,
    role: "operator",
    readRole: "operator",
  },
  content: {
    scope: "sold-out:cafe",
    reaches: "organisation",
    readers: "asker",
  },
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "sold_out.mark",
    input: ({ variantId, soldOut, deviceTimeZone }, { changed }) => ({
      variantId,
      soldOut: changed ? !soldOut : soldOut,
      deviceTimeZone,
    }),
  },
  readBack: "sold_out_read",
  card: async (
    context: OperationCardContext<Env>,
    { variantId, soldOut },
  ): Promise<OperationCard<MarkRefusal>> => {
    const { menu } = await openMenu(context);
    const item = menu.items.find((each) => each.variantId === variantId);
    if (item === undefined) return refused("sold_out_item_not_on_menu");
    return {
      kind: "card",
      facts: [
        itemFact(item),
        {
          label: LABELS.soldOut,
          before: isMarked(item, context.now) ? YES : NO,
          after: soldOut ? YES : NO,
        },
      ],
    };
  },
  say: {
    en: ({ soldOut, changed }) =>
      soldOut
        ? changed
          ? "The item is sold out for today."
          : "The item was sold out already."
        : changed
          ? "The item is on sale again."
          : "The item had no sold out mark.",
    ja: ({ soldOut, changed }) =>
      soldOut
        ? changed
          ? "この商品を本日売り切れにしました。"
          : "この商品はすでに売り切れの表示です。"
        : changed
          ? "この商品の販売を再開しました。"
          : "この商品に売り切れの表示はありません。",
  },
  spoken: {
    forms: {
      en: [
        "mark [the |our ]{gone} [as ]sold out[ today| for today]",
        "we (are|have|) sold out of [the ]{gone}",
        "we sold out of [the ]{gone}",
        "sold out of [the ]{gone}",
        "we (are|ran|have run) out of [the ]{gone}",
        "[the ]{gone} (is|are) (sold out|finished|all gone)[ today| for today]",
        "[the ]{gone} sold out[ today| for today]",
        "put [the ]{back} back on sale",
        "[the ]{back} (is|are) (back on sale|on sale again|back)",
        "we have [the ]{back} again",
      ],
      ja: [
        "{back}(の販売を再開|を販売再開|は販売再開|販売再開)[しました|します]",
        "{back}(をまた出せます|また出せます|がまたあります)",
        "{gone}[は|が|を](売り切れ|売切れ|品切れ|完売)[に|しました|ました]",
        "{gone}[は|が](なくなりました|もうありません)",
      ],
    },
    read: async (context, { gone, back }) => {
      if (!(await hasMerchant(context))) return NOT_HEARD;
      const { menu } = await openMenu(context);
      return (
        oneNamed(
          menu.items,
          ({ variantId, title }) => menu.names.get(variantId) ?? title,
          gone ?? back,
          ({ variantId }) => ({
            variantId,
            soldOut: gone !== undefined,
            deviceTimeZone: null,
          }),
        ) ?? NOT_HEARD
      );
    },
  },
  run: async (
    context: OperationContext<Env>,
    { variantId, soldOut, deviceTimeZone },
  ): Promise<OperationRun<MarkOutcome, MarkRefusal>> => {
    const open = await shopMenu(context);
    if (open === null) return { kind: "unavailable" };
    const { merchant, menu } = open;
    const item = menu.items.find((each) => each.variantId === variantId);
    if (item === undefined) return refused("sold_out_item_not_on_menu");
    const done = (changed: boolean) =>
      ({ kind: "done", outcome: { variantId, soldOut, changed } }) as const;
    if (isMarked(item, context.now) === soldOut) return done(false);
    const timeZone = soldOut
      ? await shopClock(context, menu, deviceTimeZone)
      : null;
    if (soldOut && timeZone === null) return refused("sold_out_no_clock");
    const marked = await setSoldOutMark(
      merchant,
      { locationId: menu.locationId, variantId },
      timeZone === null ? { kind: "cleared" } : { kind: "today", timeZone },
      await shopKey("soldout", context.key),
    );
    if (marked.ok || marked.code === "commerce_unavailable")
      await signalShopScreens(
        context.env,
        context.scope.organisationId,
        "sold_out",
      );
    if (marked.ok) return done(true);
    if (marked.code !== "commerce_unavailable") return refused(marked.code);
    if (marked.nothingChanged) return { kind: "unavailable" };
    throw new Error("Commerce did not confirm the sold out mark");
  },
});

type AskRefusal =
  | "sold_out_item_not_on_menu"
  | "sell_out_ask_on_sale"
  | "sell_out_ask_refused"
  | "sell_out_ask_busy";

const askInput = Type.Object(
  {
    variantId: Type.String({ pattern: RECORD_ID }),
    askId: Type.String({ pattern: ASK_ID }),
  },
  { additionalProperties: false },
);

type Ask = Static<typeof askInput>;

const sameAsk = ({ variantId, askId }: Ask): Ask => ({ variantId, askId });

const ASK_STEP = {
  subject: ({ askId }: Ask) => ({ type: "sell_out_ask", id: askId }),
  authority: {
    capability: CAPABILITY_KEYS.commerceSoldOutMark,
    role: "operator",
    readRole: "operator",
  },
  content: {
    scope: "sold-out:cafe",
    reaches: "organisation",
    readers: "asker",
  },
  level: 1,
  repeat: "value",
  readBack: "sell_out_report_read",
} as const;

const ASK_REFUSED = {
  status: 422,
  words: {
    en: "The shop refused this ask. Nothing changed.",
    ja: "この記録は受け付けられませんでした。変更していません。",
  },
  agent:
    "Check the variantId with sold_out_read. Do not call the tool again in this turn.",
} as const;

export const sellOutAskRecord = defineOperation({
  id: "sell_out_ask.record",
  title: {
    en: "Record a customer who asked for a sold-out item",
    ja: "売り切れ商品を尋ねたお客様を記録",
  },
  words: {
    en: "a customer asked for, somebody wanted, people asked for it, a guest asked about",
    ja: "お客様に聞かれました、欲しいと言われました、問い合わせがありました、尋ねられました",
  },
  description:
    "Record one customer who asked for a menu item that is sold out now, as staff do with Customer asked on the Register. Give a variantId from sold_out_read. " +
    "askId names this one customer: make a new id for each customer, ask_ and 12 or more random letters and digits, and never use an id a second time. " +
    'One call is one customer: a message such as "two people asked for croissants" is two calls with two ids. It records no customer data. ' +
    "The shop refuses an item that is on sale. The asks show on the Bakes page beside the sell-outs.",
  input: askInput,
  outcome: Type.Object(
    {
      askId: Type.String({ pattern: ASK_ID }),
      variantId: Type.String({ pattern: RECORD_ID }),
      recorded: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {
    sold_out_item_not_on_menu: NOT_ON_MENU,
    sell_out_ask_on_sale: {
      status: 409,
      words: {
        en: "That item is on sale now, so the ask was not recorded. Nothing changed.",
        ja: "その商品は販売中のため、記録していません。変更していません。",
      },
      agent: "Tell the person. Do not call the tool again in this turn.",
    },
    sell_out_ask_refused: ASK_REFUSED,
    sell_out_ask_busy: BUSY,
  },
  ...ASK_STEP,
  undo: { kind: "operation", id: "sell_out_ask.withdraw", input: sameAsk },
  card: (context: OperationCardContext<Env>, { variantId }) =>
    askCard(context, variantId, "1"),
  say: {
    en: ({ recorded }) =>
      recorded
        ? "The ask is recorded."
        : "The shop had this ask already. For another customer, use a new id.",
    ja: ({ recorded }) =>
      recorded
        ? "お客様の問い合わせを記録しました。"
        : "この記録はすでにあります。別のお客様には新しいIDを使ってください。",
  },
  run: async (
    context: OperationContext<Env>,
    { variantId, askId },
  ): Promise<
    OperationRun<
      Readonly<{ askId: string; variantId: string; recorded: boolean }>,
      AskRefusal
    >
  > => {
    const asked = await changeAsk(context, {
      kind: "asked",
      askId,
      variantId,
      source: context.actor.through === "agent" ? "agent" : "counter",
    });
    if (asked === null) return { kind: "unavailable" };
    switch (asked) {
      case "done":
      case "sell_out_ask_exists":
        return {
          kind: "done",
          outcome: { askId, variantId, recorded: asked === "done" },
        };
      case "sell_out_ask_unknown":
        return refused("sell_out_ask_refused");
      default:
        return refused(asked);
    }
  },
});

export const sellOutAskWithdraw = defineOperation({
  id: "sell_out_ask.withdraw",
  title: {
    en: "Take back a customer who asked",
    ja: "お客様の問い合わせの記録を取り消す",
  },
  description:
    "Take back one ask that sell_out_ask_record made, as Undo does on the Register. Give the variantId and the askId of that call. Use it only when the person says that the ask was a mistake.",
  input: askInput,
  outcome: Type.Object(
    {
      askId: Type.String({ pattern: ASK_ID }),
      withdrawn: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {
    sold_out_item_not_on_menu: NOT_ON_MENU,
    sell_out_ask_on_sale: ASK_REFUSED,
    sell_out_ask_refused: ASK_REFUSED,
    sell_out_ask_busy: BUSY,
  },
  ...ASK_STEP,
  undo: { kind: "operation", id: "sell_out_ask.record", input: sameAsk },
  card: (context: OperationCardContext<Env>, { variantId }) =>
    askCard(context, variantId, "-1"),
  say: {
    en: ({ withdrawn }) =>
      withdrawn ? "The ask is taken back." : "The shop has no such ask.",
    ja: ({ withdrawn }) =>
      withdrawn ? "記録を取り消しました。" : "その記録はありません。",
  },
  run: async (
    context: OperationContext<Env>,
    { askId },
  ): Promise<
    OperationRun<Readonly<{ askId: string; withdrawn: boolean }>, AskRefusal>
  > => {
    const taken = await changeAsk(context, { kind: "withdrawn", askId });
    if (taken === null) return { kind: "unavailable" };
    switch (taken) {
      case "done":
      case "sell_out_ask_unknown":
        return {
          kind: "done",
          outcome: { askId, withdrawn: taken === "done" },
        };
      case "sell_out_ask_exists":
        return refused("sell_out_ask_refused");
      default:
        return refused(taken);
    }
  },
});

type StepContext = OperationCardContext<Env>;
type ShopMenu = Readonly<{
  merchant: OrderQueueContext;
  menu: CafeSoldOutMenu;
}>;

async function shopMenu(context: StepContext): Promise<ShopMenu | null> {
  const merchant = await operationMerchant(context);
  const menu = merchant === null ? null : await readCafeSoldOutMenu(merchant);
  return merchant === null || menu === null ? null : { merchant, menu };
}

async function openMenu(context: StepContext): Promise<ShopMenu> {
  const open = await shopMenu(context);
  if (open === null) throw new Error("Commerce gave no café menu");
  return open;
}

function isMarked(item: SoldOutItem, now: number): boolean {
  return item.soldOutUntil !== null && Date.parse(item.soldOutUntil) > now;
}

function itemFact(item: SoldOutItem): OperationFact {
  return { label: LABELS.item, before: null, after: item.title, written: true };
}

async function shopClock(
  { scope }: StepContext,
  menu: CafeSoldOutMenu,
  deviceTimeZone: string | null,
): Promise<string | null> {
  const hours = await readShopTimeZone(scope.database, scope.organisationId);
  return (
    [hours, menu.timeZone, deviceTimeZone].find(
      (zone): zone is string => zone !== null && isIanaTimezone(zone),
    ) ?? null
  );
}

async function shopKey(kind: string, key: string): Promise<string> {
  return `${kind}_${(await sha256Hex(key)).slice(0, 32)}`;
}

async function askCard(
  context: StepContext,
  variantId: string,
  change: string,
): Promise<OperationCard<AskRefusal>> {
  const { menu } = await openMenu(context);
  const item = menu.items.find((each) => each.variantId === variantId);
  if (item === undefined) return refused("sold_out_item_not_on_menu");
  return {
    kind: "card",
    facts: [
      itemFact(item),
      { label: LABELS.asked, before: null, after: change },
    ],
  };
}

type AskChange =
  | "done"
  | "sell_out_ask_on_sale"
  | "sell_out_ask_exists"
  | "sell_out_ask_unknown"
  | "sell_out_ask_refused"
  | "sell_out_ask_busy";

async function changeAsk(
  context: OperationContext<Env>,
  request: SellOutAskRequest,
): Promise<AskChange | null> {
  const merchant = await operationMerchant(context);
  if (merchant === null) return null;
  const changed = await recordSellOutAsk(
    merchant,
    request,
    await shopKey("ask", context.key),
  );
  if (changed.ok) return "done";
  if (changed.code !== "commerce_unavailable") return changed.code;
  if (changed.nothingChanged) return null;
  throw new Error("Commerce did not confirm the sell-out ask");
}
