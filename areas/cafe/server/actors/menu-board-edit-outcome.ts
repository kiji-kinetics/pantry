import type {
  MenuBoardCommentThread,
  MenuBoardVersionSummary,
} from "@kiji-kinetics/control-api";
import {
  menuBoardElementProps,
  type MenuBoardElement,
  type MenuBoardElementProps,
  type MenuBoardSnapshot,
  type MenuBoardStyle,
  type MenuBoardTapTarget,
  type MenuBoardUpdate,
} from "@kiji-kinetics/menu-board-crdt";
import type { MenuBoardEditError } from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import type { Result } from "@kiji-kinetics/kernel/result";

export const MENU_BOARD_PART_KINDS = [
  "section",
  "order_qr",
  "contents",
  "strip",
] as const;

export type MenuBoardPart =
  | Readonly<{ kind: "section"; sectionId: string }>
  | Readonly<{
      kind: Exclude<(typeof MENU_BOARD_PART_KINDS)[number], "section">;
    }>;

export type MenuBoardChange = Readonly<{
  elementId: string | null;
  pageId?: string;
  before: MenuBoardChangeSide | null;
  after: MenuBoardChangeSide | null;
}>;

export type MenuBoardChangeSide =
  | Readonly<{ kind: "board"; title: string }>
  | Readonly<{ kind: "page"; title: string }>
  | Readonly<{ kind: "comment_thread"; thread: MenuBoardCommentThread }>
  | Readonly<{ kind: "version"; version: MenuBoardVersionSummary }>
  | Readonly<{ kind: "style"; style: MenuBoardStyle }>
  | (MenuBoardElementProps &
      Readonly<{
        placement: MenuBoardElement["placement"];
        pageId?: string;
        tap?: MenuBoardTapTarget;
      }>);

export type BoardEditOutcome = Result<
  Readonly<{ value: MenuBoardChange; update: MenuBoardUpdate | null }>,
  MenuBoardEditError
>;

export function changeSide(element: MenuBoardElement): MenuBoardChangeSide {
  return {
    ...menuBoardElementProps(element),
    placement: element.placement,
    ...(element.pageId === undefined ? {} : { pageId: element.pageId }),
    ...(element.tap === undefined ? {} : { tap: element.tap }),
  };
}

export function boardElement(
  snapshot: MenuBoardSnapshot,
  elementId: string,
): MenuBoardElement | undefined {
  return [...snapshot.elements, ...snapshot.unplaced].find(
    (element) => element.id === elementId,
  );
}

export function unchangedOutcome(change: MenuBoardChange): BoardEditOutcome {
  return { ok: true, value: { value: change, update: null } };
}

export function crdtRefusal(code: string): Result<never, MenuBoardEditError> {
  return {
    ok: false,
    error: {
      code:
        code === "text_too_long" ||
        code === "collection_limit" ||
        code === "invalid_document_shape"
          ? "menu_board_edit_invalid"
          : "menu_board_unavailable",
    },
  };
}
