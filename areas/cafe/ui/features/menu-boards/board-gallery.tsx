import React from "react";
import { LayoutGrid, Plus } from "lucide-react";
import type { MenuBoardSummary, MenuScreenFacts } from "@kiji-kinetics/cafe-control-api";
import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import { isRecord } from "@kiji-kinetics/std";
import { Button, ConfirmInPlace, EmptyState, useLatestRead, useMutation } from "@kiji-kinetics/ui/index";
import { boardArchiveRefusal, readBoardPicture, setBoardArchived } from "./menu-board-requests";
import { SAMPLE_PICKUP, ScaledBoard, draftBoardContent } from "./board-view";
import { useShopImages } from "./images-panel";
import { defineMessages } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { MENU_BOARD_MESSAGES } from "./menu-board-messages";
import "./start-board.css";
import "./board-gallery.css";

/**
 * The board gallery (Plan 40B, board removal): every board of the shop on
 * one sheet, each with a small picture, its name and its screens. A press
 * opens a board in the editor. An owner or admin deletes a board that no
 * screen shows, and restores it from "Deleted menus" on the same sheet.
 *
 * "Delete" here is the archive of the server: the board leaves the list, the
 * editor and the screen picker, and nothing is destroyed, so Restore brings
 * it back with its draft, versions, comments and releases.
 */

export type ArchivedBoard = Readonly<{ boardId: string; title: string; archivedAt: number }>;

export function parseArchivedBoards(raw: unknown): readonly ArchivedBoard[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item: unknown) =>
    isRecord(item) && typeof item.boardId === "string" && typeof item.title === "string" &&
      typeof item.archivedAt === "number"
      ? [{ boardId: item.boardId, title: item.title, archivedAt: item.archivedAt }]
      : []);
}

/** The active boards that a shop can have (`BOARD_LIMIT` on the server). */
const BOARD_LIMIT = 12;

const MESSAGES = defineMessages({
  en: {
    onScreenRule:
      "A menu that a screen shows cannot be deleted. Show another menu on that screen first.",
    limit: (limit: number) =>
      `The shop has ${limit} menus. Delete one before you restore another.`,
    role: "Only owners and admins can delete or restore a menu.",
    failed: "The menu could not be changed. Try again.",
    count: (count: number, limit: number) => `${count} of ${limit}`,
    noMenus: "No menus",
    noMenusHint: "Make a menu, or restore one below.",
    open: (title: string) => `Open ${title}`,
    deleteNamed: (title: string) => `Delete ${title}`,
    deleteQuestion: (title: string) => `Delete ${title}?`,
    deleteConsequence: "It moves to Deleted menus. You can restore it.",
    deletedMenus: "Deleted menus",
    deletedOn: (day: string) => `Deleted ${day}`,
    notOnScreen: "Not on a screen",
    onScreens: (count: number) =>
      count === 1 ? "On 1 screen" : `On ${count} screens`,
    notPublished: "Not published",
    publishedOn: (day: string) => `Published ${day}`,
    changedAfter: (day: string) => `Changed after ${day}`,
  },
  ja: {
    onScreenRule:
      "画面に表示中のメニューは削除できません。先にその画面で別のメニューを表示してください。",
    limit: (limit) =>
      `ショップのメニューは${limit}件です。別のメニューを復元する前に、1件削除してください。`,
    role: "メニューを削除・復元できるのはオーナーと管理者だけです。",
    failed: "メニューを変更できませんでした。もう一度お試しください。",
    count: (count, limit) => `${count} / ${limit}`,
    noMenus: "メニューはありません",
    noMenusHint: "メニューを作るか、下の一覧から復元してください。",
    open: (title) => `${title}を開く`,
    deleteNamed: (title) => `${title}を削除`,
    deleteQuestion: (title) => `${title}を削除しますか？`,
    deleteConsequence: "「削除したメニュー」に移動します。あとで復元できます。",
    deletedMenus: "削除したメニュー",
    deletedOn: (day) => `${day}に削除`,
    notOnScreen: "画面に未表示",
    onScreens: (count) => `画面${count}台で表示中`,
    notPublished: "未公開",
    publishedOn: (day) => `${day}に公開`,
    changedAfter: (day) => `${day}の公開後に変更あり`,
  },
});

type Messages = (typeof MESSAGES)["en"];

function refusalMessage(error: unknown, messages: Messages): string {
  const refusal = boardArchiveRefusal(error);
  switch (refusal.code) {
    case "menu_board_on_screen":
      return messages.onScreenRule;
    case "menu_board_limit":
      return messages.limit(BOARD_LIMIT);
    default:
      return refusal.code === "organisation_role_insufficient" || refusal.status === 404 || refusal.status === 403
        ? messages.role
        : messages.failed;
  }
}

