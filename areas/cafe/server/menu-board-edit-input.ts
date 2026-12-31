import { textLimit } from "@kiji-kinetics/contract-schema";
import { MenuDraftRequestError } from "@kiji-kinetics/area-cafe-contract/server/request-errors";
import {
  isMenuBoardFrameId,
  isMenuBoardId,
  isMenuBoardImageFit,
  isMenuBoardItemRow,
  isMenuBoardMediaId,
  isMenuBoardOptionalValue,
  isMenuBoardProductLook,
  isMenuBoardRect,
  isMenuBoardStackAlign,
  isMenuBoardStackDirection,
  isMenuBoardStyleToken,
  isMenuBoardStyleValue,
  MENU_BOARD_ITEM_ROWS,
  MENU_BOARD_PRODUCT_LOOKS,
  MENU_BOARD_STYLE_TOKENS,
  type MenuBoardFrameId,
  type MenuBoardItemRow,
  type MenuBoardProductLook,
  type MenuBoardRect,
} from "@kiji-kinetics/menu-board-crdt";
import { assertNever, hasExactKeys, isRecord } from "@kiji-kinetics/std";
import {
  MENU_BOARD_PART_KINDS,
  type MenuBoardPart,
} from "./actors/menu-board-edit-outcome";
import type {
  MenuBoardEdit,
  MenuBoardLayoutEdit,
  MenuBoardStackEdit,
  MenuBoardStackSettings,
} from "./actors/menu-boards";
import type { MenuBoardPageEdit } from "./actors/menu-board-pages";
import {
  MENU_BOARD_PAGE_CHANGE_DESCRIPTION,
  MENU_BOARD_PAGE_KEYS,
  MENU_BOARD_PAGE_USES,
  parseMenuBoardPageEdit,
} from "./menu-board-page-input";

class MenuBoardArgumentError extends MenuDraftRequestError {}

export const MENU_BOARD_CHANGE_DESCRIPTION =
  "A change has a kind and the fields of its kind. Leave each other field out. kind rename_board: give title. set_text: give elementId, prop (a text prop of that element: heading eyebrow, title or " +
  "detail; section note; featured label or note; order_qr, contents or strip title or detail; pickup_codes title; text text), before (the text that you read) and text. set_featured_item: give elementId of a featured " +
  "element and itemId. add_text: give frameId and text; on a free canvas board (layout canvas_*) give frameId canvas and also x, y, width and height. move_element (fixed layouts): give elementId, frameId " +
  "and order. place_on_canvas (free canvas boards): give elementId, x, y, width and height in board units, where the board is 1600 by 900 (landscape), 720 by 1280 (portrait) or 1200 by 900 (tablet). " +
  "remove_element: give elementId. set_style: give prop (a style token: background, surface, ink or accent as #rrggbb; fontDisplay or fontBody as serif, sans, rounded, mono or condensed; typeBase as a whole number " +
  "from 12 to 32; typeRatio as 1.125, 1.2, 1.25, 1.333, 1.414 or 1.5; itemRow as the board's default item row) and text (the value, or an empty text to go back to the default). set_row: give elementId of " +
  "a section element and text, the item row of that section: line (name and price on one line), leader (dot leaders to the price), stacked (the description under the name), price_first, tiles (a grid of " +
  "small cards), poster, catalogue, gallery or round (each item's photo first, as in those designs), thumbnail (a small square photo before the name, as in the price list), compact (a short list in " +
  "columns), journal (the section name very large above a quiet list, for a page of a tablet menu), or an empty text for the board's default. add_item: give frameId, itemId (a menu draft item from menu_board_read) and text, its look: card, row, tile, price (the name and a big price) or story (a tall panel with a large photo and the description: on a tablet it shows the item of the page that a guest taps); on " +
  "a free canvas board give frameId canvas and also x, y, width and height. set_look: give elementId of a featured element and text, its look. A product shows its live price and sold-out mark; an item " +
  "that is not on the published menu shows no price until a person publishes the menu. add_image (free canvas boards): give itemId (the mediaId of an image in menu_board_read images), text (what the " +
  "image shows, for people who cannot see it), x, y, width and height; the image fills its rect. set_fit: give elementId of an image and text, cover (fill the rect, cropped) or contain (the whole image " +
  "inside the rect). set_image_style: give elementId of an image, prop (opacity or radius) and text: for opacity a whole number of per cent from 10 to 100, for radius the corner radius in whole board " +
  "units from 0 to 400, or an empty text for the default (100 per cent, square corners). set_layer (free canvas boards): give elementId and text, front (in front of every other element) or back (behind " +
  "them, as a background). For a background image, call place_on_canvas with the whole board as its rect, then set_layer back. Stacks: a stack arranges elements of a free canvas menu board (layout " +
  "canvas_*) in an auto-layout stack, as in Figma. A stack places its elements one after another, down (vertical) or across (horizontal), with a gap between them and padding inside its rect; each element " +
  "keeps its size along the stack, and across it the stack aligns them (start, center, end) or makes them fill it (stretch). In menu_board_read a stack is an element of kind stack, and each element in it " +
  "has placement frameId stack with its stackId, order and size; canvasRects gives where each element shows. kind stack_elements: give elementIds (2 to 12 canvas elements, in the order that the stack " +
  "shows them), direction, gap, padding and align. set_stack: give elementId of a stack, direction, gap, padding and align. move_in_stack: give elementId of an element in a stack and order, its new place " +
  "in the stack from 0. unstack: give elementId of a stack; its elements stay where they show, on the canvas. Gap and padding are whole board units from 0 to 400. To take one element out of a stack, use " +
  "place_on_canvas. add_part: give frameId and text, the part: section (also give itemId, the id of a menu section from menu_board_read), order_qr (the code that opens the order page), contents (a bar " +
  "with the name of each page, where a tap opens the page) or strip (the whole menu side by side, which a guest slides on a tablet; beside a strip, contents shows its sections). On a free canvas board give frameId canvas and also x, y, " +
  "width and height. Its texts are empty: write them with set_text. " +
  MENU_BOARD_PAGE_CHANGE_DESCRIPTION;

