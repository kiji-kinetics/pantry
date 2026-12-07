import { fileURLToPath, URL as NodeUrl } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";

/** The modules that a Node test gives in place of the Worker's own. */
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
      // Every Commerce test is a journey against a disposable backend. On a CI
      // runner a short journey takes 6 s, so the 5 s Vitest default fails it.
      testTimeout: 60_000,
    },
  }),
);
