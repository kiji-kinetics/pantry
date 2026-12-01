import { defineConfig } from "vite";

// The published files: one for each entry, with nothing of the workspace left
// to install. React stays an import of the page.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist",
    emptyOutDir: false,
    target: "es2022",
    minify: false,
    lib: {
      entry: {
        client: "src/client/index.ts",
        react: "src/react/index.ts",
        server: "src/server/index.ts",
      },
      formats: ["es"],
    },
    rollupOptions: { external: ["react"] },
  },
});
