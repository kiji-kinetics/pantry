// Plan 190 phase 2: a gift at the checkout page, in Chromium and WebKit. Hana
// sends a year-end gift (御歳暮) to Tokyo with a card and a noshi (のし, the
// paper band of a Japanese gift), on a phone and on a desktop, in English and
// in Japanese. Buyers of the café get as much of a gift as its owner offers.
// A page that offers more than the shop takes learns it from the engine.
import { expect, it } from "vitest";

import { KIJI_PAGE } from "../checkout-desk.ts";
import { STOREFRONT, offerGift } from "../journey-support.ts";
import { KOMOJU_BINDING, routeMethods, sales } from "../komoju-desk.ts";
import { PARCEL_SHOP } from "../parcel-buyer.ts";
import { expectClean, inEachBrowser, picture } from "./journeys.ts";
import type { Page } from "./playwright.ts";
import { frameOf, openShop, until, type Shop } from "./shop.ts";
import {
  ORDER,
  expectFits,
  heading,
  openStorefront,
  payByCard,
  shipToTokyo,
  toPayment,
} from "./storefront-page.ts";

const CARD_TEXT = "Thank you for this year.\nSee you in January.";
const NEW_CARD_TEXT = "Thank you for this year.\nA happy New Year to you all.";

/** The fields of the gift. Their labels are in each journey. */
function giftOf(page: Page) {
  return {
    choice: page.locator("#giftChoice"),
    message: page.locator("#giftMessage"),
    noshi: page.locator("#giftNoshi"),
    name: page.locator("#giftNoshiName"),
    /** The words of the chosen noshi, as the list shows them. */
    words: () =>
      page
        .locator("#giftNoshi")
        .evaluate((list) => list.querySelector("option:checked")?.textContent),
    /** The gift as the buyer reads it back, line by line. */
    shown: async () =>
      (
        await page
          .locator(".checkout-gift-details")
          .evaluate((details) => (details as HTMLElement).innerText)
      )
        .split("\n")
        .filter((line) => line.trim().length > 0),
    /** The gift from its heading, for a picture. */
    show: () =>
      page.evaluate(() =>
        document
          .querySelector("#gift-heading, #order-gift-heading")
          ?.scrollIntoView(),
      ),
  };
}

/** A buyer of the café with a financier, at the details of the checkout. */
async function atCafeCheckout(shop: Shop, email: string): Promise<void> {
  await openStorefront(shop);
  await shop.page
    .getByRole("button", { name: "Add one Taro financier" })
    .click();
  await shop.page.getByRole("button", { name: "Checkout" }).click();
  await shop.page.locator("#cafeEmail").fill(email);
}

/** The gift of each order, as the shop has it. */
async function shopGifts(shop: Shop): Promise<readonly unknown[]> {
  const { orders } = await sales(shop.cafe);
  return orders.map(({ orderDetails }) => orderDetails ?? null);
}

/** A buyer session reads the shop's profile from a copy that lives for 5 s. */
const PROFILE_COPY_MS = 5_200;

