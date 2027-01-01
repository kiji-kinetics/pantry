import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, normalize } from "node:path";

import { MENU_BOARD_SCREENSHOT_PAGE } from "@kiji-kinetics/cafe-control-api";
import { Response, type Request } from "miniflare";

import { builtWorkerArtifact } from "./built-worker-cache";

const FONTS = "/fonts/";
const FONT_CACHE = join(tmpdir(), "pantry-menu-board-screenshot-fonts");

const BOARD_PAGE_SOURCES = [
  "apps/portal/single-file-page.mjs",
  "apps/portal/font-assets.ts",
  "areas/cafe/package.json",
  "areas/cafe/ui/features/menu-boards",
  "foundation/ui",
  "packages/cafe-control-api/src",
  "packages/menu-board-crdt/src",
  "packages/menu-draft-crdt/src",
  "packages/std/src",
];
const TV_PAGE = "tv.html";

export function tvPage(): string {
  const build = builtWorkerArtifact({
    cacheName: "pantry-tv-page",
    sources: [
      "workers/platform/tests/build-tv-page.mjs",
      "apps/portal/src/tv",
      "surfaces/portal/ui/tv",
      "areas/devices/ui/features/devices",
      "packages/control-api/src/portal/touchscreen.ts",
      "packages/collaboration/src",
      ...BOARD_PAGE_SOURCES,
    ],
    script: "workers/platform/tests/build-tv-page.mjs",
    scriptArguments: [FONT_CACHE],
    file: TV_PAGE,
  });
  return readFileSync(join(build, TV_PAGE), "utf8");
}

export async function portalAssets(request: Request): Promise<Response> {
  const pathname = normalize(new URL(request.url).pathname);
  const font = pathname.startsWith(FONTS);
  if (pathname !== MENU_BOARD_SCREENSHOT_PAGE && !font)
    return new Response("Not found", { status: 404 });
  const build = builtWorkerArtifact({
    cacheName: "pantry-menu-board-screenshot",
    sources: [
      "apps/portal/build-menu-board-screenshot.mjs",
      "apps/portal/src/menu-board-screenshot",
      ...BOARD_PAGE_SOURCES,
    ],
    script: "apps/portal/build-menu-board-screenshot.mjs",
    scriptArguments: [FONT_CACHE],
    file: MENU_BOARD_SCREENSHOT_PAGE,
  });
  if (!font)
    return new Response(
      readFileSync(join(build, MENU_BOARD_SCREENSHOT_PAGE), "utf8"),
    );
  const file = join(FONT_CACHE, pathname.slice(FONTS.length));
  if (!existsSync(file)) return new Response("Not found", { status: 404 });
  return new Response(readFileSync(file), {
    headers: {
      "Content-Type": "font/woff2",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
