import {
  MENU_BOARD_SCREENSHOT_BASE,
  MENU_BOARD_SCREENSHOT_INPUT,
  MENU_BOARD_SCREENSHOT_PAGE,
  MENU_BOARD_SCREENSHOT_REPORT,
  MENU_BOARD_SCREENSHOT_WINDOW,
  parseMenuBoardScreenshotReport,
  type MenuBoardScreenshotInput,
  type MenuBoardScreenshotReport,
} from "@kiji-kinetics/cafe-control-api";
import type { ToolPicture } from "@kiji-kinetics/agent-tools/picture-result";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { requirePublicOrigin } from "@kiji-kinetics/kernel/public-origin";
import { traceLog, traceWarn } from "@kiji-kinetics/kernel/observability";
import type { Result } from "@kiji-kinetics/kernel/result";
import { MENU_BOARD_LAYOUTS } from "@kiji-kinetics/menu-board-crdt/board";
import { errorMessage, isRecord } from "@kiji-kinetics/std";

/** The page waits at most 8 seconds for the images of the board, then 5 for its fonts. */
const PAGE_LIMIT_MS = 15_000;
const EMPTY_INPUT = `<script type="application/json" id="${MENU_BOARD_SCREENSHOT_INPUT}"></script>`;
const REPORT = new RegExp(
  `<script type="application/json" id="${MENU_BOARD_SCREENSHOT_REPORT}">([^<]*)</script>`,
  "u",
);

type MenuBoardScreenshot = Readonly<{
  picture: ToolPicture;
  report: MenuBoardScreenshotReport;
}>;

/**
 * Draws a board's draft in a browser, as a screen shows it, and takes a
 * screenshot. The page comes from the Portal's build and has the renderer of
 * the editor and the TV. The draft goes into the page here, so no address
 * serves a draft that nobody published. The page loads the fonts of the
 * boards from the Portal, as a screen does.
 */
export async function takeMenuBoardScreenshot(
  env: Pick<Env, "ASSETS" | "BROWSER" | "PANTRY_PUBLIC_ORIGIN">,
  input: MenuBoardScreenshotInput,
): Promise<Result<MenuBoardScreenshot, { code: "busy" | "unavailable" }>> {
  const requestId = newRequestId();
  try {
    const page = await env.ASSETS.fetch(
      `https://assets.local${MENU_BOARD_SCREENSHOT_PAGE}`,
    );
    const html = await page.text();
    // The assets answer the Portal for a file that they do not hold.
    if (
      !html.includes(EMPTY_INPUT) ||
      !html.includes(MENU_BOARD_SCREENSHOT_BASE)
    )
      throw new Error("The assets hold no screenshot page");
    const portal = requirePublicOrigin(env.PANTRY_PUBLIC_ORIGIN);
    const answer = await env.BROWSER.quickAction("snapshot", {
      html: html
        .replace(MENU_BOARD_SCREENSHOT_BASE, () => `<base href="${portal}/" />`)
        .replace(EMPTY_INPUT, () => filledInput(input)),
      viewport:
        MENU_BOARD_SCREENSHOT_WINDOW[
          MENU_BOARD_LAYOUTS[input.board.layout].shape
        ],
      waitForSelector: {
        selector: `#${MENU_BOARD_SCREENSHOT_REPORT}`,
        timeout: PAGE_LIMIT_MS,
      },
      screenshotOptions: { type: "jpeg", quality: 85 },
    });
    traceLog("menu_board.screenshot", {
      requestId,
      status: answer.status,
      browser_ms: Number(answer.headers.get("X-Browser-Ms-Used") ?? 0),
    });
    if (!answer.ok) {
      await answer.body?.cancel();
      return {
        ok: false,
        error: { code: answer.status === 429 ? "busy" : "unavailable" },
      };
    }
    const screenshot = readScreenshot(await answer.json());
    if (screenshot === null) throw new Error("The page gave no report");
    return { ok: true, value: screenshot };
  } catch (error) {
    traceWarn("menu_board.screenshot_failed", {
      requestId,
      error: errorMessage(error),
    });
    return { ok: false, error: { code: "unavailable" } };
  }
}

function filledInput(input: MenuBoardScreenshotInput): string {
  // No text of the menu may end the element.
  const json = JSON.stringify(input).replaceAll("<", "\\u003c");
  return EMPTY_INPUT.replace("></", () => `>${json}</`);
}

function readScreenshot(answer: unknown): MenuBoardScreenshot | null {
  const result = isRecord(answer) ? answer.result : undefined;
  if (
    !isRecord(result) ||
    typeof result.content !== "string" ||
    typeof result.screenshot !== "string"
  )
    return null;
  const report = parseMenuBoardScreenshotReport(
    REPORT.exec(result.content)?.[1] ?? "",
  );
  return report === null
    ? null
    : { picture: { mimeType: "image/jpeg", data: result.screenshot }, report };
}
