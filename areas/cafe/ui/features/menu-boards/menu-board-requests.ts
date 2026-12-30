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

export type BoardChangeEnd =
  | Readonly<{ ok: true; outcome: Readonly<Record<string, unknown>> }>
  | Readonly<{ ok: false; code: string | null }>;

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

export function createBoard(
  organisationId: string,
  board: Readonly<{ title: string; layout: string; start: string }>,
): Promise<BoardChangeEnd> {
  return changeBoardRecord(organisationId, "menu_board.create", board);
}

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
    commentKey: crypto.randomUUID().replaceAll("-", ""),
  });
}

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

export type ScreenChange =
  | Readonly<{ kind: "board"; boardId: string }>
  | Readonly<{ kind: "languages"; languages: readonly string[] }>
  | Readonly<{ kind: "remove" }>;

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

export function pairScreen(
  organisationId: string,
  screen: Readonly<{ code: string; name: string; boardId: string }>,
): Promise<BoardChangeEnd> {
  return changeBoardRecord(organisationId, "menu_screen.pair", screen);
}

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
