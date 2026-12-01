// Plan 98: how the payment frame looks and how a buyer works it, in Chromium
// and WebKit: English and Japanese, each layout, a phone and a desktop, the
// dialog and the page's own element, the keyboard, and one theme for Purin's
// screens and for the fields of both providers.
import { expect, it } from "vitest";

import { SITE, buyerCheckout } from "../checkout-desk.ts";
import { DAY, later } from "../komoju-desk.ts";
import { expectClean, inEachBrowser, picture } from "./journeys.ts";
import { CARD } from "./provider-scripts.ts";
import {
  events,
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
import type { Page, Scope } from "./playwright.ts";

const LAYOUTS = ["list", "accordion", "tabs"] as const;

/** Nothing of the frame is wider than the frame, and no text is cut. */
async function expectFits(page: Page): Promise<void> {
  const own = await frameWindow(page);
  const wide = await own.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return [...document.querySelectorAll("*")].flatMap((element) => {
      const box = element.getBoundingClientRect();
      const out =
        box.right > width + 1 ||
        box.left < -1 ||
        // The close button's round area is larger than its place in the head.
        (element.scrollWidth > element.clientWidth + 1 &&
          element.className !== "head");
      return out &&
        box.width > 2 &&
        getComputedStyle(element).display !== "inline"
        ? [`${element.tagName}.${element.className} ${element.textContent}`]
        : [];
    });
  });
  expect(wide).toEqual([]);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

/** What a control of the frame has the focus. */
async function focused(page: Page): Promise<string> {
  const own = await frameWindow(page);
  return own.evaluate(() => {
    const element = document.activeElement as HTMLInputElement | null;
    return (
      element?.labels?.[0]?.textContent ??
      element?.getAttribute("aria-label") ??
      element?.textContent ??
      ""
    );
  });
}

/** Presses the key until the control has the focus. */
async function tabTo(page: Page, key: string, name: RegExp): Promise<void> {
  for (let press = 0; press < 12; press += 1) {
    if (name.test(await focused(page))) return;
    await page.keyboard.press(key);
  }
  throw new Error(`The keyboard does not reach ${String(name)}`);
}