export const MENU_BOARD_CHANGES_LIMIT = 20;

const RECORD_ID = "^[A-Za-z0-9_:-]{1,128}$";

const MENU_BOARD_CHANGE_KINDS = [
  "rename_board",
  "set_text",
  "set_featured_item",
  "add_text",
  "move_element",
  "place_on_canvas",
  "remove_element",
  "set_style",
  "set_row",
  "add_item",
  "set_look",
  "add_image",
  "add_part",
  "set_fit",
  "set_image_style",
  "set_layer",
  "stack_elements",
  "set_stack",
  "move_in_stack",
  "unstack",
  "add_page",
  "rename_page",
  "move_page",
  "remove_page",
  "move_to_page",
  "set_tap_target",
  "clear_tap_target",
] as const satisfies readonly MenuBoardLayoutEdit["kind"][];

export type MenuBoardChangeKind = (typeof MENU_BOARD_CHANGE_KINDS)[number];

const MENU_BOARD_CHANGE = {
  type: "object",
  properties: {
    kind: { type: "string", enum: MENU_BOARD_CHANGE_KINDS },
    elementId: { type: ["string", "null"], pattern: RECORD_ID },
    pageId: { type: ["string", "null"], pattern: RECORD_ID },
    frameId: {
      type: ["string", "null"],
      enum: [
        "header",
        "column_1",
        "column_2",
        "column_3",
        "footer",
        "canvas",
        null,
      ],
    },
    x: { type: ["integer", "null"], minimum: -4000, maximum: 4000 },
    y: { type: ["integer", "null"], minimum: -4000, maximum: 4000 },
    width: { type: ["integer", "null"], minimum: 16, maximum: 4000 },
    height: { type: ["integer", "null"], minimum: 16, maximum: 4000 },
    prop: {
      type: ["string", "null"],
      enum: [
        "eyebrow",
        "title",
        "detail",
        "note",
        "label",
        "text",
        ...MENU_BOARD_STYLE_TOKENS,
        "opacity",
        "radius",
        null,
      ],
    },
    before: textLimit({ type: ["string", "null"], maxLength: 280 }),
    text: textLimit({ type: ["string", "null"], maxLength: 280 }),
    title: textLimit({ type: ["string", "null"], maxLength: 280 }),
    itemId: { type: ["string", "null"], pattern: RECORD_ID },
    order: { type: ["integer", "null"], minimum: 0, maximum: 1000000 },
    elementIds: {
      type: ["array", "null"],
      items: { type: "string", pattern: RECORD_ID },
      minItems: 2,
      maxItems: 12,
    },
    direction: {
      type: ["string", "null"],
      enum: ["vertical", "horizontal", null],
    },
    gap: { type: ["integer", "null"], minimum: 0, maximum: 400 },
    padding: { type: ["integer", "null"], minimum: 0, maximum: 400 },
    align: {
      type: ["string", "null"],
      enum: ["start", "center", "end", "stretch", null],
    },
  },
  required: ["kind"],
  additionalProperties: false,
} as const;

