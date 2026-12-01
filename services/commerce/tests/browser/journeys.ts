import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect } from "vitest";

import { playwright, type Browser, type Page } from "./playwright.ts";
import type { Shop } from "./shop.ts";

const pictures = fileURLToPath(
  new URL("../../output/browser/", import.meta.url),
);

/** Runs the journeys in Chromium and in WebKit. */
export function inEachBrowser(
  name: string,
  journeys: (browser: () => Browser, engine: "chromium" | "webkit") => void,
): void {
  describe.each(["chromium", "webkit"] as const)(`${name}, in %s`, (engine) => {
    let browser: Browser | undefined;
    beforeAll(async () => {
      browser = await playwright()[engine].launch();
    });
    afterAll(async () => {
      await browser?.close();
    });
    journeys(() => {
      if (browser === undefined) throw new Error("The browser did not start");
      return browser;
    }, engine);
  });
}

/** Keeps a picture of the page in the git-ignored output folder. */
export async function picture(
  page: Page,
  engine: string,
  name: string,
): Promise<void> {
  mkdirSync(pictures, { recursive: true });
  await page.screenshot({ path: `${pictures}${engine}-${name}.png` });
}

/**
 * Nothing was refused by a policy, no request left the machine, and no script
 * of a provider ran on the merchant's page.
 */
export function expectClean(shop: Shop): void {
  expect(shop.violations).toEqual([]);
  expect(shop.strays).toEqual([]);
  expect(
    shop.scripts.filter(
      ({ by }) => !by.startsWith("https://checkout.test/frame/"),
    ),
  ).toEqual([]);
}
