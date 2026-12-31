import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import {
  MENU_SCREEN_PAGES_HEADER,
  parseMenuScreenFeed,
  type MenuBoardRelease,
} from "@kiji-kinetics/cafe-control-api";
import { decodeBase64 } from "@kiji-kinetics/std";

import type { PlayerOptions, PlayerResult } from "../browser-player-adapter";
import { ORIGIN } from "./menu-board-journey-support";
import { keep } from "./menu-board-look-support";

export async function playBoard(
  folder: string,
  options: PlayerOptions,
): Promise<Omit<PlayerResult, "pictures">> {
  const played = await env.BROWSER_RUN_ADAPTER.fetch("http://adapter/player", {
    method: "POST",
    body: JSON.stringify(options),
  });
  const body = (await played.json()) as {
    success: boolean;
    result?: PlayerResult;
    errors?: unknown;
  };
  if (!body.success || body.result === undefined)
    throw new Error(`The player did not play: ${JSON.stringify(body.errors)}`);
  const { pictures, ...result } = body.result;
  for (const [name, picture] of Object.entries(pictures)) {
    const bytes = decodeBase64(picture);
    if (bytes === null) throw new Error("The picture is not base64");
    await keep(folder, `${name}.jpg`, bytes);
  }
  return result;
}

export async function screenFeed(
  token: string,
  pages: boolean,
): Promise<Readonly<{ text: string; release: MenuBoardRelease | null }>> {
  const response = await exports.default.fetch(`${ORIGIN}/v1/screens/feed`, {
    headers: {
      Authorization: `Bearer ${token}`,
      ...(pages ? { [MENU_SCREEN_PAGES_HEADER]: "1" } : {}),
    },
  });
  expect(response.status).toBe(200);
  const text = await response.text();
  const parsed = parseMenuScreenFeed(JSON.parse(text));
  if (parsed === null)
    throw new Error(`The screen feed did not parse: ${text}`);
  return { text, release: parsed.release };
}
