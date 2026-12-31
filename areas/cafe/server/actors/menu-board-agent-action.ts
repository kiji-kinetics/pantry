import {
  COLLABORATION_AGENT_ACTION_ELEMENTS,
  COLLABORATION_AGENT_DRAFT_TEXT_LIMIT,
  type CollaborationAgentAction,
} from "@kiji-kinetics/collaboration";
import type { MenuBoardRect } from "@kiji-kinetics/menu-board-crdt/board";
import { assertNever } from "@kiji-kinetics/std";
import type { MenuBoardEdit } from "./menu-boards";

export function boardEditAction(
  edit: MenuBoardEdit,
  operationId: string,
  currentRect: MenuBoardRect | null,
): CollaborationAgentAction {
  const created = `element_${operationId.slice(0, 16)}`;
  switch (edit.kind) {
    case "add_text":
    case "add_item":
      return action(
        "create",
        [created],
        edit.rect,
        edit.kind === "add_text" ? "text" : null,
      );
    case "add_image":
    case "add_part":
      return action("create", [created], edit.rect, null);
    case "stack_elements":
      return action(
        "create",
        [...new Set([created, ...edit.elementIds])].slice(
          0,
          COLLABORATION_AGENT_ACTION_ELEMENTS,
        ),
        null,
        null,
      );
    case "place_on_canvas":
      return action(
        currentRect !== null &&
          (currentRect.width !== edit.rect.width ||
            currentRect.height !== edit.rect.height)
          ? "resize"
          : "move",
        [edit.elementId],
        edit.rect,
        null,
      );
    case "move_element":
    case "move_in_stack":
    case "unstack":
    case "set_layer":
      return action("move", [edit.elementId], null, null);
    case "set_text":
      return action("text", [edit.elementId], null, edit.prop);
    case "rename_board":
      return action("text", [], null, "title");
    case "set_featured_item":
    case "set_row":
    case "set_look":
    case "set_fit":
    case "set_image_style":
    case "set_stack":
      return action("style", [edit.elementId], null, null);
    case "set_style":
      return action("style", [], null, null);
    case "remove_element":
      return action("remove", [edit.elementId], null, null);
    case "add_page":
      return action("create", [], null, null);
    case "rename_page":
      return action("text", [], null, "title");
    case "move_page":
      return action("move", [], null, null);
    case "remove_page":
      return action("remove", [], null, null);
    case "move_to_page":
      return action("move", [edit.elementId], null, null);
    case "set_tap_target":
    case "clear_tap_target":
      return action("style", [edit.elementId], null, null);
    default:
      return assertNever(edit);
  }
}

function action(
  kind: CollaborationAgentAction["kind"],
  elementIds: readonly string[],
  rect: MenuBoardRect | null,
  field: string | null,
): CollaborationAgentAction {
  return {
    kind,
    elementIds,
    rect:
      rect === null
        ? null
        : { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    field,
    state: "pending",
  };
}

export type MenuBoardDraftEdit = Readonly<{
  kind: "add_text" | "set_text" | "place_on_canvas";
  elementId: string | null;
  prop: string | null;
  text: string | null;
  rect: MenuBoardRect | null;
}>;

export function boardDraftAction(
  draft: MenuBoardDraftEdit,
  currentRect: MenuBoardRect | null,
): CollaborationAgentAction | null {
  switch (draft.kind) {
    case "add_text":
      return draft.rect === null
        ? null
        : withText(action("create", [], draft.rect, "text"), draft.text);
    case "set_text":
      return draft.elementId === null || draft.prop === null
        ? null
        : withText(
            action("text", [draft.elementId], null, draft.prop),
            draft.text,
          );
    case "place_on_canvas":
      return draft.elementId === null || draft.rect === null
        ? null
        : action(
            currentRect !== null &&
              (currentRect.width !== draft.rect.width ||
                currentRect.height !== draft.rect.height)
              ? "resize"
              : "move",
            [draft.elementId],
            draft.rect,
            null,
          );
    default:
      return assertNever(draft.kind);
  }
}

function withText(
  base: CollaborationAgentAction,
  text: string | null,
): CollaborationAgentAction {
  return text === null
    ? base
    : {
        ...base,
        text: [...text].slice(0, COLLABORATION_AGENT_DRAFT_TEXT_LIMIT).join(""),
      };
}
