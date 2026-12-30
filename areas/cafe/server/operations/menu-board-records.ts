import {
  menuBoardCommentId,
  type ArchivedMenuBoard,
  type MenuBoardEditError,
} from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { MenuBoardSummary } from "@kiji-kinetics/cafe-control-api";
import {
  DEFAULT_COLLABORATION_AGENT_NAME,
  resolveCanvasCollaborationAgent,
} from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { MenuBoardCommentThread } from "@kiji-kinetics/control-api";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  MENU_BOARD_LAYOUTS,
  MENU_BOARD_STARTS,
  isMenuBoardText,
  menuBoardStartFits,
  type MenuBoardLayout,
} from "@kiji-kinetics/menu-board-crdt";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import { Type } from "typebox";
import { BOARD_LIMIT as BOARD_LIMIT_COUNT } from "../actors/menu-boards";
import { boardCommand } from "./menu-boards";

/**
 * A menu board as a record (CAFE-01), as operations (FND-12): a new board, its
 * archive, and the comments on its elements. A comment changes no draft, no
 * release and no screen. `menu_board.edit` changes the draft of a board.
 */

const RECORD_ID = "^[A-Za-z0-9_:-]{1,128}$";
const COMMENT_KEY = "^[A-Za-z0-9_-]{1,64}$";
const COMMENT_TEXT_LIMIT = 1000;

const boardId = Type.String({ pattern: RECORD_ID });

const LABELS = {
  board: { en: "Menu board", ja: "メニューボード" },
  layout: { en: "Layout", ja: "レイアウト" },
  start: { en: "Starts from", ja: "開始内容" },
  deleted: { en: "Deleted", ja: "削除" },
  comment: { en: "Comment", ja: "コメント" },
  resolved: { en: "Resolved", ja: "解決済み" },
  replies: { en: "Replies that go too", ja: "同時に消える返信" },
} as const satisfies Readonly<Record<string, Words>>;

const YES: Words = { en: "yes", ja: "はい" };
const NO: Words = { en: "no", ja: "いいえ" };

const BOARD_MISSING = {
  status: 404,
  words: { en: "No such menu board.", ja: "そのメニューボードはありません。" },
  agent: "Call menu_board_read with boardId null for the boards.",
} as const;

const BOARD_LIMIT = {
  status: 409,
  words: {
    en: "The shop has the highest number of menu boards. Delete one first.",
    ja: "メニューボードの数が上限に達しています。先に1つ削除してください。",
  },
  agent: "Tell the person. Do not call the tool again in this turn.",
} as const;

const COMMENT_MISSING = {
  status: 404,
  words: { en: "No such comment.", ja: "そのコメントはありません。" },
  agent: "Call menu_board_read for the comment threads of the board.",
} as const;

type Boards = Readonly<{
  boards: readonly MenuBoardSummary[];
  archivedBoards: readonly ArchivedMenuBoard[];
}>;

/** The boards of now. An error: a card with no read shows nothing. */
async function readBoards(context: OperationCardContext<Env>): Promise<Boards> {
  const listed = await boardCommand(context, { kind: "list_boards" });
  if (!listed.ok) throw new Error(listed.error.code);
  return listed.value;
}

// The title of a board is text of a person, so it is the value of the line.
function boardFact(title: string): OperationFact {
  return { label: LABELS.board, before: null, after: title, written: true };
}

type Created = Readonly<{
  boardId: string;
  layout: MenuBoardLayout;
  documentRevision: number;
}>;

