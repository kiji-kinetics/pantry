import { mergeConfig, defineConfig } from "vitest/config";

import { commerceTestAliases } from "./vitest.config.ts";

// The payment frame in Chromium and WebKit (Plan 98). The journeys build the
// frame and the SDK first, and they need Playwright: tests/browser/playwright.ts.
export default mergeConfig(
  commerceTestAliases,
  defineConfig({
    test: {
      include: ["tests/browser/**/*.browser.ts"],
      globalSetup: ["tests/browser/build.ts"],
      testTimeout: 60_000,
      hookTimeout: 60_000,
      maxWorkers: 4,
    },
  }),
);
