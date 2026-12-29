import { fileURLToPath } from "node:url";

export default {
  cacheDir: "../../../output/gantry/vite",
  resolve: {
    alias: [
      {
        find: "three/addons",
        replacement: fileURLToPath(
          new URL(
            "../../../apps/portal/node_modules/three/examples/jsm",
            import.meta.url,
          ),
        ),
      },
      {
        find: /^three$/,
        replacement: fileURLToPath(
          new URL(
            "../../../apps/portal/node_modules/three/src/Three.js",
            import.meta.url,
          ),
        ),
      },
    ],
  },
  server: { host: "127.0.0.1", port: 3298, strictPort: true },
};