export const menuBoardCreate = defineOperation({
  id: "menu_board.create",
  title: { en: "Make a menu board", ja: "メニューボードを作成" },
  description:
    "Make a new menu board for the shop's screens, as a person does with New menu on the Menu Designer page. Give title (the board's name), layout and start. " +
    "layout: three_columns, two_columns or pickup_board for a landscape TV; portrait_list or portrait_pickup for a portrait TV; tablet_two_columns for a tablet; canvas_landscape, canvas_portrait or canvas_tablet for a free canvas in that shape. " +
    "start: template fills the layout from the shop's menu (sections, a featured item, the order QR code). blank is an empty free canvas. A designed menu is a free canvas with a style and an item row, filled from the menu with one band of product photos for each section: poster (each photo on a white card with the name and price), catalogue (each photo over a thin rule, with a number, the name and the description) or gallery (the section's name at the left, each photo on a grey ground with its name and description). price_list sets the sections in columns, each item with a small round photo, as a printed café menu. leaflet shows the first half of the sections in bands of round photos and the others as short lists. night_market shows the order codes and the QR code. Every start except template needs a canvas_* layout. " +
    "The board starts as a draft: screens show it only when a person publishes it. The result holds its boardId; read it with menu_board_read, and look at it with menu_board_screenshot before you tell the person that it is ready.",
  input: Type.Object(
    {
      title: Type.String(textLimit({ minLength: 1, maxLength: 280 })),
      layout: Type.Unsafe<MenuBoardLayout>({
        type: "string",
        enum: Object.keys(MENU_BOARD_LAYOUTS),
      }),
      start: oneOf(MENU_BOARD_STARTS),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      boardId,
      layout: Type.Unsafe<MenuBoardLayout>({
        type: "string",
        enum: Object.keys(MENU_BOARD_LAYOUTS),
      }),
      documentRevision: Type.Integer({ minimum: 1 }),
    },
    { additionalProperties: false },
  ),
  check: ({ title, layout, start }) =>
    title.trim().length === 0 || !isMenuBoardText(title)
      ? "menu_board_title_invalid"
      : menuBoardStartFits(start, layout)
        ? null
        : "menu_board_start_unfit",
  refusals: {
    menu_board_title_invalid: {
      status: 422,
      words: {
        en: "A board needs a name of 1 to 280 characters.",
        ja: "ボード名は1〜280文字で入力してください。",
      },
    },
    menu_board_start_unfit: {
      status: 422,
      words: {
        en: "This start needs a free canvas.",
        ja: "この開始内容にはフリーキャンバスが必要です。",
      },
      agent:
        "blank and the designed menus need a canvas_* layout. Use start template with a fixed layout.",
    },
    menu_board_limit: BOARD_LIMIT,
  },
  subject: () => ({ type: "menu_board", id: null }),
  authority: {
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
    role: "operator",
    readRole: "viewer",
  },
  // The name goes on a board that each member reads.
  content: {
    scope: "cafe:menu-boards",
    reaches: "organisation",
    readers: "every_member",
  },
  // No step takes a board away again: an archive keeps it among the deleted.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "menu_board_read",
  card: async (
    context: OperationCardContext<Env>,
    { title, layout, start },
  ): Promise<OperationCard<"menu_board_limit">> => {
    const { boards } = await readBoards(context);
    // The same number as the room: a board of this call is not there yet.
    if (boards.length >= BOARD_LIMIT_COUNT)
      return refused("menu_board_limit");
    return {
      kind: "card",
      facts: [
        boardFact(title.trim()),
        { label: LABELS.layout, before: null, after: layout },
        { label: LABELS.start, before: null, after: start },
      ],
    };
  },
  say: {
    en: () => "The menu board is made. It is a draft.",
    ja: () => "メニューボードを作成しました。まだ下書きです。",
  },
  run: async (
    context: OperationContext<Env>,
    { title, layout, start },
  ): Promise<OperationRun<Created, "menu_board_limit">> => {
    const created = await boardCommand(context, {
      kind: "create_board",
      title: title.trim(),
      layout,
      start,
      key: `${context.scope.organisationId}:${context.key}`,
      userId: context.actor.member.userId,
    });
    if (created.ok) {
      const { boardId: id, documentRevision } = created.value;
      return {
        kind: "done",
        outcome: { boardId: id, layout: created.value.layout, documentRevision },
      };
    }
    return created.error.code === "menu_board_limit"
      ? refused("menu_board_limit")
      : { kind: "unavailable" };
  },
});