export const MENU_BOARD_EDIT_INPUT = {
  type: "object",
  properties: {
    boardId: { type: "string", pattern: RECORD_ID },
    edits: {
      type: "array",
      items: MENU_BOARD_CHANGE,
      minItems: 1,
      maxItems: MENU_BOARD_CHANGES_LIMIT,
    },
  },
  required: ["boardId", "edits"],
  additionalProperties: false,
} as const;

export function parseMenuBoardChange(
  boardId: string,
  raw: unknown,
): MenuBoardLayoutEdit {
  if (!isRecord(raw) || typeof raw.kind !== "string")
    throw new TypeError("menu_board_edit: each change needs a kind");
  const stack = Object.hasOwn(MENU_BOARD_STACK_USES, raw.kind);
  const page = Object.hasOwn(MENU_BOARD_PAGE_USES, raw.kind);
  const keys: readonly string[] = page
    ? MENU_BOARD_PAGE_KEYS
    : stack
      ? MENU_BOARD_STACK_KEYS
      : MENU_BOARD_EDIT_KEYS;
  for (const key of Object.keys(raw))
    if (!keys.includes(key) && raw[key] !== null && raw[key] !== undefined)
      throw new MenuBoardArgumentError(
        `menu_board_edit ${key} must be null for ${raw.kind}`,
      );
  const flat = Object.fromEntries(
    keys.map((key) => [key, key === "boardId" ? boardId : (raw[key] ?? null)]),
  );
  if (page) return parseMenuBoardPageEdit(flat);
  const { edit } = stack
    ? parseMenuBoardStackArgs([flat])
    : parseMenuBoardEditArgs([flat]);
  return edit as MenuBoardLayoutEdit;
}

const MENU_BOARD_EDIT_KEYS = [
  "kind",
  "boardId",
  "elementId",
  "pageId",
  "prop",
  "before",
  "text",
  "title",
  "itemId",
  "frameId",
  "order",
  "x",
  "y",
  "width",
  "height",
] as const;

const MENU_BOARD_RECT_KEYS = ["x", "y", "width", "height"] as const;

type MenuBoardEditToolKind = Exclude<
  MenuBoardLayoutEdit,
  MenuBoardStackEdit | MenuBoardPageEdit
>["kind"];

const MENU_BOARD_EDIT_USES: Readonly<
  Record<MenuBoardEditToolKind, readonly string[]>
> = {
  rename_board: ["title"],
  set_text: ["elementId", "prop", "before", "text"],
  set_featured_item: ["elementId", "itemId"],
  add_text: ["frameId", "text"],
  move_element: ["elementId", "frameId", "order"],
  place_on_canvas: ["elementId", ...MENU_BOARD_RECT_KEYS],
  set_style: ["prop", "text"],
  set_row: ["elementId", "text"],
  add_item: ["frameId", "itemId", "text"],
  set_look: ["elementId", "text"],
  add_image: ["itemId", "text", ...MENU_BOARD_RECT_KEYS],
  add_part: ["frameId", "text"],
  set_fit: ["elementId", "text"],
  set_image_style: ["elementId", "prop", "text"],
  set_layer: ["elementId", "text"],
  remove_element: ["elementId"],
};

