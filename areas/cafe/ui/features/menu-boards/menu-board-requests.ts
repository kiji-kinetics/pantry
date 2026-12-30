import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import {
  parseMenuBoardPicture,
  type MenuBoardPicture,
} from "@kiji-kinetics/cafe-control-api";
import { isPositiveInteger, isRecord } from "@kiji-kinetics/std";
import { parseMenuSnapshot } from "@kiji-kinetics/cafe-control-api/portal/content-studio-menu";
import {
  controlRead,
  controlRefusal,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";

/**
 * The calls of the board gallery. A read for `useLatestRead` and a write for
 * `useMutation` fail with an error.
 */

/** A board's draft, for its picture in the gallery; also of an archived board. */
export async function readBoardPicture(
  organisationId: string,
  boardId: string,
  signal: AbortSignal,
): Promise<MenuBoardPicture> {
  const raw = await controlRead(
    controlPath(
      organisationId,
      `menu-boards/${encodeURIComponent(boardId)}/picture`,
    ),
    signal,
  );
  const picture = isRecord(raw) ? parseMenuBoardPicture(raw.picture) : null;
  if (picture === null) throw new Error("The board picture is not valid.");
  return picture;
}

/**
 * Archives a board or restores it (Plan 40B, board removal). The gallery
 * names an archive "Delete". It fails when Pantry refuses.
 */
export async function setBoardArchived(
  organisationId: string,
  boardId: string,
  archived: boolean,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "menu_board.archive",
    { boardId, archived },
    idempotencyKey,
  );
}

/** Why Pantry refused `setBoardArchived`: its error code, or the status. */
export function boardArchiveRefusal(
  error: unknown,
): Readonly<{ code: string | null; status: number | null }> {
  const refused = controlRefusal(error);
  const code =
    refused !== null && isRecord(refused.body) ? refused.body.error : null;
  return {
    code: typeof code === "string" ? code : null,
    status: refused?.status ?? null,
  };
}

/**
 * The end of one change of a board or a screen for its panel: the facts after
 * it, or the code of the refusal. `code` is null when no answer came.
 */
export type BoardChangeEnd =
  | Readonly<{ ok: true; outcome: Readonly<Record<string, unknown>> }>
  | Readonly<{ ok: false; code: string | null }>;

/** One operation of a board or a screen (FND-12), for a panel that shows its end. */
async function changeBoardRecord(
  organisationId: string,
  operation: string,
  input: unknown,
): Promise<BoardChangeEnd> {
  try {
    const outcome = await requestOperation(
      organisationId,
      operation,
      input,
      `portal-${crypto.randomUUID()}`,
    );
    return { ok: true, outcome };
  } catch (error) {
    return { ok: false, code: boardArchiveRefusal(error).code };
  }
}

/** Makes a board from a layout or a design: `menu_board.create`. */
export function createBoard(
  organisationId: string,
  board: Readonly<{ title: string; layout: string; start: string }>,
): Promise<BoardChangeEnd> {
  return changeBoardRecord(organisationId, "menu_board.create", board);
}

/** Keeps the draft of a board under a name: `menu_board_version.save`. */
export function saveBoardVersion(
  organisationId: string,
  boardId: string,
  name: string,
): Promise<BoardChangeEnd> {
  return changeBoardRecord(organisationId, "menu_board_version.save", {
    boardId,
    name,
  });
}

/** Makes the draft equal to a saved version: `menu_board_version.restore`. */
export function restoreBoardVersion(
  organisationId: string,
  boardId: string,
  versionId: string,
): Promise<BoardChangeEnd> {
  return changeBoardRecord(organisationId, "menu_board_version.restore", {
    boardId,
    versionId,
  });
}

/** A comment on an element, or a reply to a thread: `menu_board_comment.add`. */
export function addBoardComment(
  organisationId: string,
  boardId: string,
  target: Readonly<{ elementId: string } | { threadId: string }>,
  text: string,
): Promise<BoardChangeEnd> {
  return changeBoardRecord(organisationId, "menu_board_comment.add", {
    boardId,
    elementId: "elementId" in target ? target.elementId : null,
    commentId: "threadId" in target ? target.threadId : null,
    text,
    // One key for one press of Send: the same words a second time are a second comment.
    commentKey: crypto.randomUUID().replaceAll("-", ""),
  });
}

/** Resolves a thread, or opens it again: `menu_board_comment.resolve`. */
export function resolveBoardComment(
  organisationId: string,
  boardId: string,
  threadId: string,
  resolved: boolean,
): Promise<BoardChangeEnd> {
  return changeBoardRecord(organisationId, "menu_board_comment.resolve", {
    boardId,
    commentId: threadId,
    resolved,
  });
}

/** Deletes the person's own comment: `menu_board_comment.delete`. */
export function deleteBoardComment(
  organisationId: string,
  boardId: string,
  commentId: string,
): Promise<BoardChangeEnd> {
  return changeBoardRecord(organisationId, "menu_board_comment.delete", {
    boardId,
    commentId,
  });
}

/** What a person changes on one screen of the shop. */
export type ScreenChange =
  | Readonly<{ kind: "board"; boardId: string }>
  | Readonly<{ kind: "languages"; languages: readonly string[] }>
  | Readonly<{ kind: "remove" }>;

/** Another board, other languages, or the end of the pairing of a screen. */
export function changeScreen(
  organisationId: string,
  screenId: string,
  change: ScreenChange,
): Promise<BoardChangeEnd> {
  switch (change.kind) {
    case "board":
      return changeBoardRecord(organisationId, "menu_screen.assign", {
        screenId,
        boardId: change.boardId,
      });
    case "languages":
      return changeBoardRecord(organisationId, "menu_screen.languages_set", {
        screenId,
        languages: change.languages,
      });
    default:
      return changeBoardRecord(organisationId, "menu_screen.remove", {
        screenId,
      });
  }
}

/** Pairs the screen that shows `code` with a board: `menu_screen.pair`. */
export function pairScreen(
  organisationId: string,
  screen: Readonly<{ code: string; name: string; boardId: string }>,
): Promise<BoardChangeEnd> {
  return changeBoardRecord(organisationId, "menu_screen.pair", screen);
}

/**
 * The shop's saved menu draft, which names the sections and items, with
 * its languages and translations (Plan 103). One parser serves the Menu
 * items sheet and the boards.
 */
export async function readMenuDraft(
  organisationId: string,
): Promise<Readonly<{ revision: number; draft: MenuDraftSnapshot }> | null> {
  const raw = await controlRead(
    controlPath(organisationId, "collaboration/menu-draft"),
  ).catch(() => null);
  if (
    !isRecord(raw) ||
    !isRecord(raw.value) ||
    !isPositiveInteger(raw.value.revision)
  )
    return null;
  const draft = parseMenuSnapshot(raw.value.draft);
  return draft === null ? null : { revision: raw.value.revision, draft };
}
