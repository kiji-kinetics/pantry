import {
  MENU_BOARD_PAGE_LIMIT,
  menuBoardElementPageId,
  type MenuBoardCrdtResult,
  type MenuBoardDoc,
  type MenuBoardElement,
  type MenuBoardSnapshot,
  type MenuBoardUpdate,
} from "@kiji-kinetics/menu-board-crdt";
import { assertNever, sha256HexSync } from "@kiji-kinetics/std";
import {
  boardElement,
  changeSide,
  crdtRefusal,
  unchangedOutcome,
  type BoardEditOutcome,
  type MenuBoardChange,
} from "./menu-board-edit-outcome";

export type MenuBoardPageEdit =
  | Readonly<{ kind: "add_page"; title: string }>
  | Readonly<{ kind: "rename_page"; pageId: string; title: string }>
  | Readonly<{ kind: "move_page"; pageId: string; index: number }>
  | Readonly<{ kind: "remove_page"; pageId: string }>
  | Readonly<{ kind: "move_to_page"; elementId: string; pageId: string }>
  | Readonly<{ kind: "set_tap_target"; elementId: string; pageId: string }>
  | Readonly<{ kind: "clear_tap_target"; elementId: string }>;

const PAGE_EDIT_KINDS: ReadonlySet<string> = new Set<MenuBoardPageEdit["kind"]>(
  [
    "add_page",
    "rename_page",
    "move_page",
    "remove_page",
    "move_to_page",
    "set_tap_target",
    "clear_tap_target",
  ],
);

export function isMenuBoardPageEdit<Edit extends Readonly<{ kind: string }>>(
  edit: Edit | MenuBoardPageEdit,
): edit is MenuBoardPageEdit {
  return PAGE_EDIT_KINDS.has(edit.kind);
}

const NEW_RECORD = /^new:(0|[1-9][0-9]?)$/u;

export function withNewRecords<Edit extends Readonly<{ kind: string }>>(
  edit: Edit,
  changes: readonly MenuBoardChange[],
): Edit | null {
  let missing = false;
  const real = (key: "pageId" | "elementId", value: unknown): unknown => {
    const named = typeof value === "string" ? NEW_RECORD.exec(value) : null;
    if (named === null) return value;
    const record = changes[Number(named[1])]?.[key] ?? null;
    if (record === null) missing = true;
    return record;
  };
  const resolved = Object.fromEntries(
    Object.entries(edit).map(([key, value]) => [
      key,
      key === "pageId" || key === "elementId" ? real(key, value) : value,
    ]),
  );
  return missing ? null : (resolved as Edit);
}

export function recordSeed(
  seed: string,
  named: Readonly<{ kind: string; pageId?: string }>,
  edit: Readonly<{ kind: string; pageId?: string }>,
  callId: string,
): string {
  if (edit.kind === "add_page") return sha256HexSync(`${callId}:${seed}`);
  return edit.pageId !== undefined && edit.pageId !== named.pageId
    ? sha256HexSync(`${seed}:${edit.pageId}`)
    : seed;
}

const PAGE_MISSING = {
  ok: false,
  error: { code: "menu_board_page_missing" },
} as const;
const ELEMENT_MISSING = {
  ok: false,
  error: { code: "menu_board_element_missing" },
} as const;
const INVALID = {
  ok: false,
  error: { code: "menu_board_edit_invalid" },
} as const;

