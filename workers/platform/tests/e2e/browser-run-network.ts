import { WorkerEntrypoint } from "cloudflare:workers";
import {
  MENU_BOARD_SCREENSHOT_INPUT,
  type MenuBoardScreenshotInput,
} from "@kiji-kinetics/cafe-control-api";
import { menuBoardPageElements } from "@kiji-kinetics/menu-board-crdt/pages";

export const NO_PICTURE_MARK = "[the browser is busy for this page]";

export class BrowserRunNetwork extends WorkerEntrypoint<Cloudflare.Env> {
  async quickAction(
    action: "snapshot",
    options: BrowserRunSnapshotOptions,
  ): Promise<Response> {
    if (action !== "snapshot") throw new Error(`No quick action ${action}`);
    if (
      "html" in options &&
      typeof options.html === "string" &&
      isMarked(options.html)
    )
      return new Response("busy", { status: 429 });
    return this.env.BROWSER_RUN_ADAPTER.fetch("http://adapter/snapshot", {
      method: "POST",
      body: JSON.stringify(options),
    });
  }
}

function isMarked(html: string): boolean {
  if (!html.includes(NO_PICTURE_MARK)) return false;
  const [, json = ""] =
    html
      .split(
        `<script type="application/json" id="${MENU_BOARD_SCREENSHOT_INPUT}">`,
      )[1]
      ?.match(/^([^<]*)</u) ?? [];
  const { board, pageId } = JSON.parse(json) as MenuBoardScreenshotInput;
  const shown = menuBoardPageElements(board.pages, board.elements, pageId);
  return JSON.stringify(shown).includes(NO_PICTURE_MARK);
}
