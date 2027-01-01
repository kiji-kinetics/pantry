import type { OrderQueueChange } from "@kiji-kinetics/control-api";
import type {
  MenuBoardCommentThread,
  MenuBoardVersionSummary,
} from "@kiji-kinetics/control-api";
import type {
  MenuBoardPicture,
  MenuBoardRelease,
  MenuBoardSummary,
  MenuScreenSummary,
} from "@kiji-kinetics/cafe-control-api";
import type {
  MenuBoardLayout,
  MenuBoardStart,
} from "@kiji-kinetics/menu-board-crdt";
import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import type { MenuLanguage } from "@kiji-kinetics/std/language";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { sha256Hex } from "@kiji-kinetics/std";

export type MenuBoardCommand =
  | Readonly<{ kind: "list_boards" }>
  | Readonly<{ kind: "board_picture"; boardId: string }>
  | Readonly<{ kind: "board_on_screens"; boardId: string }>
  | Readonly<{
      kind: "create_board";
      title: string;
      layout: MenuBoardLayout;
      start?: MenuBoardStart;
      key: string;
      userId: UserId;
    }>
  | Readonly<{
      kind: "publish_board";
      boardId: string;
      documentRevision: number;
      expectedReleaseRevision: number | null;
      userId: UserId;
    }>
  | Readonly<{ kind: "list_screens" }>
  | Readonly<{
      kind: "pair_screen";
      screenId: string;
      secret: string;
      name: string;
      boardId: string;
      userId: UserId;
    }>
  | Readonly<{ kind: "assign_screen"; screenId: string; boardId: string }>
  | Readonly<{
      kind: "set_screen_languages";
      screenId: string;
      languages: readonly MenuLanguage[];
    }>
  | Readonly<{ kind: "remove_screen"; screenId: string }>
  | Readonly<{ kind: "screen_feed"; screenId: string; secret: string }>
  | Readonly<{ kind: "published_media"; mediaId: string }>
  | Readonly<{
      kind: "set_board_archived";
      boardId: string;
      archived: boolean;
      userId: UserId;
    }>
  | Readonly<{ kind: "media_on_boards"; mediaId: string }>
  | Readonly<{ kind: "list_comments"; boardId: string; userId: UserId | null }>
  | Readonly<{
      kind: "add_comment";
      boardId: string;
      elementId: string | null;
      threadId: string | null;
      body: string;
      operationId: string;
      userId: UserId;
      agentName: string | null;
    }>
  | Readonly<{
      kind: "resolve_comment";
      boardId: string;
      threadId: string;
      resolved: boolean;
      userId: UserId;
      agentName: string | null;
    }>
  | Readonly<{
      kind: "delete_comment";
      boardId: string;
      commentId: string;
      userId: UserId;
    }>
  | Readonly<{ kind: "list_versions"; boardId: string }>;

export async function menuBoardCommentId(
  userId: UserId,
  operationId: string,
): Promise<string> {
  const digest = await sha256Hex(JSON.stringify([userId, operationId]));
  return `comment_${digest.slice(0, 20)}`;
}

export type MenuBoardOnScreens = Readonly<{
  picture: MenuBoardPicture;
  menu: MenuDraftSnapshot;
  screenLanguages: readonly (readonly MenuLanguage[])[];
}>;

export type MenuBoardVersionsResult = Result<
  Readonly<{ versions: readonly MenuBoardVersionSummary[] }>,
  MenuBoardEditError
>;

export type MenuBoardCommentsResult = Result<
  Readonly<{ threads: readonly MenuBoardCommentThread[] }>,
  MenuBoardEditError
>;

type MenuScreenFeedRead = Readonly<{
  screen: Readonly<{
    screenId: string;
    name: string;
    languages: readonly MenuLanguage[];
  }>;
  release: MenuBoardRelease | null;
}>;

