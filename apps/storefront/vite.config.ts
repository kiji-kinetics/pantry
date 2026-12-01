import { defineConfig } from "vite";

export default defineConfig(({ command }) => ({
  // A local page takes the payment frame of the local engine.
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
        // A journey runner may start its own Commerce on another port.
        target:
          process.env.STOREFRONT_COMMERCE_ORIGIN ?? "http://127.0.0.1:3102",
        // The engine answers a browser that calls it on the page's own host.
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
