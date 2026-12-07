import { defineConfig } from "vite";

// The SDK as a page loads it, one file for each entry, with nothing of the
// workspace left to install: the browser journeys of the engine load it. React
// stays an import of the page.
export default defineConfig({
  publicDir: false,
  build: {
    // A folder of its own, so that a chunk of an older build is never packed.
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