inEachBrowser("the look of the payment frame", (browser, engine) => {
  it("is in Japanese, also in the fields of each provider", async () => {
    const shop = await openShop(browser(), { width: 390 });
    const { cafe, page } = shop;
    try {
      const pickup = later(cafe, 5 * DAY);
      const hana = await buyerCheckout(cafe, "hana", 2, pickup);
      await pay(page, hana, { locale: "ja" });
      const frame = frameOf(page);
      expect(await page.locator("dialog").getAttribute("aria-label")).toBe(
        "お支払い",
      );
      await frame.getByText("ご注文内容").click();
      await frame.getByText("消費税").waitFor();
      await frame.getByLabel("クレジットカード").check();
      const card = frame.getByLabel("Card number");
      await card.waitFor();
      const own = await frameWindow(page);
      const seen = await own.evaluate(() => {
        const { clients, elements } = (
          window as unknown as {
            fakeStripe: {
              clients: { options: { locale: string } }[];
              elements: { locale: string }[];
            };
          }
        ).fakeStripe;
        return [
          document.documentElement.lang,
          document.title,
          clients.at(-1)?.options.locale,
          elements.at(-1)?.locale,
        ];
      });
      expect(seen).toEqual(["ja", "お支払い", "ja", "ja"]);
      await expectFits(page);
      await picture(page, engine, "ja-card-390");

      await frame.getByLabel("コンビニ払い").check();
      await frame.getByRole("button", { name: /^.2,640を支払う$/u }).click();
      await frame.getByText("コンビニを正しく入力してください").waitFor();
      await frame
        .getByLabel("コンビニ", { exact: true })
        .selectOption("seven_eleven");
      await frame.getByLabel("メールアドレス").fill("hana@example.test");
      await frame.getByRole("button", { name: /^.2,640を支払う$/u }).click();
      await screen(frame, "コンビニでお支払いください");
      await frame.getByText("セブン-イレブン").waitFor();
      await frame.getByText(/^お支払い期限：2026年/u).waitFor();
      await expectFits(page);
      await picture(page, engine, "ja-voucher-390");
      await frame.getByText("別のお支払い方法を選ぶ").click();
      await frame.getByLabel("銀行振込").check();
      for (const [label, value] of [
        ["姓", "木村"],
        ["名", "花"],
        ["姓（カタカナ）", "キムラ"],
        ["名（カタカナ）", "ハナ"],
        ["電話番号", "03-1234-5678"],
      ] as const)
        await frame.getByLabel(label, { exact: true }).fill(value);
      await expectFits(page);
      await frame.getByRole("button", { name: /^.2,640を支払う$/u }).click();
      await screen(frame, "銀行振込でお支払いください");
      await frame.getByText("普通").waitFor();
      await picture(page, engine, "ja-bank-390");
      await frame.getByRole("button", { name: "完了" }).click();
      expect(await result(page)).toEqual({ kind: "pending" });
      expectClean(shop);
    } finally {
      await shop.close();
    }

    const own = await openShop(browser(), { card: "komoju" });
    try {
      const emi = await buyerCheckout(own.cafe, "emi");
      await pay(own.page, emi, { locale: "ja" });
      const frame = frameOf(own.page);
      await frame.getByLabel("クレジットカード").check();
      await frame.getByLabel("Card number").waitFor();
      const seen = await (
        await frameWindow(own.page)
      ).evaluate(
        () =>
          (
            window as unknown as {
              fakeKomoju: { attributes: Record<string, string>[] };
            }
          ).fakeKomoju.attributes[0],
      );
      expect(seen).toMatchObject({
        locale: "ja",
        "payment-type": "credit_card",
        "publishable-key": "pk_test_cafe_komoju",
      });
    } finally {
      await own.close();
    }
  });

  it("fits a phone and a desktop in each layout, as a dialog and inline", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const pickup = later(cafe, 5 * DAY);
      for (const width of [390, 1_280])
        for (const layout of LAYOUTS) {
          await page.setViewportSize({ width, height: 760 });
          await openPage(page);
          const buyer = await buyerCheckout(
            cafe,
            `fit${layout}${width}`,
            1,
            pickup,
          );
          await pay(page, buyer, { layout });
          const frame = frameOf(page);
          await choose(frame, "Bank transfer", layout);
          await frame.getByLabel("Family name", { exact: true }).waitFor();
          await expectFits(page);
          await picture(page, engine, `${layout}-${width}`);
          const dialog = await page.locator("dialog").boundingBox();
          if (dialog === null) throw new Error("No dialog");
          expect(dialog.x).toBeGreaterThanOrEqual(0);
          expect(dialog.x + dialog.width).toBeLessThanOrEqual(width);
          expect(dialog.y).toBeGreaterThanOrEqual(0);
          expect(dialog.y + dialog.height).toBeLessThanOrEqual(760);
          // The whole frame can be read: what does not fit scrolls in it.
          const button = frame.getByRole("button", { name: /^Pay/u });
          await button.click();
          await frame.getByText("Enter a valid value: Email address").waitFor();
          await frame.getByRole("button", { name: "Close" }).click();
          expect(await result(page)).toEqual({ kind: "cancelled" });

          // In the page's own element, the frame is as high as its content.
          await pay(page, buyer, { layout }, "inline");
          await choose(frame, "Convenience store", layout);
          await frame.getByLabel("Store", { exact: true }).waitFor();
          await expectFits(page);
          await until("the frame has its height", async () => {
            const own = await frameWindow(page);
            return own.evaluate(
              () =>
                document.documentElement.scrollHeight <=
                document.documentElement.clientHeight,
            );
          });
          const box = await page.locator("iframe").boundingBox();
          expect(box?.width).toBe(width);
          expect(
            await frame.getByRole("button", { name: "Close" }).count(),
          ).toBe(0);
          await picture(page, engine, `inline-${layout}-${width}`);
        }
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("tells the page what happens inside its own element", async () => {
    const shop = await openShop(browser(), { width: 390 });
    const { cafe, page } = shop;
    try {
      const pickup = later(cafe, 5 * DAY);
      const aki = await buyerCheckout(cafe, "aki", 1, pickup);
      await pay(
        page,
        aki,
        { payer: { email: "aki@example.test" }, methods: ["konbini", "card"] },
        "inline",
      );
      const frame = frameOf(page);
      await frame.getByLabel("Convenience store").waitFor();
      // The page's order and subset of the methods.
      const own = await frameWindow(page);
      expect(
        await own.evaluate(() =>
          [...document.querySelectorAll(".method label")].map(
            (label) => label.textContent,
          ),
        ),
      ).toEqual(["Convenience store", "Card"]);
      await frame.getByLabel("Convenience store").check();
      await frame.getByLabel("Store", { exact: true }).selectOption("ministop");
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await screen(frame, "Pay at the store");
      expect(await frame.getByRole("button", { name: "Done" }).count()).toBe(0);
      expect(await events(page)).toEqual([{ pending: true }]);
      expect(await resultNow(page)).toBeNull();
      await frame.getByText("Use another payment method").click();
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByRole("button", { name: "Continue" }).click();
      await frame.getByLabel("Card number").fill(CARD.good);
      expect(await events(page)).toEqual([
        { pending: true },
        { pending: false },
      ]);
      await frame.getByRole("button", { name: /^Pay/u }).click();
      await screen(frame, "Payment complete");
      expect(await result(page)).toMatchObject({ kind: "paid" });
      expectClean(shop);

      // A page that asks for a method that this shop does not take.
      await openPage(page);
      const yu = await buyerCheckout(cafe, "yu", 1, pickup);
      await pay(page, yu, { methods: ["merpay"] }, "inline");
      await frame
        .getByText("No payment method is available for this order.")
        .first()
        .waitFor();
      // A page that gives a wrong value learns it at once.
      const refused = await page.evaluate(
        ({ checkoutId, token }) => {
          const { checkout } = window as unknown as {
            checkout: { mount(element: Element, options: object): unknown };
          };
          return [
            { checkoutId: "", token },
            { checkoutId, token, locale: "fr" },
            { checkoutId, token, layout: "grid" },
            { checkoutId, token, methods: ["bitcoin"] },
          ].map((options) => {
            try {
              checkout.mount(document.body, options);
              return "mounted";
            } catch (error) {
              return String(error).slice(0, 25);
            }
          });
        },
        { checkoutId: yu.checkoutId, token: yu.token },
      );
      expect(new Set(refused)).toEqual(new Set(["Error: The checkout needs"]));
    } finally {
      await shop.close();
    }
  });

  it("is paid with the keyboard alone, and follows the focus", async () => {
    // Safari reaches each control, and not only the inputs, with Option+Tab.
    const tab = engine === "webkit" ? "Alt+Tab" : "Tab";
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const pickup = later(cafe, 5 * DAY);
      const kai = await buyerCheckout(cafe, "kai", 1, pickup);
      await page.locator("#pay").focus();
      await pay(page, kai, { payer: { email: "kai@example.test" } });
      const frame = frameOf(page);
      await frame.getByLabel("Card", { exact: true }).waitFor();
      await tabTo(page, tab, /^Card$/u);
      await page.keyboard.press("Space");
      await frame.getByLabel("Card number").waitFor();
      await tabTo(page, tab, /^Card number$/u);
      await page.keyboard.type(CARD.declined);
      // Enter in the field pays.
      await page.keyboard.press("Enter");
      await frame.getByText("Your card was declined.").waitFor();
      // A screen reader reads it.
      const own = await frameWindow(page);
      expect(
        await own.evaluate(
          () => document.querySelector("[role=alert]")?.textContent,
        ),
      ).toBe("Your card was declined.");
      // The arrow keys move over each method, and issue no voucher.
      await frame.getByLabel("Card", { exact: true }).focus();
      const store = frame.getByLabel("Store", { exact: true });
      for (let press = 0; press < 4 && (await store.count()) === 0; press += 1)
        await page.keyboard.press("ArrowDown");
      await store.waitFor();
      expect(cafe.komoju.posts("/payments")).toBe(0);
      await tabTo(page, tab, /^Store$/u);
      await page.keyboard.type("Law");
      await tabTo(page, tab, /^Pay ¥/u);
      await page.keyboard.press("Enter");
      await screen(frame, "Pay at the store");
      // The focus is on the new screen's heading, so the next Tab is there.
      expect(await focused(page)).toBe("Pay at the store");
      await frame.getByText("Lawson").waitFor();
      await tabTo(page, tab, /^Use another payment method$/u);
      await page.keyboard.press("Enter");
      await frame.getByLabel("Card", { exact: true }).waitFor();
      // Escape of an input method does not close the checkout.
      await (
        await frameWindow(page)
      ).evaluate(() => {
        document.activeElement?.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            isComposing: true,
            bubbles: true,
          }),
        );
      });
      await page.waitForTimeout(200);
      expect(await resultNow(page)).toBeNull();
      await page.keyboard.press("Escape");
      // A voucher waits, so the page does not hear "cancelled".
      expect(await result(page)).toEqual({ kind: "pending" });
      // The focus is where the buyer opened the checkout.
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("pay");
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("has the shop's theme on each screen and in each provider's fields", async () => {
    const theme = {
      accent: "#b4532a",
      radius: 14,
      buttonHeight: 56,
      fontFamily: "Noto Sans JP",
    };
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    try {
      const aki = await buyerCheckout(cafe, "aki");
      await pay(page, aki, { theme });
      const frame = frameOf(page);
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("Card number").fill(CARD.good);
      expect(await look(page)).toEqual({
        background: "rgb(180, 83, 42)",
        color: "rgb(255, 255, 255)",
        radius: "14px",
        height: 56,
        font: expect.stringMatching(/^"?Noto Sans JP"?, system-ui/u),
      });
      expect(await appearance(page)).toEqual({
        theme: "stripe",
        variables: {
          colorPrimary: "#b4532a",
          borderRadius: "14px",
          fontFamily: "Noto Sans JP, system-ui, sans-serif",
        },
      });
      await picture(page, engine, "theme");
      await frame.getByRole("button", { name: "Close" }).click();

      // A light accent gets black text, and a wrong value is dropped: a page
      // cannot put its own CSS, a script or an address into the frame.
      await openPage(page);
      const iro = await buyerCheckout(cafe, "iro");
      await pay(page, iro, {
        theme: {
          accent: "#fc0",
          radius: 400,
          buttonHeight: "56px;position:fixed",
          fontFamily: "x; } body { background: url(https://collector.test) }",
          background: "url(https://collector.test/x)",
        },
      });
      await frame.getByLabel("Card", { exact: true }).check();
      await frame.getByLabel("Card number").fill(CARD.good);
      expect(await look(page)).toMatchObject({
        background: "rgb(255, 204, 0)",
        color: "rgb(0, 0, 0)",
        radius: "8px",
        height: 48,
      });
      expect(await appearance(page)).toEqual({
        theme: "stripe",
        variables: { colorPrimary: "#fc0" },
      });
      // The wrong theme of a page with no SDK: the frame drops it too.
      const raw = await cafe.worker(
        new Request(
          `https://checkout.test/assets/komoju-theme.css?accent=red;}&radius=1e9&font=${encodeURIComponent("a}b{")}`,
        ),
      );
      expect(await raw.text()).toBe(":root,:host{}");
      expect(shop.strays).toEqual([]);
    } finally {
      await shop.close();
    }

    const own = await openShop(browser(), { card: "komoju", sites: [SITE] });
    try {
      const emi = await buyerCheckout(own.cafe, "emi");
      await pay(own.page, emi, { theme });
      await frameOf(own.page).getByLabel("Card", { exact: true }).check();
      await frameOf(own.page).getByLabel("Card number").waitFor();
      const sheet = await themeSheet(own);
      expect(sheet).toContain("--selected-color:#b4532a");
      expect(sheet).toContain("font-family:Noto Sans JP,sans-serif");
      expect(sheet).toContain("border-radius:14px");
      expect(await look(own.page)).toMatchObject({
        background: "rgb(180, 83, 42)",
        height: 56,
      });
      expectClean(own);
    } finally {
      await own.close();
    }
  });
});

