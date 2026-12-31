import { fileURLToPath, URL as NodeUrl } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    {
      name: "worker-wasm-modules",
      enforce: "pre",
      load(id) {
        if (!id.endsWith(".wasm?module")) return null;
        const file = id.slice(0, -"?module".length);
        return `import { readFileSync } from "node:fs";
          export default new WebAssembly.Module(readFileSync(${JSON.stringify(file)}));`;
      },
    },
  ],
  test: {
    exclude: ["tests/e2e/**", "**/node_modules/**", "**/.git/**"],
    globalSetup: ["tests/commerce-fixture-worker-setup.ts"],
    server: { deps: { inline: ["@cloudflare/workers-oauth-provider"] } },
  },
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
