import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    exclude: ["**/node_modules/**", "**/.git/**"],
    // Each test is a journey against the built Worker.
    testTimeout: 60_000,
  },
});