/** In tabs the radio is not drawn: the buyer presses its label. */
async function choose(
  frame: Scope,
  method: string,
  layout: (typeof LAYOUTS)[number],
): Promise<void> {
  if (layout === "tabs") await frame.getByText(method, { exact: true }).click();
  else await frame.getByLabel(method).check();
}

async function look(page: Page) {
  const own = await frameWindow(page);
  return own.evaluate(() => {
    const button = document.querySelector("button.pay");
    if (button === null) throw new Error("No button");
    const style = getComputedStyle(button);
    return {
      background: style.backgroundColor,
      color: style.color,
      radius: style.borderTopLeftRadius,
      height: button.getBoundingClientRect().height,
      font: style.fontFamily,
    };
  });
}

/** What Stripe.js got for its own fields. */
async function appearance(page: Page): Promise<unknown> {
  const own = await frameWindow(page);
  return own.evaluate(
    () =>
      (
        window as unknown as {
          fakeStripe: { elements: { appearance: unknown }[] };
        }
      ).fakeStripe.elements.at(-1)?.appearance,
  );
}

/** The stylesheet that KOMOJU's fields got, as the checkout origin serves it. */
async function themeSheet(shop: Shop): Promise<string> {
  const own = await frameWindow(shop.page);
  const address = await own.evaluate(
    () =>
      (
        window as unknown as {
          fakeKomoju: { attributes: Record<string, string>[] };
        }
      ).fakeKomoju.attributes[0]?.theme ?? "",
  );
  return (await shop.cafe.worker(new Request(address))).text();
}
