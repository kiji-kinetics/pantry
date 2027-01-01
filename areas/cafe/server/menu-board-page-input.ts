import { MenuDraftRequestError } from "@kiji-kinetics/area-cafe-contract/server/request-errors";
import {
  isMenuBoardId,
  MENU_BOARD_PAGE_LIMIT,
  MENU_BOARD_ROOT_PAGE_ID,
} from "@kiji-kinetics/menu-board-crdt";
import { assertNever } from "@kiji-kinetics/std";
import type { MenuBoardPageEdit } from "./actors/menu-board-pages";

class MenuBoardPageArgumentError extends MenuDraftRequestError {}

export const MENU_BOARD_PAGE_CHANGE_DESCRIPTION =
  `Pages: a board has 1 to ${String(MENU_BOARD_PAGE_LIMIT)} pages, and each page uses the layout of the board. A screen shows the first page; a guest opens another page with a tap on an element that has a tap target, and the screen goes ` +
  "back to the first page after a minute with no touch. A board with pages shows the menu: it takes no order. In menu_board_read, pages lists the pages in their order, each element of a board with pages names its page as pageId, " +
  "and tap is its tap target. kind add_page: give title, the name of the page for people; the new page is the last one. rename_page: give pageId and title. move_page: give pageId and order, its new place in the " +
  "page list from 0. remove_page: give pageId; the elements of the page go with it, and each tap target that names it; a board keeps one page. add_text, add_item, add_image and add_part also take pageId, the page of the new " +
  `element; with none, the element is on the page ${MENU_BOARD_ROOT_PAGE_ID}, the page that each board starts with. move_to_page: give elementId and pageId; a stack takes its elements with it, and an element in a stack does not move alone. ` +
  "set_tap_target: give elementId and pageId, the page that a tap on the element opens. clear_tap_target: give elementId. In one call, new:<n> names the record of an earlier change of the same list, where n is the place " +
  "of that change from 0: as pageId the page that add_page made, as elementId the element of that change. Each call of add_page makes a new page. Each page that a guest can open needs a way back: give an element of " +
  "it a tap target to the first page. ";

export const MENU_BOARD_PAGE_KEYS = [
  "kind",
  "boardId",
  "elementId",
  "pageId",
  "title",
  "order",
] as const;

export const MENU_BOARD_PAGE_USES: Readonly<
  Record<MenuBoardPageEdit["kind"], readonly string[]>
> = {
  add_page: ["title"],
  rename_page: ["pageId", "title"],
  move_page: ["pageId", "order"],
  remove_page: ["pageId"],
  move_to_page: ["elementId", "pageId"],
  set_tap_target: ["elementId", "pageId"],
  clear_tap_target: ["elementId"],
};

export function parseMenuBoardPageEdit(
  raw: Readonly<Record<string, unknown>>,
): MenuBoardPageEdit {
  const kind = raw.kind as MenuBoardPageEdit["kind"];
  const uses = MENU_BOARD_PAGE_USES[kind];
  for (const key of MENU_BOARD_PAGE_KEYS) {
    if (key === "kind" || key === "boardId") continue;
    if (uses.includes(key) ? raw[key] === null : raw[key] !== null)
      throw new MenuBoardPageArgumentError(
        `menu_board_edit ${key} must be ${uses.includes(key) ? "given" : "null"} for ${kind}`,
      );
  }
  const id = (key: "elementId" | "pageId"): string => {
    const value = raw[key];
    if (!isMenuBoardId(value))
      throw new TypeError(`menu_board_edit ${key} is invalid`);
    return value;
  };
  const title = (): string => {
    const value = raw.title;
    if (typeof value !== "string" || value.length > 280 || value.includes("\r"))
      throw new TypeError("menu_board_edit title is invalid");
    return value;
  };
  switch (kind) {
    case "add_page":
      return { kind, title: title() };
    case "rename_page":
      return { kind, pageId: id("pageId"), title: title() };
    case "move_page": {
      const order = raw.order;
      if (
        typeof order !== "number" ||
        !Number.isSafeInteger(order) ||
        order < 0 ||
        order >= MENU_BOARD_PAGE_LIMIT
      )
        throw new MenuBoardPageArgumentError(
          `menu_board_edit order must be a whole number from 0 to ${String(MENU_BOARD_PAGE_LIMIT - 1)} for move_page`,
        );
      return { kind, pageId: id("pageId"), index: order };
    }
    case "remove_page":
      return { kind, pageId: id("pageId") };
    case "move_to_page":
    case "set_tap_target":
      return { kind, elementId: id("elementId"), pageId: id("pageId") };
    case "clear_tap_target":
      return { kind, elementId: id("elementId") };
    default:
      return assertNever(kind);
  }
}
