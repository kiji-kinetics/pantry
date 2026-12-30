import { fileURLToPath, URL as NodeUrl } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";

export const commerceTestAliases = defineConfig({
  resolve: {
    alias: [
      {
        find: "cloudflare:workers",
        replacement: fileURLToPath(
          new NodeUrl("./tests/cloudflare-workers-module.ts", import.meta.url),
        ),
      },
    ],
  },
});

export default mergeConfig(
  commerceTestAliases,
  defineConfig({
    test: {
      exclude: ["**/node_modules/**", "**/.git/**"],
      testTimeout: 60_000,
    },
  }),
);
