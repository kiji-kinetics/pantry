// The steps of a buyer on Kiji's own storefront, for the browser journeys.
import { KIJI_PAGE } from "../checkout-desk.ts";
import { until, type Shop } from "./shop.ts";
import type { Page } from "./playwright.ts";

/** The storefront with the shop's clock, so its quotes are not old. */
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

/** A buyer with a financier in the cart, at the payment. */
export async function checkOut(page: Page, email: string): Promise<void> {
  await page.getByRole("button", { name: "Add one Taro financier" }).click();
  await page.getByRole("button", { name: "Checkout" }).click();
  await page.locator("#cafeEmail").fill(email);
  await toPayment(page);
}

/** From the menu with a basket and a contact, to the payment again. */
export async function checkOutAgain(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Checkout" }).click();
  await toPayment(page);
}

/** From the details of the checkout page to its payment. */
export async function toPayment(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await heading(page, "Payment");
}

/** The way to the payment when it did not open by itself. */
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

/**
 * Types a card number. The page moves the focus to the heading of a new step,
 * and text that a browser gives to the page in that moment goes nowhere.
 */
export function enter(
  field: ReturnType<Page["locator"]>,
  text: string,
): Promise<void> {
  return until("the card number is in its field", async () => {
    await field.fill(text);
    return (await field.inputValue()) === text;
  });
}