type ArchiveRefusal =
  | "menu_board_missing"
  | "menu_board_on_screen"
  | "menu_board_limit";

export const menuBoardArchive = defineOperation({
  id: "menu_board.archive",
  title: { en: "Delete or restore a menu board", ja: "メニューボードを削除・復元" },
  description:
    "Archive a menu board, or restore an archived board, as an owner or admin does with Delete and Restore in the gallery (All menus). The Portal names an archive Delete and an archived board a deleted menu: use this tool when a person asks to delete a menu or a board. Give boardId and archived: true to archive, false to restore. " +
    "An archived board leaves the board list and the screen picker, and its images stop being public; its draft, versions, comments and releases stay, so a restore brings it back as it was. " +
    "A board that a screen shows cannot be archived: the person first shows another board on that screen. menu_board_read with boardId null lists the boards and the archived boards.",
  input: Type.Object(
    { boardId, archived: Type.Boolean() },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      boardId,
      archived: Type.Boolean(),
      /** False: the board had this state already. */
      changed: Type.Boolean(),
      /** The active boards after the change. */
      boards: Type.Integer({ minimum: 0 }),
    },
    { additionalProperties: false },
  ),
  refusals: {
    menu_board_missing: BOARD_MISSING,
    menu_board_on_screen: {
      status: 409,
      words: {
        en: "A screen shows this board. Show another board on that screen first.",
        ja: "このボードを表示している画面があります。先にその画面で別のボードを表示してください。",
      },
      agent:
        "screens is the number of screens. menu_screen_assign shows another board on a screen.",
    },
    menu_board_limit: BOARD_LIMIT,
  },
  subject: ({ boardId: id }) => ({ type: "menu_board", id }),
  authority: {
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
    role: "admin",
    readRole: "viewer",
  },
  // An id and a state: the input holds no text.
  content: {
    scope: "cafe:menu-boards",
    reaches: "organisation",
    readers: "asker",
  },
  // The images of the board stop being public, and its editors lose the room.
  level: 2,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "menu_board.archive",
    // A call that changed nothing has nothing to take back.
    input: ({ boardId: id, archived }, { changed }) => ({
      boardId: id,
      archived: changed ? !archived : archived,
    }),
  },
  readBack: "menu_board_read",
  card: async (
    context: OperationCardContext<Env>,
    { boardId: id, archived },
  ): Promise<OperationCard<ArchiveRefusal>> => {
    const { boards, archivedBoards } = await readBoards(context);
    const active = boards.find((each) => each.boardId === id);
    const gone = archivedBoards.find((each) => each.boardId === id);
    const title = active?.title ?? gone?.title;
    if (title === undefined) return refused("menu_board_missing");
    if (archived && active !== undefined && active.screens > 0)
      return refused("menu_board_on_screen", { screens: active.screens });
    if (!archived && gone !== undefined && boards.length >= BOARD_LIMIT_COUNT)
      return refused("menu_board_limit");
    return {
      kind: "card",
      facts: [
        boardFact(title),
        {
          label: LABELS.deleted,
          before: gone === undefined ? NO : YES,
          after: archived ? YES : NO,
        },
      ],
    };
  },
  say: {
    en: ({ archived, changed }) =>
      archived
        ? changed
          ? "The menu board is deleted. A restore brings it back."
          : "The menu board was deleted already."
        : changed
          ? "The menu board is back."
          : "The menu board was not deleted.",
    ja: ({ archived, changed }) =>
      archived
        ? changed
          ? "メニューボードを削除しました。復元できます。"
          : "メニューボードはすでに削除されています。"
        : changed
          ? "メニューボードを復元しました。"
          : "メニューボードは削除されていません。",
  },
  run: async (
    context: OperationContext<Env>,
    { boardId: id, archived },
  ): Promise<
    OperationRun<
      Readonly<{
        boardId: string;
        archived: boolean;
        changed: boolean;
        boards: number;
      }>,
      ArchiveRefusal
    >
  > => {
    const before = await boardCommand(context, { kind: "list_boards" });
    if (!before.ok) return { kind: "unavailable" };
    const was = before.value.archivedBoards.some((each) => each.boardId === id);
    const changed = await boardCommand(context, {
      kind: "set_board_archived",
      boardId: id,
      archived,
      userId: context.actor.member.userId,
    });
    if (changed.ok)
      return {
        kind: "done",
        outcome: {
          boardId: id,
          archived,
          changed: was !== archived,
          boards: changed.value.boards,
        },
      };
    switch (changed.error.code) {
      case "menu_board_on_screen":
        return refused("menu_board_on_screen", {
          screens: changed.error.screens,
        });
      case "menu_board_missing":
      case "menu_board_limit":
        return refused(changed.error.code);
      default:
        return { kind: "unavailable" };
    }
  },
});

