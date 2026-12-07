import React from "react";
import { LayoutGrid, Plus } from "lucide-react";
import type { MenuBoardSummary, MenuScreenFacts } from "@kiji-kinetics/cafe-control-api";
import { MENU_BOARD_LAYOUTS } from "@kiji-kinetics/menu-board-crdt/board";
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
import { SHOP_PLACES, SHOP_PLACE_MESSAGES, ShopPlaceStage, type ShopPlace } from "./shop-floor";
import "./start-board.css";
import "./board-gallery.css";

/**
 * The home of Menu Designer (Plan 40B, board removal): every design of the
 * shop on one sheet. It shows when no board is open, and over an open board
 * when the address names the gallery. Each board has a picture, its name,
 * its screens and its publication, and a press opens it in the editor. The
 * QR order page is a design too: its card opens its step of the start. Below
 * the designs, each place of the shop starts a new design. An owner or admin
 * deletes a board that no screen shows, and restores it from "Deleted menus"
 * on the same sheet.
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
    yourDesigns: "Your designs",
    lead: "Open a design to change it. Each one shows your live menu and prices.",
    newDesign: "New design",
    startNew: "Start a new design",
    startNewLead: "Choose the place where customers see it.",
    filters: "Kinds of design",
    all: "All",
    kinds: { menu: "Menu screens", pickup: "Pickup screens", order: "Order page" },
    kind: { menu: "Menu screen", pickup: "Pickup screen" },
    orderPageOn: "On",
    orderPageOff: "No order page yet",
    onScreenRule:
      "A menu that a screen shows cannot be deleted. Show another menu on that screen first.",
    limit: (limit: number) =>
      `The shop has ${limit} menus. Delete one before you restore another.`,
    role: "Only owners and admins can delete or restore a menu.",
    failed: "The menu could not be changed. Try again.",
    count: (count: number, limit: number) => `${count} of ${limit} menus`,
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
    yourDesigns: "デザイン一覧",
    lead: "デザインを開いて変更します。どのデザインにも現在のメニューと価格が表示されます。",
    newDesign: "新しいデザイン",
    startNew: "新しいデザインを始める",
    startNewLead: "お客様が見る場所を選びます。",
    filters: "デザインの種類",
    all: "すべて",
    kinds: { menu: "メニュー画面", pickup: "受け取り画面", order: "注文ページ" },
    kind: { menu: "メニュー画面", pickup: "受け取り画面" },
    orderPageOn: "公開中",
    orderPageOff: "注文ページはまだありません",
    onScreenRule:
      "画面に表示中のメニューは削除できません。先にその画面で別のメニューを表示してください。",
    limit: (limit) =>
      `ショップのメニューは${limit}件です。別のメニューを復元する前に、1件削除してください。`,
    role: "メニューを削除・復元できるのはオーナーと管理者だけです。",
    failed: "メニューを変更できませんでした。もう一度お試しください。",
    count: (count, limit) => `メニュー ${count} / ${limit}`,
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

/** A kind of design, for the filter: a board for a menu or for pickup codes, or the order page. */
type DesignKind = "menu" | "pickup" | "order";

function boardKind(board: MenuBoardSummary): "menu" | "pickup" {
  return board.layout === "pickup_board" || board.layout === "portrait_pickup" ? "pickup" : "menu";
}

