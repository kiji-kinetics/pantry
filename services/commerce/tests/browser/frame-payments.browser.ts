// Plan 98: a buyer pays in the payment frame on a merchant's own site, in
// Chromium and WebKit. The engine, the Worker's code, the built frame and the
// packed SDK are real; KOMOJU Fields and KOMOJU only record calls and answer
// them.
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
  screen,
  until,
} from "./shop.ts";

inEachBrowser("the payment frame", (browser, engine) => {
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

      // And back to the store: KOMOJU's card session ends first.
      await frame.getByLabel("Convenience store").check();
      expect(await frame.getByLabel("Email address").inputValue()).toBe(
        "mio@example.test",
      );
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await frame.getByText("R0000000002").waitFor();
      expect(cafe.komoju.sessionStatus("sess_fake_1")).toBe("cancelled");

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
});
