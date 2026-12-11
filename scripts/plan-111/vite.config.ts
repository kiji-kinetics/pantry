import { fileURLToPath } from "node:url";
import portalConfig from "../../apps/portal/vite.config";

// The Portal from source, for the sheet multiplayer journeys (Plan 111).
// Requests to the control API and its sockets go to the journey's own
// Worker, under the browser's own session. The release switch of the pointer
// anchor is the journey's own, so that one page can be of each release.
export default {
  ...portalConfig,
  root: fileURLToPath(new URL("../../apps/portal", import.meta.url)),
  resolve: {
    ...portalConfig.resolve,
    alias: [
      ...portalConfig.resolve.alias,
      {
        find: /^\.\/sheet-pointer-release$/u,
        replacement: fileURLToPath(
          new URL("./pointer-release.ts", import.meta.url),
        ),
      },
    ],
  },
  server: {
    ...portalConfig.server,
    host: "127.0.0.1",
    port: 3111,
    strictPort: true,
    hmr: false,
    proxy: {
      "/v1": { target: "http://127.0.0.1:8811", ws: true },
      "/test": { target: "http://127.0.0.1:8811" },
    },
  },
};
