// Plan 104: order ahead and "my usual", in Chromium and WebKit. On Friday at
// 19:00 the café is closed. A buyer orders a financier for Saturday 08:30 and
// pays. She opens the shop again and orders her usual with one tap, for the
// next free time. Then she removes the usual from the phone.
import { expect, it } from "vitest";

import { KIJI_PAGE } from "../checkout-desk.ts";
import {
  STOREFRONT,
  merchantId,
  republishCafeMenu,
  required,
} from "../journey-support.ts";
import { expectClean, inEachBrowser, picture } from "./journeys.ts";
import { CARD } from "./provider-scripts.ts";
import { frameOf, openShop } from "./shop.ts";
import {
  ORDER,
  enter,
  heading,
  openStorefront,
  payButton,
} from "./storefront-page.ts";
import type { Page } from "./playwright.ts";

// Tokyo is nine hours ahead of UTC.
const SATURDAY_0800 = "2026-08-14T23:00:00.000Z";
const SATURDAY_0830 = "2026-08-14T23:30:00.000Z";

async function payByCard(page: Page): Promise<void> {
  await payButton(page).click();
  await heading(page, "Payment");
  const frame = frameOf(page);
  await frame.getByLabel("Card", { exact: true }).check();
  await enter(frame.getByLabel("Card number"), CARD.good);
  await frame.getByRole("button", { name: /^Pay/u }).click();
  await heading(page, ORDER);
}

inEachBrowser("Order ahead on Kiji's storefront", (browser, engine) => {
  it("takes an order for the next morning, and the usual again with one tap", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    const { admin } = cafe.backend;
    const chosenTimes = async () =>
      (await required(admin.readPickupQueue(merchantId))).entries
        .map((entry) => (entry.pickupChosen ? entry.expectedBy : "now"))
        .sort();
    try {
      await republishCafeMenu(admin, "order_ahead_hours", {
        kind: "schedule",
        timeZone: "Asia/Tokyo",
        slots: [
          {
            days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
            startsAt: "08:00",
            endsAt: "18:00",
          },
        ],
      });
      const policy = await required(
        admin.readStorefrontPickupAhead(merchantId, STOREFRONT),
      );
      await required(
        admin.setStorefrontPickupAhead(merchantId, STOREFRONT, {
          expectedRevision: policy.revision,
          policy: {
            state: "on",
            daysAhead: 2,
            slotMinutes: 15,
            slotCapacity: null,
            cutoff: null,
            pausedUntil: null,
          },
        }),
      );

      // The shop is closed, and its menu is on the page with a pickup time.
      await openStorefront(shop);
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .click();
      await page
        .getByText("The shop is closed now. Choose a pickup time.")
        .waitFor();
      const day = page.getByLabel("Day", { exact: true });
      const time = page.getByLabel("Time", { exact: true });
      expect(await day.textContent()).toBe("TomorrowSun 16 Aug");
      expect(await time.inputValue()).toBe(SATURDAY_0800);
      expect(await time.textContent()).toMatch(/^08:0008:1508:30/u);
      await time.selectOption(SATURDAY_0830);
      await page.locator("#cafeEmail").fill("mio@example.test");
      await picture(page, engine, "order-ahead-pickup-time");
      await page.getByRole("button", { name: "Checkout" }).click();
      await payButton(page).waitFor();

      // She goes back and the page still holds her time.
      await page.getByRole("button", { name: "Edit order" }).click();
      expect(await time.inputValue()).toBe(SATURDAY_0830);
      await page.getByRole("button", { name: "Checkout" }).click();
      await payByCard(page);
      expect(await chosenTimes()).toEqual([SATURDAY_0830]);

      // The next visit: one tap orders the usual for the next free time.
      await page.goto(`${KIJI_PAGE}/store/cafe`);
      const usual = page.getByRole("button", { name: "Order my usual" });
      await usual.waitFor();
      await page.getByText("Taro financier", { exact: true }).first().waitFor();
      await picture(page, engine, "order-ahead-my-usual");
      await usual.click();
      await payByCard(page);
      expect(await chosenTimes()).toEqual([SATURDAY_0800, SATURDAY_0830]);

      // The shop's own order page has the same usual, and says that the
      // shop is closed. She removes the usual from the phone there.
      await page.goto(`${KIJI_PAGE}/shops/${merchantId}`);
      await usual.waitFor();
      await page.getByText("Closed now. Order for later.").waitFor();
      await picture(page, engine, "order-ahead-order-page");
      await page
        .getByRole("button", { name: "Forget me on this phone" })
        .click();
      expect(await usual.count()).toBe(0);
      await page.reload();
      await page.getByText("Closed now. Order for later.").waitFor();
      expect(await usual.count()).toBe(0);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });
});
