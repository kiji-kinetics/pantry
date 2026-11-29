// The module pack of the E2E suite. Each E2E file runs in a fresh workerd, and
// Vitest sends it every module of the Worker again: 3,183 requests, one after
// the other, with 98 MB of text (29 November 2026). Two thirds of that text
// are source maps, and each map holds a copy of its source. The Vitest process
// keeps the answers to the first file here, and each later file reads all of
// them with one request (`tests/e2e/module-pack-client.ts`). A file still
// evaluates every module itself, so the files share no state.
import { Buffer } from "node:buffer";

import { Response, type Request } from "miniflare";
import type { Plugin } from "vite";

type ModuleAnswer = Readonly<Record<string, unknown>>;

const MAP_URL =
  /(\/\/# source(?:Mapping)URL=data:application\/json;base64,)([A-Za-z0-9+/=]+)\s*$/u;

/** One JSON member for each module: its address and its answer. */
const members = new Map<string, string>();

/** The `MODULE_PACK` service binding: a GET reads the pack, a POST adds to it. */
export async function moduleRequest(request: Request): Promise<Response> {
  if (request.method === "GET")
    return new Response(`{${[...members.values()].join(",")}}`);
  const added = (await request.json()) as Record<string, ModuleAnswer>;
  for (const [url, answer] of Object.entries(added))
    members.set(
      url,
      `${JSON.stringify(url)}:${JSON.stringify(withSmallMap(answer))}`,
    );
  return new Response(null, { status: 204 });
}

/** Empties the pack when a source file changes, so watch mode runs new code. */
export function modulePackPlugin(): Plugin {
  return {
    name: "pantry-e2e-module-pack",
    configureServer(server) {
      server.watcher.on("all", clearPack);
    },
  };
}

function clearPack(): void {
  members.clear();
}

/**
 * The answer with a source map that names its source and holds no copy of it.
 * A stack trace needs the positions only.
 */
function withSmallMap(answer: ModuleAnswer): ModuleAnswer {
  if (typeof answer.code !== "string") return answer;
  return { ...answer, code: answer.code.replace(MAP_URL, smallMapUrl) };
}

function smallMapUrl(_url: string, prefix: string, encoded: string): string {
  const map = JSON.parse(
    Buffer.from(encoded, "base64").toString("utf8"),
  ) as Record<string, unknown>;
  delete map.sourcesContent;
  return `${prefix}${Buffer.from(JSON.stringify(map)).toString("base64")}\n`;
}