type CommentRefusal =
  | "menu_board_missing"
  | "menu_board_element_missing"
  | "menu_board_comment_missing"
  | "menu_board_comment_invalid"
  | "menu_board_comment_limit"
  | "menu_board_comment_not_author"
  | "menu_board_access_ended";

/** The answers of the comment store that each comment operation has. */
function commentRefusal(
  code: MenuBoardEditError["code"],
): OperationRefused<CommentRefusal> | Readonly<{ kind: "unavailable" }> {
  switch (code) {
    case "menu_board_missing":
    case "menu_board_element_missing":
    case "menu_board_comment_missing":
    case "menu_board_comment_invalid":
    case "menu_board_comment_limit":
    case "menu_board_comment_not_author":
      return refused(code);
    case "access_revoked":
      return refused("menu_board_access_ended");
    default:
      return { kind: "unavailable" };
  }
}

const COMMENT_REFUSALS = {
  menu_board_missing: BOARD_MISSING,
  menu_board_element_missing: {
    status: 422,
    words: {
      en: "That element is not on the board now.",
      ja: "その要素は現在ボードにありません。",
    },
    agent: "Call menu_board_read for the elements of the board.",
  },
  menu_board_comment_missing: COMMENT_MISSING,
  menu_board_comment_invalid: {
    status: 422,
    words: {
      en: "A comment needs 1 to 1000 characters.",
      ja: "コメントは1〜1000文字で入力してください。",
    },
  },
  menu_board_comment_limit: {
    status: 409,
    words: {
      en: "The board has the highest number of comments. Delete or resolve some first.",
      ja: "このボードのコメント数が上限に達しています。",
    },
  },
  menu_board_comment_not_author: {
    status: 409,
    words: {
      en: "Only the person who wrote a comment deletes it.",
      ja: "コメントを削除できるのは、書いた本人だけです。",
    },
    agent: "Tell the person. menu_board_comment_resolve closes the thread.",
  },
  menu_board_access_ended: {
    status: 409,
    words: {
      en: "You can no longer change this menu board.",
      ja: "このメニューボードを変更できなくなりました。",
    },
  },
} as const;

/** What each change of a comment has: an operator of the board makes it. */
const COMMENT_STEP = {
  refusals: COMMENT_REFUSALS,
  subject: ({ boardId: id }: Readonly<{ boardId: string }>) => ({
    type: "menu_board",
    id,
  }),
  authority: {
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
    role: "operator",
    readRole: "viewer",
  },
} as const;

/** The input of a step that names a comment: ids and a state, and no text. */
const COMMENT_IDS = {
  scope: "menu-board:comments",
  reaches: "organisation",
  readers: "asker",
} as const;

/** The threads of a board, as the person who acts reads them. */
async function readThreads(
  context: OperationCardContext<Env>,
  id: string,
): Promise<
  | Readonly<{ kind: "threads"; threads: readonly MenuBoardCommentThread[] }>
  | OperationRefused<CommentRefusal>
  | Readonly<{ kind: "unavailable" }>
> {
  const { actor } = context;
  const listed = await boardCommand(context, {
    kind: "list_comments",
    boardId: id,
    // A run with no person reads the threads as nobody's own.
    userId: actor.kind === "person" ? actor.member.userId : null,
  });
  return listed.ok
    ? { kind: "threads", threads: listed.value.threads }
    : commentRefusal(listed.error.code);
}

