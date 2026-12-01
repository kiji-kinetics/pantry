// Plan 98: a page that draws its own checkout, in Chromium and WebKit. The
// frame holds only the fields of the provider, and the page gets the methods,
// each next step, each status and each error, and never a card or a token.
import { expect, it } from "vitest";

import { buyerCheckout, notifyKomoju, readPayment } from "../checkout-desk.ts";
import { DAY, later, sales } from "../komoju-desk.ts";
import { expectClean, inEachBrowser } from "./journeys.ts";
import { CARD } from "./provider-scripts.ts";
import {
  events,
  frameOf,
  openPage,
  openShop,
  pay,
  result,
  resultNow,
  until,
} from "./shop.ts";
import type { Page } from "./playwright.ts";

type Event = Readonly<{
  kind: string;
  status?: string;
  code?: string;
  message?: string | null;
  method?: string;
  step?: Readonly<{ kind: string; codes?: unknown; url?: string }>;
}>;

function act(
  page: Page,
  method?: string,
  payer: Readonly<Record<string, string>> = {},
): Promise<void> {
  return page.evaluate(
    ({ method, payer }) => {
      const { mounted } = window as unknown as {
        mounted: {
          select(method: string, payer: object): void;
          pay(): void;
        };
      };
      if (method === undefined) mounted.pay();
      else mounted.select(method, payer);
    },
    { method, payer },
  );
}

async function ready(page: Page): Promise<unknown> {
  await page.waitForFunction(() => "ready" in window && window.ready !== null);
  return page.evaluate(() => (window as unknown as { ready: unknown }).ready);
}

/** Waits for the last event of a kind, and forgets what came before it. */
async function next(page: Page, kind: string): Promise<Event> {
  let found: Event | undefined;
  await until(
    `an event ${kind}`,
    async () => {
      const all = (await events(page)) as Event[];
      const at = all.findIndex((event) => event.kind === kind);
      if (at === -1) return false;
      found = all[at];
      await page.evaluate((count) => {
        (window as unknown as { events: unknown[] }).events.splice(0, count);
      }, at + 1);
      return true;
    },
    20_000,
  );
  if (found === undefined) throw new Error(kind);
  return found;
}

/** Waits until the page heard this status. */
async function status(page: Page, wanted: string): Promise<void> {
  for (;;) if ((await next(page, "status")).status === wanted) return;
}

