// The Portal's assets for the E2E journeys: the binding `ASSETS` of the
// Worker. The Worker itself reads one file of the build, the page of a menu
// board's screenshot, and the Portal's build script makes it here. The
// browser that draws the page reads the fonts of the boards from the same
// build (`browser-run-adapter.ts`), as it reads them from the Portal.
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, normalize } from "node:path";

import { MENU_BOARD_SCREENSHOT_PAGE } from "@kiji-kinetics/cafe-control-api";
import { Response, type Request } from "miniflare";

import { builtWorkerArtifact } from "./built-worker-cache";

/** The folder of the fonts in the Portal's build (`apps/portal/font-assets.ts`). */
const FONTS = "/fonts/";
/**
 * One folder for the fonts of each build of the page: a font file has the
 * hash of its content in its name, so a build adds only the files that it
 * changed.
 */
const FONT_CACHE = join(tmpdir(), "pantry-menu-board-screenshot-fonts");

export async function portalAssets(request: Request): Promise<Response> {
  const pathname = normalize(new URL(request.url).pathname);
  const font = pathname.startsWith(FONTS);
  if (pathname !== MENU_BOARD_SCREENSHOT_PAGE && !font)
    return new Response("Not found", { status: 404 });
  const build = builtWorkerArtifact({
    cacheName: "pantry-menu-board-screenshot",
    sources: [
      "apps/portal/build-menu-board-screenshot.mjs",
      "apps/portal/font-assets.ts",
      "apps/portal/src/menu-board-screenshot",
      // The versions of the fonts.
      "areas/cafe/package.json",
      "areas/cafe/ui/features/menu-boards",
      "foundation/ui",
      "packages/cafe-control-api/src",
      "packages/menu-board-crdt/src",
      "packages/menu-draft-crdt/src",
      "packages/std/src",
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
  // The headers of `apps/portal/public/_headers` for a font.
  return new Response(readFileSync(file), {
    headers: {
      "Content-Type": "font/woff2",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
