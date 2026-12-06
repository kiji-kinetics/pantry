import { MenuBoardDoc } from "@kiji-kinetics/menu-board-crdt";
import {
  menuBoardStartStyle,
  type MenuBoardDesign,
} from "@kiji-kinetics/menu-board-crdt/board";
import {
  encodeMenuBoardServerMessage,
  parseMenuBoardClientMessage,
} from "@kiji-kinetics/menu-board-crdt/protocol";
import {
  MenuDraftDoc,
  type MenuDraftSnapshot,
} from "@kiji-kinetics/menu-draft-crdt";
import {
  encodeMenuDraftServerMessage,
  parseMenuDraftClientMessage,
} from "@kiji-kinetics/menu-draft-crdt/protocol";
import { templateElements } from "@kiji-kinetics/menu-board-crdt/templates";
import {
  documentRoom,
  installRooms,
  ROOM_SESSION,
  type Room,
} from "../demo/rooms";
import {
  PREVIEW_DESIGN,
  PREVIEW_LAYOUT,
  PREVIEW_MENU,
} from "./cafe-preview-menus";

/*
 * The shared rooms of the café preview: the menu draft and each board. A
 * room answers the editor's protocol frames in the page, in place of the
 * Platform, so the real editors render a real document.
 */

function menuDocument(): MenuDraftDoc {
  const created = MenuDraftDoc.create(PREVIEW_MENU.title);
  if (!created.ok) throw new Error("The preview menu could not be made.");
  PREVIEW_MENU.sections.forEach((section, order) =>
    created.value.addSection({ ...section, order }),
  );
  for (const section of PREVIEW_MENU.sections)
    PREVIEW_MENU.items
      .filter((item) => item.sectionId === section.id)
      .forEach((item, order) =>
        created.value.addItem({
          id: item.id,
          productId: item.productId,
          displayName: item.displayName,
          description: item.description,
          placement: { sectionId: item.sectionId, order },
        }),
      );
  addPreviewOptions(created.value);
  return created.value;
}

/**
 * Plan 108 phases 2 and 3: a milk group on the latte. Oat milk costs ¥100
 * more and uses 210 ml oat milk in place of 210 ml whole milk.
 */
function addPreviewOptions(document: MenuDraftDoc): void {
  const group = "option_group_milk";
  const ml = (amount: number) => ({
    amount,
    scale: 0,
    unit: "milliliter" as const,
  });
  const steps = [
    document.addOptionGroup({
      id: group,
      name: "Milk",
      order: 0,
      minimum: 0,
      maximum: 1,
    }),
    document.addOption(group, {
      id: "option_oat_milk",
      name: "Oat milk",
      price: 100,
      order: 0,
    }),
    document.addOption(group, {
      id: "option_soy_milk",
      name: "Soy milk",
      price: 80,
      order: 1,
    }),
    document.setOptionStock(group, "option_oat_milk", [
      { kind: "reduce", inventoryItemId: "item_whole_milk", quantity: ml(210) },
      { kind: "add", inventoryItemId: "item_oat_milk", quantity: ml(210) },
    ]),
    document.setItemOptionGroups("item_latte", [group]),
  ];
  if (steps.some((step) => !step.ok))
    throw new Error("The preview options could not be made.");
}

/** The designed menu that each preview board starts from. */
const BOARD_DESIGNS: Readonly<Record<string, MenuBoardDesign>> = {
  board_pickup: "night_market",
  board_weekend: "catalogue",
  board_autumn: "gallery",
};

function boardDocument(
  title: string,
  menu: MenuDraftSnapshot,
  design: MenuBoardDesign = PREVIEW_DESIGN,
): MenuBoardDoc {
  const created = MenuBoardDoc.create(title, PREVIEW_LAYOUT);
  if (!created.ok) throw new Error("The preview board could not be made.");
  const style = menuBoardStartStyle(design);
  if (style !== null) created.value.setStyle(style);
  for (const element of templateElements(title, PREVIEW_LAYOUT, menu, design))
    created.value.addElement(element);
  return created.value;
}

function owner() {
  return {
    sessionId: ROOM_SESSION,
    userId: "user_preview_owner",
    displayName: "Owner",
    state: "viewing" as const,
    selection: null,
    pointer: null,
    activeAt: Date.now(),
  };
}

const OTHER = {
  sessionId: "session_preview_mika",
  userId: "user_preview_mika",
  displayName: "Mika Sato",
  state: "viewing",
  selection: null,
  activeAt: Date.now(),
  pointer: null,
} as const;

const menu = menuDocument();

function menuRoom(): Room {
  return documentRoom({
    document: menu,
    revision: 7,
    parse: parseMenuDraftClientMessage,
    encode: encodeMenuDraftServerMessage,
    presence: () =>
      encodeMenuDraftServerMessage({
        kind: "presence_changed",
        participants: [owner()],
        agents: [],
      }),
  });
}

const boards = new Map<string, MenuBoardDoc>();

function previewBoard(boardId: string, title: string): MenuBoardDoc {
  const document =
    boards.get(boardId) ??
    boardDocument(title, menu.read(), BOARD_DESIGNS[boardId]);
  boards.set(boardId, document);
  return document;
}

/** What the picture route answers for the board gallery. */
export function previewBoardPicture(boardId: string, title: string): unknown {
  const board = previewBoard(boardId, title).read();
  return {
    boardId,
    documentRevision: 4,
    title: board.title,
    layout: board.layout,
    style: board.style,
    elements: board.elements,
  };
}

function boardRoom(boardId: string, title: string): Room {
  return documentRoom({
    document: previewBoard(boardId, title),
    revision: 4,
    parse: parseMenuBoardClientMessage,
    encode: encodeMenuBoardServerMessage,
    presence: () =>
      encodeMenuBoardServerMessage({
        kind: "presence_changed",
        participants: [owner(), OTHER],
        agents: [],
      }),
  });
}

/** The saved menu draft, as the control route reads it. */
export function savedMenu(): Readonly<{
  revision: number;
  draft: MenuDraftSnapshot;
}> {
  return { revision: 7, draft: menu.read() };
}

const BOARD_TITLES = new Map<string, string>();

/** Answers every collaboration socket of the page from the preview rooms. */
export function installPreviewRooms(titles: ReadonlyMap<string, string>): void {
  for (const [boardId, title] of titles) BOARD_TITLES.set(boardId, title);
  installRooms((path) => {
    const board = /\/menu-boards\/([^/]+)\/socket/u.exec(path)?.[1];
    if (board === undefined) return menuRoom();
    const boardId = decodeURIComponent(board);
    return boardRoom(boardId, BOARD_TITLES.get(boardId) ?? "Board");
  });
}
