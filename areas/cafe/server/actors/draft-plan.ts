import type { MenuBoardLayoutEdit, MenuBoardRooms } from "./menu-boards";
import type { MenuDraftEdit, MenuDraftRooms } from "./menu-draft";

/**
 * What an operation asks before its card (FND-12): what a list of edits reads
 * in a draft of today, with no write. The kind of the draft gives the kind
 * of the answer: the planned edits of the menu, or the changes of a board.
 */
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
