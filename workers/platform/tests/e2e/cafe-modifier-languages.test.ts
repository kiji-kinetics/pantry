// Plan 103 phase 3: a modifier group with its names in Japanese and their
// English translations, on a café menu in Japanese with English. An English
// guest reads the menu and its options in English, with the source text for
// an option that nobody translated, and orders a latte with oat milk. The
// kitchen screen shows the order in the source language. Commerce refuses a
// modifier option with two translations in one language.
import { expect, it } from "vitest";
import {
  CommerceStorefrontClient,
  localizeBuyerMenu,
  type CommerceBuyerMenuV1,
} from "@kiji-kinetics/commerce-client";
import { parseOrderQueueEntries } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { env } from "cloudflare:workers";

import { placePickupOrder } from "./cafe-order-support";
import {
  COOKIE_ENTRY,
  DRINK_ENTRY,
  MENU_ID,
  setupRegisterShop,
} from "./counter-register-support";
import { send } from "./device-fleet-support";
import { providerClient } from "./pi-sdk-effect-support";

declare module "vitest" {
  interface TaskMeta {
    modifierLanguages?: Record<string, unknown>;
  }
}

const GROUP = "modifier_group_milk_choice";
const OAT = "modifier_option_oat_choice";
const SOY = "modifier_option_soy_choice";

it(
  "shows an English guest the translated modifier names, the source name of an untranslated option, and the kitchen the source names",
  { timeout: 240_000 },
  async ({ task }) => {
    const { merchantId, base, staff } =
      await setupRegisterShop("modifier-languages");
    const admin = providerClient();
    const stock = await admin.readStockSnapshot(merchantId);
    if (!stock.ok) throw new Error(JSON.stringify(stock.error));
    const seeded = stock.value.foodService.resources.modifierGroupRevisions
      .find((group) => group.modifierGroupId === "modifier_group_milk")
      ?.options.find(
        (option) => option.modifierOptionId === "modifier_option_oat_milk",
      );
    if (seeded === undefined) throw new Error("No seeded oat milk option");
    const group = (
      oatTranslations: readonly Readonly<{
        language: "en" | "ja";
        name: string;
      }>[],
    ) => ({
      modifierGroupId: GROUP,
      name: "ミルクの種類",
      translations: [{ language: "en" as const, name: "Milk choice" }],
      minimumSelections: 0,
      maximumSelections: 1,
      options: [
        {
          modifierOptionId: OAT,
          name: "オーツミルク",
          priceDelta: { amountMinor: 100, currency: "JPY" },
          requirementAdjustments: seeded.requirementAdjustments,
          translations: oatTranslations,
        },
        // Nobody translated soy milk: an English guest reads the source.
        {
          modifierOptionId: SOY,
          name: "豆乳",
          priceDelta: { amountMinor: 80, currency: "JPY" },
          requirementAdjustments: [],
        },
      ],
    });

    // 1. Commerce refuses an option with two English names.
    const twice = await admin.createModifierGroupRevision({
      merchantId,
      expectedMerchantRevision: stock.value.commerce.merchantRevision,
      idempotencyKey: `modifier_twice_${crypto.randomUUID()}`,
      modifierGroupRevision: group([
        { language: "en", name: "Oat milk" },
        { language: "en", name: "Oats" },
      ]),
    });
    expect(twice.ok && twice.value.outcome).toBe("rejected");
    expect(JSON.stringify(twice)).toContain(
      "modifierGroupRevision.options.translations",
    );

    // 2. The shop makes the group with one English name for oat milk, and
    //    publishes its menu in Japanese with English.
    const made = await admin.createModifierGroupRevision({
      merchantId,
      expectedMerchantRevision: stock.value.commerce.merchantRevision,
      idempotencyKey: `modifier_${crypto.randomUUID()}`,
      modifierGroupRevision: group([{ language: "en", name: "Oat milk" }]),
    });
    expect(made.ok && made.value.outcome, JSON.stringify(made)).toBe("applied");
    const current = await admin.readStockSnapshot(merchantId);
    if (!current.ok) throw new Error(JSON.stringify(current.error));
    const menu = current.value.foodService.resources.menus.find(
      (candidate) => candidate.menuId === MENU_ID,
    );
    if (menu === undefined) throw new Error("No café menu");
    const entry = (menuEntryId: string) => {
      const found = menu.entries.find(
        (candidate) => candidate.menuEntryId === menuEntryId,
      );
      if (found === undefined) throw new Error(`No entry ${menuEntryId}`);
      return {
        menuEntryId,
        sectionId: found.sectionId,
        offerId: found.offerId,
        offerRevision: found.offerRevision,
        consumptionPlanId: found.consumptionPlanId,
        consumptionPlanRevision: found.consumptionPlanRevision,
      };
    };
    const published = await admin.publishMenu({
      merchantId,
      expectedMerchantRevision: current.value.commerce.merchantRevision,
      expectedMenuRevision: menu.revision,
      idempotencyKey: `menu_languages_${crypto.randomUUID()}`,
      menu: {
        menuId: MENU_ID,
        name: "カフェメニュー",
        salesChannelId: menu.salesChannelId,
        scope: menu.scope,
        validity: { kind: "always" },
        sourceLanguage: "ja",
        languages: ["en"],
        translations: [{ language: "en", name: "Café menu" }],
        sections: [
          {
            sectionId: "section_pastries",
            name: "焼き菓子",
            position: 0,
            translations: [{ language: "en", name: "Pastries" }],
          },
          {
            sectionId: "section_drinks",
            name: "ドリンク",
            position: 1,
            translations: [{ language: "en", name: "Drinks" }],
          },
        ],
        entries: [
          {
            ...entry(COOKIE_ENTRY),
            modifierGroupRevisions: [],
            name: "タロイモクッキー",
            translations: [{ language: "en", name: "Taro cookie" }],
          },
          {
            ...entry(DRINK_ENTRY),
            modifierGroupRevisions: [{ modifierGroupId: GROUP, revision: 1 }],
            name: "タロイモラテ",
            translations: [{ language: "en", name: "Taro latte" }],
          },
        ],
      },
    });
    expect(
      published.ok && published.value.outcome,
      JSON.stringify(published),
    ).toBe("applied");

    // 3. A guest reads the menu. In English the group and oat milk have their
    //    English names, and soy milk its Japanese name; in Japanese every
    //    name is the source.
    const guest = await guestMenu(merchantId);
    const english = drinkAsShown(localizeBuyerMenu(guest, "en"));
    const japanese = drinkAsShown(localizeBuyerMenu(guest, "ja"));
    expect(english).toEqual({
      item: "Taro latte",
      group: "Milk choice",
      options: { [OAT]: "Oat milk", [SOY]: "豆乳" },
    });
    expect(japanese).toEqual({
      item: "タロイモラテ",
      group: "ミルクの種類",
      options: { [OAT]: "オーツミルク", [SOY]: "豆乳" },
    });

    // 4. The English guest picks "Oat milk" and orders. The kitchen screen
    //    shows the order in the shop's language.
    const oat = Object.entries(english.options).find(
      ([, name]) => name === "Oat milk",
    )?.[0];
    if (oat === undefined) throw new Error("The guest sees no oat milk");
    const { orderId } = await placePickupOrder(
      merchantId,
      CAFE_STOREFRONT_ID,
      [
        {
          kind: "menu",
          menuId: MENU_ID,
          menuEntryId: DRINK_ENTRY,
          modifierOptionIds: [oat],
          quantity: 1,
        },
      ],
      { key: "modifier-languages", email: "buyer-private@example.test" },
    );
    const answer = await send(
      `${base}/commerce/order-queue`,
      staff.session,
      "GET",
    );
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    const entries = parseOrderQueueEntries(
      isRecord(answer.body) ? answer.body.entries : null,
    );
    const kitchen = entries?.find((candidate) => candidate.orderId === orderId);
    expect(kitchen?.lines.map((line) => line.modifiers)).toEqual([
      ["オーツミルク"],
    ]);

    task.meta.modifierLanguages = {
      english,
      japanese,
      kitchen: kitchen?.lines.map((line) => ({
        title: line.title,
        modifiers: line.modifiers,
      })),
    };
  },
);

