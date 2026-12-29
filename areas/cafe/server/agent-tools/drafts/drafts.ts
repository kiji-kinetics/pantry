import { textLimit } from "@kiji-kinetics/contract-schema";
import {
  type MenuDraftEdit,
  type MenuDraftRead,
} from "../../actors/menu-draft";
import { MenuBoardArgumentError } from "../../menu-board-edit-input";
import type { MenuStockItem } from "@kiji-kinetics/area-cafe-contract/server/menu-options";
import { menuDraftReadWithTranslations } from "./menu-draft-agent-read";
import {
  isMenuBoardId,
  isMenuBoardLayout,
  isMenuBoardStart,
  isMenuBoardText,
  MENU_BOARD_LAYOUTS,
  MENU_BOARD_STARTS,
  menuBoardStartFits,
  type MenuBoardLayout,
  type MenuBoardStart,
  type MenuBoardTranslationWrite,
} from "@kiji-kinetics/menu-board-crdt";
import type { MenuBoardEdit } from "../../actors/menu-boards";
import type { MenuPriceProposalRequest } from "@kiji-kinetics/area-commerce-contract/server/types";
import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { CatalogExecutionContext } from "@kiji-kinetics/agent-tools/catalog/execute";
import type { CommerceActionProposalOrigin } from "@kiji-kinetics/agent-tools/catalog/types";
import { defineToolFamily, jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import type { PicturedValue } from "@kiji-kinetics/agent-tools/picture-result";
import { MENU_LANGUAGES, type MenuLanguage } from "@kiji-kinetics/std/language";
import { Type } from "typebox";
import { uncheckedEffect } from "@kiji-kinetics/agent-tools/tool-effect";
import type { PreparedEffect } from "@kiji-kinetics/agent-tools/tool-effect";

type MenuDraftReadTool = () => Promise<MenuDraftRead>;

/** Plan 108 phase 3: the shop's active stock items. */
type MenuStockItemsReadTool = () => Promise<readonly MenuStockItem[]>;

type MenuDraftEditTool = (
  edit: MenuDraftEdit,
  operationId: string,
  boundary: CatalogExecutionContext,
) => Promise<PreparedEffect>;

/** Plan 40B phase 4: the shop's boards and the live prices of their items. */
type MenuBoardReadTool = (
  request: Readonly<{ boardId: string | null }>,
) => Promise<unknown>;

/** Which board an agent looks at, in which languages of a screen. */
export type MenuBoardScreenshotRequest = Readonly<{
  boardId: string;
  languages: readonly MenuLanguage[];
}>;

type MenuBoardScreenshotTool = (
  request: MenuBoardScreenshotRequest,
) => Promise<PicturedValue>;

type MenuBoardEditTool = (
  request: Readonly<{ boardId: string; edit: MenuBoardEdit }>,
  operationId: string,
  boundary: CatalogExecutionContext,
) => Promise<PreparedEffect>;

/** Plan 103 D10: translations of one board's text props, in one change. */
type MenuBoardTranslateTool = (
  request: Readonly<{
    boardId: string;
    translations: readonly MenuBoardTranslationWrite[];
  }>,
  operationId: string,
  boundary: CatalogExecutionContext,
) => Promise<PreparedEffect>;

/** Plan 40B, the start screen: a new board from a layout or a design. */
export type MenuBoardCreateRequest = Readonly<{
  title: string;
  layout: MenuBoardLayout;
  start: MenuBoardStart;
}>;

type MenuBoardCreateTool = (
  request: MenuBoardCreateRequest,
  operationId: string,
  boundary: CatalogExecutionContext,
) => Promise<PreparedEffect>;

/** Plan 40B, board removal: archive a board or restore an archived one. */
export type MenuBoardArchiveRequest = Readonly<{
  boardId: string;
  archived: boolean;
}>;

type MenuBoardArchiveTool = (
  request: MenuBoardArchiveRequest,
  operationId: string,
  boundary: CatalogExecutionContext,
) => Promise<unknown>;

type MenuPriceProposal = (
  request: MenuPriceProposalRequest,
  origin?: CommerceActionProposalOrigin,
) => Promise<unknown>;

/** What a turn gives to the shared menu and menu board tools. */
export type MenuToolServices = {
  readonly readMenuDraft: MenuDraftReadTool;
  readonly readMenuStockItems: MenuStockItemsReadTool;
  readonly editMenuDraft: MenuDraftEditTool;
  readonly readMenuBoards: MenuBoardReadTool;
  readonly screenshotMenuBoard: MenuBoardScreenshotTool;
  readonly editMenuBoard: MenuBoardEditTool;
  readonly translateMenuBoard: MenuBoardTranslateTool;
  readonly createMenuBoard: MenuBoardCreateTool;
  readonly archiveMenuBoard: MenuBoardArchiveTool;
  readonly proposeMenuPrice: MenuPriceProposal;
};

export const defineMenuTool = defineToolFamily<MenuToolServices>()("menu");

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
    // stockItems came after the first callers, so it stays optional.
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
    "Read the shop's menu boards, the Kiji Pantry screens on TVs and tablets: each board's draft (title, layout, elements and their frames), its documentRevision, its newest release and its screen count. " +
    "Give boardId null for every board; then archivedBoards lists the archived boards (boardId, title, archivedAt), which menu_board_archive can restore. The result lists the shop's images (mediaId and altText) for menu_board_edit add_image. It also lists the menu items: the items of the menu draft and every item on the published menu, also when the shop has no board, with each item's live price, wasPrice (the earlier price of a deal, or null) and availability, as the screens show them now. Use an item's itemId for menu_board_propose_price. " +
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
    "Give boardId, and languages: the languages of the screen (the first sets the texts, a second one adds a smaller line), or an empty list for the language of the menu. The picture is of the draft, and only you see it.",
  input: Type.Object(
    {
      boardId: Type.String({ pattern: "^[A-Za-z0-9_:-]{1,128}$" }),
      languages: Type.Array(
        Type.Union(MENU_LANGUAGES.map((language) => Type.Literal(language))),
        { maxItems: 2 },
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
  // A script cannot look at a picture.
  modelOnly: true,
  unavailable: "menu board screenshot is unavailable",
  handler: ({ screenshotMenuBoard }) =>
    screenshotMenuBoard === undefined
      ? undefined
      : (request) => screenshotMenuBoard(request),
});


/**
 * Plan 40B phase 5, slice 6: comments pinned to a board's elements. It
 * runs through the board edit path, so it has the same checks as a board
 * edit, and it changes no board, release or screen.
 */
export const menuBoardComment = defineMenuTool({
  name: "menu_board_comment",
  description:
    "Comment on a menu board's element, reply to a comment, or resolve a thread, where the people who edit the board see it. menu_board_read lists each board's comment threads: threadId, the elementId that the thread is pinned to, whether that element is still on the board, and each comment with its author. " +
    "kind add_comment: give boardId, elementId and text, a new thread on that element. reply_comment: give boardId, commentId (a threadId or any comment ID of the thread) and text. resolve_comment: give boardId and commentId. reopen_comment: give boardId and commentId. Set every other field to null. Text is at most 1000 characters. " +
    "A comment never changes the board: to do what a comment asks, call menu_board_edit, then reply and resolve the thread.",
  input: jsonSchema({
    type: "object",
    properties: {
      kind: {
        type: "string",
        enum: ["add_comment", "reply_comment", "resolve_comment", "reopen_comment"],
      },
      boardId: { type: "string", pattern: "^[A-Za-z0-9_:-]{1,128}$" },
      elementId: {
        type: ["string", "null"],
        pattern: "^[A-Za-z0-9_:-]{1,128}$",
      },
      commentId: {
        type: ["string", "null"],
        pattern: "^[A-Za-z0-9_:-]{1,128}$",
      },
      text: textLimit({ type: ["string", "null"], maxLength: 1000 }),
    },
    required: ["kind", "boardId", "elementId", "commentId", "text"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseMenuBoardCommentArgs([input]),
  effect: "draft",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
  },
  unavailable: "menu board comment is unavailable",
  prepare: ({ editMenuBoard }) =>
    editMenuBoard === undefined
      ? undefined
      : (request, call) =>
          editMenuBoard(request, call.operationId, call.execution),
});

/**
 * Plan 40B phase 5, slice 7: the version history of a board's draft. A
 * restore is one edit of the draft in the room that people edit; it saves
 * the draft first, so that another restore undoes it.
 */
export const menuBoardHistory = defineMenuTool({
  name: "menu_board_history",
  description:
    "Save a named version of a menu board's draft, or restore a saved version. menu_board_read lists each board's versions, newest first: versionId, kind (created, named, published, before_restore or auto), label, documentRevision and time. " +
    "kind save_version: give boardId and text, a name of at most 80 characters. restore_version: give boardId and versionId. Set every other field to null. " +
    "A restore makes the draft equal to that version in one edit that open editors see at once. It first saves the draft as a before_restore version, so restoring that version undoes it. A restore changes the draft only: screens keep the published board until a person publishes it. Tell the person what the restore changed.",
  input: jsonSchema({
    type: "object",
    properties: {
      kind: { type: "string", enum: ["save_version", "restore_version"] },
      boardId: { type: "string", pattern: "^[A-Za-z0-9_:-]{1,128}$" },
      versionId: {
        type: ["string", "null"],
        pattern: "^[A-Za-z0-9_:-]{1,128}$",
      },
      text: textLimit({ type: ["string", "null"], maxLength: 80 }),
    },
    required: ["kind", "boardId", "versionId", "text"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseMenuBoardHistoryArgs([input]),
  effect: "draft",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
  },
  unavailable: "menu board history is unavailable",
  prepare: ({ editMenuBoard }) =>
    editMenuBoard === undefined
      ? undefined
      : (request, call) =>
          editMenuBoard(request, call.operationId, call.execution),
});

/**
 * Plan 40B, board removal: an owner or admin archives a board that no
 * screen shows, or restores an archived board. An archive deletes nothing.
 */
export const menuBoardArchive = defineMenuTool({
  name: "menu_board_archive",
  description:
    "Archive a menu board, or restore an archived board, as an owner or admin does with Delete and Restore in the gallery (All menus). The Portal names an archive Delete and an archived board a deleted menu: use this tool when a person asks to delete a menu or a board. Give boardId and archived: true to archive, false to restore. " +
    "An archived board leaves the board list and the screen picker, and its images stop being public; its draft, versions, comments and releases stay, so a restore brings it back as it was. " +
    "Only an owner or admin may do this. A board that a screen shows cannot be archived: the person first shows another board on that screen. Ask the person before you archive a board, and tell them that they can restore it. " +
    "menu_board_read with boardId null lists the boards and the archived boards.",
  input: jsonSchema({
    type: "object",
    properties: {
      boardId: { type: "string", pattern: "^[A-Za-z0-9_:-]{1,128}$" },
      archived: { type: "boolean" },
    },
    required: ["boardId", "archived"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseMenuBoardArchiveArgs(input),
  effect: "draft",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
  },
  unavailable: "menu board archive is unavailable",
  // No exit check today (Refactor 17, Appendix C): the effect has other rules.
  prepare: ({ archiveMenuBoard }) =>
    archiveMenuBoard === undefined
      ? undefined
      : async (request, call) =>
          uncheckedEffect(() =>
            archiveMenuBoard(request, call.operationId, call.execution),
          ),
});

function parseMenuBoardArchiveArgs(raw: unknown): MenuBoardArchiveRequest {
  if (
    !isRecord(raw) ||
    !hasExactKeys(raw, ["boardId", "archived"]) ||
    typeof raw.boardId !== "string" ||
    !/^[A-Za-z0-9_:-]{1,128}$/u.test(raw.boardId) ||
    typeof raw.archived !== "boolean"
  )
    throw new TypeError("menu_board_archive arguments are invalid");
  return { boardId: raw.boardId, archived: raw.archived };
}

/**
 * Plan 40B, the start screen: a new board from a layout's template, a blank
 * free canvas or a designed menu, as a person makes one from Boards › New
 * board. It passes the checks of an agent's change of a board draft.
 */
export const menuBoardCreate = defineMenuTool({
  name: "menu_board_create",
  description:
    "Make a new menu board for the shop's screens, as a person does with New menu on the Menu Designer page. Give title (the board's name), layout and start. " +
    "layout: three_columns, two_columns or pickup_board for a landscape TV; portrait_list or portrait_pickup for a portrait TV; tablet_two_columns for a tablet; canvas_landscape, canvas_portrait or canvas_tablet for a free canvas in that shape. " +
    "start: template fills the layout from the shop's menu (sections, a featured item, the order QR code). blank is an empty free canvas. A designed menu is a free canvas with a style and an item row, filled from the menu with one band of product photos for each section: poster (each photo on a white card with the name and price), catalogue (each photo over a thin rule, with a number, the name and the description) or gallery (the section's name at the left, each photo on a grey ground with its name and description). price_list sets the sections in columns, each item with a small round photo, as a printed café menu. leaflet shows the first half of the sections in bands of round photos and the others as short lists. night_market shows the order codes and the QR code. Every start except template needs a canvas_* layout. " +
    "The board starts as a draft: screens show it only when a person publishes it. Returns the board's summary with its boardId; read it with menu_board_read, and look at it with menu_board_screenshot before you tell the person that it is ready.",
  input: jsonSchema({
    type: "object",
    properties: {
      title: textLimit({ type: "string", minLength: 1, maxLength: 280 }),
      layout: { type: "string", enum: Object.keys(MENU_BOARD_LAYOUTS) },
      start: { type: "string", enum: [...MENU_BOARD_STARTS] },
    },
    required: ["title", "layout", "start"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseMenuBoardCreateArgs([input]),
  effect: "draft",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
  },
  unavailable: "menu board create is unavailable",
  prepare: ({ createMenuBoard }) =>
    createMenuBoard === undefined
      ? undefined
      : (request, call) =>
          createMenuBoard(request, call.operationId, call.execution),
});

function parseMenuBoardCreateArgs(args: readonly unknown[]): MenuBoardCreateRequest {
  const raw = args[0];
  if (!isRecord(raw) || !hasExactKeys(raw, ["title", "layout", "start"]))
    throw new TypeError("menu_board_create arguments are invalid");
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (title.length === 0 || !isMenuBoardText(title))
    throw new MenuBoardArgumentError("menu_board_create title must be 1 to 280 characters");
  if (!isMenuBoardLayout(raw.layout) || !isMenuBoardStart(raw.start))
    throw new MenuBoardArgumentError("menu_board_create needs a layout and a start from the lists");
  if (!menuBoardStartFits(raw.start, raw.layout))
    throw new MenuBoardArgumentError(
      "menu_board_create: blank and the designed menus need a canvas_* layout; use start template with a fixed layout",
    );
  return { title, layout: raw.layout, start: raw.start };
}

export const menuPriceProposal = defineMenuTool({
  name: "menu_board_propose_price",
  description:
    "Propose a new price for one item on the café menu, or a deal. The price shows on every board, screen and the QR order page after an owner or admin approves it. " +
    "Give itemId from menu_board_read and priceMinor, the new price in minor units (yen for JPY). " +
    "deal true keeps the current price on the boards as the earlier price, struck through beside the new one; the new price must be lower. deal false sets a plain price, and it also ends a deal. " +
    "The result shows the price before and after. This records a proposal for approval and changes no price. An owner or admin approves the exact change on its card. " +
    "Never say that the price changed before the approval.",
  input: jsonSchema({
    type: "object",
    properties: {
      itemId: { type: "string", pattern: "^[A-Za-z0-9_:-]{1,128}$" },
      priceMinor: { type: "integer", minimum: 1, maximum: 100000000 },
      deal: { type: "boolean" },
    },
    required: ["itemId", "priceMinor", "deal"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseMenuPriceProposalArgs([input]),
  effect: "proposal",
  rerun: {
    kind: "script",
    reason:
      "The request names the item and the price, and the proposal freezes the offer revision that it read, so a rerun gets the first proposal.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceActionPropose,
  },
  unavailable: "menu price proposal is unavailable",
  handler: ({ proposeMenuPrice }) =>
    proposeMenuPrice === undefined
      ? undefined
      : (request, call) =>
          proposeMenuPrice(request, { toolCallId: call.callId }),
});

/** A script of before Plan 108 phase 3 gives no stockItems. */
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

const MENU_BOARD_COMMENT_USES: Readonly<Record<string, readonly string[]>> = {
  add_comment: ["elementId", "text"],
  reply_comment: ["commentId", "text"],
  resolve_comment: ["commentId"],
  reopen_comment: ["commentId"],
};

function parseMenuBoardCommentArgs(
  args: readonly unknown[],
): Readonly<{ boardId: string; edit: MenuBoardEdit }> {
  const raw = args[0];
  const keys = ["kind", "boardId", "elementId", "commentId", "text"] as const;
  if (
    args.length !== 1 ||
    !isRecord(raw) ||
    !hasExactKeys(raw, keys) ||
    !isMenuBoardId(raw.boardId) ||
    typeof raw.kind !== "string" ||
    !Object.hasOwn(MENU_BOARD_COMMENT_USES, raw.kind)
  ) {
    throw new TypeError("menu_board_comment arguments are invalid");
  }
  const uses = MENU_BOARD_COMMENT_USES[raw.kind] ?? [];
  for (const key of ["elementId", "commentId", "text"] as const) {
    if (uses.includes(key) ? raw[key] === null : raw[key] !== null) {
      throw new MenuBoardArgumentError(
        `menu_board_comment ${key} must be ${uses.includes(key) ? "given" : "null"} for ${raw.kind}`,
      );
    }
  }
  const id = (key: "elementId" | "commentId"): string => {
    const value = raw[key];
    if (!isMenuBoardId(value)) {
      throw new TypeError(`menu_board_comment ${key} is invalid`);
    }
    return value;
  };
  const text = (): string => {
    const value = raw.text;
    if (
      typeof value !== "string" ||
      value.trim().length === 0 ||
      value.length > 1000
    ) {
      throw new MenuBoardArgumentError(
        "menu_board_comment text must have 1 to 1000 characters",
      );
    }
    return value;
  };
  switch (raw.kind) {
    case "add_comment":
      return {
        boardId: raw.boardId,
        edit: { kind: "add_comment", elementId: id("elementId"), text: text() },
      };
    case "reply_comment":
      return {
        boardId: raw.boardId,
        edit: { kind: "reply_comment", commentId: id("commentId"), text: text() },
      };
    default:
      return {
        boardId: raw.boardId,
        edit: {
          kind: "resolve_comment",
          commentId: id("commentId"),
          resolved: raw.kind === "resolve_comment",
        },
      };
  }
}

function parseMenuBoardHistoryArgs(
  args: readonly unknown[],
): Readonly<{ boardId: string; edit: MenuBoardEdit }> {
  const raw = args[0];
  if (
    args.length !== 1 ||
    !isRecord(raw) ||
    !hasExactKeys(raw, ["kind", "boardId", "versionId", "text"]) ||
    !isMenuBoardId(raw.boardId) ||
    (raw.kind !== "save_version" && raw.kind !== "restore_version")
  ) {
    throw new TypeError("menu_board_history arguments are invalid");
  }
  if (raw.kind === "save_version") {
    if (raw.versionId !== null) {
      throw new MenuBoardArgumentError(
        "menu_board_history versionId must be null for save_version",
      );
    }
    if (
      typeof raw.text !== "string" ||
      raw.text.trim().length === 0 ||
      raw.text.length > 80 ||
      raw.text.includes("\r")
    ) {
      throw new MenuBoardArgumentError(
        "menu_board_history save_version text must be a name of 1 to 80 characters",
      );
    }
    return { boardId: raw.boardId, edit: { kind: "save_version", label: raw.text } };
  }
  if (raw.text !== null || !isMenuBoardId(raw.versionId)) {
    throw new MenuBoardArgumentError(
      "menu_board_history restore_version needs versionId from menu_board_read and text null",
    );
  }
  return {
    boardId: raw.boardId,
    edit: { kind: "restore_version", versionId: raw.versionId },
  };
}

/** A board argument that the model can correct. */

function parseMenuPriceProposalArgs(
  args: readonly unknown[],
): MenuPriceProposalRequest {
  const raw = args[0];
  if (
    args.length !== 1 ||
    !isRecord(raw) ||
    !hasExactKeys(raw, ["itemId", "priceMinor", "deal"]) ||
    !isMenuBoardId(raw.itemId) ||
    typeof raw.priceMinor !== "number" ||
    !Number.isSafeInteger(raw.priceMinor) ||
    raw.priceMinor < 1 ||
    raw.priceMinor > 100_000_000 ||
    typeof raw.deal !== "boolean"
  ) {
    throw new TypeError("menu_board_propose_price arguments are invalid");
  }
  return { itemId: raw.itemId, priceMinor: raw.priceMinor, deal: raw.deal };
}
