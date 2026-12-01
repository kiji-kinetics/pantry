// Plan 98: what goes wrong while a buyer pays in the payment frame, in Chromium
// and WebKit: late notifications, lost answers, a reload, two tabs, a closed
// frame, quick changes and no connection. The money of a checkout is taken one
// time, and the screen never says what the provider did not say.
import { expect, it } from "vitest";

import {
  SITE,
  buyerCheckout,
  notifyKomoju,
  notifyStripe,
  readPayment,
} from "../checkout-desk.ts";
import { merchantId, required } from "../journey-support.ts";
import { DAY, MINUTE, available, later, sales } from "../komoju-desk.ts";
import { expectClean, inEachBrowser, picture } from "./journeys.ts";
import { CARD } from "./provider-scripts.ts";
import {
  frameOf,
  frameWindow,
  openPage,
  openShop,
  pay,
  result,
  resultNow,
  screen,
  until,
  type Shop,
} from "./shop.ts";

/** The payment at Stripe that a checkout waits for now. */
async function stripePayment(
  shop: Shop,
  checkout: Parameters<typeof readPayment>[1],
): Promise<string> {
  const payment = await readPayment(shop.cafe, checkout);
  if (payment.state !== "paying") throw new Error(payment.state);
  return `pi_fake_${shop.cafe.stripe.posts("/v1/payment_intents")}`;
}