function parseMenuBoardEditArgs(
  args: readonly unknown[],
): Readonly<{ boardId: string; edit: MenuBoardEdit }> {
  const raw = args[0];
  if (
    args.length !== 1 ||
    !isRecord(raw) ||
    !hasExactKeys(raw, MENU_BOARD_EDIT_KEYS) ||
    !isMenuBoardId(raw.boardId) ||
    typeof raw.kind !== "string" ||
    !(raw.kind in MENU_BOARD_EDIT_USES)
  ) {
    throw new TypeError("menu_board_edit arguments are invalid");
  }
  const kind = raw.kind as MenuBoardEditToolKind;
  const uses = MENU_BOARD_EDIT_USES[kind];
  for (const key of MENU_BOARD_EDIT_KEYS) {
    if (key === "kind" || key === "boardId") {
      continue;
    }
    if (
      (kind === "add_text" || kind === "add_item" || kind === "add_part") &&
      (MENU_BOARD_RECT_KEYS as readonly string[]).includes(key)
    ) {
      continue;
    }
    if (key === "itemId" && kind === "add_part") {
      continue;
    }
    if (key === "pageId" && kind.startsWith("add_")) {
      continue;
    }
    if (uses.includes(key) ? raw[key] === null : raw[key] !== null) {
      throw new MenuBoardArgumentError(
        `menu_board_edit ${key} must be ${uses.includes(key) ? "given" : "null"} for ${kind}`,
      );
    }
  }
  const text = (key: string): string => {
    const value = raw[key];
    if (
      typeof value !== "string" ||
      value.length > 280 ||
      value.includes("\r")
    ) {
      throw new TypeError(`menu_board_edit ${key} is invalid`);
    }
    return value;
  };
  const id = (key: string): string => {
    const value = raw[key];
    if (!isMenuBoardId(value)) {
      throw new TypeError(`menu_board_edit ${key} is invalid`);
    }
    return value;
  };
  const rect = (): MenuBoardRect => {
    const value = { x: raw.x, y: raw.y, width: raw.width, height: raw.height };
    if (!isMenuBoardRect(value)) {
      throw new MenuBoardArgumentError(
        "menu_board_edit x and y must be integers from -4000 to 4000, and width and height integers from 16 to 4000",
      );
    }
    return value;
  };
  const frame = (): MenuBoardFrameId => {
    if (!isMenuBoardFrameId(raw.frameId)) {
      throw new TypeError("menu_board_edit frameId is invalid");
    }
    return raw.frameId;
  };
  const look = (): MenuBoardProductLook => {
    const given = text("text").trim().toLowerCase();
    if (!isMenuBoardProductLook(given)) {
      throw new MenuBoardArgumentError(
        `menu_board_edit text must be a look: ${MENU_BOARD_PRODUCT_LOOKS.join(", ")}`,
      );
    }
    return given;
  };
  const rectOrNone = (): MenuBoardRect | null => {
    const given = MENU_BOARD_RECT_KEYS.filter((key) => raw[key] !== null);
    if (given.length !== 0 && given.length !== 4) {
      throw new MenuBoardArgumentError(
        `menu_board_edit ${kind} needs all of x, y, width and height, or none of them`,
      );
    }
    return given.length === 4 ? rect() : null;
  };
  const part = (): MenuBoardPart => {
    const given = text("text").trim().toLowerCase();
    const known = MENU_BOARD_PART_KINDS.find((each) => each === given);
    if (known === undefined || (known === "section") !== (raw.itemId !== null)) {
      throw new MenuBoardArgumentError(
        `menu_board_edit add_part text must be one of ${MENU_BOARD_PART_KINDS.join(", ")}; itemId is the id of the menu section for section, and null for each other part`,
      );
    }
    return known === "section"
      ? { kind: known, sectionId: id("itemId") }
      : { kind: known };
  };
  const onPage = raw.pageId === null ? {} : { pageId: id("pageId") };
  let edit: MenuBoardEdit;
  switch (kind) {
    case "rename_board":
      edit = { kind, title: text("title") };
      break;
    case "set_text":
      edit = {
        kind,
        elementId: id("elementId"),
        prop: text("prop"),
        before: text("before"),
        text: text("text"),
      };
      break;
    case "set_featured_item":
      edit = { kind, elementId: id("elementId"), itemId: id("itemId") };
      break;
    case "add_text":
      edit = {
        kind,
        frameId: frame(),
        rect: rectOrNone(),
        text: text("text"),
        ...onPage,
      };
      break;
    case "add_item":
      edit = {
        kind,
        frameId: frame(),
        rect: rectOrNone(),
        itemId: id("itemId"),
        look: look(),
        ...onPage,
      };
      break;
    case "add_part":
      edit = {
        kind,
        frameId: frame(),
        rect: rectOrNone(),
        part: part(),
        ...onPage,
      };
      break;
    case "set_look":
      edit = { kind, elementId: id("elementId"), look: look() };
      break;
    case "add_image": {
      const mediaId = raw.itemId;
      if (!isMenuBoardMediaId(mediaId)) {
        throw new MenuBoardArgumentError(
          "menu_board_edit add_image itemId must be the mediaId of an image in menu_board_read images",
        );
      }
      edit = {
        kind,
        rect: rect(),
        mediaId,
        altText: text("text").trim(),
        fit: "cover",
        ...onPage,
      };
      break;
    }
    case "set_fit": {
      const given = text("text").trim().toLowerCase();
      if (!isMenuBoardImageFit(given)) {
        throw new MenuBoardArgumentError(
          "menu_board_edit set_fit text must be cover or contain",
        );
      }
      edit = { kind, elementId: id("elementId"), fit: given };
      break;
    }
    case "set_image_style": {
      const prop = raw.prop;
      const given = text("text").trim();
      if (
        (prop !== "opacity" && prop !== "radius") ||
        (given !== "" && !isMenuBoardOptionalValue(prop, given))
      ) {
        throw new MenuBoardArgumentError(
          "menu_board_edit set_image_style prop must be opacity (text: a whole number from 10 to 100) or radius (text: a whole number from 0 to 400); an empty text is the default",
        );
      }
      edit = { kind, elementId: id("elementId"), prop, value: given };
      break;
    }
    case "set_layer": {
      const given = text("text").trim().toLowerCase();
      if (given !== "front" && given !== "back") {
        throw new MenuBoardArgumentError(
          "menu_board_edit set_layer text must be front or back",
        );
      }
      edit = { kind, elementId: id("elementId"), layer: given };
      break;
    }
    case "place_on_canvas":
      edit = { kind, elementId: id("elementId"), rect: rect() };
      break;
    case "set_row": {
      const given = text("text").trim().toLowerCase();
      if (given.length > 0 && !isMenuBoardItemRow(given)) {
        throw new MenuBoardArgumentError(
          `menu_board_edit set_row text must be one of ${MENU_BOARD_ITEM_ROWS.join(", ")}, or empty for the board's default`,
        );
      }
      edit = {
        kind,
        elementId: id("elementId"),
        row: given.length === 0 ? null : (given as MenuBoardItemRow),
      };
      break;
    }
    case "set_style": {
      const token = raw.prop;
      if (!isMenuBoardStyleToken(token)) {
        throw new MenuBoardArgumentError(
          `menu_board_edit set_style prop must be one of ${MENU_BOARD_STYLE_TOKENS.join(", ")}`,
        );
      }
      const given = text("text").trim();
      const value =
        given.length === 0
          ? null
          : token === "typeBase"
            ? Number(given)
            : given.toLowerCase();
      if (value !== null && !isMenuBoardStyleValue(token, value)) {
        throw new MenuBoardArgumentError(
          `menu_board_edit set_style ${token} cannot be ${JSON.stringify(given)}`,
        );
      }
      edit = { kind, token, value };
      break;
    }
    case "move_element": {
      const order = raw.order;
      if (
        typeof order !== "number" ||
        !Number.isSafeInteger(order) ||
        order < 0 ||
        order > 1_000_000
      ) {
        throw new TypeError("menu_board_edit order is invalid");
      }
      edit = { kind, elementId: id("elementId"), frameId: frame(), order };
      break;
    }
    case "remove_element":
      edit = { kind, elementId: id("elementId") };
      break;
    default:
      return assertNever(kind);
  }
  return { boardId: raw.boardId, edit };
}

