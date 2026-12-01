// Plan 98: buyers pay on Purin's own storefront, in Chromium and WebKit. The
// payment step is the payment frame in the page. A shop whose cards Square
// takes keeps Square's fields on the page, because the frame holds only Stripe
// and KOMOJU.
import { expect, it } from "vitest";

import {
  PURIN_PAGE,
  notifyKomoju,
  type CheckoutCafe,
} from "../checkout-desk.ts";
import { sales } from "../komoju-desk.ts";
import { expectClean, inEachBrowser, picture } from "./journeys.ts";
import { CARD } from "./provider-scripts.ts";
import {
  frameOf,
  frameWindow,
  openShop,
  screen,
  until,
  type Shop,
} from "./shop.ts";
import type { Page } from "./playwright.ts";

/** The storefront with the shop's clock, so its quotes are not old. */
async function openStorefront(shop: Shop): Promise<void> {
  const offset = Date.parse(shop.cafe.now()) - Date.now();
  await shop.context.addInitScript(`{
    const Real = Date;
    window.Date = class extends Real {
      constructor(...given) { given.length === 0 ? super(Real.now() + ${offset}) : super(...given); }
      static now() { return Real.now() + ${offset}; }
    };
  }`);
  await shop.page.goto(`${PURIN_PAGE}/store/cafe`);
}

/** A buyer with a financier in the cart, at the quote. */
async function checkOut(page: Page, email: string): Promise<void> {
  await page.getByRole("button", { name: "Add one Taro financier" }).click();
  await page.locator("#cafeEmail").fill(email);
  await page.getByRole("button", { name: "Checkout" }).click();
  await payButton(page).waitFor();
}

function payButton(page: Page) {
  return page.getByRole("button", { name: /^Pay securely/u });
}

async function heading(page: Page, name: string | RegExp): Promise<void> {
  await page
    .getByRole("heading", { name })
    .waitFor({ timeout: 20_000 })
    .catch(async (error: unknown) => {
      const shown = await page.locator("main").textContent();
      throw new Error(`No heading ${String(name)} in: ${shown}`, {
        cause: error,
      });
    });
}

const ORDER = "The café is making your order";

/**
 * Types a card number. The page moves the focus to the heading of a new step,
 * and text that a browser gives to the page in that moment goes nowhere.
 */
function enter(
  field: ReturnType<Page["locator"]>,
  text: string,
): Promise<void> {
  return until("the card number is in its field", async () => {
    await field.fill(text);
    return (await field.inputValue()) === text;
  });
}

async function orderCount(cafe: CheckoutCafe): Promise<number> {
  return (await sales(cafe)).orders.length;
}

