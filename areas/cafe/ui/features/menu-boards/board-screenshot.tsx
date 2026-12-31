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
import { fitLists } from "./board-fit";
import { SAMPLE_PICKUP, ScaledBoard, draftBoardContent } from "./board-view";

const IMAGE_LIMIT_MS = 8_000;
const FONT_LIMIT_MS = 5_000;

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
        {...(input.pageId === undefined ? {} : { pageId: input.pageId })}
        {...(input.sectionId === undefined
          ? {}
          : { stripSectionId: input.sectionId })}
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
  await Promise.race([showInFonts(page), sleep(FONT_LIMIT_MS)]);
  addReport(page, { faults: boardFaults(page) });
}

async function showInFonts(page: Document): Promise<void> {
  do {
    await page.fonts.ready;
    for (const board of page.querySelectorAll<HTMLElement>(".menu-board"))
      fitLists(board);
  } while (page.fonts.status === "loading");
}

function addReport(page: Document, report: MenuBoardScreenshotReport): void {
  const element = page.createElement("script");
  element.type = "application/json";
  element.id = MENU_BOARD_SCREENSHOT_REPORT;
  element.textContent = JSON.stringify(report).replaceAll("<", "\\u003c");
  page.body.append(element);
}
