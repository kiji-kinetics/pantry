import type {
  MenuBoardElement,
  MenuBoardLayout,
  MenuBoardStyle,
} from "@kiji-kinetics/menu-board-crdt/board";
import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import type { MenuLanguage } from "@kiji-kinetics/std/language";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import type { MenuScreenFacts } from "./menu-boards.ts";

/**
 * The screenshot of a menu board's draft, which Sous Chef looks at. The
 * Portal builds one page with the board renderer of the editor and the TV,
 * and with all of its code in one file. The Worker reads the page from its
 * assets, writes the draft into it and gives it to a browser. The page draws
 * the board, measures what a person cannot read, and writes its report.
 */

/**
 * The page in the Portal's assets. It is a text file, so that no browser
 * opens it as a page of the Portal.
 */
export const MENU_BOARD_SCREENSHOT_PAGE = "/menu-board-screenshot.txt";

/**
 * The element of the page that names the Portal. The Worker writes the
 * Portal's public origin into it, and the page loads the fonts of the boards
 * from there.
 */
export const MENU_BOARD_SCREENSHOT_BASE = '<base href="/" />';

/** The element of the page that holds the draft, as JSON. */
export const MENU_BOARD_SCREENSHOT_INPUT = "menu-board-screenshot-input";

/** The element that the page adds when the board stands: its report, as JSON. */
export const MENU_BOARD_SCREENSHOT_REPORT = "menu-board-screenshot-report";

/** The size of the browser window for each screen shape, in pixels. */
export const MENU_BOARD_SCREENSHOT_WINDOW = {
  landscape: { width: 1280, height: 720 },
  portrait: { width: 720, height: 1280 },
  tablet: { width: 1200, height: 900 },
} as const;

/** What the page draws: a draft, the menu that it names and the live facts. */
export type MenuBoardScreenshotInput = Readonly<{
  board: Readonly<{
    title: string;
    layout: MenuBoardLayout;
    style: MenuBoardStyle;
    elements: readonly MenuBoardElement[];
  }>;
  menu: MenuDraftSnapshot;
  /** Null when the shop did not answer: the board then shows no price. */
  facts: MenuScreenFacts | null;
  /** The languages of the screen; empty for the language of the menu. */
  languages: readonly MenuLanguage[];
  /** The library images of the board as data addresses, by media ID. */
  images: Readonly<Record<string, string>>;
}>;

/** An element of the board; empty for a part that is in no element. */
const elementId = Type.String();
/** The first texts of the element with the fault, and the number of all. */
const texts = { texts: Type.Array(Type.String()), count: Type.Integer() };

const menuBoardFault = Type.Union([
  /**
   * Texts that a box or the edge of the board hides in part. The sizes are
   * the most board units that a text goes past the part that shows.
   */
  Type.Object({
    kind: Type.Literal("text_cut_off"),
    elementId,
    ...texts,
    hiddenWidth: Type.Integer({ minimum: 0 }),
    hiddenHeight: Type.Integer({ minimum: 0 }),
  }),
  /** Texts with another element in front of them. */
  Type.Object({
    kind: Type.Literal("text_covered"),
    elementId,
    ...texts,
    coveredBy: elementId,
  }),
  /** Texts whose colour is hard to tell from what is behind them. */
  Type.Object({
    kind: Type.Literal("low_contrast"),
    elementId,
    ...texts,
    contrast: Type.Number(),
    needed: Type.Number(),
  }),
  /** An image that did not load. */
  Type.Object({
    kind: Type.Literal("image_missing"),
    elementId,
    altText: Type.String(),
  }),
  /**
   * Fonts of the board that did not load. The picture then sets their texts
   * in other letters than a screen, so a text can fit in only one of them.
   */
  Type.Object({
    kind: Type.Literal("font_missing"),
    families: Type.Array(Type.String()),
  }),
]);
export type MenuBoardFault = Static<typeof menuBoardFault>;

const menuBoardScreenshotReport = Type.Object({
  faults: Type.Array(menuBoardFault),
});
export type MenuBoardScreenshotReport = Static<
  typeof menuBoardScreenshotReport
>;

/** The report of the page; null when the text is no report. */
export function parseMenuBoardScreenshotReport(
  text: string,
): MenuBoardScreenshotReport | null {
  try {
    const value: unknown = JSON.parse(text);
    return Value.Check(menuBoardScreenshotReport, value) ? value : null;
  } catch {
    return null;
  }
}