inEachBrowser("faults in the payment frame", (browser, engine) => {
  it("places the order with no notification, and one time with a late one", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      shop.settings.notify = false;
      const aya = await buyerCheckout(cafe, "aya");
      await pay(page, aya);
      const frame = frameOf(page);
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("Card number").fill(CARD.good);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await screen(frame, "Payment complete");
      expect(await notifyStripe(cafe, "pi_fake_1")).toBe(200);
      expect((await sales(cafe)).orders).toHaveLength(1);

      // The card is charged, and the browser loses Stripe's answer. The frame
      // does not call it a refusal.
      await frame.getByRole("button", { name: "Done" }).click();
      const ben = await buyerCheckout(cafe, "ben");
      await pay(page, ben);
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("Card number").fill(CARD.lost);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await screen(frame, "Payment complete");
      expect((await sales(cafe)).orders).toHaveLength(2);
      expect(cafe.stripe.posts("/v1/payment_intents")).toBe(2);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("waits for an engine that does not answer after the card was charged", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      shop.settings.notify = false;
      const aya = await buyerCheckout(cafe, "aya");
      await pay(page, aya);
      const frame = frameOf(page);
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("Card number").fill(CARD.lost);
      shop.settings.offline = true;
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await screen(frame, "Confirming your payment");
      // Nothing here can charge the card a second time.
      expect(await frame.getByLabel("Card number").count()).toBe(0);
      await page.waitForTimeout(2_000);
      expect(await resultNow(page)).toBeNull();
      shop.settings.offline = false;
      await screen(frame, "Payment complete");
      expect((await sales(cafe)).orders).toHaveLength(1);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("comes back after a reload, with the same payment", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const pickup = later(cafe, 5 * DAY);
      // With card fields on the screen.
      const aya = await buyerCheckout(cafe, "aya", 1, pickup);
      await pay(page, aya);
      const frame = frameOf(page);
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("Card number").waitFor();
      await page.reload();
      await openPage(page);
      await pay(page, aya);
      await frame.getByLabel("Card number").fill(CARD.challenge);
      // The method that is open is the one that is selected.
      expect(await frame.getByLabel("Card", { exact: true }).isChecked()).toBe(
        true,
      );
      await frame.getByRole("button", { name: /^Pay/u }).click();
      // At the bank's check.
      await frame.getByRole("button", { name: "Complete" }).waitFor();
      await page.reload();
      await openPage(page);
      await pay(page, aya);
      await screen(frame, "Confirming your payment");
      await frame
        .getByText("Use another payment method")
        .waitFor({ timeout: 15_000 });
      cafe.stripe.succeed("pi_fake_1");
      await screen(frame, "Payment complete");
      expect(cafe.stripe.posts("/v1/payment_intents")).toBe(1);

      // After the order was placed.
      await page.reload();
      await openPage(page);
      await pay(page, aya);
      await screen(frame, "Payment complete");
      await frame.getByRole("button", { name: "Done" }).click();
      expect(await result(page)).toMatchObject({ kind: "paid" });

      // At a wallet app, where the buyer paid while the page was closed.
      const ben = await buyerCheckout(cafe, "ben", 1, pickup);
      await pay(page, ben);
      await frame.getByLabel("PayPay").check();
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame.getByRole("link", { name: "Open PayPay" }).waitFor();
      await page.reload();
      await openPage(page);
      await pay(page, ben);
      await frame.getByRole("link", { name: "Open PayPay" }).waitFor();
      expect(cafe.komoju.posts("/payments")).toBe(1);
      await page.reload();
      cafe.komoju.capture("pay_fake_1");
      await openPage(page);
      await pay(page, ben);
      await screen(frame, "Payment complete");
      expect((await sales(cafe)).orders).toHaveLength(2);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("keeps two tabs of one checkout on one payment", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const pickup = later(cafe, 5 * DAY);
      const stock = await available(cafe);
      const second = await shop.newTab();
      await openPage(second);
      const left = frameOf(page);
      const right = frameOf(second);

      // Both show the fields of one payment; the right one pays. The left one
      // shows the order, and its own card charges nothing.
      const aya = await buyerCheckout(cafe, "aya", 1, pickup);
      await pay(page, aya);
      await left.getByLabel("Card", { exact: true }).check();
      await left.getByLabel("Card number").fill(CARD.good);
      await pay(second, aya);
      await right.getByLabel("Card number").fill(CARD.good);
      expect(cafe.stripe.posts("/v1/payment_intents")).toBe(1);
      await right.getByRole("button", { name: /^Pay/u }).click();
      await screen(right, "Payment complete");
      const late = left.getByRole("button", { name: /^Pay/u });
      if ((await late.count()) > 0) await late.click().catch(() => undefined);
      await screen(left, "Payment complete");
      expect((await sales(cafe)).orders).toHaveLength(1);
      await left.getByRole("button", { name: "Done" }).click();
      await right.getByRole("button", { name: "Done" }).click();

      // The left tab has card fields. The right one takes a voucher, so the
      // left card ends at Stripe, and its press pays nothing.
      const ben = await buyerCheckout(cafe, "ben", 1, pickup);
      await pay(page, ben);
      await left.getByLabel("Card", { exact: true }).check();
      await left.getByLabel("Card number").fill(CARD.good);
      const intent = await stripePayment(shop, ben);
      await pay(second, ben, { payer: { email: "ben@example.test" } });
      await right.getByLabel("Convenience store").check();
      await right.getByLabel("Store", { exact: true }).selectOption("lawson");
      await right.getByRole("button", { name: /^Pay/u }).click();
      await screen(right, "Pay at the store");
      expect(cafe.stripe.intentObject(intent).status).toBe("canceled");
      const press = left.getByRole("button", { name: /^Pay ¥/u });
      if ((await press.count()) > 0) await press.click().catch(() => undefined);
      await screen(left, "Pay at the store");
      expect((await sales(cafe)).orders).toHaveLength(1);

      // Both change the method at once. One payment is left at the providers.
      await Promise.all(
        [left, right].map(async (frame) => {
          await frame.getByText("Use another payment method").click();
          await frame.getByLabel("Card", { exact: true }).check();
          await frame.getByRole("button", { name: "Continue" }).click();
        }),
      );
      await until("one card payment is open", async () => {
        const payment = await readPayment(cafe, ben);
        return payment.state === "paying" && payment.method === "card";
      });
      const vouchers = cafe.komoju
        .all()
        .filter((payment) => payment.status === "authorized");
      expect(vouchers).toEqual([]);
      const open = Array.from(
        { length: cafe.stripe.posts("/v1/payment_intents") },
        (_, index) => cafe.stripe.intentObject(`pi_fake_${index + 1}`).status,
      ).filter((status) => status === "requires_payment_method");
      expect(open).toHaveLength(1);
      expect(await available(cafe)).toBe(stock - 2);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("says what happened to a payment when the buyer closes the frame", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const pickup = later(cafe, 5 * DAY);
      const frame = frameOf(page);
      // Before a payment.
      const aya = await buyerCheckout(cafe, "aya", 1, pickup);
      await pay(page, aya);
      await frame.getByRole("button", { name: "Close" }).click();
      expect(await result(page)).toEqual({ kind: "cancelled" });
      expect(await page.locator("iframe").count()).toBe(0);

      // Outside of the dialog, with card fields that were not submitted.
      await pay(page, aya);
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("Card number").waitFor();
      await page.mouse.click(5, 5);
      expect(await result(page)).toEqual({ kind: "cancelled" });

      // While the bank asks: a press outside does nothing, and the close
      // button says that a payment waits.
      await pay(page, aya);
      await frame.getByLabel("Card number").fill(CARD.challenge);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame.getByRole("button", { name: "Complete" }).waitFor();
      await page.mouse.click(5, 5);
      await page.waitForTimeout(200);
      expect(await resultNow(page)).toBeNull();
      await frame.getByRole("button", { name: "Close" }).click();
      expect(await result(page)).toEqual({ kind: "pending" });
      cafe.stripe.succeed("pi_fake_1");
      expect(await notifyStripe(cafe, "pi_fake_1")).toBe(200);
      expect((await readPayment(cafe, aya)).state).toBe("placed");

      // The page removes the frame while the provider takes the payment.
      const ben = await buyerCheckout(cafe, "ben", 1, pickup);
      await pay(page, ben, {}, "inline");
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("Card number").fill(CARD.challenge);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame.getByRole("button", { name: "Complete" }).waitFor();
      await page.evaluate(() =>
        (
          window as unknown as { mounted: { unmount(): void } }
        ).mounted.unmount(),
      );
      expect(await result(page)).toEqual({ kind: "pending" });
      expect(await page.locator("iframe").count()).toBe(0);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("follows the buyer who changes the method quickly", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const aya = await buyerCheckout(cafe, "aya");
      await pay(page, aya);
      const frame = frameOf(page);
      // Each start is slow. The last choice is the one that shows.
      let slow = true;
      shop.settings.beforeAnswer = async (path) => {
        if (slow && path.endsWith("/payment-sessions"))
          await new Promise((resolve) => setTimeout(resolve, 500));
      };
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("PayPay").check();
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("Card number").waitFor();
      await page.waitForTimeout(1_500);
      expect(await frame.getByLabel("Card number").count()).toBe(1);
      expect(cafe.stripe.posts("/v1/payment_intents")).toBe(1);
      slow = false;
      await frame.getByLabel("Card number").fill(CARD.good);
      const button = frame.getByRole("button", { name: /^Pay/u });
      await Promise.all([
        button.click(),
        button.click().catch(() => undefined),
      ]);
      await screen(frame, "Payment complete");
      const own = await frameWindow(page);
      const confirms = await own.evaluate(
        () =>
          (window as unknown as { fakeStripe: { confirms: number } }).fakeStripe
            .confirms,
      );
      expect(confirms).toBe(1);
      expect((await sales(cafe)).orders).toHaveLength(1);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("changes the details of a voucher, and ends the first one", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const aya = await buyerCheckout(cafe, "aya", 1, later(cafe, 5 * DAY));
      await pay(page, aya, { payer: { email: "aya@example.test" } });
      const frame = frameOf(page);
      await frame.getByLabel("Convenience store").check();
      await frame.getByLabel("Store", { exact: true }).selectOption("lawson");
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await screen(frame, "Pay at the store");
      await frame.getByText("Use another payment method").click();
      await frame.getByLabel("Convenience store").check();
      await frame
        .getByLabel("Store", { exact: true })
        .selectOption("family_mart");
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame.getByText("R0000000002").waitFor();
      await frame.getByText("FamilyMart").waitFor();
      const vouchers = () => cafe.komoju.all().map(({ status }) => status);
      expect(vouchers()).toEqual(["cancelled", "authorized"]);

      // The same details are the same voucher: its code is on a paper already.
      await frame.getByText("Use another payment method").click();
      await frame.getByLabel("Convenience store").check();
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame.getByText("R0000000002").waitFor();
      expect(vouchers()).toEqual(["cancelled", "authorized"]);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("ends when the checkout ends, and when the money came without an order", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const pickup = later(cafe, 5 * DAY);
      const frame = frameOf(page);
      // The voucher ended, and KOMOJU took its money after all.
      const ben = await buyerCheckout(cafe, "ben", 1, pickup);
      await pay(page, ben, { payer: { email: "ben@example.test" } });
      await frame.getByLabel("Convenience store").check();
      await frame.getByLabel("Store", { exact: true }).selectOption("lawson");
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await screen(frame, "Pay at the store");
      await frame.getByText("Use another payment method").click();
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByRole("button", { name: "Continue" }).click();
      await frame.getByLabel("Card number").waitFor();
      cafe.komoju.capture("pay_fake_1");
      expect(await notifyKomoju(cafe, "pay_fake_1")).toBe(200);
      await screen(frame, "We received your payment.");
      await picture(page, engine, "payment-received");
      await frame.getByRole("button", { name: "Done" }).click();
      expect(await result(page)).toEqual({
        kind: "failed",
        reason: "payment_received",
      });

      // The quote ends while the buyer looks at the list.
      const aya = await buyerCheckout(cafe, "aya", 1, pickup);
      await pay(page, aya);
      await frame.getByLabel("PayPay").waitFor();
      cafe.advance(20 * MINUTE);
      await screen(frame, "This order expired");
      await frame.getByRole("button", { name: "Done" }).click();
      expect(await result(page)).toEqual({
        kind: "failed",
        reason: "expired",
      });
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("can be tried again after a fault at the start", async () => {
    const shop = await openShop(browser());
    const { cafe, page, context } = shop;
    try {
      const aya = await buyerCheckout(cafe, "aya");
      const frame = frameOf(page);
      await pay(page, aya);
      await frame.getByLabel("Card", { exact: true }).waitFor();
      // The engine does not answer the start.
      shop.settings.offline = true;
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByText("The payment did not start. Try again.").waitFor();
      shop.settings.offline = false;
      await frame.getByRole("button", { name: "Try again" }).click();
      await frame.getByLabel("Card number").waitFor();
      await frame.getByRole("button", { name: "Close" }).click();

      // Stripe.js does not load.
      await context.route("https://js.stripe.com/**", (route) => route.abort());
      await openPage(page);
      await pay(page, aya);
      await frame.getByText("The payment did not start. Try again.").waitFor();
      await (
        context as unknown as {
          unroute(pattern: string): Promise<void>;
        }
      ).unroute("https://js.stripe.com/**");
      await frame.getByRole("button", { name: "Try again" }).click();
      await frame.getByLabel("Card number").fill(CARD.good);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await screen(frame, "Payment complete");
      await frame.getByRole("button", { name: "Done" }).click();

      // The checkout origin does not answer at all.
      shop.settings.offline = true;
      const ben = await buyerCheckout(cafe, "ben");
      await openPage(page);
      await pay(page, ben);
      expect(await result(page)).toEqual({
        kind: "failed",
        reason: "unavailable",
      });
      expect(await page.locator("dialog").count()).toBe(0);
      // It answers late: a frame that nobody waits for is gone.
      shop.settings.offline = false;
      await page.waitForTimeout(500);
      expect(await page.locator("iframe").count()).toBe(0);

      // The site opens one checkout for two presses.
      await openPage(page, SITE);
      await pay(page, ben);
      await pay(page, ben);
      expect(await page.locator("iframe").count()).toBe(1);
      expect(shop.strays).toEqual([]);
    } finally {
      await shop.close();
    }
  });

  it("never starts a payment of an order that the buyer did not see", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const aya = await buyerCheckout(cafe, "aya", 1, later(cafe, 5 * DAY));
      await pay(page, aya);
      const frame = frameOf(page);
      await frame.getByRole("button", { name: "Pay ¥1,320" }).waitFor();
      // Another tab of the shop changes the cart, and quotes it again.
      await aya.refresh(3);
      await frame.getByLabel("Card", { exact: true }).click();
      await frame
        .getByText("The order changed. Check the total before you pay.")
        .waitFor();
      await frame.getByRole("button", { name: "Pay ¥3,960" }).waitFor();
      expect(cafe.stripe.posts("/v1/payment_intents")).toBe(0);
      expect((await readPayment(cafe, aya)).state).toBe("open");
      // The list that waits sees it too.
      await aya.refresh(2);
      await frame
        .getByRole("button", { name: "Pay ¥2,640" })
        .waitFor({ timeout: 15_000 });
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("Card number").fill(CARD.good);
      await frame.getByRole("button", { name: "Pay ¥2,640" }).click();
      await screen(frame, "Payment complete");
      expect(cafe.stripe.intentObject("pi_fake_1").amount).toBe(2_640);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("leaves a way on after a start that the provider refused or did not answer", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const pickup = later(cafe, 5 * DAY);
      const aya = await buyerCheckout(cafe, "aya", 1, pickup);
      await pay(page, aya, { payer: { email: "aya@example.test" } });
      const frame = frameOf(page);
      const failed = frame.getByText("The payment did not start. Try again.");
      cafe.komoju.refuseNextPayment = true;
      await frame.getByLabel("Convenience store").check();
      await frame.getByLabel("Store", { exact: true }).selectOption("lawson");
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await failed.waitFor();
      // Each detail can be corrected, also one that the page gave.
      await frame.getByLabel("Email address").fill("aya@example.jp");
      await frame.getByRole("button", { name: "Try again" }).click();
      await screen(frame, "Pay at the store");
      await frame.getByRole("button", { name: "Done" }).click();

      // KOMOJU does not answer. The details stay on the screen meanwhile.
      const ben = await buyerCheckout(cafe, "ben", 1, pickup);
      await pay(page, ben, { payer: { email: "ben@example.test" } });
      cafe.komoju.down = true;
      await frame.getByLabel("Convenience store").check();
      await frame.getByLabel("Store", { exact: true }).selectOption("lawson");
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await failed.waitFor();
      await page.waitForTimeout(7_500);
      expect(
        await frame.getByLabel("Store", { exact: true }).inputValue(),
      ).toBe("lawson");
      // After a reload there is a payment that KOMOJU cannot show. The buyer
      // takes another method.
      await page.reload();
      await openPage(page);
      await pay(page, ben);
      await screen(frame, "The checkout has no connection");
      await frame.getByText("Use another payment method").click();
      cafe.komoju.down = false;
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByRole("button", { name: "Continue" }).click();
      await frame.getByLabel("Card number").fill(CARD.good);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await screen(frame, "Payment complete");
      expect((await sales(cafe)).orders).toHaveLength(1);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("charges no card after the shop gave the stock back", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const stock = await available(cafe);
      const aya = await buyerCheckout(cafe, "aya", 1, later(cafe, 5 * DAY));
      await pay(page, aya);
      const frame = frameOf(page);
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("Card number").fill(CARD.good);
      cafe.advance(20 * MINUTE);
      await cafe.backend.runDueWork();
      expect(await available(cafe)).toBe(stock);
      // The tab was in the background, and she presses Pay before it looks.
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await screen(frame, "This order");
      expect(cafe.stripe.intentObject("pi_fake_1").status).toBe("canceled");
      expect(
        (await required(cafe.backend.admin.listUnplacedCaptures(merchantId)))
          .captures,
      ).toEqual([]);
      expect((await sales(cafe)).orders).toHaveLength(0);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("gives the buyer the store that was asked, after a cancel without an answer and with two tabs", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const aya = await buyerCheckout(cafe, "aya", 1, later(cafe, 5 * DAY));
      await pay(page, aya, { payer: { email: "aya@example.test" } });
      const frame = frameOf(page);
      const choose = async (store: string) => {
        await frame.getByLabel("Convenience store").check();
        await frame.getByLabel("Store", { exact: true }).selectOption(store);
        await frame.getByRole("button", { name: /^Pay/u }).click();
      };
      await choose("lawson");
      await screen(frame, "Pay at the store");
      await frame.getByText("Use another payment method").click();
      cafe.komoju.loseCancels = 1;
      await choose("family_mart");
      await frame.getByText("The payment did not start. Try again.").waitFor();
      await frame.getByRole("button", { name: "Try again" }).click();
      await frame.getByText("R0000000002").waitFor();
      await frame.getByText("FamilyMart").waitFor();
      expect(cafe.komoju.all().map(({ status }) => status)).toEqual([
        "cancelled",
        "authorized",
      ]);

      // In another tab she takes Lawson. Then she takes FamilyMart again here.
      const second = await shop.newTab();
      await openPage(second);
      await pay(second, aya, { payer: { email: "aya@example.test" } });
      const right = frameOf(second);
      await right.getByText("Use another payment method").click();
      await right.getByLabel("Convenience store").check();
      await right.getByLabel("Store", { exact: true }).selectOption("lawson");
      await right.getByRole("button", { name: /^Pay/u }).click();
      await right.getByText("R0000000003").waitFor();
      await frame.getByText("R0000000003").waitFor({ timeout: 20_000 });
      await frame.getByText("Use another payment method").click();
      await choose("family_mart");
      await frame.getByText("R0000000004").waitFor();
      await frame.getByText("FamilyMart").waitFor();
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("says pending while the bank has a payment that the buyer left", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const aya = await buyerCheckout(cafe, "aya", 1, later(cafe, 5 * DAY));
      await pay(page, aya);
      const frame = frameOf(page);
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("Card number").fill(CARD.challenge);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame.getByRole("button", { name: "Complete" }).waitFor();
      // Escape belongs to the bank's check, however often it is pressed, also
      // when the focus is on the shop's page.
      await page.mouse.click(5, 5);
      for (let press = 0; press < 3; press += 1) {
        await page.keyboard.press("Escape");
        await page.waitForTimeout(100);
      }
      expect(await page.locator("dialog").isVisible()).toBe(true);
      expect(await resultNow(page)).toBeNull();
      await frame
        .getByText("Use another payment method")
        .click({ timeout: 15_000 });
      await frame.getByRole("button", { name: "Close" }).click();
      expect(await result(page)).toEqual({ kind: "pending" });
      cafe.stripe.succeed("pi_fake_1");
      expect(await notifyStripe(cafe, "pi_fake_1")).toBe(200);
      expect((await readPayment(cafe, aya)).state).toBe("placed");

      // The bank refuses a card after the buyer left it: nothing waits.
      const cho = await buyerCheckout(cafe, "cho", 1, later(cafe, 5 * DAY));
      await pay(page, cho);
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("Card number").fill(CARD.challenge);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame.getByRole("button", { name: "Complete" }).waitFor();
      await frame
        .getByText("Use another payment method")
        .click({ timeout: 15_000 });
      await frame.getByRole("button", { name: "Fail" }).click();
      await page.waitForTimeout(500);
      await frame.getByRole("button", { name: "Close" }).click();
      expect(await result(page)).toEqual({ kind: "cancelled" });

      // He pays again before the bank refuses the first card. Its answer says
      // nothing of the second one.
      const dai = await buyerCheckout(cafe, "dai", 1, later(cafe, 5 * DAY));
      await pay(page, dai);
      const press = async () => {
        await frame.getByLabel("Card", { exact: true }).click();
        await frame.getByLabel("Card number").fill(CARD.challenge);
        await frame.getByRole("button", { name: /^Pay/u }).click();
      };
      await press();
      await frame
        .getByText("Use another payment method")
        .click({ timeout: 15_000 });
      await press();
      await until(
        "the bank asks about both cards",
        async () =>
          (await frame.getByRole("button", { name: "Fail" }).count()) === 2,
      );
      await frame.getByRole("button", { name: "Fail" }).first().click();
      await page.waitForTimeout(500);
      await frame.getByRole("button", { name: "Close" }).click();
      expect(await result(page)).toEqual({ kind: "pending" });

      // The page can open the checkout again: no dead dialog is left.
      const ben = await buyerCheckout(cafe, "ben", 1, later(cafe, 5 * DAY));
      await pay(page, ben);
      await frame.getByLabel("Card", { exact: true }).waitFor();
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("comes back from the bank's own page, and can be closed on it", async () => {
    const shop = await openShop(browser(), { card: "komoju" });
    const { cafe, page } = shop;
    try {
      const frame = frameOf(page);
      const away = page.frameLocator("iframe");
      const open = async (name: string) => {
        const buyer = await buyerCheckout(cafe, name, 1, later(cafe, 5 * DAY));
        await pay(page, buyer);
        await frame.getByLabel("Card", { exact: true }).check();
        await frame.getByLabel("Card number").fill(CARD.challenge);
        await frame.getByRole("button", { name: /^Pay/u }).click();
        await away.getByText("Bank check").waitFor();
        return buyer;
      };
      const aya = await open("aya");
      cafe.komoju.cardPayment("sess_fake_1", "captured");
      await away.getByText("Approve").click();
      await screen(frame, "Payment complete");
      expect((await readPayment(cafe, aya)).state).toBe("placed");
      await frame.getByRole("button", { name: "Done" }).click();
      expect(await result(page)).toMatchObject({ kind: "paid" });

      // Ben closes the checkout at his bank. The page knows that it waits.
      const ben = await open("ben");
      const close = page.getByRole("button", { name: "Close" });
      await close.waitFor({ timeout: 10_000 });
      await picture(page, engine, "bank-page");
      await close.click();
      expect(await result(page)).toEqual({ kind: "pending" });
      expect((await readPayment(cafe, ben)).state).toBe("paying");
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });
});
