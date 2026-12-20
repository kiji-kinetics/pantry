// Plan 102: a shop's QR order page shows the shop hours. At 19:00 on a Friday
// in Tokyo the café is closed until Monday: the page says when it opens
// again, in English and in Japanese, and its checkout stays off. When Pantry
// opens the shop late that evening, the page says so and takes the order.
import type { ShopHours } from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import { merchantId, required } from "../journey-support.ts";
import { expectClean, inEachBrowser, picture } from "./journeys.ts";
import { openShop, openStorefrontPage, until } from "./shop.ts";
import { toPayment } from "./storefront-page.ts";
import type { Page } from "./playwright.ts";

const WEEKDAY = { closed: false, opensAtMinute: 480, closesAtMinute: 1080 };
const WEEKEND = { ...WEEKDAY, closed: true };
const HOURS: ShopHours = {
  timeZone: "Asia/Tokyo",
  week: [WEEKDAY, WEEKDAY, WEEKDAY, WEEKDAY, WEEKDAY, WEEKEND, WEEKEND],
  specialDays: [],
};
const NIGHT_MARKET: ShopHours = {
  ...HOURS,
  specialDays: [
    {
      date: "2026-08-14",
      ...WEEKDAY,
      closesAtMinute: 22 * 60,
      reason: "Night market",
    },
  ],
};

/** The line under the shop's name. */
function status(page: Page): Promise<string | null> {
  return page.locator(".order-menu-status").textContent();
}

function checkout(page: Page) {
  return page.getByRole("button", { name: "Checkout" });
}

inEachBrowser("The QR order page and the shop hours", (browser, engine) => {
  it("says when the shop opens, and takes the order once it is open", async () => {
    const shop = await openShop(browser(), { width: 390 });
    const { cafe, page } = shop;
    try {
      await required(
        cafe.backend.admin.setShopHours(merchantId, { hours: HOURS }),
      );
      await openStorefrontPage(shop, `/shops/${merchantId}`);
      await until(
        "the page says that the shop is closed",
        async () =>
          (await status(page)) === "Closed now. Opens Monday at 08:00.",
      );
      await page
        .getByRole("button", { name: /^Add one /u })
        .first()
        .click();
      await page
        .getByRole("button", { name: /View order/u })
        .first()
        .click();
      expect(await checkout(page).isDisabled()).toBe(true);
      // The cart says it too, under its button.
      expect(
        await page.getByText("Closed now. Opens Monday at 08:00.").count(),
      ).toBe(2);
      await picture(page, engine, "order-page-closed");
      await page.keyboard.press("Escape");
      await page.getByLabel("Language").selectOption("ja");
      await until(
        "the Japanese page says that the shop is closed",
        async () =>
          (await status(page)) ===
          "ただいま営業時間外です。月曜日 08:00に開店します。",
      );

      // Pantry opens the shop until 22:00 tonight.
      await required(
        cafe.backend.admin.setShopHours(merchantId, { hours: NIGHT_MARKET }),
      );
      await page.getByLabel("言語").selectOption("en");
      await until("the page says that the shop is open", async () => {
        await page.reload();
        return (await status(page)) === "Open today 08:00–22:00";
      });
      await page
        .getByRole("button", { name: /^Add one /u })
        .first()
        .click();
      await page
        .getByRole("button", { name: /View order/u })
        .first()
        .click();
      expect(await checkout(page).isDisabled()).toBe(false);
      await picture(page, engine, "order-page-open");
      await checkout(page).click();
      await page.locator("#cafeEmail").fill("mio@example.test");
      await toPayment(page);
      await picture(page, engine, "order-page-payment");
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });
});
