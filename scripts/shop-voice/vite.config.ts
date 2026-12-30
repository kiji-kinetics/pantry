import { fileURLToPath } from "node:url";
import portalConfig from "../../apps/portal/vite.config";
import { safariProbe } from "./safari-probe.mjs";

const worker = "http://127.0.0.1:8891";

export default {
  ...portalConfig,
  plugins: [
    ...(portalConfig.plugins ?? []),
    ...(process.env.SHOP_VOICE_SAFARI ? [safariProbe({ macPort: 18443 })] : []),
  ],
  root: fileURLToPath(new URL("../../apps/portal", import.meta.url)),
  server: {
    ...portalConfig.server,
    host: "127.0.0.1",
    port: 3191,
    strictPort: true,
    hmr: false,
    proxy: {
      "/v1": { target: worker, ws: true },
      "/test": { target: worker },
      "/shop-voice": { target: worker },
    },
  },
};
