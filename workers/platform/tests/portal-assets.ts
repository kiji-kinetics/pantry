// The Portal's assets for the E2E journeys: the binding `ASSETS` of the
// Worker. The Worker itself reads one file of the build, the page of a menu
// board's screenshot, and the Portal's build script makes it here.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { MENU_BOARD_SCREENSHOT_PAGE } from "@kiji-kinetics/cafe-control-api";
import { Response, type Request } from "miniflare";

import { builtWorkerArtifact } from "./built-worker-cache";

export async function portalAssets(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname !== MENU_BOARD_SCREENSHOT_PAGE)
    return new Response("Not found", { status: 404 });
  const build = builtWorkerArtifact({
    cacheName: "pantry-menu-board-screenshot",
    sources: [
      "apps/portal/build-menu-board-screenshot.mjs",
      "apps/portal/src/menu-board-screenshot",
      "areas/cafe/ui/features/menu-boards",
      "foundation/ui",
      "packages/cafe-control-api/src",
      "packages/menu-board-crdt/src",
      "packages/menu-draft-crdt/src",
      "packages/std/src",
    ],
    script: "apps/portal/build-menu-board-screenshot.mjs",
    file: MENU_BOARD_SCREENSHOT_PAGE,
  });
  return new Response(
    readFileSync(join(build, MENU_BOARD_SCREENSHOT_PAGE), "utf8"),
  );
}
