import { expect, it } from "vitest";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  parseSoldOutItems,
  type VoiceHearers,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import { enableCapability } from "./access-route-support";
import { writeArtifact } from "./bake-support";
import { booksDate } from "./books-support";
import { publishCafeMenu } from "./cafe-order-support";
import { controlBase, send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import {
  activityCounts,
  grantToRoles,
  openDemoShop,
  saveShopWeek,
  waitingOperations,
} from "./operation-support";
import { providerClient } from "./pi-sdk-effect-support";
import { readOnPage } from "./read-journey-support";
import { microphoneOf, type Transcript } from "./voice-support";

const PRICE = 480;

type Sentences = Readonly<{
  soldOut: string;
  which: string;
  second: string;
  undo: string;
  hours: (day: string) => string;
  times: readonly string[];
  hoursSaved: string;
  wrong: string;
  missed: string;
  price: string;
  yen: string;
  onCard: string;
  no: string;
  left: string;
  needs: string;
  question: string;
}>;

const SENTENCES: Readonly<Record<"en" | "ja", Sentences>> = {
  en: {
    soldOut: "Taro cookies are sold out.",
    which: "The taro is sold out.",
    second: "Number two.",
    undo: "Undo that.",
    hours: (day) => `We close at 3 on the ${day}th.`,
    times: ["10 AM", "3 PM"],
    hoursSaved: "The opening hours are saved.",
    wrong: "Confirm change zero zero zero.",
    missed: "That did not match.",
    price: "Lower the taro milk tea to 480 yen.",
    yen: "480 yen instead of",
    onCard: "Allow it on the card.",
    no: "No.",
    left: "Nothing changed.",
    needs: "What needs me today?",
    question: "Why does the bread not rise?",
  },
  ja: {
    soldOut: "タロクッキーは売り切れです。",
    which: "タロが売り切れました。",
    second: "2番でお願いします。",
    undo: "元に戻して。",
    hours: (day) => `${day}日は3時に閉めます。`,
    times: ["10時", "15時"],
    hoursSaved: "営業時間を保存しました。",
    wrong: "変更を確認、0、0、0。",
    missed: "確認の言葉が合いませんでした。",
    price: "タロミルクティーを480円にしてください。",
    yen: "480円。変更前は",
    onCard: "カードで許可してください。",
    no: "いいえ。",
    left: "何も変更していません。",
    needs: "今日やることは何ですか？",
    question: "どうしてパンが膨らまないの？",
  },
};

it.each(["en", "ja"] as const)(
  "a baker with no screen runs the shop in %s: each short sentence does one thing, the values are read back, and a wrong phrase, a shared speaker or a lower role changes nothing",
  { timeout: 240_000 },
  async (language) => {
    const words = SENTENCES[language];
    const fixture = await installMemoryFixture();
    const { author: owner, organisationId } = fixture;
    const operator = await joinMember(organisationId, "voice-op", "operator");
    const merchantId = `merchant_voice_${language}`;
    await openDemoShop(owner, merchantId);
    await publishCafeMenu(merchantId, undefined, [
      { id: "item_taro", title: "Taro Milk Tea", japanese: "タロミルクティー" },
      { id: "item_cookie", title: "Taro Cookie", japanese: "タロクッキー" },
    ]);
    const today = booksDate();
    await saveShopWeek(owner, today, 10, 19);

    const transcript: Transcript = [];
    const microphone = ({ session }: Member, hearers: VoiceHearers) =>
      microphoneOf(
        { organisationId, language, transcript },
        { session, hearers },
      );
    const soldOut = async (): Promise<readonly string[]> => {
      const { body } = await send(
        `${controlBase(organisationId)}/commerce/sold-out`,
        owner.session,
        "GET",
      );
      const items = parseSoldOutItems(isRecord(body) ? body.items : null);
      if (items === null) throw new Error(JSON.stringify(body));
      return items
        .filter(({ soldOutUntil }) => soldOutUntil !== null)
        .map(({ title }) => title);
    };
    const price = async (): Promise<number> => {
      const read = await providerClient().readStockSnapshot(merchantId);
      if (!read.ok) throw new Error(JSON.stringify(read.error));
      const tea = read.value.foodService.resources.menus
        .flatMap(({ entries }) => entries)
        .find(({ menuEntryId }) => menuEntryId === "item_taro");
      const offer = read.value.commerce.resources.offers.find(
        ({ id }) => id === tea?.offerId,
      );
      if (offer === undefined) throw new Error("The tea has no price");
      return Number(offer.price.amountMinor);
    };
    const day = new Date(Date.parse(`${today}T00:00:00Z`) + 5 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const closesAtThree = async (): Promise<boolean> => {
      const { body } = await readOnPage(owner, "shop_hours.read", {
        from: day,
        days: 1,
      });
      return JSON.stringify(body).includes("15:00");
    };
    await enableCapability(
      organisationId,
      owner.session,
      CAPABILITY_KEYS.voiceTranscription,
    );
    await grantToRoles(
      owner,
      [CAPABILITY_KEYS.commerceSoldOutMark],
      ["owner", "admin", "operator"],
    );
    await grantToRoles(owner, [
      CAPABILITY_KEYS.shopHoursPropose,
      CAPABILITY_KEYS.commerceProductPriceChange,
    ]);

    const shop = microphone(owner, "shop");
    const headset = microphone(owner, "person");
    const baker = microphone(operator, "shop");
    const named = language === "ja" ? "タロクッキー" : "Taro Cookie";

    expect(await baker.say(words.soldOut)).toContain(named);
    expect(await soldOut()).toEqual(["Taro Cookie"]);
    await baker.say(words.undo);
    expect(await soldOut()).toEqual([]);

    await baker.say(words.which);
    expect(baker.choices).toBe(2);
    expect(await soldOut()).toEqual([]);
    await baker.say(words.second);
    expect(await soldOut()).toHaveLength(1);

    const asked = await shop.say(words.hours(String(Number(day.slice(8)))));
    for (const value of [...words.times, shop.phrase])
      expect(asked).toContain(value);
    expect(await shop.say(words.wrong)).toContain(words.missed);
    expect(await closesAtThree()).toBe(false);
    expect(await shop.say(shop.phrase, true)).toContain(words.hoursSaved);
    expect(await closesAtThree()).toBe(true);

    const first = await price();
    expect(await shop.say(words.price)).toContain(words.onCard);
    expect(await headset.say(words.price)).toContain(words.yen);
    expect(await headset.say(words.no)).toContain(words.left);
    expect(await price()).toBe(first);
    await headset.say(words.price);
    await headset.say(headset.phrase);
    expect(await price()).toBe(PRICE);

    expect(await shop.say(words.needs)).not.toBeNull();
    expect(await shop.say(words.question)).toBeNull();
    const cards = await waitingOperations(fixture, owner);
    expect(cards.map(({ operation }) => operation)).toEqual([]);

    await writeArtifact(`operations/voice-turns-${language}.json`, {
      journey: "voice turns",
      transcript,
      byVoice: await activityCounts(fixture, "voice"),
    });
  },
);
