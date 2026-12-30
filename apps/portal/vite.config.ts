import { defineConfig, normalizePath } from "vite";
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { assetFileNames } from "./font-assets";
import { DEMO_MEDIA_BASE, demoMediaId } from "./src/demo/media-id";

export default defineConfig({
  plugins: [
    {
      name: "pantry-tv-page",
      configureServer(server) {
        server.middlewares.use(serveTvPage);
      },
      configurePreviewServer(server) {
        server.middlewares.use(serveTvPage);
      },
    },
    {
      name: "pantry-demo-media",
      configureServer(server) {
        const media = demoMedia();
        server.middlewares.use((request, response, next) => {
          const file = media.get(request.url ?? "");
          if (file === undefined) return next();
          response.setHeader("Content-Type", "image/webp");
          response.end(readFileSync(file));
        });
      },
      generateBundle() {
        for (const [address, file] of demoMedia())
          this.emitFile({
            type: "asset",
            fileName: address.slice(1),
            source: readFileSync(file),
          });
      },
    },
    {
      name: "pantry-source-url",
      apply: "serve",
      configureServer(server) {
        const module = sourceUrlModule(server.config.root);
        server.middlewares.use("/source-url.js", (_request, response) => {
          response.setHeader("Content-Type", "text/javascript");
          response.end(module);
        });
      },
    },
  ],
  build: {
    rollupOptions: {
      input: {
        portal: fileURLToPath(new URL("./index.html", import.meta.url)),
        eagle: fileURLToPath(
          new URL("./eagle-rehearsal.html", import.meta.url),
        ),
        linea: fileURLToPath(
          new URL("./linea-rehearsal.html", import.meta.url),
        ),
        tv: fileURLToPath(new URL("./tv.html", import.meta.url)),
      },
      output: { assetFileNames },
    },
  },
  resolve: {
    alias: [{ find: /^three$/, replacement: "three/src/Three.js" }],
  },
  optimizeDeps: {
    include: ["onnxruntime-web/wasm"],
  },
  server: {
    port: 3103,
    strictPort: true,
    allowedHosts: ["example.pantry", "example.portal"],
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    },
    proxy: {
      "/v1": { target: "http://127.0.0.1:3101", ws: true },
    },
  },
});

function demoMedia(): ReadonlyMap<string, string> {
  const folder = fileURLToPath(
    new URL("../storefront/public/products/patisserie/", import.meta.url),
  );
  const suffix = "-320.webp";
  return new Map(
    readdirSync(folder)
      .filter((file) => file.endsWith(suffix))
      .map((file) => [
        `${DEMO_MEDIA_BASE}${demoMediaId(file.slice(0, -suffix.length))}`,
        `${folder}${file}`,
      ]),
  );
}

function sourceUrlModule(portalRoot: string): string {
  const real = (path: string) => normalizePath(realpathSync(path));
  const repository = `${real(fileURLToPath(new URL("../../", import.meta.url)))}/`;
  const portal = `${real(portalRoot).slice(repository.length)}/`;
  return `const portal = ${JSON.stringify(portal)};
export function sourceUrl(path) {
  return path.startsWith(portal)
    ? path.slice(portal.length - 1)
    : ${JSON.stringify(`/@fs${repository}`)} + path;
}
`;
}

function serveTvPage(
  request: { url?: string },
  _response: unknown,
  next: () => void,
): void {
  if (request.url === "/tv" || request.url?.startsWith("/tv?") === true)
    request.url = `/tv.html${request.url.slice(3)}`;
  next();
}