/** The café menu that a guest's catalog read gives. */
async function guestMenu(merchantId: string): Promise<CommerceBuyerMenuV1> {
  const buyer = new CommerceStorefrontClient({
    baseUrl: "http://commerce.test",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
  const session = await buyer.createSession(merchantId, CAFE_STOREFRONT_ID, {
    schemaVersion: "commerce.create-buyer-session.v1",
    buyer: { kind: "guest" },
  });
  if (!session.ok) throw new Error(JSON.stringify(session.error));
  const catalog = await buyer.readCatalog(
    merchantId,
    CAFE_STOREFRONT_ID,
    session.value.token,
  );
  if (!catalog.ok) throw new Error(JSON.stringify(catalog.error));
  const menu = catalog.value.menus.find(
    (candidate) => candidate.menuId === MENU_ID,
  );
  if (menu === undefined) throw new Error("The guest sees no café menu");
  return menu;
}

/** The drink as a guest reads it: its name, its group and its options. */
function drinkAsShown(menu: CommerceBuyerMenuV1) {
  const drink = menu.entries.find((entry) => entry.menuEntryId === DRINK_ENTRY);
  const group = drink?.modifierGroups[0];
  if (drink === undefined || group === undefined)
    throw new Error("The guest sees no drink with a choice");
  return {
    item: drink.name,
    group: group.name,
    options: Object.fromEntries(
      group.options.map((option) => [option.modifierOptionId, option.name]),
    ),
  };
}