export function pageEditUpdate(
  document: MenuBoardDoc,
  snapshot: MenuBoardSnapshot,
  edit: MenuBoardPageEdit,
  operationId: string,
): BoardEditOutcome {
  const { pages } = snapshot;
  switch (edit.kind) {
    case "add_page": {
      const pageId = `page_${operationId.slice(0, 16)}`;
      const existing = pages.find((page) => page.id === pageId);
      if (existing !== undefined)
        return unchangedOutcome(pageChange(pageId, null, existing.title));
      if (pages.length >= MENU_BOARD_PAGE_LIMIT) return INVALID;
      return pageOutcome(
        document.addPage({ id: pageId, title: edit.title }),
        document,
        pageId,
        null,
      );
    }
    case "rename_page": {
      const page = pages.find((candidate) => candidate.id === edit.pageId);
      if (page === undefined) return PAGE_MISSING;
      return pageOutcome(
        document.renamePage(page.id, edit.title),
        document,
        page.id,
        page.title,
      );
    }
    case "move_page": {
      const page = pages.find((candidate) => candidate.id === edit.pageId);
      if (page === undefined) return PAGE_MISSING;
      return pageOutcome(
        document.movePage(page.id, edit.index),
        document,
        page.id,
        page.title,
      );
    }
    case "remove_page": {
      const page = pages.find((candidate) => candidate.id === edit.pageId);
      if (page === undefined) return PAGE_MISSING;
      if (pages.length < 2) return INVALID;
      return pageOutcome(
        document.removePage(page.id),
        document,
        page.id,
        page.title,
      );
    }
    case "move_to_page": {
      const element = boardElement(snapshot, edit.elementId);
      if (element === undefined) return ELEMENT_MISSING;
      if (!pages.some((page) => page.id === edit.pageId)) return PAGE_MISSING;
      if (element.placement.frameId === "stack") return INVALID;
      if (menuBoardElementPageId(element) === edit.pageId)
        return unchangedOutcome(elementChange(element, element));
      const moved = [
        element,
        ...(element.kind === "stack"
          ? [...snapshot.elements, ...snapshot.unplaced].filter(
              (child) =>
                child.placement.frameId === "stack" &&
                child.placement.stackId === element.id,
            )
          : []),
      ];
      return elementOutcome(
        document.setElementPages(
          moved.map((each) => ({ elementId: each.id, pageId: edit.pageId })),
        ),
        document,
        element,
      );
    }
    case "set_tap_target": {
      const element = boardElement(snapshot, edit.elementId);
      if (element === undefined) return ELEMENT_MISSING;
      if (!pages.some((page) => page.id === edit.pageId)) return PAGE_MISSING;
      if (element.tap?.kind === "page" && element.tap.pageId === edit.pageId)
        return unchangedOutcome(elementChange(element, element));
      return elementOutcome(
        document.setElementTap(element.id, {
          kind: "page",
          pageId: edit.pageId,
        }),
        document,
        element,
      );
    }
    case "clear_tap_target": {
      const element = boardElement(snapshot, edit.elementId);
      if (element === undefined) return ELEMENT_MISSING;
      if (element.tap === undefined)
        return unchangedOutcome(elementChange(element, element));
      return elementOutcome(
        document.setElementTap(element.id, null),
        document,
        element,
      );
    }
    default:
      return assertNever(edit);
  }
}

function pageChange(
  pageId: string,
  before: string | null,
  after: string | null,
): MenuBoardChange {
  return {
    elementId: null,
    pageId,
    before: before === null ? null : { kind: "page", title: before },
    after: after === null ? null : { kind: "page", title: after },
  };
}

function elementChange(
  before: MenuBoardElement,
  after: MenuBoardElement | undefined,
): MenuBoardChange {
  return {
    elementId: before.id,
    before: changeSide(before),
    after: after === undefined ? null : changeSide(after),
  };
}

function pageOutcome(
  update: MenuBoardCrdtResult<MenuBoardUpdate>,
  document: MenuBoardDoc,
  pageId: string,
  before: string | null,
): BoardEditOutcome {
  const now = (): string | null =>
    document.read().pages.find((page) => page.id === pageId)?.title ?? null;
  if (!update.ok && update.error.code === "record_conflict")
    return unchangedOutcome(pageChange(pageId, before, now()));
  if (!update.ok) return crdtRefusal(update.error.code);
  return {
    ok: true,
    value: { value: pageChange(pageId, before, now()), update: update.value },
  };
}

function elementOutcome(
  update: MenuBoardCrdtResult<MenuBoardUpdate>,
  document: MenuBoardDoc,
  before: MenuBoardElement,
): BoardEditOutcome {
  if (!update.ok && update.error.code === "record_conflict")
    return unchangedOutcome(elementChange(before, before));
  if (!update.ok) return crdtRefusal(update.error.code);
  return {
    ok: true,
    value: {
      value: elementChange(before, boardElement(document.read(), before.id)),
      update: update.value,
    },
  };
}
