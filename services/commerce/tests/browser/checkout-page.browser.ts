import { expect, it } from "vitest";
import { DEFAULT_CHECKOUT_DESIGN } from "@kiji-kinetics/commerce-client";

import { KIJI_PAGE } from "../checkout-desk.ts";
import { STOREFRONT, merchantId, required } from "../journey-support.ts";
import {
  KOMOJU_BINDING,
  publishProfile,
  routeMethods,
  sales,
} from "../komoju-desk.ts";
import { PARCEL_SHOP } from "../parcel-buyer.ts";
import { expectClean, inEachBrowser, picture } from "./journeys.ts";
import type { Page } from "./playwright.ts";
import { CARD } from "./provider-scripts.ts";
import { frameOf, openShop, until } from "./shop.ts";
import {
  ORDER,
  enter,
  expectFits,
  heading,
  openStorefront,
  payButton,
  payByCard,
  shipToTokyo,
  toPayment,
} from "./storefront-page.ts";

inEachBrowser("The checkout page", (browser, engine) => {
  it("takes a pickup order on a phone, and opens it on another device", async () => {
    const shop = await openShop(browser(), { width: 390 });
    const { cafe, page } = shop;
    try {
      await openStorefront(shop);
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .click();
      await page.getByRole("button", { name: "Checkout" }).click();
      const email = page.locator("#cafeEmail");
      await email.waitFor();
      await expectFits(page);
      await picture(page, engine, "checkout-details-390");

      await page.getByRole("button", { name: "Continue to payment" }).click();
      await page.getByText("Enter an email address.").waitFor();
      expect(await page.evaluate(() => document.activeElement?.id)).toBe(
        "cafeEmail",
      );
      const line = page.getByText("Taro financier", { exact: true });
      expect(await line.isVisible()).toBe(false);
      await page.getByRole("button", { name: /^Show order/u }).click();
      expect(await line.isVisible()).toBe(true);
      await page.getByRole("button", { name: /^Hide order/u }).click();

      await page.evaluate(() => history.back());
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .first()
        .click();
      await page.getByRole("button", { name: "Checkout" }).click();
      await email.fill("typo@example.test");
      await toPayment(page);
      await frameOf(page).getByLabel("Card", { exact: true }).waitFor();
      await expectFits(page);
      await picture(page, engine, "checkout-payment-390");

      await page.getByRole("button", { name: "Change: Contact" }).click();
      await page.getByRole("button", { name: "Change: Email" }).click();
      await email.fill("aya@example.test");
      await toPayment(page);
      await payByCard(page);
      await heading(page, ORDER);
      await page.getByText("aya@example.test").waitFor();
      await expectFits(page);
      await picture(page, engine, "order-page-390");
      const { orders } = await sales(cafe);
      expect(orders.length).toBe(1);

      const link = page.url();
      const laptop = await openShop(browser(), { cafe });
      try {
        await laptop.page.goto(link);
        await heading(laptop.page, ORDER);
        await laptop.page.getByText("¥1,100").first().waitFor();
        expect(await laptop.page.getByText("aya@example.test").count()).toBe(0);
        await picture(laptop.page, engine, "order-page-other-device");
        expectClean(laptop);
      } finally {
        await laptop.close();
      }
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("keeps nothing of a buyer on the shop's tablet", async () => {
    const shop = await openShop(browser(), { width: 820 });
    const { page } = shop;
    try {
      await openStorefront(shop);
      await page.goto(`${KIJI_PAGE}/store/cafe?kiosk=1`);
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .click();
      await page.getByRole("button", { name: "Checkout" }).click();
      await page.locator("#cafeEmail").fill("nao@example.test");
      await toPayment(page);
      await payByCard(page);
      await heading(page, ORDER);
      const clear = page.getByRole("button", {
        name: "Finish and clear screen",
      });
      await clear.waitFor();
      const keeps = () =>
        page.evaluate(() =>
          JSON.stringify([
            { ...localStorage },
            { ...sessionStorage },
            document.body.innerText,
          ]).includes("nao@example.test"),
        );
      expect(await keeps()).toBe(false);
      await expectFits(page);
      await picture(page, engine, "order-page-kiosk");

      await clear.click();
      await page.getByRole("button", { name: "Yes, clear the screen" }).click();
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .click();
      await page.getByRole("button", { name: "Checkout" }).click();
      expect(await page.locator("#cafeEmail").inputValue()).toBe("");
      expect(await keeps()).toBe(false);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("has the design of the shop, and previews it for the owner", async () => {
    const shop = await openShop(browser());
    const { cafe, page } = shop;
    const design = {
      accentColor: "#a23b2a",
      corners: "square",
      font: "serif",
      orderPictures: false,
      postalCodeFill: true,
      addressProblem: "block",
      trackButton: true,
      discountCode: false,
      gift: "off",
    } as const;
    const look = (target: Page) =>
      target.evaluate(() => {
        const button = document.querySelector(".checkout-page .primary-button");
        if (button === null) return null;
        const { backgroundColor, borderRadius, fontFamily } =
          getComputedStyle(button);
        return {
          backgroundColor,
          borderRadius,
          serif: fontFamily.includes("serif") && fontFamily.includes("Mincho"),
          pictures: document.querySelectorAll(".checkout-line-picture").length,
        };
      });
    const designed = {
      backgroundColor: "rgb(162, 59, 42)",
      borderRadius: "0px",
      serif: true,
      pictures: 0,
    };
    try {
      await page.evaluate(
        ({ address, design }) =>
          new Promise<void>((resolve) => {
            const frame = document.createElement("iframe");
            frame.style.cssText = "width:1200px;height:700px;border:0";
            frame.src = address;
            window.addEventListener("message", (event) => {
              if (event.source !== frame.contentWindow) return;
              frame.contentWindow?.postMessage(
                { type: "kiji.checkout-preview", view: "checkout", design },
                "*",
              );
              resolve();
            });
            document.body.replaceChildren(frame);
          }),
        {
          address: `${KIJI_PAGE}/shops/${merchantId}?checkout-preview=1`,
          design,
        },
      );
      const inFrame = <T>(read: () => T) =>
        page.evaluate((source) => {
          const frame = document.querySelector("iframe");
          const view = frame?.contentWindow as unknown as {
            eval(source: string): unknown;
          };
          return view.eval(`(${source})()`);
        }, String(read));
      await until(
        "the preview has the design",
        async () =>
          (await inFrame(() => {
            const button = document.querySelector(
              ".checkout-page .primary-button",
            );
            return button === null
              ? null
              : getComputedStyle(button).backgroundColor;
          })) === designed.backgroundColor,
      );
      await picture(page, engine, "checkout-preview");

      await page.evaluate(
        (design) =>
          document
            .querySelector("iframe")
            ?.contentWindow?.postMessage(
              { type: "kiji.checkout-preview", view: "checkout", design },
              "*",
            ),
        { ...design, gift: "message_and_noshi" },
      );
      await until(
        "the preview shows a gift",
        async () =>
          (await inFrame(
            () =>
              document.querySelector<HTMLTextAreaElement>("#giftMessage")
                ?.value ?? null,
          )) === "Happy birthday, Yuki!\nEnjoy the sweets.",
      );
      expect(
        await inFrame(
          () => document.querySelector(".checkout-noshi")?.textContent,
        ),
      ).toBe("御祝Tanaka");
      await picture(page, engine, "checkout-preview-gift");
      expect(
        shop.calls.filter(({ path }) => /cart|checkout/u.test(path)),
      ).toEqual([]);

      for (const storefront of [STOREFRONT, PARCEL_SHOP]) {
        const { presentationPolicy } = (
          await required(
            cafe.backend.admin.readActiveCheckoutProfile(
              merchantId,
              storefront,
            ),
          )
        ).profile.configuration;
        const { activated } = await publishProfile(
          cafe,
          `design_${storefront}`,
          { presentationPolicy: { ...presentationPolicy, design } },
          storefront,
        );
        expect(activated?.status).toBe(200);
      }
      await page.waitForTimeout(5_200);
      await openStorefront(shop);
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .click();
      await page.getByRole("button", { name: "Checkout" }).click();
      await page.locator("#cafeEmail").waitFor();
      expect(await look(page)).toEqual(designed);
      await picture(page, engine, "checkout-designed");

      await shipToTokyo(page, "hana@example.test", "錦糸1-2-3");
      await page.getByRole("button", { name: "Continue to payment" }).click();
      await page.getByText("do not agree").waitFor();
      expect(
        await page.getByRole("button", { name: "Keep my address" }).count(),
      ).toBe(0);
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("takes a discount code before and at the payment", async () => {
    const shop = await openShop(browser(), { width: 390 });
    const { cafe, page } = shop;
    const total = page.locator(".checkout-order-bar strong");
    const code = page.getByRole("textbox", { name: "Discount code" });
    const apply = page.getByRole("button", { name: "Apply" });
    const remove = page.getByRole("button", {
      name: "Remove the code SPRING10",
    });
    const shows = (amount: string) =>
      until(
        `the total is ${amount}`,
        async () => (await total.textContent()) === amount,
      );
    try {
      const { profile } = await required(
        cafe.backend.admin.readActiveCheckoutProfile(merchantId, STOREFRONT),
      );
      expect(
        await required(
          cafe.backend.admin.createDiscount({
            merchantId,
            idempotencyKey: "browser_spring10",
            discountId: "discount_spring",
            title: "Spring",
            method: { kind: "code", codes: ["SPRING10"] },
            rule: {
              kind: "amount_off_order",
              value: { kind: "percentage", basisPoints: 1_000 },
            },
            conditions: {
              minimumSubtotal: null,
              startsAt: cafe.now(),
              endsAt: null,
              usageLimit: null,
              oncePerCustomer: false,
            },
          }),
        ),
      ).toMatchObject({ outcome: "applied" });
      const { presentationPolicy } = profile.configuration;
      const { activated } = await publishProfile(cafe, "code_shop", {
        presentationPolicy: {
          ...presentationPolicy,
          design: { ...DEFAULT_CHECKOUT_DESIGN, discountCode: true },
        },
      });
      expect(activated?.status).toBe(200);
      await page.waitForTimeout(5_200);
      await openStorefront(shop);
      await page
        .getByRole("button", { name: "Add one Taro financier" })
        .click();
      await page.getByRole("button", { name: "Checkout" }).click();
      await page.locator("#cafeEmail").fill("rin@example.test");

      await code.fill("no");
      await apply.click();
      await page.getByText("A code has 3 to 40 letters").waitFor();
      await code.fill("winter");
      await code.press("Enter");
      await page.getByText("We check it at the next step.").first().waitFor();
      await page.getByRole("button", { name: "Continue to payment" }).click();
      await page.getByText("We do not know the code WINTER.").waitFor();
      await picture(page, engine, "checkout-code-refused-390");

      await toPayment(page);
      await frameOf(page).getByLabel("Card", { exact: true }).waitFor();
      const full = await total.textContent();
      expect(full).toBe("¥550");
      await code.fill("spring10");
      await apply.click();
      await shows("¥495");
      await frameOf(page).getByLabel("Card", { exact: true }).waitFor();
      await expectFits(page);
      await picture(page, engine, "checkout-code-390");
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.locator('.checkout-code[data-place="order"] strong').waitFor();
      await picture(page, engine, "checkout-code-1280");
      await page.setViewportSize({ width: 390, height: 844 });
      await remove.click();
      await shows("¥550");
      await code.fill("SPRING10");
      await apply.click();
      await shows("¥495");

      await frameOf(page).getByLabel("Card", { exact: true }).waitFor();
      await page.reload();
      await remove.first().waitFor();
      await payButton(page).click();
      await payByCard(page);
      await heading(page, ORDER);
      const { orders } = await sales(cafe);
      expect(orders.length).toBe(1);
      expect(JSON.stringify(orders)).toContain("495");
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("ships a parcel for the date and the time that the buyer chose", async () => {
    const shop = await openShop(browser(), { width: 390 });
    const { cafe, page } = shop;
    const date = page.locator("#deliveryDate");
    const slot = page.locator("#deliverySlot");
    const days = () =>
      date.evaluate((select) =>
        [...select.querySelectorAll("option")]
          .slice(1)
          .map(({ value, text, disabled }) => ({ value, text, disabled })),
      );
    const schedule = async (
      expectedRevision: number,
      preparationDays: number,
    ) =>
      expect(
        await required(
          cafe.backend.admin.setStorefrontDeliverySchedule(
            merchantId,
            PARCEL_SHOP,
            {
              expectedRevision,
              policy: {
                state: "on",
                preparationDays,
                cutoff: null,
                shipWeekdays: null,
                daysAhead: 14,
                shipDayCapacity: 1,
                timeSlots: true,
              },
            },
          ),
        ),
      ).toMatchObject({ outcome: "set" });
    const orderTo = async (email: string) => {
      await shipToTokyo(page, email);
      await date.waitFor();
    };
    try {
      const routed = await routeMethods(
        cafe,
        "date_shop",
        [{ method: "card", paymentProviderBindingId: KOMOJU_BINDING }],
        PARCEL_SHOP,
      );
      expect(routed.activated?.status).toBe(200);
      await schedule(0, 1);
      await openStorefront(shop);

      await orderTo("hana@example.test");
      await page.getByText(/^The parcel arrives by /u).waitFor();
      expect(await slot.count()).toBe(0);
      const offered = await days();
      const [first] = offered;
      const last = offered.at(-1);
      if (first === undefined || last === undefined)
        throw new Error("The shop offers no date");
      await date.selectOption(first.value);
      await slot.selectOption("14_16");
      await date.scrollIntoViewIfNeeded();
      await expectFits(page);
      await picture(page, engine, "checkout-date-390");

      await toPayment(page);
      await page.getByText(`${first.text} 14:00–16:00`).waitFor();
      await frameOf(page).getByLabel("Card", { exact: true }).waitFor();
      await page.reload();
      await page.getByText(`${first.text} 14:00–16:00`).waitFor();

      await schedule(1, 7);
      await frameOf(page).getByLabel("Card", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Change: Delivery date" }).click();
      await until(
        "the date is gone",
        async () => !(await days()).some(({ value }) => value === first.value),
      );
      expect(await date.inputValue()).toBe("");
      await date.selectOption(last.value);
      await slot.selectOption("morning");
      await schedule(2, 14);
      await page.getByRole("button", { name: "Continue to payment" }).click();
      const reason = page.getByText("We cannot deliver on that date now.");
      await reason.waitFor();
      const at = await reason.boundingBox();
      expect(at !== null && at.y > 0 && at.y < 860).toBe(true);
      await picture(page, engine, "checkout-date-refused-390");
      await schedule(3, 1);
      await page.getByRole("button", { name: "Continue to payment" }).click();
      await heading(page, "Payment");
      await page
        .getByRole("button", { name: "Change: Estimated delivery" })
        .click();
      await date.selectOption(last.value);
      await slot.selectOption("morning");
      await toPayment(page);
      await page.getByText(`${last.text} Morning`).waitFor();
      await payByCard(page);
      await heading(page, "Preparing the shipment");
      await page.getByText(`${last.text} Morning`).waitFor();
      await picture(page, engine, "order-page-date-390");

      await page.setViewportSize({ width: 1280, height: 860 });
      await orderTo("ken@example.test");
      await page.locator(".language-select select").selectOption("ja");
      expect((await days()).filter(({ disabled }) => disabled)).toEqual([
        expect.objectContaining({
          value: last.value,
          text: expect.stringContaining("受付終了"),
        }),
      ]);
      await date.selectOption(first.value);
      await slot.selectOption("18_20");
      await date.scrollIntoViewIfNeeded();
      await picture(page, engine, "checkout-date-1280");

      await page.locator("#shippingCountry").selectOption("SG");
      await date.waitFor({ state: "detached" });
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });

  it("sends a gift box to Tokyo, in Japanese", async () => {
    const shop = await openShop(browser());
    const { page } = shop;
    try {
      const routed = await routeMethods(
        shop.cafe,
        "cookie_shop",
        [{ method: "card", paymentProviderBindingId: KOMOJU_BINDING }],
        PARCEL_SHOP,
      );
      expect(routed.activated?.status).toBe(200);
      await openStorefront(shop);
      await page.goto(`${KIJI_PAGE}/store/shipping`);
      await page.getByRole("button", { name: "Checkout" }).first().click();
      await page.locator(".language-select select").selectOption("ja");
      await page.locator("#shippingCountry").selectOption("JP");
      await page.locator("#shippingEmail").fill("hana@example.test");
      await page.locator("#recipientName").fill("佐藤 花");
      const next = page.getByRole("button", { name: "お支払いへ進む" });
      const street = page.locator("#addressLine1");
      await page.locator("#postalCode").fill("131-0099");
      await page.getByText("この郵便番号が見つかりません。").waitFor();
      await page.locator("#postalCode").fill("１３１－００４５");
      await until(
        "the postal code fills the address",
        async () => (await street.inputValue()) === "押上",
      );
      expect(await page.locator("#shippingLocality").inputValue()).toBe(
        "墨田区",
      );
      expect(
        await page.locator("#shippingAdministrativeArea").inputValue(),
      ).toBe("東京都");
      await next.click();
      await page.getByText("番地を入力してください").waitFor();
      await picture(page, engine, "checkout-shipping");

      await street.fill("押下  1-1-2");
      await next.click();
      const suggested = page.getByRole("button", { name: "候補の住所を使う" });
      await suggested.waitFor();
      await picture(page, engine, "checkout-address-suggestion");
      await suggested.click();
      await heading(page, "お支払い");
      await page.getByText("押上 1-1-2").waitFor();

      await page.getByRole("button", { name: "お届け先を変更" }).click();
      await street.fill("錦糸1-2-3");
      await next.click();
      await page.getByText("郵便番号とご住所が一致しません。").waitFor();
      await page.getByRole("button", { name: "入力した住所を使う" }).click();
      await heading(page, "お支払い");
      const frame = frameOf(page);
      await frame.getByLabel("クレジットカード").check();
      await enter(frame.getByLabel("Card number"), CARD.good);
      await picture(page, engine, "checkout-shipping-payment");
      await frame.getByRole("button", { name: /を支払う$/u }).click();
      await heading(page, "発送の準備をしています");
      await page.getByText("錦糸1-2-3").waitFor();
      await picture(page, engine, "order-page-shipping");
      expectClean(shop);
    } finally {
      await shop.close();
    }
  });
});