export function BoardGallery(props: Readonly<{
  organisationId: string;
  boards: readonly MenuBoardSummary[];
  archived: readonly ArchivedBoard[];
  /** The board that the editor shows under the sheet. */
  openBoardId: string | null;
  menu: MenuDraftSnapshot;
  facts: MenuScreenFacts | null;
  /** The buttons that open the Menu Designer sheets: the sheet covers the board list. */
  menuLinks?: React.ReactNode;
  onOpen: (boardId: string) => void;
  /** Starts a new design: at the shop floor, or at the step of a place. */
  onNewDesign: (place: ShopPlace | null) => void;
  /** Back to the open board, or to the start with no board; null when the home is the page. */
  onClose: (() => void) | null;
  /** Reads the boards again after a delete or a restore. */
  onChanged: () => Promise<void>;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(MENU_BOARD_MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  const places = useMessages(SHOP_PLACE_MESSAGES);
  const [filter, setFilter] = React.useState<DesignKind | null>(null);
  const kinds = new Set(props.boards.map(boardKind));
  // The filter helps only a shop with both kinds of board.
  const filters: readonly DesignKind[] = kinds.size > 1 ? ["menu", "pickup", "order"] : [];
  const shown = props.boards.filter((board) => filter === null || boardKind(board) === filter);
  const orderUrl = props.facts?.orderUrl ?? null;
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
    <section className="menu-board-gallery" aria-label={messages.yourDesigns}>
      <header>
        <div>
          <h2>{messages.yourDesigns}</h2>
          <p>{messages.lead}</p>
        </div>
        {props.menuLinks === undefined ? null : <div className="menu-board-start-tabs">{props.menuLinks}</div>}
        <Button variant="primary" onClick={() => props.onNewDesign(null)}>
          <Plus size={16} aria-hidden="true" />
          {messages.newDesign}
        </Button>
        {props.onClose === null ? null : <Button onClick={props.onClose}>{common.close}</Button>}
      </header>
      <div className="menu-board-gallery-bar">
        <span>{messages.count(props.boards.length, BOARD_LIMIT)}</span>
        {filters.length === 0 ? null : <div className="menu-board-gallery-filters" role="group" aria-label={messages.filters}>
          <button type="button" aria-pressed={filter === null} onClick={() => setFilter(null)}>{messages.all}</button>
          {filters.map((kind) => <button key={kind} type="button" aria-pressed={filter === kind} onClick={() => setFilter(kind)}>
            {messages.kinds[kind]}
          </button>)}
        </div>}
      </div>
      {props.boards.length === 0 ? <EmptyState
        title={messages.noMenus}
        description={messages.noMenusHint}
        icon={<LayoutGrid size={20} />}
      /> : <ul className="menu-board-gallery-grid" aria-label={shared.menus}>
        {shown.map((board) => <li key={board.boardId} data-board="" data-open={board.boardId === props.openBoardId ? "" : undefined}>
          <button
            type="button"
            className="menu-board-gallery-open"
            data-shape={MENU_BOARD_LAYOUTS[board.layout].shape}
            aria-label={messages.open(board.title)}
            onClick={props.onOpen.bind(null, board.boardId)}
          >
            {picture(board.boardId, board.documentRevision)}
          </button>
          <div className="menu-board-gallery-name">
            <strong title={board.title}>{board.title}</strong>
            <span data-on-screen={board.screens > 0 ? "" : undefined}>{screenLabel(board.screens, messages)}</span>
          </div>
          <span className="menu-board-gallery-detail" data-state={publicationState(board)}>
            {messages.kind[boardKind(board)]} · {publicationLabel(board, messages)}
          </span>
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
        {filter === null || filter === "order" ? <li>
          <button
            type="button"
            className="menu-board-gallery-open"
            aria-label={messages.open(places.places.qr.name)}
            onClick={() => props.onNewDesign("qr")}
          >
            <ShopPlaceStage place="qr" menu={props.menu} facts={props.facts} thumb />
          </button>
          <div className="menu-board-gallery-name">
            <strong>{places.places.qr.name}</strong>
            <span>{places.places.qr.where}</span>
          </div>
          <span className="menu-board-gallery-detail" data-state={orderUrl === null ? "draft" : "published"}>
            {messages.kinds.order} · {orderUrl === null ? messages.orderPageOff : messages.orderPageOn}
          </span>
        </li> : null}
      </ul>}
      {props.boards.some((board) => board.screens > 0) ? <p className="menu-board-gallery-note">{messages.onScreenRule}</p> : null}
      {props.archived.length === 0 ? null : <>
        <h3>{messages.deletedMenus}</h3>
        <ul className="menu-board-gallery-grid" aria-label={messages.deletedMenus} data-deleted="">
          {props.archived.map((board) => <li key={board.boardId} data-board="">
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
      <section className="menu-board-gallery-new" aria-label={messages.startNew}>
        <div>
          <h3>{messages.startNew}</h3>
          <p>{messages.startNewLead}</p>
        </div>
        <div className="menu-board-gallery-places">
          {SHOP_PLACES.map((place) => <button key={place} type="button" onClick={() => props.onNewDesign(place)}>
            <ShopPlaceStage place={place} menu={props.menu} facts={props.facts} thumb />
            <span>
              <strong>{places.places[place].name}</strong>
              <span>{places.places[place].where}</span>
            </span>
          </button>)}
        </div>
      </section>
    </section>
  </div>;
}

/** Whether the screens show the board's newest draft, an older one, or none. */
function publicationState(board: MenuBoardSummary): "published" | "changed" | "draft" {
  if (board.release === null) return "draft";
  return board.release.documentRevision === board.documentRevision ? "published" : "changed";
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