const MENU_BOARD_STACK_KEYS = [
  "kind",
  "boardId",
  "elementId",
  "elementIds",
  "direction",
  "gap",
  "padding",
  "align",
  "order",
] as const;

const MENU_BOARD_STACK_USES: Readonly<
  Record<MenuBoardStackEdit["kind"], readonly string[]>
> = {
  stack_elements: ["elementIds", "direction", "gap", "padding", "align"],
  set_stack: ["elementId", "direction", "gap", "padding", "align"],
  move_in_stack: ["elementId", "order"],
  unstack: ["elementId"],
};

function parseMenuBoardStackArgs(
  args: readonly unknown[],
): Readonly<{ boardId: string; edit: MenuBoardEdit }> {
  const raw = args[0];
  if (
    args.length !== 1 ||
    !isRecord(raw) ||
    !hasExactKeys(raw, MENU_BOARD_STACK_KEYS) ||
    !isMenuBoardId(raw.boardId) ||
    typeof raw.kind !== "string" ||
    !Object.hasOwn(MENU_BOARD_STACK_USES, raw.kind)
  ) {
    throw new TypeError("menu_board_edit arguments are invalid");
  }
  const kind = raw.kind as MenuBoardStackEdit["kind"];
  const uses = MENU_BOARD_STACK_USES[kind];
  for (const key of MENU_BOARD_STACK_KEYS) {
    if (key === "kind" || key === "boardId") continue;
    if (uses.includes(key) ? raw[key] === null : raw[key] !== null) {
      throw new MenuBoardArgumentError(
        `menu_board_edit ${key} must be ${uses.includes(key) ? "given" : "null"} for ${kind}`,
      );
    }
  }
  const spacing = (key: "gap" | "padding"): number => {
    const value = raw[key];
    if (
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value > 400
    ) {
      throw new MenuBoardArgumentError(
        `menu_board_edit ${key} must be a whole number from 0 to 400`,
      );
    }
    return value;
  };
  const settings = (): MenuBoardStackSettings => {
    if (!isMenuBoardStackDirection(raw.direction)) {
      throw new MenuBoardArgumentError(
        "menu_board_edit direction must be vertical or horizontal",
      );
    }
    if (!isMenuBoardStackAlign(raw.align)) {
      throw new MenuBoardArgumentError(
        "menu_board_edit align must be start, center, end or stretch",
      );
    }
    return {
      direction: raw.direction,
      gap: spacing("gap"),
      padding: spacing("padding"),
      align: raw.align,
    };
  };
  const elementId = (): string => {
    if (!isMenuBoardId(raw.elementId)) {
      throw new TypeError("menu_board_edit elementId is invalid");
    }
    return raw.elementId;
  };
  switch (kind) {
    case "stack_elements": {
      const ids = raw.elementIds;
      if (
        !Array.isArray(ids) ||
        ids.length < 2 ||
        ids.length > 12 ||
        !ids.every(isMenuBoardId) ||
        new Set(ids).size !== ids.length
      ) {
        throw new MenuBoardArgumentError(
          "menu_board_edit elementIds must name 2 to 12 different elements",
        );
      }
      return {
        boardId: raw.boardId,
        edit: { kind, elementIds: ids, settings: settings() },
      };
    }
    case "set_stack":
      return {
        boardId: raw.boardId,
        edit: { kind, elementId: elementId(), settings: settings() },
      };
    case "move_in_stack": {
      const order = raw.order;
      if (
        typeof order !== "number" ||
        !Number.isSafeInteger(order) ||
        order < 0
      ) {
        throw new MenuBoardArgumentError(
          "menu_board_edit order must be a whole number from 0",
        );
      }
      return {
        boardId: raw.boardId,
        edit: { kind, elementId: elementId(), index: order },
      };
    }
    case "unstack":
      return { boardId: raw.boardId, edit: { kind, elementId: elementId() } };
    default:
      return assertNever(kind);
  }
}
