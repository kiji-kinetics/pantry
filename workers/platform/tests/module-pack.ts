import { Buffer } from "node:buffer";

import { Response, type Request } from "miniflare";
import type { Plugin } from "vite";

type ModuleAnswer = Readonly<Record<string, unknown>>;

const MAP_URL =
  /(\/\/# source(?:Mapping)URL=data:application\/json;base64,)([A-Za-z0-9+/=]+)\s*$/u;

const members = new Map<string, string>();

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