inEachBrowser("a checkout that the page draws", (browser) => {
  it("takes a card, with the methods and the sum on the page", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const aya = await buyerCheckout(cafe, "aya", 2, later(cafe, 5 * DAY));
      await pay(page, aya, {}, "headless");
      expect(await ready(page)).toMatchObject({
        summary: {
          amountDue: { amountMinor: 2_640, currency: "JPY" },
          lines: [
            { title: "Small sencha", quantity: 2, lineTotalMinor: 2_400 },
          ],
          charges: [{ kind: "tax", amountMinor: 240 }],
        },
        methods: expect.arrayContaining([
          { method: "card", fields: [] },
          { method: "konbini", fields: ["konbiniStore", "email"] },
        ]),
      });
      // Nothing is drawn but the provider's fields, and nothing is at Stripe.
      expect(cafe.stripe.posts("/v1/payment_intents")).toBe(0);
      const frame = frameOf(page);
      expect(await frame.getByRole("button", { name: /Pay/u }).count()).toBe(0);
      // A press with no method.
      await act(page);
      expect(await next(page, "error")).toEqual({
        kind: "error",
        code: "no_method",
        message: null,
      });
      await act(page, "card");
      const card = frame.getByLabel("Card number");
      await card.fill(CARD.declined);
      await act(page);
      expect(await next(page, "error")).toEqual({
        kind: "error",
        code: "declined",
        message: "Your card was declined.",
      });
      // The bank's check is over the page's own screen, and it fails first.
      await card.fill(CARD.challenge);
      await act(page);
      await frame.getByRole("button", { name: "Fail" }).click();
      expect((await next(page, "error")).code).toBe("declined");
      await card.fill(CARD.good);
      // Two presses pay one time.
      await act(page);
      await act(page);
      expect(await result(page)).toMatchObject({ kind: "paid" });
      expect(cafe.stripe.posts("/v1/payment_intents")).toBe(1);
      expect((await sales(cafe)).orders).toHaveLength(1);
      // What comes after the end does nothing.
      await act(page, "konbini");
      expect((await next(page, "error")).code).toBe("not_open");
      const heard = JSON.stringify(await events(page));
      expect(heard).not.toContain(CARD.good);
      expect(heard).not.toContain(aya.token.slice(0, 40));
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("gives the page a voucher, another one, and then the card fields", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const mio = await buyerCheckout(cafe, "mio", 1, later(cafe, 5 * DAY));
      await pay(page, mio, {}, "headless");
      // A select before the checkout is read, as a page with one method does.
      await act(page, "konbini", { konbiniStore: "lawson" });
      await ready(page);
      expect(cafe.komoju.posts("/payments")).toBe(0);
      await act(page);
      expect(await next(page, "error")).toMatchObject({
        code: "details_required",
      });
      const email = "mio@example.test";
      await act(page, "konbini", { konbiniStore: "lawson", email });
      await act(page);
      expect(await next(page, "next_step")).toMatchObject({
        method: "konbini",
        step: {
          kind: "voucher",
          codes: [
            {
              stores: ["lawson"],
              paymentCode: "R0000000001",
              confirmationCode: "C000001",
            },
          ],
        },
      });
      await status(page, "pending");
      expect(await resultNow(page)).toBeNull();

      // Another store is another voucher, and the first one ends.
      await act(page, "konbini", { konbiniStore: "family_mart", email });
      expect(cafe.komoju.payment("pay_fake_1").status).toBe("authorized");
      await act(page);
      expect((await next(page, "next_step")).step?.codes).toMatchObject([
        { stores: ["family_mart"], paymentCode: "R0000000002" },
      ]);
      expect(cafe.komoju.payment("pay_fake_1").status).toBe("cancelled");

      // The card replaces the voucher only at a press. The next one submits.
      await act(page, "card");
      await page.waitForTimeout(300);
      expect(cafe.komoju.payment("pay_fake_2").status).toBe("authorized");
      await act(page);
      const card = frameOf(page).getByLabel("Card number");
      await card.waitFor();
      expect(cafe.komoju.payment("pay_fake_2").status).toBe("cancelled");
      await card.fill(CARD.good);
      await act(page);
      expect(await result(page)).toMatchObject({ kind: "paid" });
      expect((await sales(cafe)).orders).toHaveLength(1);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("comes back after a reload and follows a payment in an app", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const pickup = later(cafe, 5 * DAY);
      const sora = await buyerCheckout(cafe, "sora", 1, pickup);
      await pay(page, sora, {}, "headless");
      await ready(page);
      await act(page, "paypay");
      await act(page);
      const open = await next(page, "next_step");
      expect(open.step?.kind).toBe("redirect");
      expect(open.step?.url).toMatch(/^https:\/\/komoju\.test\//u);
      await page.reload();
      await openPage(page);
      await pay(page, sora, {}, "headless");
      expect((await next(page, "next_step")).step?.url).toBe(open.step?.url);
      expect(cafe.komoju.posts("/payments")).toBe(1);
      cafe.komoju.capture("pay_fake_1");
      expect(await notifyKomoju(cafe, "pay_fake_1")).toBe(200);
      expect(await result(page)).toMatchObject({ kind: "paid" });

      // The app refuses: the page hears it, and another method pays.
      await openPage(page);
      const tae = await buyerCheckout(cafe, "tae", 1, pickup);
      await pay(page, tae, {}, "headless");
      await ready(page);
      await act(page, "paypay");
      await act(page);
      await next(page, "next_step");
      cafe.komoju.fail("pay_fake_2");
      expect((await next(page, "error")).code).toBe("payment_ended");
      await act(page, "card");
      await frameOf(page).getByLabel("Card number").fill(CARD.lost);
      shop.settings.notify = false;
      await act(page);
      expect(await result(page)).toMatchObject({ kind: "paid" });

      // A page that goes away while a payment waits gets "pending".
      await openPage(page);
      const uno = await buyerCheckout(cafe, "uno", 1, pickup);
      await pay(page, uno, {}, "headless");
      await ready(page);
      await act(page, "paypay");
      await act(page);
      await next(page, "next_step");
      await page.evaluate(() =>
        (
          window as unknown as { mounted: { unmount(): void } }
        ).mounted.unmount(),
      );
      expect(await result(page)).toEqual({ kind: "pending" });
      expect(await page.locator("iframe").count()).toBe(0);
      expect((await readPayment(cafe, uno)).state).toBe("paying");
      expectClean(shop);

      // A method that is too late for the pickup, and a quote that ends.
      await openPage(page);
      const soon = await buyerCheckout(cafe, "soon", 1);
      await pay(page, soon, {}, "headless");
      await ready(page);
      await act(page, "konbini", {
        konbiniStore: "lawson",
        email: "soon@example.test",
      });
      expect((await next(page, "error")).code).toBe("method_unavailable");
      cafe.advance(20 * 60_000);
      expect(await result(page)).toEqual({ kind: "failed", reason: "expired" });

      // A checkout that is over when the page opens it has no methods.
      await openPage(page);
      await pay(page, soon, {}, "headless");
      expect(await result(page)).toEqual({ kind: "failed", reason: "expired" });
      expect(await ready(page)).toBe("Error: The checkout cannot be paid");
    } finally {
      await shop.close();
    }
  });

  it("draws an order that changed, and goes on when a bank never answers", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const pickup = later(cafe, 5 * DAY);
      const aya = await buyerCheckout(cafe, "aya", 1, pickup);
      await pay(page, aya, {}, "headless");
      expect(await ready(page)).toMatchObject({
        summary: { amountDue: { amountMinor: 1_320 } },
      });
      await aya.refresh(3);
      await act(page, "card");
      await act(page);
      // The page gets the order and one error, and then the fields that are
      // for the order that it draws now. Its press was for the old one.
      const card = frameOf(page).getByLabel("Card number");
      await card.waitFor();
      expect(
        ((await events(page)) as Event[])
          .map(({ kind }) => kind)
          .filter((kind) => kind !== "status"),
      ).toEqual(["order", "error"]);
      expect(cafe.stripe.intentObject("pi_fake_1").status).toBe(
        "requires_payment_method",
      );
      expect(await next(page, "order")).toMatchObject({
        summary: { amountDue: { amountMinor: 3_960 } },
      });
      expect((await next(page, "error")).code).toBe("order_changed");
      await card.fill(CARD.challenge);
      await act(page);
      await frameOf(page).getByRole("button", { name: "Complete" }).waitFor();
      await act(page, "paypay");
      expect((await next(page, "error")).code).toBe("not_open");
      // The bank's check never ends. After a while the page can go on.
      await page.waitForTimeout(9_000);
      await act(page, "paypay");
      await act(page);
      expect((await next(page, "next_step")).step?.kind).toBe("redirect");
      expect(cafe.stripe.intentObject("pi_fake_1")).toMatchObject({
        status: "canceled",
        amount: 3_960,
      });
      // What is unmounted does not come back.
      const refused = await page.evaluate(() => {
        const { mounted } = window as unknown as {
          mounted: { unmount(): void; mountCardFrame(element: Element): void };
        };
        mounted.unmount();
        try {
          mounted.mountCardFrame(document.body);
          return "mounted";
        } catch (error) {
          return String(error);
        }
      });
      expect(refused).toContain("Error");
      expect(await page.locator("iframe").count()).toBe(0);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });
});
