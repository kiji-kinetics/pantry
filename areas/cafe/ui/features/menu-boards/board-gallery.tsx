import React from "react";
import { LayoutGrid, Plus } from "lucide-react";
import type { MenuBoardSummary, MenuScreenFacts } from "@purin-labs/cafe-control-api";
import type { MenuDraftSnapshot } from "@purin-labs/menu-draft-crdt";
import { isRecord } from "@purin-labs/std";
import { Button, ConfirmInPlace, EmptyState, useLatestRead, useMutation } from "@purin-labs/ui/index";
import { boardArchiveRefusal, readBoardPicture, setBoardArchived } from "./menu-board-requests";
import { SAMPLE_PICKUP, ScaledBoard, draftBoardContent } from "./board-view";
import { useShopImages } from "./images-panel";
import "./start-board.css";
import "./board-gallery.css";

/**
 * The board gallery (Plan 40B, board removal): every board of the shop on
 * one sheet, each with a small picture, its name and its screens. A press
 * opens a board in the editor. An owner or admin deletes a board that no
 * screen shows, and restores it from "Deleted boards" on the same sheet.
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

const ON_SCREEN_RULE = "A board that a screen shows cannot be deleted. Show another board on that screen first.";

function refusalMessage(error: unknown): string {
  const refusal = boardArchiveRefusal(error);
  switch (refusal.code) {
    case "menu_board_on_screen":
      return ON_SCREEN_RULE;
    case "menu_board_limit":
      return `The shop has ${BOARD_LIMIT} boards. Delete one before you restore another.`;
    default:
      return refusal.code === "organisation_role_insufficient" || refusal.status === 404 || refusal.status === 403
        ? "Only owners and admins can delete or restore a board."
        : "The board could not be changed. Try again.";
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
      ? <p className="description-draft-error" role="alert">{refusalMessage(state.error)}</p>
      : null;
  };
  return <div className="menu-board-start-layer">
    <section className="menu-board-gallery" aria-label="All boards">
      <header>
        <div>
          <h2>Boards</h2>
          <p>{props.boards.length} of {BOARD_LIMIT}</p>
        </div>
        <Button variant="primary" onClick={props.onNewBoard}>
          <Plus size={16} aria-hidden="true" />
          New board
        </Button>
        <Button onClick={props.onClose}>Close</Button>
      </header>
      {props.boards.length === 0 ? <EmptyState
        title="No boards"
        description="Make a board, or restore one below."
        icon={<LayoutGrid size={20} />}
      /> : <ul className="menu-board-gallery-grid" aria-label="Boards">
        {props.boards.map((board) => <li key={board.boardId} data-open={board.boardId === props.openBoardId ? "" : undefined}>
          <button
            type="button"
            className="menu-board-gallery-open"
            aria-label={`Open ${board.title}`}
            onClick={props.onOpen.bind(null, board.boardId)}
          >
            {picture(board.boardId, board.documentRevision)}
          </button>
          <div className="menu-board-gallery-name">
            <strong title={board.title}>{board.title}</strong>
            <span data-on-screen={board.screens > 0 ? "" : undefined}>{screenLabel(board.screens)}</span>
          </div>
          <span className="menu-board-gallery-detail">{publicationLabel(board)}</span>
          {board.screens > 0
            ? <Button disabled title={ON_SCREEN_RULE} aria-label={`Delete ${board.title}`}>Delete</Button>
            : <ConfirmInPlace
              label="Delete"
              labelVariant="secondary"
              question={`Delete ${board.title}?`}
              consequence="It moves to Deleted boards. You can restore it."
              confirmLabel="Delete"
              busy={change.busy}
              onConfirm={async () => {
                await change.run(board.boardId, true);
              }}
            />}
          {alert(board.boardId)}
        </li>)}
      </ul>}
      {props.boards.some((board) => board.screens > 0) ? <p className="menu-board-gallery-note">{ON_SCREEN_RULE}</p> : null}
      {props.archived.length === 0 ? null : <>
        <h3>Deleted boards</h3>
        <ul className="menu-board-gallery-grid" aria-label="Deleted boards" data-deleted="">
          {props.archived.map((board) => <li key={board.boardId}>
            <div className="menu-board-gallery-open">{picture(board.boardId, null)}</div>
            <div className="menu-board-gallery-name">
              <strong title={board.title}>{board.title}</strong>
            </div>
            <span className="menu-board-gallery-detail">Deleted {day(board.archivedAt)}</span>
            <Button
              aria-label={`Restore ${board.title}`}
              disabled={change.busy}
              onClick={() => void change.run(board.boardId, false)}
            >
              Restore
            </Button>
            {alert(board.boardId)}
          </li>)}
        </ul>
      </>}
    </section>
  </div>;
}

function screenLabel(screens: number): string {
  if (screens === 0) return "Not on a screen";
  return screens === 1 ? "On 1 screen" : `On ${screens} screens`;
}

function publicationLabel(board: MenuBoardSummary): string {
  if (board.release === null) return "Not published";
  return board.release.documentRevision === board.documentRevision
    ? `Published ${day(board.release.publishedAt)}`
    : `Changed after ${day(board.release.publishedAt)}`;
}

function day(at: number): string {
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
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
