import type { MenuDraftRead } from "../../actors/menu-draft";
import type { MenuStockItem } from "@kiji-kinetics/area-cafe-contract/server/menu-options";
import { menuDraftReadWithTranslations } from "./menu-draft-agent-read";
import { isMenuBoardId } from "@kiji-kinetics/menu-board-crdt";
import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { defineToolFamily, jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import type { PicturedValue } from "@kiji-kinetics/agent-tools/picture-result";
import { MENU_LANGUAGES, type MenuLanguage } from "@kiji-kinetics/std/language";
import { Type } from "typebox";

type MenuDraftReadTool = () => Promise<MenuDraftRead>;

type MenuStockItemsReadTool = () => Promise<readonly MenuStockItem[]>;

type MenuBoardReadTool = (
  request: Readonly<{ boardId: string | null }>,
) => Promise<unknown>;

export type MenuBoardScreenshotRequest = Readonly<{
  boardId: string;
  languages: readonly MenuLanguage[];
  pageId?: string;
  sectionId?: string;
}>;

type MenuBoardScreenshotTool = (
  request: MenuBoardScreenshotRequest,
) => Promise<PicturedValue>;

export type MenuToolServices = {
  readonly readMenuDraft: MenuDraftReadTool;
  readonly readMenuStockItems: MenuStockItemsReadTool;
  readonly readMenuBoards: MenuBoardReadTool;
  readonly screenshotMenuBoard: MenuBoardScreenshotTool;
};

const defineMenuTool = defineToolFamily<MenuToolServices>()("menu");

export const menuDraftRead = defineMenuTool({
  name: "menu_draft_read",
  description:
    "Read the current organisation shared menu, including item positions, document identity, revision, and observation time. " +
    "It also gives the menu's sourceLanguage, its translation languages and, for each text, its translation in each language with its state (current, outdated or missing); menu_translation_write writes translations. " +
    "optionGroups lists the option groups (id, name, minimum, maximum and options with id, name, price, the price change in the minor unit, and stock), and each item names its groups in optionGroupIds; optionGroups is null until the menu has options. " +
    "An option's stock is its stock effect: a list of { kind, inventoryItemId, quantity, unit }, where reduce means that the option uses less of a stock item and add means that it uses more, and quantity is a decimal text in the item's unit; as_published means that the option keeps the stock effect of the live option. " +
    "Give stockItems true to also get stockItems, the shop's active stock items (id, name and unit), for menu_draft_edit set_option_stock; else leave it out. " +
    "The result of menu_draft_edit names its edit, the new revision and the id of each new section, item, option group or option, not the menu: read here for the menu. " +
    "Use a fresh read after human edits or a conversation fork.",
  input: jsonSchema({
    type: "object",
    properties: {
      stockItems: { type: ["boolean", "null"] },
    },
    required: [],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseMenuDraftReadArgs([input]),
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceMenuDraftRead,
  },
  unavailable: "menu draft read is unavailable",
  handler: ({ readMenuDraft, readMenuStockItems }) =>
    readMenuDraft === undefined
      ? undefined
      : async (request) =>
          menuDraftReadWithTranslations(
            await readMenuDraft(),
            request.stockItems && readMenuStockItems !== undefined
              ? await readMenuStockItems()
              : null,
          ),
});

export const menuBoardRead = defineMenuTool({
  name: "menu_board_read",
  description:
    "Read the shop's menu boards, the Kiji Pantry screens on TVs and tablets: each board's draft (title, layout, pages, elements and their frames), its documentRevision, its newest release and its screen count. " +
    "pages lists the pages of a board in their order (pageId and title); a board has 1 to 8 pages, and a screen shows the first page until a guest taps. On a board with more than one page, each element names its page as pageId. tap is what a tap on the element opens: { kind: page, pageId }. " +
    "Give boardId null for every board; then archivedBoards lists the archived boards (boardId, title, archivedAt), which menu_board_archive can restore. The result lists the shop's images (mediaId and altText) for menu_board_edit add_image. It also lists the menu items: the items of the menu draft and every item on the published menu, also when the shop has no board, with each item's live price, wasPrice (the earlier price of a deal, or null) and availability, as the screens show them now. Use an item's itemId for menu_item_price_change. " +
    "A board holds no price. Prices come from the shop's offers. " +
    "When the menu has translation languages, each board's texts lists each text of its elements (elementId, prop, source) with its translation in each language: text, state (current, outdated or missing) and by (person or agent). To translate them, call menu_translation_write with the boardId. " +
    "The Portal names a board a menu: its page is Menu Designer, with New menu, All menus and Deleted menus. When you write to a person, say menu for a board, and say menu items for the items of the café menu.",
  input: jsonSchema({
    type: "object",
    properties: {
      boardId: {
        type: ["string", "null"],
        pattern: "^[A-Za-z0-9_:-]{1,128}$",
      },
    },
    required: ["boardId"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseMenuBoardReadArgs([input]),
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceMenuDraftRead,
  },
  unavailable: "menu board read is unavailable",
  handler: ({ readMenuBoards }) =>
    readMenuBoards === undefined
      ? undefined
      : (request) => readMenuBoards(request),
});

export const menuBoardScreenshot = defineMenuTool({
  name: "menu_board_screenshot",
  description:
    "See a menu board: a picture of its draft exactly as a TV or tablet shows it, with the live prices, photos and sold-out marks. " +
    "Judge the picture as a designer and as a guest who stands three metres away: is the most important thing the first thing that you see, can you read each text, is the space even, do the photos and colours fit together, does something look empty, crowded or out of line? " +
    "faults lists what the page measured, for each elementId with its first texts and their count: text_cut_off (a box or the edge hides a part; hiddenWidth and hiddenHeight are the board units that the text goes past it), text_covered (the element coveredBy is in front of the text), low_contrast (the colour of the text is too close to its background: contrast is below needed), image_missing and font_missing (the fonts in families did not load, so the picture has other letters than a screen: look again before you judge the room of a text). An empty list does not prove that the menu looks good: look at the picture. A section that is too long for its box gets a smaller text, and then no descriptions: a larger box brings them back. " +
    "Call it after the last change of a board that you made or changed. Correct what is wrong with menu_board_edit, then call it again. Two or three rounds are enough. Only then tell the person that the menu is ready, and what you corrected. Also call it when a person asks how a menu looks. " +
    "Give boardId, and languages: the languages of the screen (the first sets the texts, a second one adds a smaller line), or an empty list for the language of the menu. The picture is of the draft, and only you see it. " +
    "A board with pages: the picture shows one page, the first page when you give no pageId. Give pageId (from menu_board_read pages) for another page, and look at each page that you changed. A tap target shows no mark in the picture. " +
    "A strip (a sliding menu) shows its first sections: give sectionId, a section id of the menu, for the picture with that section at the left. faults covers the whole strip.",
  input: Type.Object(
    {
      boardId: Type.String({ pattern: "^[A-Za-z0-9_:-]{1,128}$" }),
      languages: Type.Array(
        Type.Union(MENU_LANGUAGES.map((language) => Type.Literal(language))),
        { maxItems: 2 },
      ),
      pageId: Type.Optional(
        Type.String({ pattern: "^[A-Za-z0-9_:-]{1,128}$" }),
      ),
      sectionId: Type.Optional(
        Type.String({ pattern: "^[A-Za-z0-9_:-]{1,128}$" }),
      ),
    },
    { additionalProperties: false },
  ),
  decode: (input): MenuBoardScreenshotRequest => input,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceMenuDraftRead,
  },
  modelOnly: true,
  unavailable: "menu board screenshot is unavailable",
  handler: ({ screenshotMenuBoard }) =>
    screenshotMenuBoard === undefined
      ? undefined
      : (request) => screenshotMenuBoard(request),
});

function parseMenuDraftReadArgs(
  args: readonly unknown[],
): Readonly<{ stockItems: boolean }> {
  const raw = args[0];
  if (
    args.length !== 1 ||
    !isRecord(raw) ||
    !(hasExactKeys(raw, []) || hasExactKeys(raw, ["stockItems"])) ||
    (raw.stockItems !== undefined && raw.stockItems !== null && typeof raw.stockItems !== "boolean")
  ) {
    throw new TypeError("menu_draft_read arguments are invalid");
  }
  return { stockItems: raw.stockItems === true };
}

function parseMenuBoardReadArgs(
  args: readonly unknown[],
): Readonly<{ boardId: string | null }> {
  const raw = args[0];
  if (
    args.length !== 1 ||
    !isRecord(raw) ||
    !hasExactKeys(raw, ["boardId"]) ||
    (raw.boardId !== null && !isMenuBoardId(raw.boardId))
  ) {
    throw new TypeError("menu_board_read arguments are invalid");
  }
  return { boardId: raw.boardId };
}
