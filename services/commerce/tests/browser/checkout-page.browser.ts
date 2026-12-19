// Plan 170: the full-screen checkout page and the order page, in Chromium and
// WebKit. A guest picks a financier up, and another sends a gift box to a
// home in Tokyo. A third orders on the shop's tablet. Both pages keep the steps on the left and the order on the
// right; on a phone the order is a bar that opens.
import { expect, it } from "vitest";

import { KIJI_PAGE } from "../checkout-desk.ts";
import { KOMOJU_BINDING, routeMethods, sales } from "../komoju-desk.ts";
import { PARCEL_SHOP } from "../parcel-buyer.ts";
import { expectClean, inEachBrowser, picture } from "./journeys.ts";
import type { Page } from "./playwright.ts";
import { CARD } from "./provider-scripts.ts";
import { frameOf, openShop, until } from "./shop.ts";
import {
  ORDER,
  enter,
  heading,
  openStorefront,
  toPayment,
} from "./storefront-page.ts";

async function payByCard(page: Page): Promise<void> {
  const frame = frameOf(page);
  await frame.getByLabel("Card", { exact: true }).check();
  await enter(frame.getByLabel("Card number"), CARD.good);
  await frame.getByRole("button", { name: /^Pay/u }).click();
}

/** The page is never wider than the screen. */
async function expectFits(page: Page): Promise<void> {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

inEachBrowser("The checkout page", (browser, engine) => {
  it("takes a pickup order on a phone, and opens it on another device", async () => {
    const shop = await openShop(browser(), { width: 390 });
    const { cafe, page } = shop;
    try {
      await openStorefront(shop);
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .click();
      await page.getByRole("button", { name: "Checkout" }).click();
      const email = page.locator("#cafeEmail");
      await email.waitFor();
      await expectFits(page);
      await picture(page, engine, "checkout-details-390");

      // The button needs an email. The order opens from its bar.
      await page.getByRole("button", { name: "Continue to payment" }).click();
      await page.getByText("Enter an email address.").waitFor();
      expect(await page.evaluate(() => document.activeElement?.id)).toBe(
        "cafeEmail",
      );
      const line = page.getByText("Taro financier", { exact: true });
      expect(await line.isVisible()).toBe(false);
      await page.getByRole("button", { name: /^Show order/u }).click();
      expect(await line.isVisible()).toBe(true);
      await page.getByRole("button", { name: /^Hide order/u }).click();

      // The browser's Back is the way to the menu, and the basket stays.
      await page.evaluate(() => history.back());
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .first()
        .click();
      await page.getByRole("button", { name: "Checkout" }).click();
      await email.fill("typo@example.test");
      await toPayment(page);
      await frameOf(page).getByLabel("Card", { exact: true }).waitFor();
      await expectFits(page);
      await picture(page, engine, "checkout-payment-390");

      // Her address is wrong. A checkout keeps its contact, so she starts a
      // new one with the same basket.
      await page.getByRole("button", { name: "Change: Contact" }).click();
      await page.getByRole("button", { name: "Change: Email" }).click();
      await email.fill("aya@example.test");
      await toPayment(page);
      await payByCard(page);
      await heading(page, ORDER);
      await page.getByText("aya@example.test").waitFor();
      await expectFits(page);
      await picture(page, engine, "order-page-390");
      const { orders } = await sales(cafe);
      expect(orders.length).toBe(1);

      // Her laptop knows the link only: it shows the lines, not her email.
      const link = page.url();
      const laptop = await openShop(browser(), { cafe });
      try {
        await laptop.page.goto(link);
        await heading(laptop.page, ORDER);
        await laptop.page.getByText("¥1,100").first().waitFor();
        expect(await laptop.page.getByText("aya@example.test").count()).toBe(0);
        await picture(laptop.page, engine, "order-page-other-device");
        expectClean(laptop);
      } finally {
        await laptop.close();
      }
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("keeps nothing of a buyer on the shop's tablet", async () => {
    const shop = await openShop(browser(), { width: 820 });
    const { page } = shop;
    try {
      await openStorefront(shop);
      await page.goto(`${KIJI_PAGE}/store/cafe?kiosk=1`);
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .click();
      await page.getByRole("button", { name: "Checkout" }).click();
      await page.locator("#cafeEmail").fill("nao@example.test");
      await toPayment(page);
      await payByCard(page);
      await heading(page, ORDER);
      const clear = page.getByRole("button", {
        name: "Finish and clear screen",
      });
      await clear.waitFor();
      const keeps = () =>
        page.evaluate(() =>
          JSON.stringify([
            { ...localStorage },
            { ...sessionStorage },
            document.body.innerText,
          ]).includes("nao@example.test"),
        );
      expect(await keeps()).toBe(false);
      await expectFits(page);
      await picture(page, engine, "order-page-kiosk");

      // The next buyer starts with an empty basket and an empty form.
      await clear.click();
      await page.getByRole("button", { name: "Yes, clear the screen" }).click();
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .click();
      await page.getByRole("button", { name: "Checkout" }).click();
      expect(await page.locator("#cafeEmail").inputValue()).toBe("");
      expect(await keeps()).toBe(false);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("sends a gift box to Tokyo, in Japanese", async () => {
    const shop = await openShop(browser());
    const { page } = shop;
    try {
      const routed = await routeMethods(
        shop.cafe,
        "cookie_shop",
        [{ method: "card", paymentProviderBindingId: KOMOJU_BINDING }],
        PARCEL_SHOP,
      );
      expect(routed.activated?.status).toBe(200);
      await openStorefront(shop);
      await page.goto(`${KIJI_PAGE}/store/shipping`);
      await page.getByRole("button", { name: "Checkout" }).first().click();
      await page.locator(".language-select select").selectOption("ja");
      await page.locator("#shippingCountry").selectOption("JP");
      await page.locator("#shippingEmail").fill("hana@example.test");
      await page.locator("#recipientName").fill("佐藤 花");
      // The list of postal codes does not have the first code. The next one
      // fills the prefecture, the city and the town.
      const next = page.getByRole("button", { name: "お支払いへ進む" });
      const street = page.locator("#addressLine1");
      await page.locator("#postalCode").fill("131-0099");
      await page.getByText("この郵便番号が見つかりません。").waitFor();
      await page.locator("#postalCode").fill("１３１－００４５");
      await until(
        "the postal code fills the address",
        async () => (await street.inputValue()) === "押上",
      );
      expect(await page.locator("#shippingLocality").inputValue()).toBe(
        "墨田区",
      );
      expect(
        await page.locator("#shippingAdministrativeArea").inputValue(),
      ).toBe("東京都");
      await next.click();
      await page.getByText("番地を入力してください").waitFor();
      await picture(page, engine, "checkout-shipping");

      // One wrong letter in the town: the page suggests the right one.
      await street.fill("押下  1-1-2");
      await next.click();
      const suggested = page.getByRole("button", { name: "候補の住所を使う" });
      await suggested.waitFor();
      await suggested.scrollIntoViewIfNeeded();
      await picture(page, engine, "checkout-address-suggestion");
      await suggested.click();
      await heading(page, "お支払い");
      await page.getByText("押上 1-1-2").waitFor();

      // She sends it to another town and is sure of her address: the page
      // warns, and does not stop her.
      await page.getByRole("button", { name: "お届け先を変更" }).click();
      await street.fill("錦糸1-2-3");
      await next.click();
      await page.getByText("郵便番号とご住所が一致しません。").waitFor();
      await page.getByRole("button", { name: "入力した住所を使う" }).click();
      await heading(page, "お支払い");
      const frame = frameOf(page);
      await frame.getByLabel("クレジットカード").check();
      await enter(frame.getByLabel("Card number"), CARD.good);
      await picture(page, engine, "checkout-shipping-payment");
      await frame.getByRole("button", { name: /を支払う$/u }).click();
      await heading(page, "発送の準備をしています");
      await page.getByText("錦糸1-2-3").waitFor();
      await picture(page, engine, "order-page-shipping");
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });
});
