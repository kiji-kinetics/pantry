import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import {
  parseMenuBoardPicture,
  type MenuBoardPicture,
} from "@kiji-kinetics/cafe-control-api";
import { isPositiveInteger, isRecord } from "@kiji-kinetics/std";
import { parseMenuSnapshot } from "@kiji-kinetics/cafe-control-api/portal/content-studio-menu";
import {
  controlMutation,
  controlRead,
  controlRefusal,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";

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
  await controlMutation(
    controlPath(
      organisationId,
      `menu-boards/${encodeURIComponent(boardId)}/archive`,
    ),
    "POST",
    { archived },
    undefined,
    { kind: "prepared", idempotencyKey },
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
