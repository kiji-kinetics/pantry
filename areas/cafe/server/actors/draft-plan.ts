import type { MenuBoardLayoutEdit, MenuBoardRooms } from "./menu-boards";
import type { MenuDraftEdit, MenuDraftRooms } from "./menu-draft";

export type CafeDraftPlan =
  | Readonly<{ kind: "menu_draft"; edits: readonly MenuDraftEdit[] }>
  | Readonly<{
      kind: "menu_board";
      boardId: string;
      edits: readonly MenuBoardLayoutEdit[];
    }>;

export function planCafeDraftChange(
  menuDrafts: MenuDraftRooms,
  menuBoards: MenuBoardRooms,
  draft: CafeDraftPlan,
) {
  return draft.kind === "menu_draft"
    ? menuDrafts.planChange(draft.edits)
    : menuBoards.planChange(
        draft.boardId,
        draft.edits,
        menuDrafts.currentDraft(),
      );
}
