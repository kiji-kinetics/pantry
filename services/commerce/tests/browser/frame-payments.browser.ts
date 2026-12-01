// Plan 98: a buyer pays in the payment frame on a merchant's own site, in
// Chromium and WebKit. The engine, the Worker's code, the built frame and the
// packed SDK are real; Stripe.js, KOMOJU Fields and the two providers only
// record calls and answer them.
import { expect, it } from "vitest";

import {
  CHECKOUT_ORIGIN,
  buyerCheckout,
  notifyKomoju,
  readPayment,
} from "../checkout-desk.ts";
import { STOREFRONT, merchantId } from "../journey-support.ts";
import { DAY, available, later, sales } from "../komoju-desk.ts";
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
} from "./shop.ts";

inEachBrowser("the payment frame", (browser, engine) => {
  it("takes a card, refuses a card and follows the bank's check", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      // Aya's card is refused, then another card pays the same payment.
      const aya = await buyerCheckout(cafe, "aya", 2);
      await pay(page, aya);
      const frame = frameOf(page);
      await frame.getByText("Order summary").click();
      await frame.getByText("× 2").waitFor();
      await frame.getByLabel("Card", { exact: true }).check();
      const card = frame.getByLabel("Card number");
      await card.fill("4000");
      const button = frame.getByRole("button", { name: /^Pay ¥2,640$/u });
      expect(await button.isDisabled()).toBe(true);
      await card.fill(CARD.declined);
      await picture(page, engine, "card");
      await button.click();
      await frame.getByText("Your card was declined.").waitFor();
      expect((await readPayment(cafe, aya)).state).toBe("paying");
      expect(await resultNow(page)).toBeNull();
      await card.fill(CARD.good);
      await button.click();
      await screen(frame, "Payment complete");
      await picture(page, engine, "paid");
      const placed = await readPayment(cafe, aya);
      if (placed.state !== "placed") throw new Error(placed.state);
      expect(cafe.stripe.posts("/v1/payment_intents")).toBe(1);
      await frame.getByRole("button", { name: "Done" }).click();
      expect(await result(page)).toEqual({
        kind: "paid",
        order: {
          orderId: placed.orderId,
          recoveryToken: placed.orderRecovery.token,
          recoveryExpiresAt: placed.orderRecovery.expiresAt,
        },
      });

      // Ben's bank asks for a check, which he fails and then passes.
      const ben = await buyerCheckout(cafe, "ben");
      await pay(page, ben);
      await frame.getByLabel("Card", { exact: true }).check();
      await card.fill(CARD.challenge);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame.getByRole("button", { name: "Fail" }).click();
      await frame.getByText("The bank could not check your card.").waitFor();
      await card.fill(CARD.challenge);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      // While the bank asks, nothing else on the screen can start a payment.
      expect(await frame.getByLabel("PayPay").isDisabled()).toBe(true);
      await page.keyboard.press("Escape");
      expect(await resultNow(page)).toBeNull();
      await frame.getByRole("button", { name: "Complete" }).click();
      await screen(frame, "Payment complete");
      expect((await readPayment(cafe, ben)).state).toBe("placed");

      // The provider's script got the shop's own account and one secret.
      const window = await frameWindow(page);
      const seen = await window.evaluate(
        () =>
          (window as unknown as { fakeStripe: { clients: unknown[] } })
            .fakeStripe,
      );
      expect(seen.clients.at(-1)).toEqual({
        key: "pk_test_fake_platform",
        options: { stripeAccount: "acct_cafeCheckout", locale: "en" },
      });
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("gives a voucher, takes another method and shows the late store payment", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const stock = await available(cafe);
      const pickup = later(cafe, 5 * DAY);
      const mio = await buyerCheckout(cafe, "mio", 2, pickup);
      await pay(page, mio);
      const frame = frameOf(page);
      await frame.getByLabel("Convenience store").check();
      const button = frame.getByRole("button", { name: /^Pay/u });
      // The details are checked before anything reaches the engine.
      await button.click();
      await frame.getByText("Enter a valid value: Store").waitFor();
      await frame.getByText("Enter a valid value: Email address").waitFor();
      expect(cafe.komoju.posts("/payments")).toBe(0);
      await frame.getByLabel("Store", { exact: true }).selectOption("lawson");
      await frame.getByLabel("Email address").fill("mio@example.test");
      await button.click();
      await screen(frame, "Pay at the store");
      await frame.getByText("R0000000001").waitFor();
      await frame.getByText("C000001").waitFor();
      await frame.getByText(/^Pay by /u).waitFor();
      await picture(page, engine, "voucher");
      expect(await available(cafe)).toBe(stock - 2);

      // Mio takes her card instead: KOMOJU ends the voucher first.
      await frame.getByText("Use another payment method").click();
      expect(cafe.komoju.payment("pay_fake_1").status).toBe("authorized");
      await frame.getByLabel("Card", { exact: true }).check();
      expect(cafe.komoju.payment("pay_fake_1").status).toBe("authorized");
      await frame.getByRole("button", { name: "Continue" }).click();
      await frame.getByLabel("Card number").waitFor();
      expect(cafe.komoju.payment("pay_fake_1").status).toBe("cancelled");
      expect(await available(cafe)).toBe(stock - 2);

      // And back to the store: Stripe's payment ends first.
      await frame.getByLabel("Convenience store").check();
      expect(await frame.getByLabel("Email address").inputValue()).toBe(
        "mio@example.test",
      );
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame.getByText("R0000000002").waitFor();
      expect(cafe.stripe.intentObject("pi_fake_1").status).toBe("canceled");

      // She closes the dialog. The payment waits, and the page knows it.
      await frame.getByRole("button", { name: "Done" }).click();
      expect(await result(page)).toEqual({ kind: "pending" });

      // She opens it again after a reload and sees the same voucher. Then she
      // pays at the store, and the open frame shows it.
      await page.reload();
      await openPage(page);
      await pay(page, mio);
      await frame.getByText("R0000000002").waitFor();
      expect(cafe.komoju.posts("/payments")).toBe(2);
      cafe.komoju.capture("pay_fake_2");
      await notifyKomoju(cafe, "pay_fake_2");
      await screen(frame, "Payment complete");
      expect((await sales(cafe)).orders).toHaveLength(1);
      expect((await sales(cafe)).payments).toEqual([
        expect.objectContaining({ method: "konbini" }),
      ]);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("shows bank details, and opens a wallet app in its own tab", async () => {
    const shop = await openShop(browser());
    const { cafe, page, context } = shop;
    try {
      const pickup = later(cafe, 5 * DAY);
      const rin = await buyerCheckout(cafe, "rin", 1, pickup);
      await pay(page, rin, {
        payer: {
          email: "rin@example.test",
          familyName: "木村",
          givenName: "凛",
          phone: "+81312345678",
        },
      });
      const frame = frameOf(page);
      await frame.getByLabel("Bank transfer").check();
      // The page gave what it knows; Rin gives the rest.
      expect(await frame.getByLabel("Phone number").inputValue()).toBe(
        "+81312345678",
      );
      await frame.getByLabel("Family name (katakana)").fill("kimura");
      await frame.getByLabel("Given name (katakana)").fill("リン");
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame
        .getByText("Enter a valid value: Family name (katakana)")
        .waitFor();
      await frame.getByLabel("Family name (katakana)").fill("キムラ");
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await screen(frame, "Send the bank transfer");
      await frame.getByText("Komoju Bank").waitFor();
      await frame.getByText("Ordinary").waitFor();
      await frame.getByText("1000001").waitFor();
      await picture(page, engine, "bank");
      await page.keyboard.press("Escape");
      expect(await result(page)).toEqual({ kind: "pending" });

      // Sora pays with PayPay in another tab, and comes back.
      const sora = await buyerCheckout(cafe, "sora", 1, pickup);
      await pay(page, sora);
      await frame.getByLabel("PayPay").check();
      await frame.getByRole("button", { name: /^Pay/u }).click();
      const open = frame.getByRole("link", { name: "Open PayPay" });
      expect(await open.getAttribute("rel")).toBe("noopener");
      const [app] = await Promise.all([
        (
          context as unknown as {
            waitForEvent(name: string): Promise<typeof page>;
          }
        ).waitForEvent("page"),
        open.click(),
      ]);
      await app.getByText("Wallet app").waitFor();
      const waiting = await readPayment(cafe, sora);
      if (waiting.state !== "paying") throw new Error(waiting.state);
      const payment = cafe.komoju.paymentsOf(waiting.paymentAttemptId)[0];
      if (payment === undefined) throw new Error("No payment");
      cafe.komoju.capture(payment.id);
      // The notification is late: the frame's own question places the order.
      await app.goto(
        `${CHECKOUT_ORIGIN}/frame/${merchantId}/${STOREFRONT}/return?session_id=x`,
      );
      await app
        .getByText("You can close this window and go back to the shop.")
        .waitFor();
      await app.close();
      await screen(frame, "Payment complete");
      await frame.getByRole("button", { name: "Done" }).click();
      expect(await result(page)).toMatchObject({ kind: "paid" });

      // Tae's app refuses the payment: she can take another method.
      const tae = await buyerCheckout(cafe, "tae", 1, pickup);
      await pay(page, tae);
      await frame.getByLabel("PayPay").check();
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame.getByRole("link", { name: "Open PayPay" }).waitFor();
      const failed = cafe.komoju.all().at(-1);
      if (failed === undefined) throw new Error("No payment");
      cafe.komoju.fail(failed.id);
      await frame
        .getByText("The payment did not complete.")
        .waitFor({ timeout: 20_000 });
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("Card number").fill(CARD.good);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await screen(frame, "Payment complete");
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("takes a KOMOJU card, and follows it through the return page", async () => {
    const shop = await openShop(browser(), { card: "komoju" });
    const { cafe, page } = shop;
    try {
      const emi = await buyerCheckout(cafe, "emi");
      await pay(page, emi, {
        theme: { accent: "#b4532a", radius: 12, fontFamily: "Noto Sans JP" },
      });
      const frame = frameOf(page);
      await frame.getByLabel("Card", { exact: true }).check();
      const card = frame.getByLabel("Card number");
      const button = frame.getByRole("button", { name: /^Pay/u });
      await card.fill("4242");
      await button.click();
      // The fields show what is missing; nothing was paid.
      await until(
        "the button is on again",
        async () => !(await button.isDisabled()),
      );
      await card.fill(CARD.declined);
      await button.click();
      await frame.getByText("KOMOJU declined the card.").waitFor();
      const window = await frameWindow(page);
      const seen = await window.evaluate(
        () =>
          (
            window as unknown as {
              fakeKomoju: {
                attributes: Record<string, string>[];
                reporting: unknown;
                submits: number;
              };
            }
          ).fakeKomoju,
      );
      // No error reporter of another company loads.
      expect(seen.reporting).toBe(false);
      // One press is one submit: the fields do not take over a second one.
      expect(seen.submits).toBe(2);
      const theme = new URL(String(seen.attributes[0]?.theme));
      expect(theme.origin).toBe("https://checkout.test");
      expect(await (await cafe.worker(new Request(theme))).text()).toContain(
        "--selected-color:#b4532a",
      );
      expect(
        shop.calls.some(
          (call) =>
            call.path === "/assets/komoju-theme.css" && call.status === 200,
        ),
      ).toBe(true);
      // The notification is late, and the frame loads its return page.
      shop.settings.notify = false;
      await card.fill(CARD.good);
      await button.click();
      await screen(frame, "Payment complete");
      expect(shop.calls.some((call) => call.path.endsWith("/return"))).toBe(
        true,
      );
      await frame.getByRole("button", { name: "Done" }).click();
      expect(await result(page)).toMatchObject({ kind: "paid" });
      expect((await sales(cafe)).orders).toHaveLength(1);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("pays with the wallet of the device, or says that there is none", async () => {
    const wallet = engine === "webkit" ? "Apple Pay" : "Google Pay";
    const shop = await openShop(browser());
    const { cafe, page, context } = shop;
    try {
      // The test browsers have neither wallet; the page says that they do.
      await context.addInitScript(
        engine === "webkit"
          ? "window.ApplePaySession = class {};"
          : "window.PaymentRequest = window.PaymentRequest ?? class {};",
      );
      await openPage(page);
      const kei = await buyerCheckout(cafe, "kei");
      await pay(page, kei);
      const frame = frameOf(page);
      await frame.getByLabel(wallet).check();
      // The wallet's own button is the only pay button.
      await frame.getByRole("button", { name: wallet, exact: true }).click();
      await screen(frame, "Payment complete");
      const window = await frameWindow(page);
      const created = await window.evaluate(
        () =>
          (
            window as unknown as {
              fakeStripe: {
                created: {
                  type: string;
                  createOptions: { paymentMethods: Record<string, string> };
                }[];
              };
            }
          ).fakeStripe.created,
      );
      expect(created.at(-1)).toMatchObject({
        type: "expressCheckout",
        createOptions: {
          paymentMethods: {
            applePay: wallet === "Apple Pay" ? "always" : "never",
            googlePay: wallet === "Google Pay" ? "always" : "never",
            link: "never",
          },
        },
      });
      expect(cafe.stripe.posts("/v1/payment_intents")).toBe(1);
      // The frame, and only the frame, may open the sheet of the device.
      expect(await page.locator("iframe").getAttribute("allow")).toBe(
        "payment https://checkout.test",
      );
      await frame.getByRole("button", { name: "Done" }).click();

      await context.addInitScript("window.fakeNoWallet = true;");
      await openPage(page);
      const lea = await buyerCheckout(cafe, "lea");
      await pay(page, lea);
      await frame.getByLabel(wallet).check();
      await frame
        .getByText(`${wallet} is not available in this browser.`)
        .waitFor();
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("Card number").fill(CARD.good);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await screen(frame, "Payment complete");
      // The wallet and the card are one payment at Stripe.
      expect(cafe.stripe.posts("/v1/payment_intents")).toBe(2);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });
});
