// Plan 170 phase 4: where a buyer picks the order up, in Chromium and WebKit.
// The café writes its address, and Ren reads it before the payment and finds
// it on a map after it. The pin of the address is wrong, so the café sets the
// position. Google learns the place of the shop and the site, and never the
// private link of the order. A café whose platform has no map key still gives
// the address and a way to the map app.
import { expect, it } from "vitest";

import { KIJI_PAGE } from "../checkout-desk.ts";
import { merchantId, required } from "../journey-support.ts";
import { expectClean, inEachBrowser, picture } from "./journeys.ts";
import type { Page } from "./playwright.ts";
import { openShop, until, type Shop } from "./shop.ts";
import {
  ORDER,
  expectFits,
  heading,
  openStorefront,
  payByCard,
  toPayment,
} from "./storefront-page.ts";

const ADDRESS = "東京都墨田区押上1-1-2\nスカイビル 1階";
const MAP_KEY = "journey-map-key";
/** The worked example of the Open Location Code project. */
const POSITION = { latitude: 47.36559, longitude: 8.524997 };
const PLUS_CODE = "8FVC9G8F+6XQ";

async function setPlace(
  shop: Shop,
  expectedRevision: number,
  position: typeof POSITION | null,
): Promise<void> {
  const change = await required(
    shop.cafe.backend.admin.setShopLocation(merchantId, {
      expectedRevision,
      location: { address: ADDRESS, position },
    }),
  );
  expect(change.outcome).toBe("set");
}

/** Orders a financier, and reads the address at the pickup step. */
async function order(shop: Shop, email: string): Promise<void> {
  const { page } = shop;
  await openStorefront(shop);
  await page.getByRole("button", { name: "Add one Taro financier" }).click();
  await page.getByRole("button", { name: "Checkout" }).click();
  await page.locator("#cafeEmail").fill(email);
  expect(await page.locator(".shop-place-address").textContent()).toBe(ADDRESS);
}

const place = (page: Page) => ({
  address: page.locator("#shop-place-heading ~ .shop-place-address"),
  map: page.locator(".shop-place-map"),
  link: page.locator(".shop-place-link"),
  show: () => page.locator("#shop-place-heading").scrollIntoViewIfNeeded(),
});

/** The question that the page asks of Google. */
function asked(shop: Shop): Readonly<Record<string, string>> {
  const url = new URL(shop.maps.at(-1)?.address ?? "https://none.test");
  expect(url.pathname).toBe("/maps/embed/v1/place");
  return Object.fromEntries(url.searchParams);
}

inEachBrowser("The place of the shop", (browser, engine) => {
  it("shows a buyer the way to the shop, and tells Google no order", async () => {
    const shop = await openShop(browser(), { width: 390, mapKey: MAP_KEY });
    const { page } = shop;
    try {
      await setPlace(shop, 0, null);
      await order(shop, "ren@example.test");
      await picture(page, engine, "shop-place-checkout-390");
      await toPayment(page);
      await payByCard(page);
      await heading(page, ORDER);

      // The address, the map and the way to the map app.
      await place(page).show();
      expect(await place(page).address.textContent()).toBe(ADDRESS);
      await until("Google draws the map", async () => shop.maps.length > 0);
      expect(asked(shop)).toEqual({
        key: MAP_KEY,
        q: "東京都墨田区押上1-1-2 スカイビル 1階",
        zoom: "16",
        language: "en",
      });
      const link = new URL((await place(page).link.getAttribute("href")) ?? "");
      expect(link.origin + link.pathname).toBe(
        "https://www.google.com/maps/search/",
      );
      expect(link.searchParams.get("query")).toBe(
        "東京都墨田区押上1-1-2 スカイビル 1階",
      );
      await expectFits(page);
      await picture(page, engine, "shop-place-390");

      // The café moves the pin. The private link shows it on a computer.
      await setPlace(shop, 1, POSITION);
      const privateLink = await page.locator("#return-order-url").inputValue();
      await page.setViewportSize({ width: 1280, height: 860 });
      await page.goto(privateLink);
      await heading(page, ORDER);
      await page.locator(".language-select select").selectOption("ja");
      await place(page).show();
      await until(
        "the map shows the position",
        async () =>
          asked(shop).q === PLUS_CODE && asked(shop).language === "ja",
      );
      expect(await place(page).link.textContent()).toBe("Googleマップで開く");
      expect(await place(page).link.getAttribute("href")).toContain(
        "query=47.36559%2C8.524997",
      );
      await expectFits(page);
      await picture(page, engine, "shop-place-ja-1280");

      // Google gets the site, which its key check needs, and no order.
      for (const { address, referer } of shop.maps) {
        expect(referer).toBe(`${KIJI_PAGE}/`);
        expect(address).not.toContain("checkout");
      }

      // The café closes its counter: the page names no place.
      await required(
        shop.cafe.backend.admin.setShopLocation(merchantId, {
          expectedRevision: 2,
          location: null,
        }),
      );
      await page.reload();
      await until(
        "the page names no place",
        async () =>
          (await page.locator("#return-order-url").count()) === 1 &&
          (await page.locator("#shop-place-heading").count()) === 0,
      );
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("gives the address and the link when the platform has no map key", async () => {
    const shop = await openShop(browser(), { width: 390 });
    const { page } = shop;
    try {
      await setPlace(shop, 0, null);
      await order(shop, "aoi@example.test");
      await toPayment(page);
      await payByCard(page);
      await heading(page, ORDER);
      await place(page).show();
      expect(await place(page).address.textContent()).toBe(ADDRESS);
      expect(await place(page).link.isVisible()).toBe(true);
      expect(await place(page).map.count()).toBe(0);
      expect(shop.maps).toEqual([]);
      await picture(page, engine, "shop-place-no-map-390");
    } finally {
      await shop.close();
    }
  });
});
