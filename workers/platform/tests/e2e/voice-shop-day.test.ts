import { expect, it } from "vitest";
import { addShopDays, parseSoldOutItems } from "@kiji-kinetics/control-api";
import { ON_YOUR_SCREEN } from "@kiji-kinetics/control-api/speech/read-back";
import { isRecord } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";

import { linesBecomeOlder, NO_FILTER } from "./agent-action-record-support";
import { writeArtifact } from "./bake-support";
import { readMenuDraftAs } from "./cafe-menu-journey-support";
import { extractRegister } from "./counter-register-support";
import { controlBase, send } from "./device-fleet-support";
import { fridgeNight, MINUTE } from "./fridge-night-support";
import { installMemoryFixture } from "./memory-support";
import { activityCounts, operate, undoOperation } from "./operation-support";
import { providerClient } from "./pi-sdk-effect-support";
import { LOCATION } from "./production-plan-support";
import { readOnPage, rowsOf } from "./read-journey-support";
import { openTradeShop } from "./read-shops/trade";
import { SpokenDay } from "./spoken-day-support";

const MERCHANT_ID = "merchant_trade";
const MAPLE = "Maple financier";
const MAPLE_ENTRY = "menu_entry_patisserie_financier_maple";
const FLOUR = "inventory_flour";
const PRICE = 480;
const CASH = 1_000;
const KILOS = 10;
const TOOLS = [
  "counter_sale_open",
  "counter_sale_cash",
  "counter_sale_manual_cash_refund",
  "cafe_menu_publish",
  "menu_item_price_change",
  "order_queue_advance",
  "roster_shifts_set",
  "shop_hours_change",
  "sold_out_mark",
  "stock_receive",
  "device_read",
];

type Sentences = Readonly<{
  needs: string;
  evening: string;
  eveningAnswer: string;
  fridge: string;
  fridgeAnswer: string;
  soldOut: string;
  hours: (day: number) => string;
  threeOClock: string;
  barista: string;
  baristaAnswer: string;
  price: string;
  yen: string;
  cardWaits: string;
  published: string;
  who: string;
  whoAnswer: string;
  sale: string;
  paid: string;
  ready: (code: string) => string;
  out: (code: string) => string;
  flour: string;
  untilWhen: string;
  until: string;
  refund: (code: string) => string;
  did: string;
  didAnswer: string;
  thanks: string;
  undoneAlready: string;
}>;

const SENTENCES: Readonly<Record<Language, Sentences>> = {
  en: {
    needs: "What needs me today?",
    evening: "What happened yesterday evening?",
    eveningAnswer: "Yesterday evening you changed the alert settings.",
    fridge: "Did the fridge alarm clear?",
    fridgeAnswer: "Yes. The walk-in fridge is at 4.2 degrees again.",
    soldOut: "Maple financiers are sold out.",
    hours: (day) => `We close at 3 on the ${String(day)}th.`,
    threeOClock: "3 PM",
    barista: "Put the new barista on Saturday from 8 to 2.",
    baristaAnswer: "Mei works on Saturday from 8 to 2.",
    price: "Lower the maple financier to 480 yen, then publish the menu.",
    yen: "480 yen instead of",
    cardWaits: "A card waits for you.",
    published: "The menu is live.",
    who: "Who changed the price of the maple financier?",
    whoAnswer: "You changed it today.",
    sale: "Ring up one maple financier. The customer pays 1,000 yen in cash.",
    paid: "The sale is paid.",
    ready: (code) => `Order ${code} is ready.`,
    out: (code) => `Hand over ${code}.`,
    flour: "We got 10 kilos of flour.",
    untilWhen: "Until when is the flour good?",
    until: "Until the end of June.",
    refund: (code) => `Refund order ${code}.`,
    did: "What did you do this morning?",
    didAnswer: "I changed the roster, the price and the menu.",
    thanks: "Noted.",
    undoneAlready: "The last change is undone already.",
  },
  ja: {
    needs: "今日やることは何ですか？",
    evening: "昨日の夕方は何がありましたか？",
    eveningAnswer: "昨日の夕方、通知の設定を変更しました。",
    fridge: "冷蔵庫のアラームは解除されましたか？",
    fridgeAnswer: "はい。冷蔵庫は4.2度に戻りました。",
    soldOut: "Maple financierが売り切れました。",
    hours: (day) => `${String(day)}日は3時に閉めます。`,
    threeOClock: "15時",
    barista: "新しいバリスタを土曜日の8時から14時まで入れてください。",
    baristaAnswer: "Meiさんは土曜日の8時から14時までです。",
    price: "Maple financierを480円に下げて、メニューを公開してください。",
    yen: "480円。変更前は",
    cardWaits: "承認待ちのカードがあります。",
    published: "メニューを公開しました。",
    who: "Maple financierの価格を変えたのは誰ですか？",
    whoAnswer: "今日、あなたが変更しました。",
    sale: "Maple financierを1つ会計してください。お客様は現金で1,000円払います。",
    paid: "支払いが済みました。",
    ready: (code) => `${code}できました。`,
    out: (code) => `${code}をお渡ししました。`,
    flour: "小麦粉が10キロ届きました。",
    untilWhen: "小麦粉の賞味期限はいつですか？",
    until: "6月末までです。",
    refund: (code) => `注文${code}を返金してください。`,
    did: "今朝は何をしましたか？",
    didAnswer: "シフト、価格、メニューを変更しました。",
    thanks: "わかりました。",
    undoneAlready: "最後の変更はすでに元に戻しています。",
  },
};

