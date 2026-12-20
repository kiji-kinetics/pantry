import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import { defineConfig, type Plugin } from "vite";

import { postalCodeAsset, type PostalCodeFile } from "./src/postal-codes.ts";

/** The postal codes of Japan, as one asset for each three-digit prefix. */
function postalCodeAssets(): Plugin {
  return {
    name: "kiji-postal-codes",
    generateBundle() {
      const { prefixes } = JSON.parse(
        gunzipSync(
          readFileSync(
            new URL("data/japan-postal-codes.json.gz", import.meta.url),
          ),
        ).toString("utf8"),
      ) as Readonly<{ prefixes: Readonly<Record<string, PostalCodeFile>> }>;
      for (const [prefix, file] of Object.entries(prefixes))
        this.emitFile({
          type: "asset",
          fileName: postalCodeAsset(prefix).slice(1),
          source: JSON.stringify(file),
        });
    },
  };
}

// The script of the payment frame: one file that the engine serves on the
// checkout origin (`services/commerce/wrangler.jsonc`, CHECKOUT_ASSETS).
export default defineConfig({
  publicDir: false,
  plugins: [postalCodeAssets()],
  build: {
    outDir: "dist/frame",
    emptyOutDir: true,
    target: "es2022",
    modulePreload: false,
    rollupOptions: {
      input: "src/frame/main.ts",
      output: {
        entryFileNames: "assets/checkout-frame.js",
        codeSplitting: false,
      },
    },
  },
});