inEachBrowser("A gift at the checkout page", (browser, engine) => {
  it("sends a year-end gift to Tokyo with a card and a noshi", async () => {
    const shop = await openShop(browser(), { width: 390 });
    const { cafe, page } = shop;
    const gift = giftOf(page);
    const next = page.getByRole("button", { name: "Continue to payment" });
    const language = page.locator(".language-select select");
    const posts = () =>
      shop.calls.filter(({ method }) => method === "POST").length;
    try {
      const routed = await routeMethods(
        cafe,
        "gift_shop",
        [{ method: "card", paymentProviderBindingId: KOMOJU_BINDING }],
        PARCEL_SHOP,
      );
      expect(routed.activated?.status).toBe(200);
      await offerGift(cafe.backend.admin, PARCEL_SHOP, "message_and_noshi");
      await openStorefront(shop);
      await shipToTokyo(page, "hana@example.test");

      // The shop offers a gift. Its fields open when she asks for one.
      await page
        .getByText(
          "Gift wrap and a noshi are free. We put no prices in the box.",
        )
        .waitFor();
      expect(await gift.message.count()).toBe(0);
      await page.getByRole("checkbox", { name: "This is a gift" }).check();
      await page.getByLabel("Card message (optional)").fill(CARD_TEXT);
      await page.getByText("44 / 200 characters · 2 / 8 lines").waitFor();
      const card = page.locator(".checkout-gift-card p");
      expect(
        await card.evaluate((paper) => (paper as HTMLElement).innerText),
      ).toBe(CARD_TEXT);

      // The words of the noshi stay in Japanese, with what they mean.
      expect(await gift.name.count()).toBe(0);
      await gift.noshi.selectOption("oseibo");
      expect(await gift.words()).toBe("御歳暮 (Year-end gift)");
      await page.getByLabel("Name below the bow (optional)").fill("田中");
      expect(
        await page.getByRole("img", { name: "Noshi preview" }).textContent(),
      ).toBe("御歳暮田中");
      await page
        .getByText("We put the noshi under the wrapping paper (内のし)")
        .waitFor();

      // One character too many, then one line too many: the field says so,
      // the page moves to it, and nothing goes to the shop.
      const before = posts();
      const refused = async (text: string, reason: string) => {
        await gift.message.fill(text);
        await page.getByText(reason).waitFor();
        await page.locator("#recipientName").focus();
        await next.click();
        await until(
          "the page moves to the message",
          async () =>
            (await page.evaluate(() => document.activeElement?.id)) ===
            "giftMessage",
        );
        await page.waitForTimeout(250);
        expect(await next.isDisabled()).toBe(false);
        expect(posts()).toBe(before);
      };
      await refused(
        "あ".repeat(201),
        "The message is too long. Use 200 characters or fewer.",
      );
      await page.getByText("201 / 200 characters · 1 / 8 lines").waitFor();
      await gift.show();
      await picture(page, engine, "gift-too-long-390");
      await refused(
        Array.from({ length: 9 }, (_, line) => `Line ${line + 1}`).join("\n"),
        "The message has too many lines. Use 8 lines or fewer.",
      );
      await gift.message.fill(CARD_TEXT);

      // A reload keeps the gift.
      await page.reload();
      await page.getByRole("button", { name: "Checkout" }).first().click();
      await gift.message.waitFor();
      expect(await gift.choice.isChecked()).toBe(true);
      expect(await gift.message.inputValue()).toBe(CARD_TEXT);
      expect(await gift.noshi.inputValue()).toBe("oseibo");
      expect(await gift.name.inputValue()).toBe("田中");
      await gift.show();
      await expectFits(page);
      await picture(page, engine, "gift-390");
      await page.setViewportSize({ width: 1280, height: 860 });
      await gift.show();
      await picture(page, engine, "gift-1280");

      // In Japanese the words of the noshi need no explanation.
      await language.selectOption("ja");
      await page.getByRole("checkbox", { name: "ギフトとして贈る" }).waitFor();
      await page.getByText("44／200文字・2／8行").waitFor();
      expect(await gift.words()).toBe("御歳暮");
      await page.getByText("内のし").waitFor();
      await gift.show();
      await picture(page, engine, "gift-ja-1280");
      await page.setViewportSize({ width: 390, height: 860 });
      await gift.show();
      await expectFits(page);
      await picture(page, engine, "gift-ja-390");
      await language.selectOption("en");

      // The payment shows the gift. She writes another card there.
      await toPayment(page);
      const noshi = [
        "Noshi",
        "御歳暮 (Year-end gift)",
        "Name: 田中",
        "Under the wrapping paper (内のし)",
        "Card message",
      ];
      expect(await gift.shown()).toEqual([...noshi, ...CARD_TEXT.split("\n")]);
      await frameOf(page).getByLabel("Card", { exact: true }).waitFor();
      await picture(page, engine, "gift-payment-390");
      await page.getByRole("button", { name: "Change: Gift" }).click();
      await gift.message.fill(NEW_CARD_TEXT);
      await toPayment(page);
      const changed = [...noshi, ...NEW_CARD_TEXT.split("\n")];
      expect(await gift.shown()).toEqual(changed);

      // She pays. The order page and the shop have the gift.
      await payByCard(page);
      await heading(page, "Preparing the shipment");
      await page.getByRole("heading", { name: "Gift" }).waitFor();
      expect(await gift.shown()).toEqual(changed);
      await gift.show();
      await expectFits(page);
      await picture(page, engine, "order-page-gift-390");
      await language.selectOption("ja");
      await page.getByRole("heading", { name: "ギフト" }).waitFor();
      expect(await gift.shown()).toEqual([
        "のし",
        "御歳暮",
        "名入れ：田中",
        "内のし（包装紙の内側）",
        "メッセージカード",
        ...NEW_CARD_TEXT.split("\n"),
      ]);
      await page.setViewportSize({ width: 1280, height: 860 });
      await gift.show();
      await picture(page, engine, "order-page-gift-ja-1280");
      expect(await shopGifts(shop)).toEqual([
        {
          gift: {
            message: NEW_CARD_TEXT,
            noshi: { omotegaki: "oseibo", name: "田中" },
          },
        },
      ]);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("offers a card at the café only after its owner offers one", async () => {
    const shop = await openShop(browser());
    const { cafe } = shop;
    try {
      // The owner offers no gift yet, so the page asks nothing about one.
      await atCafeCheckout(shop, "aki@example.test");
      await shop.page.locator("#cafeEmail").waitFor();
      expect(await giftOf(shop.page).choice.count()).toBe(0);

      // The owner offers a card message. The next buyer can write one, and
      // the page offers no noshi.
      await offerGift(cafe.backend.admin, STOREFRONT, "message");
      await shop.page.waitForTimeout(PROFILE_COPY_MS);
      const mio = await openShop(browser(), { cafe, width: 390 });
      try {
        const { page } = mio;
        const gift = giftOf(page);
        await atCafeCheckout(mio, "mio@example.test");
        await page
          .getByText("Gift wrap is free. We put no prices in the box.")
          .waitFor();
        await gift.choice.check();
        await gift.message.fill("Happy birthday, Yuki!");
        expect(await gift.noshi.count()).toBe(0);
        await gift.show();
        await expectFits(page);
        await picture(page, engine, "gift-card-only-390");
        await toPayment(page);
        const card = ["Card message", "Happy birthday, Yuki!"];
        expect(await gift.shown()).toEqual(card);
        await payByCard(page);
        await heading(page, ORDER);
        await page.getByRole("heading", { name: "Gift" }).waitFor();
        expect(await gift.shown()).toEqual(card);
        expect(await shopGifts(mio)).toEqual([
          { gift: { message: "Happy birthday, Yuki!", noshi: null } },
        ]);
        expectClean(mio);
      } finally {
        await mio.close();
      }
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("wraps a pickup gift with a noshi, and takes the gift back", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    const gift = giftOf(page);
    try {
      await offerGift(cafe.backend.admin, STOREFRONT, "message_and_noshi");
      await atCafeCheckout(shop, "ken@example.test");

      // A gift that the buyer carries has the noshi on the wrapping.
      await gift.choice.check();
      await gift.noshi.selectOption("uchiiwai");
      await page
        .getByText("We put the noshi on the wrapping paper (外のし).")
        .waitFor();
      await gift.show();
      await picture(page, engine, "gift-pickup-1280");
      await toPayment(page);
      expect(await gift.shown()).toEqual([
        "Noshi",
        "内祝 (Return gift for a celebration)",
        "On the wrapping paper (外のし)",
      ]);

      // He keeps the box for himself after all: the order is no gift.
      await frameOf(page).getByLabel("Card", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Change: Gift" }).click();
      await gift.choice.uncheck();
      await toPayment(page);
      await frameOf(page).getByLabel("Card", { exact: true }).waitFor();
      expect(await page.locator(".checkout-gift-details").count()).toBe(0);
      await payByCard(page);
      await heading(page, ORDER);
      expect(await page.getByRole("heading", { name: "Gift" }).count()).toBe(0);
      expect(await shopGifts(shop)).toEqual([null]);

      // The shop's own tablet asks nothing about a gift.
      await page.goto(`${KIJI_PAGE}/store/cafe?kiosk=1`);
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .click();
      await page.getByRole("button", { name: "Checkout" }).click();
      await page.locator("#cafeEmail").waitFor();
      expect(await gift.choice.count()).toBe(0);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("takes the noshi off a gift that the shop refuses", async () => {
    const shop = await openShop(browser(), { width: 390 });
    const { cafe, page } = shop;
    const gift = giftOf(page);
    try {
      await offerGift(cafe.backend.admin, STOREFRONT, "message");
      await atCafeCheckout(shop, "rin@example.test");
      await gift.choice.check();
      await gift.message.fill("With thanks.");
      await toPayment(page);
      await frameOf(page).getByLabel("Card", { exact: true }).waitFor();

      // The engine holds a session to the design that it started with, so a
      // page is never behind its shop today. The journey gives this page an
      // older copy of the design, in which the shop still offers a noshi.
      await page.evaluate(() => {
        for (const key of Object.keys(sessionStorage)) {
          const kept = JSON.parse(sessionStorage.getItem(key) ?? "null") as {
            session?: {
              checkoutProfileConfiguration: {
                presentationPolicy: { design: { gift: string } };
              };
            };
          } | null;
          if (kept?.session === undefined) continue;
          kept.session.checkoutProfileConfiguration.presentationPolicy.design.gift =
            "message_and_noshi";
          sessionStorage.setItem(key, JSON.stringify(kept));
        }
      });
      await page.reload();
      await heading(page, "Payment");
      await page.getByRole("button", { name: "Change: Gift" }).click();
      await gift.noshi.selectOption("oiwai");
      await gift.name.fill("田中");

      // The shop refuses the noshi. The page says so in one sentence, keeps
      // the card, and offers the noshi no more.
      await page.getByRole("button", { name: "Continue to payment" }).click();
      await page
        .getByText(
          "This shop does not offer a noshi now, so we removed it from your gift.",
        )
        .waitFor();
      expect(await gift.noshi.count()).toBe(0);
      expect(await gift.choice.isChecked()).toBe(true);
      expect(await gift.message.inputValue()).toBe("With thanks.");
      await expectFits(page);
      await picture(page, engine, "gift-noshi-refused-390");
      await toPayment(page);
      const card = ["Card message", "With thanks."];
      expect(await gift.shown()).toEqual(card);
      await payByCard(page);
      await heading(page, ORDER);
      expect(await gift.shown()).toEqual(card);
      expect(await shopGifts(shop)).toEqual([
        { gift: { message: "With thanks.", noshi: null } },
      ]);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });
});