inEachBrowser("Purin's storefront", (browser, engine) => {
  it("takes the payment in the frame and opens the order", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      await openStorefront(shop);
      await checkOut(page, "aya@example.test");
      await payButton(page).click();
      await heading(page, "Payment");
      const frame = frameOf(page);
      await frame.getByLabel("Card", { exact: true }).check();
      const card = frame.getByLabel("Card number");
      await card.waitFor();
      await picture(page, engine, "storefront-payment");
      // The frame has the colour of the shop's own buttons.
      const own = await frameWindow(page);
      const colours = [
        await page.evaluate(() => {
          const button = document.createElement("button");
          button.className = "primary-button";
          document.querySelector(".storefront")?.appendChild(button);
          const { backgroundColor } = getComputedStyle(button);
          button.remove();
          const pen = document.createElement("canvas").getContext("2d");
          if (pen === null) throw new Error("No canvas");
          pen.fillStyle = backgroundColor;
          pen.fillRect(0, 0, 1, 1);
          return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).join();
        }),
        await own.evaluate(() => {
          const button = document.querySelector("button.pay");
          if (button === null) throw new Error("No button");
          const { backgroundColor } = getComputedStyle(button);
          return (backgroundColor.match(/\d+/gu) ?? []).slice(0, 3).join();
        }),
      ];
      expect(colours[1]).toBe(colours[0]);

      // She edits her order first: the open card ends at Stripe.
      await page.getByRole("button", { name: "Edit order" }).click();
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .first()
        .click();
      expect(cafe.stripe.intentObject("pi_fake_1").status).toBe("canceled");
      await page.getByRole("button", { name: "Checkout" }).click();
      await payButton(page).click();
      await frame.getByLabel("Card", { exact: true }).check();
      await enter(card, CARD.declined);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame.getByText("Your card was declined.").waitFor();
      await enter(card, CARD.good);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await heading(page, ORDER);
      expect(page.url()).toContain("#order=checkout_");
      expect(await page.locator("iframe").count()).toBe(0);
      expect(await orderCount(cafe)).toBe(1);
      const intent = cafe.stripe.intentObject("pi_fake_2");
      expect(intent.amount).toBe(
        (await sales(cafe)).payments[0]?.amount.amountMinor,
      );
      // The link of the order opens it again.
      await page.reload();
      await heading(page, ORDER);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("comes back to the payment, or to the order, after a reload", async () => {
    const shop = await openShop(browser(), { width: 390 });
    const { cafe, page } = shop;
    try {
      await openStorefront(shop);
      await checkOut(page, "sora@example.test");
      await payButton(page).click();
      const frame = frameOf(page);
      await frame.getByLabel("PayPay").check();
      await frame.getByRole("button", { name: /^Pay/u }).click();
      const open = frame.getByRole("link", { name: "Open PayPay" });
      await open.waitFor();
      // While a payment waits, an edit says that it ends the payment.
      expect(
        await page.getByRole("button", { name: "Edit order" }).count(),
      ).toBe(0);
      await page
        .getByRole("button", { name: "Cancel this payment and edit the order" })
        .waitFor();
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
      await picture(page, engine, "storefront-app-390");
      await page.reload();
      await open.waitFor();
      expect(cafe.komoju.posts("/payments")).toBe(1);

      // She pays in the app while the page is closed, and the notification of
      // KOMOJU places the order. The page opens it.
      await page.goto("https://komoju.test/app");
      cafe.komoju.capture("pay_fake_1");
      expect(await notifyKomoju(cafe, "pay_fake_1")).toBe(200);
      await page.goto(`${PURIN_PAGE}/store/cafe`);
      await heading(page, ORDER);
      expect(await orderCount(cafe)).toBe(1);

      // In Japanese, with a card that the bank checks and a late notification.
      shop.settings.notify = false;
      await page.goto("about:blank");
      await page.goto(`${PURIN_PAGE}/store/cafe`);
      await checkOut(page, "hana@example.test");
      await payButton(page).click();
      await heading(page, "Payment");
      await page.locator("select").selectOption("ja");
      await heading(page, "お支払い");
      await frame.getByLabel("クレジットカード").check();
      await frame.getByLabel("Card number").fill(CARD.challenge);
      await frame.getByRole("button", { name: /を支払う$/u }).click();
      await frame.getByRole("button", { name: "Complete" }).click();
      await heading(page, /ご注文|お作りして/u);
      expect(await orderCount(cafe)).toBe(2);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("keeps Square's card on the page, beside the other methods", async () => {
    const shop = await openShop(browser(), { card: "square" });
    const { cafe, page } = shop;
    try {
      await openStorefront(shop);
      await checkOut(page, "emi@example.test");
      await payButton(page).click();
      const frame = frameOf(page);
      // The frame offers what it can take, and loads nothing of Square.
      await frame.getByLabel("PayPay").waitFor();
      expect(await frame.getByLabel("Card", { exact: true }).count()).toBe(0);
      await picture(page, engine, "storefront-square");
      await frame.getByLabel("PayPay").check();
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame.getByRole("link", { name: "Open PayPay" }).waitFor();
      const byCard = page.getByRole("button", {
        name: "Pay by card",
        exact: true,
      });
      expect(await byCard.count()).toBe(0);
      // She takes her card in place of the app: the app's payment ends first.
      await page
        .getByRole("button", { name: "Cancel this payment and pay by card" })
        .click();
      await page.getByLabel("Card number").waitFor();
      expect(cafe.komoju.payment("pay_fake_1").status).toBe("cancelled");
      const card = page.getByLabel("Card number");
      await enter(card, "4242");
      const button = page.getByRole("button", { name: /^Pay ¥/u });
      await button.click();
      await page.getByText("The card number is not complete.").waitFor();
      // After a reload, Square's fields are there, and nothing was charged.
      await page.reload();
      await enter(card, CARD.declined);
      await button.click();
      await heading(page, "The payment was declined");
      expect(cafe.square.payments.size).toBe(0);
      await page.getByRole("button", { name: "Start a new order" }).click();
      await page.getByRole("button", { name: "Checkout" }).click();
      await payButton(page).click();
      await byCard.click();
      // The answer about her card does not come, so she goes on at its fields.
      shop.settings.lost = /\/reconcile$/u;
      await enter(card, CARD.good);
      await button.click();
      await payButton(page).waitFor();
      await payButton(page).click();
      await card.waitFor();
      // After a reload it is the same payment. It ends when she edits the
      // order, so she can look at the other methods.
      await page.reload();
      await card.waitFor();
      shop.settings.lost = null;
      await page.getByRole("button", { name: "Edit order" }).click();
      await page.getByRole("button", { name: "Checkout" }).click();
      await payButton(page).click();
      await frame.getByLabel("PayPay").waitFor();
      await byCard.click();
      // Her bank is slow, so she edits the order. The bank's late answer pays
      // nothing: neither the order that she left nor the new one.
      await enter(card, CARD.challenge);
      await page.getByRole("button", { name: "Pay ¥550" }).click();
      await page.getByRole("button", { name: "Edit order" }).click();
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .first()
        .click();
      await page.getByRole("button", { name: "Checkout" }).click();
      await payButton(page).click();
      await byCard.click();
      await page.getByRole("button", { name: "Pay ¥1,100" }).waitFor();
      await page.evaluate(() =>
        (window as unknown as { squareBank(): void }).squareBank(),
      );
      await page.waitForTimeout(1_000);
      expect(cafe.square.payments.size).toBe(0);
      await enter(card, CARD.good);
      await button.click();
      await heading(page, ORDER);
      expect(cafe.square.payments.size).toBe(1);
      expect(await orderCount(cafe)).toBe(1);
      // Only Square's script ran on the page, and only for its card.
      expect(
        shop.scripts.map(({ address, by }) => [
          new URL(address).host,
          new URL(by).origin,
        ]),
      ).toEqual([
        ["web.squarecdn.com", PURIN_PAGE],
        ["web.squarecdn.com", PURIN_PAGE],
        ["web.squarecdn.com", PURIN_PAGE],
      ]);
      expect(shop.strays).toEqual([]);
      expect(shop.violations).toEqual([]);
    } finally {
      await shop.close();
    }
  });

  it("goes back to the quote when the frame does not open", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      await openStorefront(shop);
      await checkOut(page, "ume@example.test");
      shop.settings.offline = true;
      await payButton(page).click();
      await heading(page, "Payment");
      await page
        .getByText("The payment page did not open. Try again.")
        .waitFor({ timeout: 25_000 });
      shop.settings.offline = false;
      await payButton(page).click();
      const frame = frameOf(page);
      await frame.getByLabel("Card", { exact: true }).waitFor();
      // The quote ends while the buyer looks at the list. The basket stays.
      cafe.advance(20 * 60_000);
      await screen(frame, "This order expired").catch(() => undefined);
      await until(
        "the quote can be made again",
        async () =>
          (await page
            .getByRole("button", { name: /^(?:Refresh quote|Checkout)$/u })
            .count()) === 1,
        20_000,
      );
      expect(cafe.stripe.posts("/v1/payment_intents")).toBe(0);
      expect(shop.strays).toEqual([]);
    } finally {
      await shop.close();
    }
  });

  it("ends what it cannot go on with: money without an order, and a session that is over", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      // The app's payment ended, and the app took the money after all.
      await openStorefront(shop);
      await checkOut(page, "kai@example.test");
      await payButton(page).click();
      const frame = frameOf(page);
      await frame.getByLabel("PayPay").check();
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame.getByRole("link", { name: "Open PayPay" }).waitFor();
      await frame.getByText("Use another payment method").click();
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByRole("button", { name: "Continue" }).click();
      await frame.getByLabel("Card number").waitFor();
      cafe.komoju.capture("pay_fake_1");
      expect(await notifyKomoju(cafe, "pay_fake_1")).toBe(200);
      await screen(frame, "We received your payment.");
      expect(
        await page
          .getByRole("button", { name: /edit the order|Edit order/u })
          .count(),
      ).toBe(0);
      expect(cafe.stripe.intentObject("pi_fake_1").status).toBe("canceled");

      // The buyer's session ends while the list is open: the shop opens again.
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await checkOut(page, "rin@example.test");
      await payButton(page).click();
      await frame.getByLabel("PayPay").waitFor();
      cafe.advance(40 * 60_000);
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .first()
        .waitFor({ timeout: 20_000 });
      expect(await page.locator("iframe").count()).toBe(0);
      // The order that Rin made is still in the basket.
      await page.getByRole("button", { name: "Checkout" }).click();
      await payButton(page).waitFor();
      expect(shop.strays).toEqual([]);
    } finally {
      await shop.close();
    }
  });
});