export function BoardGallery(props: Readonly<{
  organisationId: string;
  boards: readonly MenuBoardSummary[];
  archived: readonly ArchivedBoard[];
  /** The board that the editor shows under the sheet. */
  openBoardId: string | null;
  menu: MenuDraftSnapshot;
  facts: MenuScreenFacts | null;
  onOpen: (boardId: string) => void;
  onNewBoard: () => void;
  /** Back to the open board, or to the start screen with no board. */
  onClose: () => void;
  /** Reads the boards again after a delete or a restore. */
  onChanged: () => Promise<void>;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(MENU_BOARD_MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  // One write for each board at a time; the boards are read again after it.
  const change = useMutation(
    (archived: boolean, idempotencyKey: string, boardId: string) =>
      setBoardArchived(props.organisationId, boardId, archived, idempotencyKey),
    props.onChanged,
  );
  // Where the shop serves its images, for a board with an image.
  const { mediaBase } = useShopImages(props.organisationId);
  const picture = (boardId: string, revision: number | null): React.ReactNode => <BoardPicture
    key={`${boardId}:${revision ?? "archived"}`}
    organisationId={props.organisationId}
    boardId={boardId}
    menu={props.menu}
    facts={props.facts}
    mediaBase={mediaBase}
  />;
  const alert = (boardId: string): React.ReactNode => {
    const state = change.state(boardId);
    return state.kind === "failed"
      ? <p className="description-draft-error" role="alert">{refusalMessage(state.error, messages)}</p>
      : null;
  };
  return <div className="menu-board-start-layer">
    <section className="menu-board-gallery" aria-label={shared.allMenus}>
      <header>
        <div>
          <h2>{shared.menus}</h2>
          <p>{messages.count(props.boards.length, BOARD_LIMIT)}</p>
        </div>
        <Button variant="primary" onClick={props.onNewBoard}>
          <Plus size={16} aria-hidden="true" />
          {shared.newMenu}
        </Button>
        <Button onClick={props.onClose}>{common.close}</Button>
      </header>
      {props.boards.length === 0 ? <EmptyState
        title={messages.noMenus}
        description={messages.noMenusHint}
        icon={<LayoutGrid size={20} />}
      /> : <ul className="menu-board-gallery-grid" aria-label={shared.menus}>
        {props.boards.map((board) => <li key={board.boardId} data-open={board.boardId === props.openBoardId ? "" : undefined}>
          <button
            type="button"
            className="menu-board-gallery-open"
            aria-label={messages.open(board.title)}
            onClick={props.onOpen.bind(null, board.boardId)}
          >
            {picture(board.boardId, board.documentRevision)}
          </button>
          <div className="menu-board-gallery-name">
            <strong title={board.title}>{board.title}</strong>
            <span data-on-screen={board.screens > 0 ? "" : undefined}>{screenLabel(board.screens, messages)}</span>
          </div>
          <span className="menu-board-gallery-detail">{publicationLabel(board, messages)}</span>
          {board.screens > 0
            ? <Button disabled title={messages.onScreenRule} aria-label={messages.deleteNamed(board.title)}>{shared.delete}</Button>
            : <ConfirmInPlace
              label={shared.delete}
              labelVariant="secondary"
              question={messages.deleteQuestion(board.title)}
              consequence={messages.deleteConsequence}
              confirmLabel={shared.delete}
              busy={change.busy}
              onConfirm={async () => {
                await change.run(board.boardId, true);
              }}
            />}
          {alert(board.boardId)}
        </li>)}
      </ul>}
      {props.boards.some((board) => board.screens > 0) ? <p className="menu-board-gallery-note">{messages.onScreenRule}</p> : null}
      {props.archived.length === 0 ? null : <>
        <h3>{messages.deletedMenus}</h3>
        <ul className="menu-board-gallery-grid" aria-label={messages.deletedMenus} data-deleted="">
          {props.archived.map((board) => <li key={board.boardId}>
            <div className="menu-board-gallery-open">{picture(board.boardId, null)}</div>
            <div className="menu-board-gallery-name">
              <strong title={board.title}>{board.title}</strong>
            </div>
            <span className="menu-board-gallery-detail">{messages.deletedOn(day(board.archivedAt))}</span>
            <Button
              aria-label={shared.restoreNamed(board.title)}
              disabled={change.busy}
              onClick={() => void change.run(board.boardId, false)}
            >
              {shared.restore}
            </Button>
            {alert(board.boardId)}
          </li>)}
        </ul>
      </>}
    </section>
  </div>;
}

function screenLabel(screens: number, messages: Messages): string {
  return screens === 0 ? messages.notOnScreen : messages.onScreens(screens);
}

function publicationLabel(board: MenuBoardSummary, messages: Messages): string {
  if (board.release === null) return messages.notPublished;
  return board.release.documentRevision === board.documentRevision
    ? messages.publishedOn(day(board.release.publishedAt))
    : messages.changedAfter(day(board.release.publishedAt));
}

function day(at: number): string {
  return new Date(at).toLocaleDateString(portalLocale(), { day: "numeric", month: "short" });
}

/** A small picture of a board's draft, as the editor's preview draws it. */
function BoardPicture(props: Readonly<{
  organisationId: string;
  boardId: string;
  menu: MenuDraftSnapshot;
  facts: MenuScreenFacts | null;
  mediaBase: string | null;
}>): React.ReactNode {
  const { organisationId, boardId } = props;
  const read = React.useCallback(
    (signal: AbortSignal) => readBoardPicture(organisationId, boardId, signal),
    [organisationId, boardId],
  );
  const state = useLatestRead(read).read;
  return <span className="menu-board-gallery-picture" data-state={state.kind} aria-hidden="true" inert>
    {state.kind === "ready" ? <ScaledBoard
      content={draftBoardContent(state.value, props.menu, props.mediaBase)}
      facts={{ facts: props.facts, verified: true, pickup: SAMPLE_PICKUP }}
      fill
    /> : null}
  </span>;
}
