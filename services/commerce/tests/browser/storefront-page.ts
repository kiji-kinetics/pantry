import { expect } from "vitest";

import { KIJI_PAGE } from "../checkout-desk.ts";
import type { Page } from "./playwright.ts";
import { CARD } from "./provider-scripts.ts";
import { frameOf, until, type Shop } from "./shop.ts";

export async function openStorefront(shop: Shop): Promise<void> {
  const offset = Date.parse(shop.cafe.now()) - Date.now();
  await shop.context.addInitScript(`{
    const Real = Date;
    window.Date = class extends Real {
      constructor(...given) { given.length === 0 ? super(Real.now() + ${offset}) : super(...given); }
      static now() { return Real.now() + ${offset}; }
    };
  }`);
  await shop.page.goto(`${KIJI_PAGE}/store/cafe`);
}

export async function checkOut(page: Page, email: string): Promise<void> {
  await page.getByRole("button", { name: "Add one Taro financier" }).click();
  await page.getByRole("button", { name: "Checkout" }).click();
  await page.locator("#cafeEmail").fill(email);
  await toPayment(page);
}

export async function checkOutAgain(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Checkout" }).click();
  await toPayment(page);
}

export async function toPayment(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await heading(page, "Payment");
}

export async function shipToTokyo(
  page: Page,
  email: string,
  street = "押上1-1-2",
): Promise<void> {
  await page.goto(`${KIJI_PAGE}/store/shipping`);
  await page.getByRole("button", { name: "Checkout" }).first().click();
  await page.locator("#shippingCountry").selectOption("JP");
  await page.locator("#shippingEmail").fill(email);
  await page.locator("#recipientName").fill("佐藤 花");
  await page.locator("#postalCode").fill("131-0045");
  const line = page.locator("#addressLine1");
  await until(
    "the postal code fills the address",
    async () => (await line.inputValue()) === "押上",
  );
  await line.fill(street);
}

export async function payByCard(page: Page): Promise<void> {
  const frame = frameOf(page);
  await frame.getByLabel("Card", { exact: true }).check();
  await enter(frame.getByLabel("Card number"), CARD.good);
  await frame.getByRole("button", { name: /^Pay/u }).click();
}

export async function expectFits(page: Page): Promise<void> {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

export function payButton(page: Page) {
  return page.getByRole("button", { name: /^Pay securely/u });
}

export async function heading(
  page: Page,
  name: string | RegExp,
): Promise<void> {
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

export const ORDER = "The café is making your order";

export function enter(
  field: ReturnType<Page["locator"]>,
  text: string,
): Promise<void> {
  return until("the card number is in its field", async () => {
    await field.fill(text);
    return (await field.inputValue()) === text;
  });
}
