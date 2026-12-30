import { expect, it } from "vitest";

import {
  KIJI_PAGE,
  notifyKomoju,
  type CheckoutCafe,
} from "../checkout-desk.ts";
import { sales } from "../komoju-desk.ts";
import { expectClean, inEachBrowser, picture } from "./journeys.ts";
import { CARD } from "./provider-scripts.ts";
import {
  ORDER,
  checkOut,
  checkOutAgain,
  enter,
  expectFits,
  heading,
  openStorefront,
  payButton,
  toPayment,
} from "./storefront-page.ts";
import { frameOf, frameWindow, openShop, screen, until } from "./shop.ts";

async function orderCount(cafe: CheckoutCafe): Promise<number> {
  return (await sales(cafe)).orders.length;
}

inEachBrowser("Kiji's storefront", (browser, engine) => {
  it("takes the payment in the frame and opens the order", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      await openStorefront(shop);
      await checkOut(page, "aya@example.test");
      const frame = frameOf(page);
      await frame.getByLabel("Card", { exact: true }).check();
      const card = frame.getByLabel("Card number");
      await card.waitFor();
      await picture(page, engine, "storefront-payment");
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

      await page.getByRole("button", { name: "Edit order" }).click();
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .first()
        .click();
      expect(cafe.komoju.sessionStatus("sess_fake_1")).toBe("cancelled");
      await checkOutAgain(page);
      await frame.getByLabel("Card", { exact: true }).check();
      await enter(card, CARD.declined);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame.getByText("KOMOJU declined the card.").waitFor();
      await enter(card, CARD.good);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await heading(page, ORDER);
      expect(page.url()).toContain("#order=checkout_");
      expect(await page.locator("iframe").count()).toBe(0);
      expect(await orderCount(cafe)).toBe(1);
      const charged = cafe.komoju
        .all()
        .find((payment) => payment.status === "captured");
      expect(charged?.amount).toBe(
        (await sales(cafe)).payments[0]?.amount.amountMinor,
      );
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
      const frame = frameOf(page);
      await frame.getByLabel("PayPay").check();
      await frame.getByRole("button", { name: /^Pay/u }).click();
      const open = frame.getByRole("link", { name: "Open PayPay" });
      await open.waitFor();
      expect(
        await page.getByRole("button", { name: "Edit order" }).count(),
      ).toBe(0);
      await page
        .getByRole("button", { name: "Cancel this payment and edit the order" })
        .waitFor();
      await expectFits(page);
      await picture(page, engine, "storefront-app-390");
      await page.reload();
      await open.waitFor();
      expect(cafe.komoju.posts("/payments")).toBe(1);

      await page.goto("https://komoju.test/app");
      cafe.komoju.capture("pay_fake_1");
      expect(await notifyKomoju(cafe, "pay_fake_1")).toBe(200);
      await page.goto(`${KIJI_PAGE}/store/cafe`);
      await heading(page, ORDER);
      expect(await orderCount(cafe)).toBe(1);

      shop.settings.notify = false;
      await page.goto("about:blank");
      await page.goto(`${KIJI_PAGE}/store/cafe`);
      await checkOut(page, "hana@example.test");
      await page.locator("select").selectOption("ja");
      await heading(page, "お支払い");
      await frame.getByLabel("クレジットカード").check();
      await frame.getByLabel("Card number").fill(CARD.challenge);
      await frame.getByRole("button", { name: /を支払う$/u }).click();
      const bank = page.frameLocator("iframe");
      await bank.getByText("Bank check").waitFor();
      cafe.komoju.cardPayment("sess_fake_1", "captured");
      await bank.getByText("Approve").click();
      await heading(page, /お作りして/u);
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
      const frame = frameOf(page);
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
      await page.reload();
      await enter(card, CARD.declined);
      await button.click();
      await heading(page, "The payment was declined");
      expect(cafe.square.payments.size).toBe(0);
      await page.getByRole("button", { name: "Start a new order" }).click();
      await toPayment(page);
      await byCard.click();
      shop.settings.lost = /\/reconcile$/u;
      await enter(card, CARD.good);
      await button.click();
      await payButton(page).waitFor();
      await payButton(page).click();
      await card.waitFor();
      await page.reload();
      await card.waitFor();
      shop.settings.lost = null;
      await page.getByRole("button", { name: "Edit order" }).click();
      await checkOutAgain(page);
      await frame.getByLabel("PayPay").waitFor();
      await byCard.click();
      await enter(card, CARD.challenge);
      await page.getByRole("button", { name: "Pay ¥550" }).click();
      await page.getByRole("button", { name: "Edit order" }).click();
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .first()
        .click();
      await checkOutAgain(page);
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
      expect(
        shop.scripts.map(({ address, by }) => [
          new URL(address).host,
          new URL(by).origin,
        ]),
      ).toEqual([
        ["web.squarecdn.com", KIJI_PAGE],
        ["web.squarecdn.com", KIJI_PAGE],
        ["web.squarecdn.com", KIJI_PAGE],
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
      shop.settings.offline = true;
      await checkOut(page, "ume@example.test");
      await page
        .getByText("The payment page did not open. Try again.")
        .waitFor({ timeout: 25_000 });
      shop.settings.offline = false;
      await payButton(page).click();
      const frame = frameOf(page);
      await frame.getByLabel("Card", { exact: true }).waitFor();
      cafe.advance(20 * 60_000);
      await screen(frame, "This order expired").catch(() => undefined);
      await until(
        "the quote can be made again",
        async () =>
          (await page
            .getByRole("button", {
              name: /^(?:Refresh quote|Continue to payment)$/u,
            })
            .count()) === 1,
        20_000,
      );
      expect(cafe.komoju.posts("/sessions")).toBe(0);
      expect(shop.strays).toEqual([]);
    } finally {
      await shop.close();
    }
  });

  it("ends what it cannot go on with: money without an order, and a session that is over", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      await openStorefront(shop);
      await checkOut(page, "kai@example.test");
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
      expect(cafe.komoju.sessionStatus("sess_fake_1")).toBe("cancelled");

      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await checkOut(page, "rin@example.test");
      await frame.getByLabel("PayPay").waitFor();
      cafe.advance(40 * 60_000);
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .first()
        .waitFor({ timeout: 20_000 });
      expect(await page.locator("iframe").count()).toBe(0);
      await checkOutAgain(page);
      expect(shop.strays).toEqual([]);
    } finally {
      await shop.close();
    }
  });
});
