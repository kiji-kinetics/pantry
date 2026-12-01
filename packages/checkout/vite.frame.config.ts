import { defineConfig } from "vite";

// The script of the payment frame: one file that the engine serves on the
// checkout origin (`services/commerce/wrangler.jsonc`, CHECKOUT_ASSETS).
export default defineConfig({
  publicDir: false,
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
