import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  MENU_BOARD_SCREENSHOT_REPORT,
  type MenuBoardScreenshotInput,
  type MenuBoardScreenshotReport,
} from "@kiji-kinetics/cafe-control-api";
import { sleep } from "@kiji-kinetics/std";
import { localizeBoardContent } from "./board-languages";
import { boardFaults } from "./board-faults";
import { SAMPLE_PICKUP, ScaledBoard, draftBoardContent } from "./board-view";

/** How long the page waits for the images of the board. */
const IMAGE_LIMIT_MS = 8_000;

/**
 * Draws a board's draft as a screen shows it, for the screenshot that Sous
 * Chef looks at. The renderer is the one of the editor and the TV. When the
 * board stands, the page adds its report: the browser waits for that element
 * and then takes the screenshot.
 */
export async function showBoardScreenshot(
  page: Document,
  root: Element,
  input: MenuBoardScreenshotInput,
): Promise<void> {
  const content = localizeBoardContent(
    { ...draftBoardContent(input.board, input.menu), images: input.images },
    input.languages,
  );
  flushSync(() =>
    createRoot(root).render(
      <ScaledBoard
        fill
        content={content}
        facts={{
          facts: input.facts,
          verified: input.facts !== null,
          pickup: SAMPLE_PICKUP,
        }}
      />,
    ),
  );
  const images = [...page.images].map((image) =>
    image.decode().catch(() => undefined),
  );
  await Promise.race([Promise.all(images), sleep(IMAGE_LIMIT_MS)]);
  await page.fonts.ready;
  addReport(page, { faults: boardFaults(page) });
}

function addReport(page: Document, report: MenuBoardScreenshotReport): void {
  const element = page.createElement("script");
  element.type = "application/json";
  element.id = MENU_BOARD_SCREENSHOT_REPORT;
  // The Worker reads the report from the page's HTML, so no text of the menu
  // may end the element.
  element.textContent = JSON.stringify(report).replaceAll("<", "\\u003c");
  page.body.append(element);
}
