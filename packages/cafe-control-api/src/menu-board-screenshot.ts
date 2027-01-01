import type {
  MenuBoardElement,
  MenuBoardLayout,
  MenuBoardPage,
  MenuBoardStyle,
} from "@kiji-kinetics/menu-board-crdt/board";
import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import type { MenuLanguage } from "@kiji-kinetics/std/language";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import type { MenuScreenFacts } from "./menu-boards.ts";

export const MENU_BOARD_SCREENSHOT_PAGE = "/menu-board-screenshot.txt";

export const MENU_BOARD_SCREENSHOT_BASE = '<base href="/" />';

export const MENU_BOARD_SCREENSHOT_INPUT = "menu-board-screenshot-input";

export const MENU_BOARD_SCREENSHOT_REPORT = "menu-board-screenshot-report";

export const MENU_BOARD_SCREENSHOT_WINDOW = {
  landscape: { width: 1280, height: 720 },
  portrait: { width: 720, height: 1280 },
  tablet: { width: 1200, height: 900 },
} as const;

export type MenuBoardScreenshotInput = Readonly<{
  board: Readonly<{
    title: string;
    layout: MenuBoardLayout;
    style: MenuBoardStyle;
    pages?: readonly MenuBoardPage[];
    elements: readonly MenuBoardElement[];
  }>;
  pageId?: string;
  sectionId?: string;
  menu: MenuDraftSnapshot;
  facts: MenuScreenFacts | null;
  languages: readonly MenuLanguage[];
  images: Readonly<Record<string, string>>;
}>;

const elementId = Type.String();
const texts = { texts: Type.Array(Type.String()), count: Type.Integer() };

const menuBoardFault = Type.Union([
  Type.Object({
    kind: Type.Literal("text_cut_off"),
    elementId,
    ...texts,
    hiddenWidth: Type.Integer({ minimum: 0 }),
    hiddenHeight: Type.Integer({ minimum: 0 }),
  }),
  Type.Object({
    kind: Type.Literal("text_covered"),
    elementId,
    ...texts,
    coveredBy: elementId,
  }),
  Type.Object({
    kind: Type.Literal("low_contrast"),
    elementId,
    ...texts,
    contrast: Type.Number(),
    needed: Type.Number(),
  }),
  Type.Object({
    kind: Type.Literal("image_missing"),
    elementId,
    altText: Type.String(),
  }),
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
