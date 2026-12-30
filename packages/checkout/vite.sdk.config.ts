import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist/sdk",
    emptyOutDir: true,
    target: "es2022",
    minify: false,
    lib: {
      entry: {
        client: "src/client/index.ts",
        react: "src/react/index.ts",
      },
      formats: ["es"],
    },
    rollupOptions: { external: ["react"] },
  },
});
