import type { MenuScreenSummary } from "@kiji-kinetics/cafe-control-api";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { MenuBoardOrganisationActor } from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import type {
  MenuBoardCommand,
  MenuBoardCommandReply,
} from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import { readMenuScreenFacts } from "./menu-screens";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
} from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import {
  type MenuBoardSocketRoute,
  authorizeMenuBoardSocketRequest,
} from "../admission/menu-boards";

/**
 * The Portal's reads of the menu boards and the screens (Plan 40B phase 1).
 * Each member reads them. Each change of a board or a screen is an operation
 * (FND-12, `server/operations/`).
 *
 *   GET …/menu-boards                       the boards
 *   GET …/menu-boards/facts                 the menu's live facts
 *   GET …/menu-boards/:boardId/socket       the board's shared draft
 *   GET …/menu-boards/:boardId/picture      the draft, for the gallery
 *   GET …/menu-boards/:boardId/comments     comment threads
 *   GET …/menu-boards/:boardId/versions     saved versions
 *   GET …/menu-screens                      the screens
 */
export type MenuBoardControlRoute = Readonly<{
  kind: "menuBoards";
  organisationIdRaw: string;
  target:
    | Readonly<{ kind: "boards" | "facts" | "screens" }>
    | Readonly<{
        kind: "board_picture" | "board_comments" | "board_versions";
        boardId: string;
      }>;
}>;

export function matchMenuBoardControlRoute(
  pathname: string,
): MenuBoardControlRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/(?:(menu-screens)|menu-boards(?:\/(facts)|\/([A-Za-z0-9_-]{1,128})\/(comments|versions|picture))?)$/u.exec(
      pathname,
    );
  if (match === null) return null;
  const organisationIdRaw = decodeURIComponent(match[1] ?? "");
  const boardId = match[4];
  if (boardId === undefined)
    return {
      kind: "menuBoards",
      organisationIdRaw,
      target: {
        kind:
          match[2] !== undefined
            ? "screens"
            : match[3] !== undefined
              ? "facts"
              : "boards",
      },
    };
  return {
    kind: "menuBoards",
    organisationIdRaw,
    target: {
      kind:
        match[5] === "comments"
          ? "board_comments"
          : match[5] === "versions"
            ? "board_versions"
            : "board_picture",
      boardId,
    },
  };
}

export async function handleMenuBoardSocketRoute(
  request: Request,
  env: Env,
  route: MenuBoardSocketRoute,
): Promise<Response> {
  const authorized = await authorizeMenuBoardSocketRequest(request, env, route);
  if (!authorized.ok) return authorized.response;
  try {
    const organisation = await requireActiveOrganisationActor({
      env,
      organisationId: route.organisationId,
      now: Date.now(),
    });
    return organisation.fetch(request);
  } catch {
    return controlError("menu_board_unavailable", 503);
  }
}

export async function handleMenuBoardControlRoute(
  request: Request,
  env: Env,
  route: MenuBoardControlRoute,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const target = route.target;
  switch (target.kind) {
    case "boards": {
      const listed = await command(env, authorized, { kind: "list_boards" });
      return listed.ok
        ? controlJson({
            ok: true,
            boards: listed.value.boards,
            archivedBoards: listed.value.archivedBoards,
          })
        : controlError(listed.error.code, 503);
    }
    case "facts":
      return controlJson({
        ok: true,
        facts: await readMenuScreenFacts(env, authorized.organisationId),
      });
    case "screens": {
      const listed = await command(env, authorized, { kind: "list_screens" });
      return listed.ok
        ? controlJson({ ok: true, screens: listed.value.screens })
        : controlError(listed.error.code, 503);
    }
    // The threads, with the comments that this reader may delete.
    case "board_comments": {
      const read = await command(env, authorized, {
        kind: "list_comments",
        boardId: target.boardId,
        userId: authorized.authenticated.session.userId,
      });
      return read.ok
        ? controlJson({ ok: true, threads: read.value.threads })
        : controlError(read.error.code, boardReadStatus(read.error.code));
    }
    case "board_versions": {
      const read = await command(env, authorized, {
        kind: "list_versions",
        boardId: target.boardId,
      });
      return read.ok
        ? controlJson({ ok: true, versions: read.value.versions })
        : controlError(read.error.code, boardReadStatus(read.error.code));
    }
    // One board's draft for the gallery; an archived board answers too.
    case "board_picture": {
      const read = await command(env, authorized, {
        kind: "board_picture",
        boardId: target.boardId,
      });
      return read.ok
        ? controlJson({ ok: true, picture: read.value })
        : controlError(read.error.code, boardReadStatus(read.error.code));
    }
    default:
      return target satisfies never;
  }
}

function boardReadStatus(code: string): number {
  return code === "menu_board_missing" ? 404 : 503;
}

/** The Organisation's screens for the Devices page, or null if unread. */
export async function readMenuScreenList(
  env: Env,
  organisation: Pick<AuthorizedOrganisationRequest, "organisationId">,
): Promise<readonly MenuScreenSummary[] | null> {
  const listed = await command(env, organisation, { kind: "list_screens" });
  return listed.ok ? listed.value.screens : null;
}

async function command<C extends MenuBoardCommand>(
  env: Env,
  authorized: Pick<AuthorizedOrganisationRequest, "organisationId">,
  input: C,
): Promise<MenuBoardCommandReply<C>> {
  try {
    const organisation =
      await requireActiveOrganisationActor<MenuBoardOrganisationActor>({
        env,
        organisationId: authorized.organisationId,
        now: Date.now(),
      });
    return (await organisation.menuBoardCommand({
      organisationId: authorized.organisationId,
      command: input,
    })) as MenuBoardCommandReply<C>;
  } catch {
    return {
      ok: false,
      error: { code: "organisation_placement_conflict" },
    };
  }
}
