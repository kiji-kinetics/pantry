import { defineConfig } from "vite";

export default defineConfig(({ command }) => ({
  ...(command === "serve"
    ? {
        define: {
          "import.meta.env.VITE_CHECKOUT_ORIGIN": JSON.stringify(
            process.env.VITE_CHECKOUT_ORIGIN ?? "http://localhost:3102",
          ),
        },
      }
    : {}),
  server: {
    port: 3104,
    strictPort: true,
    proxy: {
      "/v1": {
        target:
          process.env.STOREFRONT_COMMERCE_ORIGIN ?? "http://127.0.0.1:3102",
        changeOrigin: false,
      },
    },
    allowedHosts: [
      "example.cafe",
      "example.store",
      "cafe.localhost",
      "store.localhost",
    ],
  },
}));