it.each(["en", "ja"] as const)(
  "the owner runs a day of the shop in %s with no screen: each sentence changes the shop or gets an answer, each change of a card waits for its phrase, and the refund waits for one press on the phone",
  { timeout: 420_000 },
  async (language) => {
    const say = SENTENCES[language];
    const fixture = await installMemoryFixture();
    const { author: owner, organisationId } = fixture;
    const base = controlBase(organisationId);
    await fridgeNight(owner);
    const settings = await operate(
      fixture,
      owner,
      "device_alert_settings.set",
      { offlineDelayMinutes: 20 },
    );
    expect(settings.status, JSON.stringify(settings.body)).toBe(200);
    await linesBecomeOlder(organisationId, 18 * 60 * MINUTE);
    const { today, monday, shop } = await openTradeShop(fixture);
    const { commerce } = await shop.stock();
    const draft = await operate(fixture, owner, "menu_draft.edit", {
      edits: [
        {
          kind: "add_item",
          productId:
            commerce.resources.products.find(({ title }) => title === MAPLE)
              ?.id ?? "",
          title: MAPLE,
          description: "",
          sectionId: "section_main",
        },
      ],
    });
    expect(draft.status, JSON.stringify(draft.body)).toBe(200);
    const day = await SpokenDay.open(fixture, owner, language, TOOLS);
    const { model, speaker, headset, words } = day;

    const view = async (read: string, input: object): Promise<unknown> => {
      const { status, body } = await readOnPage(owner, read, input);
      expect(status, JSON.stringify(body)).toBe(200);
      return isRecord(body) ? body.view : null;
    };
    const soldOut = async () => {
      const { body } = await send(
        `${base}/commerce/sold-out`,
        owner.session,
        "GET",
      );
      const items = parseSoldOutItems(isRecord(body) ? body.items : null);
      if (items === null) throw new Error(JSON.stringify(body));
      return items;
    };
    const maple = (await soldOut()).find(({ title }) => title === MAPLE);
    if (maple === undefined) throw new Error(`No ${MAPLE}`);
    const mapleSoldOut = async (): Promise<boolean> =>
      (await soldOut()).some(
        ({ variantId, soldOutUntil }) =>
          variantId === maple.variantId && soldOutUntil !== null,
      );
    const menu = async () => {
      const read = await providerClient().readStockSnapshot(MERCHANT_ID);
      if (!read.ok) throw new Error(JSON.stringify(read.error));
      const { menus } = read.value.foodService.resources;
      const entry = menus
        .flatMap(({ entries }) => entries)
        .find(({ menuEntryId }) => menuEntryId === MAPLE_ENTRY);
      const offer = read.value.commerce.resources.offers.find(
        ({ id }) => id === entry?.offerId,
      );
      return {
        revision: Math.max(...menus.map(({ revision }) => revision)),
        price: Number(offer?.price.amountMinor),
      };
    };
    const flour = async (): Promise<number> => {
      const { commerce } = await shop.stock();
      return commerce.resources.inventoryPositions
        .filter(({ inventoryItemId }) => inventoryItemId === FLOUR)
        .reduce(
          (sum, { balance }) =>
            balance.kind === "accounted"
              ? sum + balance.onHand.amount / 10 ** balance.onHand.scale
              : sum,
          0,
        );
    };

    expect(await speaker.say(say.needs)).not.toBeNull();
    const evening = new Date(Date.now() - 20 * 60 * MINUTE).toISOString();
    const night = new Date(Date.now() - 16 * 60 * MINUTE).toISOString();
    const wholeShop = { ...NO_FILTER, scope: "organisation" };
    expect(
      await day.ask(
        headset,
        say.evening,
        day.uses(
          "activity_read",
          { ...wholeShop, since: evening, until: night },
          "device_alert_settings.set",
          say.eveningAnswer,
        ),
      ),
    ).toBe(say.eveningAnswer);
    expect(
      await day.ask(
        speaker,
        say.fridge,
        day.uses("device_read", {}, "4.2", say.fridgeAnswer),
      ),
    ).toBe(say.fridgeAnswer);

    expect(await speaker.say(say.soldOut)).toContain(MAPLE);
    expect(await mapleSoldOut()).toBe(true);
    await speaker.say(words.undo);
    expect(await mapleSoldOut()).toBe(false);

    const short = addShopDays(today, 5);
    const asked = await speaker.say(say.hours(Number(short.slice(8))));
    expect(asked).toContain(say.threeOClock);
    await speaker.say(speaker.phrase);
    expect(
      JSON.stringify(await view("shop_hours.read", { from: short, days: 1 })),
    ).toContain("15:00");

    const saturday = addShopDays(monday, 5);
    const roster = await view("roster.read", { week: monday });
    const mei = rowsOf(roster, "people")
      .filter(isRecord)
      .find(({ name }) => name === "Mei");
    await day.ask(
      speaker,
      say.barista,
      day.uses(
        "roster_shifts_set",
        {
          days: [
            {
              personId: mei?.personId,
              date: saturday,
              shifts: [{ startsAtMinute: 480, endsAtMinute: 840 }],
              before: null,
            },
          ],
        },
        "roster.shifts_set",
        say.baristaAnswer,
      ),
    );
    expect(
      rowsOf(await view("roster.read", { week: monday }), "days"),
    ).toContainEqual(
      expect.objectContaining({
        date: saturday,
        shifts: [
          expect.objectContaining({
            name: "Mei",
            starts: "08:00",
            ends: "14:00",
          }),
        ],
      }),
    );

    const before = await menu();
    const documentRevision = (await readMenuDraftAs(base, owner.session))
      .revision;
    await day.ask(
      headset,
      say.price,
      day.uses(
        "menu_item_price_change",
        {
          itemId: MAPLE_ENTRY,
          priceMinor: PRICE,
          deal: false,
          expectedPriceMinor: null,
        },
        "operation_staged",
        say.cardWaits,
      ),
    );
    expect(await speaker.say(words.cards)).toContain(words.onToday);
    expect(await headset.say(words.cards)).toContain(say.yen);
    await day.allow(
      headset,
      day.uses(
        "cafe_menu_publish",
        { documentRevision, hours: { kind: "keep" } },
        "operation_staged",
        say.cardWaits,
      ),
    );
    expect((await menu()).price).toBe(PRICE);
    await headset.say(words.cards);
    await day.allow(headset, [model.tell(say.published)]);
    expect((await menu()).revision).toBeGreaterThan(before.revision);

    await day.ask(
      headset,
      say.who,
      day.uses(
        "activity_read",
        { ...wholeShop, since: new Date(Date.now() - MINUTE).toISOString() },
        "menu_item_price.change",
        say.whoAnswer,
      ),
    );

    const checkoutId = `checkout_counter_spoken-${language}-01`;
    await day.ask(
      speaker,
      say.sale,
      day.uses(
        "counter_sale_open",
        {
          pantryLocationId: null,
          checkoutId,
          tender: "cash",
          lines: [{ kind: "catalog", variantId: maple.variantId, quantity: 1 }],
        },
        "operation_staged",
        say.cardWaits,
      ),
    );
    await speaker.say(words.cards);
    await day.allow(
      speaker,
      day.uses(
        "counter_sale_cash",
        { checkoutId, cashReceivedMinor: CASH, quoteDigest: null },
        "operation_staged",
        say.cardWaits,
      ),
    );
    await speaker.say(words.cards);
    await day.allow(speaker, [model.tell(say.paid)]);
    const sale = async () => {
      const { body } = await send(
        `${base}/commerce/counter-sales/${checkoutId}`,
        owner.session,
        "GET",
      );
      return isRecord(body) && isRecord(body.counterSale)
        ? body.counterSale
        : {};
    };
    expect(await sale()).toMatchObject({
      state: "complete",
      manualTender: { cashReceivedMinor: CASH, changeDueMinor: CASH - PRICE },
    });
    const code = String((await sale()).pickupCode);
    const openCodes = async () =>
      extractRegister(
        (await send(`${base}/commerce/counter-register`, owner.session, "GET"))
          .body,
      ).openOrders.map((order) => order.code);
    expect(await openCodes()).toContain(code);
    expect(await speaker.say(say.ready(code))).not.toBeNull();
    expect(await openCodes()).toContain(code);
    await speaker.say(say.out(code));
    expect(await openCodes()).toContain(code);
    await speaker.say(speaker.phrase);
    expect(await openCodes()).not.toContain(code);

    await day.ask(
      speaker,
      say.refund(code),
      day.uses(
        "counter_sale_manual_cash_refund",
        { checkoutId },
        "operation_staged",
        say.cardWaits,
      ),
    );
    expect(await speaker.say(words.cards)).toContain(words.onToday);
    await day.press(speaker, await day.onlyCard(), [model.tell(say.thanks)]);
    expect(await sale()).toMatchObject({
      afterSale: { refundState: "completed" },
    });

    const stocked = await flour();
    expect(await day.ask(speaker, say.flour, [model.tell(say.untilWhen)])).toBe(
      say.untilWhen,
    );
    await day.ask(
      speaker,
      say.until,
      day.uses(
        "stock_receive",
        {
          inventoryItemId: FLOUR,
          locationId: LOCATION,
          quantity: String(KILOS * 1_000),
          lotCode: null,
          lotExpiresAt: `${endOfJuneAfter(today)}T23:59:59+09:00`,
          deliveryNumber: null,
          purchaseRequestEntryId: null,
          receivedAt: null,
        },
        "operation_staged",
        say.cardWaits,
      ),
    );
    const delivery = await day.onlyCard();
    await speaker.say(words.cards);
    await day.allow(speaker, [model.tell(say.thanks)]);
    expect((await flour()) - stocked).toBe(KILOS * 1_000);
    await speaker.say(words.undo);
    expect(await speaker.say(words.no)).toContain(words.left);
    expect((await flour()) - stocked).toBe(KILOS * 1_000);
    await speaker.say(words.undo);
    model.add(model.tell(say.thanks));
    const pressed = await undoOperation(fixture, owner, delivery);
    expect(pressed.status, JSON.stringify(pressed.body)).toBe(200);
    await model.settled(owner, speaker.conversationId);
    expect(await flour()).toBe(stocked);
    await speaker.say(speaker.phrase);
    expect(await flour()).toBe(stocked);
    expect(await speaker.say(words.undo)).toBe(say.undoneAlready);
    expect(await flour()).toBe(stocked);

    const did = await day.ask(
      headset,
      say.did,
      day.uses(
        "activity_read",
        {
          ...wholeShop,
          since: new Date(Date.now() - 60 * MINUTE).toISOString(),
        },
        "roster.shifts_set",
        say.didAnswer,
      ),
    );
    expect(did).toBe(say.didAnswer);
    expect(day.transcript.map(({ heard }) => heard)).not.toContain(
      ON_YOUR_SCREEN[language],
    );

    await writeArtifact(`operations/voice-shop-day-${language}.json`, {
      journey: "voice shop day",
      transcript: day.transcript,
      byVoice: await activityCounts(fixture, "voice"),
      byTheAgent: await activityCounts(fixture, "agent"),
    });
  },
);

function endOfJuneAfter(today: string): string {
  const year = Number(today.slice(0, 4));
  return `${String(today < `${String(year)}-06-30` ? year : year + 1)}-06-30`;
}
