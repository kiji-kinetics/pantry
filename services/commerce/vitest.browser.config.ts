import { mergeConfig, defineConfig } from "vitest/config";

import { commerceTestAliases } from "./vitest.config.ts";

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