/** The thread that an id names: its own id, or the id of one of its comments. */
function threadOf(
  threads: readonly MenuBoardCommentThread[],
  commentId: string,
): MenuBoardCommentThread | undefined {
  return threads.find(
    (thread) =>
      thread.threadId === commentId ||
      thread.comments.some((comment) => comment.commentId === commentId),
  );
}

/** A card has a refusal or its facts: a read that failed is thrown. */
function cardRefusal<Refusal extends string>(
  answer: OperationRefused<Refusal> | Readonly<{ kind: "unavailable" }>,
): OperationRefused<Refusal> {
  if (answer.kind === "unavailable")
    throw new Error("The comments of the menu board could not be read");
  return answer;
}

/** The name of the agent that writes for the person, or null for a person. */
async function agentName(
  context: OperationContext<Env>,
): Promise<string | null> {
  if (context.actor.through !== "agent") return null;
  return context.agent === undefined
    ? DEFAULT_COLLABORATION_AGENT_NAME
    : (await resolveCanvasCollaborationAgent(context.scope, context.agent))
        .displayName;
}

type CommentInput = Readonly<{
  boardId: string;
  elementId: string | null;
  commentId: string | null;
  text: string;
  commentKey: string | null;
}>;

/**
 * The id that one comment of one person has. A page gives the key of its
 * form. With none, the key is the comment itself: the same words of the same
 * person at the same place are one comment.
 */
async function commentIdOf(
  userId: UserId,
  input: CommentInput,
): Promise<Readonly<{ operationId: string; commentId: string }>> {
  const operationId =
    input.commentKey ??
    (
      await sha256Hex(
        canonicalJson([
          input.boardId,
          input.elementId,
          input.commentId,
          input.text,
        ]),
      )
    ).slice(0, 40);
  return {
    operationId,
    commentId: await menuBoardCommentId(userId, operationId),
  };
}