export type MenuBoardCommandResults = Readonly<{
  list_boards: Result<
    Readonly<{
      boards: readonly MenuBoardSummary[];
      archivedBoards: readonly ArchivedMenuBoard[];
    }>,
    never
  >;
  board_picture: Result<
    MenuBoardPicture,
    Readonly<{ code: "menu_board_missing" | "menu_board_unavailable" }>
  >;
  board_on_screens: Result<
    MenuBoardOnScreens,
    Readonly<{ code: "menu_board_missing" | "menu_board_unavailable" }>
  >;
  set_board_archived: MenuBoardArchiveResult;
  media_on_boards: Result<Readonly<{ boards: readonly string[] }>, never>;
  create_board: Result<
    MenuBoardSummary,
    Readonly<{ code: "menu_board_limit" | "menu_board_unavailable" }>
  >;
  publish_board: MenuBoardPublication;
  published_media: Result<Readonly<{ named: boolean }>, never>;
  list_screens: Result<
    Readonly<{ screens: readonly MenuScreenSummary[] }>,
    never
  >;
  pair_screen: Result<
    Readonly<{ screenId: string }>,
    Readonly<{
      code: "menu_board_missing" | "menu_screen_limit" | "menu_screen_exists";
    }>
  >;
  assign_screen: Result<
    Readonly<{ screenId: string }>,
    Readonly<{ code: "menu_board_missing" | "menu_screen_missing" }>
  >;
  remove_screen: Result<
    Readonly<{ screenId: string }>,
    Readonly<{ code: "menu_screen_missing" }>
  >;
  set_screen_languages: Result<
    Readonly<{ screenId: string }>,
    Readonly<{ code: "menu_screen_missing" }>
  >;
  screen_feed: Result<
    MenuScreenFeedRead,
    Readonly<{ code: "menu_screen_refused" }>
  >;
  list_comments: MenuBoardCommentsResult;
  add_comment: MenuBoardCommentsResult;
  resolve_comment: MenuBoardCommentsResult;
  delete_comment: MenuBoardCommentsResult;
  list_versions: MenuBoardVersionsResult;
}>;

export type MenuBoardCommandResult<C extends MenuBoardCommand> =
  MenuBoardCommandResults[C["kind"]];

export type MenuBoardCommandReply<C extends MenuBoardCommand> =
  | MenuBoardCommandResult<C>
  | Result<never, Readonly<{ code: "organisation_placement_conflict" }>>;

export type MenuBoardCommentError = Readonly<{
  code:
    | "menu_board_comment_missing"
    | "menu_board_comment_limit"
    | "menu_board_comment_invalid"
    | "menu_board_comment_not_author";
}>;

export type MenuBoardEditError = Readonly<{
  code:
    | "menu_board_missing"
    | "menu_board_unavailable"
    | "menu_board_element_missing"
    | "menu_board_page_missing"
    | "menu_board_text_changed"
    | "menu_board_edit_invalid"
    | MenuBoardCommentError["code"]
    | "menu_board_version_missing"
    | "menu_board_version_invalid"
    | "menu_board_language_missing"
    | "organisation_placement_conflict"
    | "access_revoked"
    | "room_full"
    | "stored_access_ended";
  current?: string;
}>;

export type ArchivedMenuBoard = Readonly<{
  boardId: string;
  title: string;
  archivedAt: number;
}>;

export type MenuBoardPublication = Result<
  Readonly<{ release: MenuBoardRelease; replayed: boolean }>,
  | Readonly<{ code: "menu_board_missing" | "menu_board_unavailable" }>
  | Readonly<{ code: "menu_board_changed"; documentRevision: number }>
  | Readonly<{
      code: "menu_board_release_conflict";
      releaseRevision: number | null;
    }>
  | Readonly<{ code: "menu_board_empty" | "menu_board_unplaced" }>
  | Readonly<{ code: "menu_board_media_unavailable" }>
  | Readonly<{
      code: "menu_board_binding_missing";
      elementIds: readonly string[];
    }>
>;

export type MenuBoardArchiveResult = Result<
  Readonly<{
    boardId: string;
    archived: boolean;
    boards: number;
    archivedBoards: readonly ArchivedMenuBoard[];
  }>,
  Readonly<
    | { code: "menu_board_missing" | "menu_board_limit"; screens?: never }
    | { code: "menu_board_on_screen"; screens: number }
  >
>;

export interface OrganisationMenuBoardRpc {
  menuBoardCommand(
    input: Readonly<{
      organisationId: OrganisationId;
      command: MenuBoardCommand;
    }>,
  ): Promise<MenuBoardCommandReply<MenuBoardCommand>>;
  signalMenuScreens(
    input: Readonly<{
      organisationId: OrganisationId;
      orderQueue?: OrderQueueChange;
    }>,
  ): Promise<number>;
  signalOrderQueue(
    input: Readonly<{
      organisationId: OrganisationId;
      change: OrderQueueChange;
    }>,
  ): Promise<number>;
}

export type MenuBoardOrganisationActor = PlacedActorRpc &
  OrganisationMenuBoardRpc;