export const menuBoardCommentAdd = defineOperation({
  id: "menu_board_comment.add",
  title: { en: "Comment on a menu board", ja: "メニューボードにコメント" },
  description:
    "Comment on an element of a menu board, or reply to a comment, where the people who edit the board see it. menu_board_read lists each board's comment threads: threadId, the elementId that the thread is pinned to, whether that element is still on the board, and each comment with its author. " +
    "For a new thread, give boardId, elementId and text, and commentId null. For a reply, give boardId, commentId (a threadId or any comment id of the thread) and text, and elementId null. commentKey: null. Text is at most 1000 characters. A reply opens a resolved thread again. " +
    "A comment never changes the board: to do what a comment asks, call menu_board_edit, then reply and resolve the thread with menu_board_comment_resolve.",
  input: Type.Object(
    {
      boardId,
      elementId: orNull(Type.String({ pattern: RECORD_ID })),
      commentId: orNull(Type.String({ pattern: RECORD_ID })),
      text: Type.String(
        textLimit({ minLength: 1, maxLength: COMMENT_TEXT_LIMIT }),
      ),
      // The Comments panel gives the key of its form, so that a second press sends one comment.
      commentKey: orNull(Type.String({ pattern: COMMENT_KEY })),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      boardId,
      commentId: Type.String({ pattern: RECORD_ID }),
      threadId: Type.String({ pattern: RECORD_ID }),
      /** False: the board had this comment already. */
      added: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  check: ({ elementId, commentId, text }) =>
    (elementId === null) === (commentId === null) || text.trim().length === 0
      ? "menu_board_comment_invalid"
      : null,
  ...COMMENT_STEP,
  // The words go beside a board that each member reads.
  content: {
    scope: "menu-board:comments",
    reaches: "organisation",
    readers: "every_member",
  },
  // A note beside the draft. The delete of that comment takes it away again.
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "menu_board_comment.delete",
    input: ({ boardId: id }, { commentId }) => ({ boardId: id, commentId }),
  },
  readBack: "menu_board_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<CommentRefusal>> => {
    const read = await readThreads(context, input.boardId);
    if (read.kind !== "threads") return cardRefusal(read);
    if (
      input.commentId !== null &&
      threadOf(read.threads, input.commentId) === undefined
    )
      return refused("menu_board_comment_missing");
    return {
      kind: "card",
      facts: [
        { label: LABELS.comment, before: null, after: input.text, written: true },
      ],
    };
  },
  say: {
    en: ({ added }) =>
      added ? "The comment is on the board." : "The board had this comment already.",
    ja: ({ added }) =>
      added ? "コメントを追加しました。" : "このコメントはすでにあります。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<
      Readonly<{
        boardId: string;
        commentId: string;
        threadId: string;
        added: boolean;
      }>,
      CommentRefusal
    >
  > => {
    const { userId } = context.actor.member;
    const read = await readThreads(context, input.boardId);
    if (read.kind !== "threads") return read;
    const replied =
      input.commentId === null ? null : threadOf(read.threads, input.commentId);
    if (replied === undefined) return refused("menu_board_comment_missing");
    const { operationId, commentId } = await commentIdOf(userId, input);
    const had = threadOf(read.threads, commentId) !== undefined;
    const added = await boardCommand(context, {
      kind: "add_comment",
      boardId: input.boardId,
      elementId: input.elementId,
      threadId: replied?.threadId ?? null,
      body: input.text,
      operationId,
      userId,
      agentName: await agentName(context),
    });
    if (!added.ok) return commentRefusal(added.error.code);
    const thread = threadOf(added.value.threads, commentId);
    // The store has the comment, and its read does not show it: not known.
    if (thread === undefined)
      throw new Error("The menu board did not confirm the comment");
    return {
      kind: "done",
      outcome: {
        boardId: input.boardId,
        commentId,
        threadId: thread.threadId,
        added: !had,
      },
    };
  },
});

export const menuBoardCommentResolve = defineOperation({
  id: "menu_board_comment.resolve",
  title: {
    en: "Resolve a comment thread of a menu board",
    ja: "メニューボードのコメントを解決",
  },
  description:
    "Resolve a comment thread of a menu board, or open it again. Give boardId, commentId (a threadId or any comment id of the thread, from menu_board_read) and resolved: true to resolve, false to open it again. " +
    "Resolve a thread after you did what its comment asks, or when the person says that it is done.",
  input: Type.Object(
    {
      boardId,
      commentId: Type.String({ pattern: RECORD_ID }),
      resolved: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      boardId,
      threadId: Type.String({ pattern: RECORD_ID }),
      resolved: Type.Boolean(),
      /** False: the thread had this state already. */
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  ...COMMENT_STEP,
  content: COMMENT_IDS,
  // The other state takes it back.
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "menu_board_comment.resolve",
    input: ({ boardId: id }, { threadId, resolved, changed }) => ({
      boardId: id,
      commentId: threadId,
      resolved: changed ? !resolved : resolved,
    }),
  },
  readBack: "menu_board_read",
  card: async (
    context: OperationCardContext<Env>,
    { boardId: id, commentId, resolved },
  ): Promise<OperationCard<CommentRefusal>> => {
    const read = await readThreads(context, id);
    if (read.kind !== "threads") return cardRefusal(read);
    const thread = threadOf(read.threads, commentId);
    const first = thread?.comments[0];
    if (thread === undefined || first === undefined)
      return refused("menu_board_comment_missing");
    return {
      kind: "card",
      facts: [
        { label: LABELS.comment, before: null, after: first.body, written: true },
        {
          label: LABELS.resolved,
          before: thread.resolvedAt === null ? NO : YES,
          after: resolved ? YES : NO,
        },
      ],
    };
  },
  say: {
    en: ({ resolved, changed }) =>
      resolved
        ? changed
          ? "The thread is resolved."
          : "The thread was resolved already."
        : changed
          ? "The thread is open again."
          : "The thread was open already.",
    ja: ({ resolved, changed }) =>
      resolved
        ? changed
          ? "コメントを解決済みにしました。"
          : "コメントはすでに解決済みです。"
        : changed
          ? "コメントを未解決に戻しました。"
          : "コメントは未解決のままです。",
  },
  run: async (
    context: OperationContext<Env>,
    { boardId: id, commentId, resolved },
  ): Promise<
    OperationRun<
      Readonly<{
        boardId: string;
        threadId: string;
        resolved: boolean;
        changed: boolean;
      }>,
      CommentRefusal
    >
  > => {
    const read = await readThreads(context, id);
    if (read.kind !== "threads") return read;
    const thread = threadOf(read.threads, commentId);
    if (thread === undefined) return refused("menu_board_comment_missing");
    const done = await boardCommand(context, {
      kind: "resolve_comment",
      boardId: id,
      threadId: thread.threadId,
      resolved,
      userId: context.actor.member.userId,
      agentName: await agentName(context),
    });
    if (!done.ok) return commentRefusal(done.error.code);
    return {
      kind: "done",
      outcome: {
        boardId: id,
        threadId: thread.threadId,
        resolved,
        changed: (thread.resolvedAt !== null) !== resolved,
      },
    };
  },
});

export const menuBoardCommentDelete = defineOperation({
  id: "menu_board_comment.delete",
  title: {
    en: "Delete a comment of a menu board",
    ja: "メニューボードのコメントを削除",
  },
  description:
    "Delete one comment of a menu board. Give boardId and commentId from menu_board_read. Only the person who wrote a comment deletes it; that person also deletes a comment that you wrote for them. " +
    "The first comment of a thread takes the whole thread with it, also the replies of other people. To close a thread and keep it, call menu_board_comment_resolve.",
  input: Type.Object(
    { boardId, commentId: Type.String({ pattern: RECORD_ID }) },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      boardId,
      commentId: Type.String({ pattern: RECORD_ID }),
      /** False: the board had no such comment. */
      deleted: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  ...COMMENT_STEP,
  content: COMMENT_IDS,
  // The words are gone, and the replies of a thread with them.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "menu_board_read",
  card: async (
    context: OperationCardContext<Env>,
    { boardId: id, commentId },
  ): Promise<OperationCard<CommentRefusal>> => {
    const read = await readThreads(context, id);
    if (read.kind !== "threads") return cardRefusal(read);
    const thread = threadOf(read.threads, commentId);
    const comment = thread?.comments.find(
      (each) => each.commentId === commentId,
    );
    if (thread === undefined || comment === undefined)
      return refused("menu_board_comment_missing");
    if (!comment.mine) return refused("menu_board_comment_not_author");
    const replies = thread.threadId === commentId ? thread.comments.length - 1 : 0;
    return {
      kind: "card",
      facts: [
        { label: LABELS.comment, before: comment.body, after: null, written: true },
        ...(replies > 0
          ? [{ label: LABELS.replies, before: null, after: String(replies) }]
          : []),
      ],
    };
  },
  say: {
    en: ({ deleted }) =>
      deleted ? "The comment is deleted." : "The board has no such comment.",
    ja: ({ deleted }) =>
      deleted ? "コメントを削除しました。" : "そのコメントはありません。",
  },
  run: async (
    context: OperationContext<Env>,
    { boardId: id, commentId },
  ): Promise<
    OperationRun<
      Readonly<{ boardId: string; commentId: string; deleted: boolean }>,
      CommentRefusal
    >
  > => {
    const deleted = await boardCommand(context, {
      kind: "delete_comment",
      boardId: id,
      commentId,
      userId: context.actor.member.userId,
    });
    if (deleted.ok)
      return { kind: "done", outcome: { boardId: id, commentId, deleted: true } };
    // A second run finds the comment gone: the first run deleted it.
    if (deleted.error.code === "menu_board_comment_missing")
      return { kind: "done", outcome: { boardId: id, commentId, deleted: false } };
    return commentRefusal(deleted.error.code);
  },
});
