import { useSurfacePlace, useSurfaceRecord } from "@kiji-kinetics/ui/features/surface-observation";
import React from "react";
import { useChatAgentRequest } from "@kiji-kinetics/collaboration/portal/agent-request";
import { History, LayoutGrid, Plus, Redo2, Undo2 } from "lucide-react";
import {
  parseMenuBoardSummaries,
  parseMenuScreenFacts,
  type MenuBoardSummary,
  type MenuScreenFacts,
} from "@kiji-kinetics/cafe-control-api";
import {
  MENU_BOARD_DEFAULT_CONSTRAINTS,
  MENU_BOARD_ITEM_ROWS,
  MENU_BOARD_LAYOUTS,
  MENU_BOARD_PRODUCT_LOOKS,
  MENU_BOARD_SCREEN_SIZES,
  MENU_BOARD_TEXT_LIMIT,
  menuBoardCanvasRects,
  type MenuBoardElement,
  type MenuBoardFrameId,
  type MenuBoardFramePlacement,
  type MenuBoardLayout,
  type MenuBoardPlacement,
  type MenuBoardProductLook,
  type MenuBoardRect,
  type MenuBoardStyle,
} from "@kiji-kinetics/menu-board-crdt/board";
import { MENU_BOARD_ONE_PAGE, menuBoardElementPageId, menuBoardPagedContent } from "@kiji-kinetics/menu-board-crdt/pages";
import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import { isPositiveInteger, isRecord } from "@kiji-kinetics/std";
import { Select } from "@kiji-kinetics/ui/select";
import { MenuBoardClient, type MenuBoardFailureReason, type MenuBoardView } from "./board-client";
import { SAMPLE_PICKUP, ScaledBoard, draftBoardContent } from "./board-view";
import { BoardStylePanel } from "./board-style-panel";
import { BoardHistoryPanel } from "./board-history";
import { BoardPageViewSource } from "./board-page-view-source";
import { PromptEdit } from "./prompt-edit";
import { BoardCommentList, CommentPins, ElementComments, useBoardComments, type BoardComments } from "./board-comments";
import { CanvasEditor, CanvasPlacementFields, participantColor, unstackPlacements } from "./canvas-editor";
import { boardPageContent } from "./board-tap";
import { ElementPageFields, PageNotice, PageStrip, boardOnPage, elementOnPage } from "./board-pages";
import { CanvasViewport } from "@kiji-kinetics/ui/canvas-viewport";
import { useDesignTools } from "./design-tools";
import { StartBoard } from "./start-board";
import type { ShopPlace } from "./shop-floor";
import { BoardGallery, parseArchivedBoards, type ArchivedBoard } from "./board-gallery";
import { CanvasConsole, CanvasMenu } from "./canvas-chrome";
import { useCanvasChrome } from "@kiji-kinetics/ui/console-tools";
import { createPortal } from "react-dom";
import { PRODUCT_DRAG_TYPE, ProductsPanel, useMenuDraftAdder, type BoardProduct } from "./products-panel";
import { IMAGE_DRAG_TYPE, ImagesPanel, imageElement, parseShopImage, useShopImages, type ShopImage } from "./images-panel";
import { StackChildFields, StackFields } from "./stack-fields";
import { restack, toCanvas, toFrames, toShape } from "./canvas-geometry";
import { controlAnswer, controlRead } from "@kiji-kinetics/control/portal/control-client";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { readMenuDraft } from "./menu-board-requests";
import { defineMessages, type MenuLanguage } from "@kiji-kinetics/std/language";
import { localizeBoardContent } from "./board-languages";
import { BoardLanguageSwitch, TranslationField, shownLanguage } from "./board-language-fields";
import { useMessages } from "@kiji-kinetics/ui/language";
import { MENU_BOARD_MESSAGES } from "./menu-board-messages";
import { CAFE_MESSAGES, type CafeMessages } from "../cafe-messages";
import "./menu-boards.css";
import "./board-workspace.css";

type BoardsState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; boards: readonly MenuBoardSummary[]; archived: readonly ArchivedBoard[] }>
  | Readonly<{ kind: "failed" }>;

const MESSAGES = defineMessages({
  en: {
    layouts: {
      three_columns: "Three columns · landscape TV",
      two_columns: "Two columns · landscape TV",
      portrait_list: "List · portrait TV",
      pickup_board: "Pickup codes · landscape TV",
      tablet_two_columns: "Two columns · tablet",
      portrait_pickup: "Pickup codes · portrait TV",
      canvas_landscape: "Free canvas · landscape TV",
      canvas_portrait: "Free canvas · portrait TV",
      canvas_tablet: "Free canvas · tablet",
    } satisfies Record<MenuBoardLayout, string>,
    pickupStages: {
      preparing: "Orders that staff prepare",
      ready: "Orders ready to collect",
    },
    frames: {
      header: "Header",
      column_1: "Column 1",
      column_2: "Column 2",
      column_3: "Column 3",
      footer: "Footer",
      canvas: "Canvas",
      stack: "In a stack",
    } satisfies Record<MenuBoardFrameId | "stack", string>,
    screens: (count: number) => (count === 1 ? "1 screen" : `${count} screens`),
    menusNotLoaded: "The menus could not be loaded. Reload the page.",
    menusAndLayers: "Menus and layers",
    menuList: "Menu list",
    layersAndProducts: "Layers and products",
    notAdded: (name: string) =>
      `${name} could not be added to Menu items. Add it there, then try again.`,
    menuTools: "Menu tools",
    layout: "Layout",
    add: "Add",
    addElement: "Add an element…",
    undoRedo: "Undo and redo",
    undo: "Undo",
    redo: "Redo",
    inspector: "Inspector",
    people: (others: number) =>
      others === 0
        ? "Only you on this menu"
        : `${others + 1} people on this menu`,
    versionHistory: "Version history",
    publishing: "Publishing…",
    publish: "Publish",
    publishTo: (screens: string) => `Publish to ${screens}`,
    notPublished: "Not published yet.",
    publishedRevision: (revision: number, changed: boolean) =>
      `Published revision ${revision}${changed ? " · changes not published" : ""}.`,
    chooseScreen: "Choose a screen",
    unplaced: (count: number) =>
      count === 1
        ? "One element has no place in this layout."
        : `${count} elements have no place in this layout.`,
    moveBeforePublish: "Move them before you publish.",
    placeOnCanvas: "Place on the canvas",
    moveToFirstColumn: "Move to the first column",
    published: (revision: number) =>
      `Published revision ${revision}. Screens change within a few seconds.`,
    readOnly: "You can see this menu. Staff, admins and owners can change it.",
    cornerNames: { square: "Square", rounded: "Rounded", round: "Round" },
    looks: {
      card: "Card",
      row: "Row",
      tile: "Tile",
      price: "Big price",
      story: "Photo panel",
    } satisfies Record<MenuBoardProductLook, string>,
    selected: (element: string) => `Selected ${element.toLowerCase()}`,
    smallLineAbove: "Small line above",
    title: "Title",
    lineOnRight: "Line on the right",
    noteUnderTitle: "Note under the title",
    menuDefault: (row: string) => `The menu’s default (${row.toLowerCase()})`,
    sectionNote:
      "Items, prices and sold-out marks come from the published Menu items. A list that is too long for its box gets a smaller text, and then shows no descriptions. Make the box larger to show them.",
    look: "Look",
    item: "Item",
    label: "Label",
    note: "Note",
    priceNote:
      "The price comes from the shop. A new price goes to the owner for approval.",
    fit: "Fit",
    fill: "Fill",
    fitInside: "Fit inside",
    opacity: "Opacity",
    corners: "Corners",
    useAsBackground: "Use as background",
    altText: "What the image shows",
    altTextNote:
      "Screens read this text aloud for people who cannot see the image.",
    detail: "Detail",
    storyNote:
      "On a tablet, a tap on an item of the page shows that item here.",
    contentsNote:
      "It shows each page of the menu. On a tablet, a tap opens the page. With a sliding menu, it shows the sections.",
    stripNote:
      "It shows each section of Menu items, side by side. On a tablet, people slide it. The title and the detail stand beside the order code at the end.",
    showSection: "Show here",
    shows: "Shows",
    pickupNote:
      "The screen shows the shop's live order codes. These codes are examples.",
    place: "Place",
    bringToFront: "Bring to front",
    sendToBack: "Send to back",
    moveUp: "Move up",
    moveDown: "Move down",
    removeElement: "Remove this element",
    publishFailure: {
      unreadable: "The menu could not be read. Try again.",
      role: "Only staff, admins and owners can publish a menu.",
      changed:
        "Someone else changed the menu. Check the preview, then publish again.",
      conflict:
        "Someone changed or published the menu at the same time. Check the preview, then publish again.",
      unplaced: "Move the elements that have no place, then publish.",
      empty: "Add at least one element to each page, then publish.",
      binding:
        "An element names a section or an item that is no longer in Menu items. Choose another one, then publish.",
      failed: "The menu could not be published. Try again.",
    },
    connecting: "Connecting…",
    reconnecting: "Reconnecting…",
    failure: {
      access_ended: CAFE_MESSAGES.en.sharedMenu.accessEnded,
      not_applied:
        "That change could not be applied. Refresh the menu and try again.",
      room_full: CAFE_MESSAGES.en.sharedMenu.roomFull,
      unavailable: "The shared menu is temporarily unavailable.",
      not_synced: CAFE_MESSAGES.en.sharedMenu.notSynced,
    } satisfies Record<MenuBoardFailureReason, string>,
  },
  ja: {
    layouts: {
      three_columns: "3列 · 横向きTV",
      two_columns: "2列 · 横向きTV",
      portrait_list: "リスト · 縦向きTV",
      pickup_board: "受け取り番号 · 横向きTV",
      tablet_two_columns: "2列 · タブレット",
      portrait_pickup: "受け取り番号 · 縦向きTV",
      canvas_landscape: "自由キャンバス · 横向きTV",
      canvas_portrait: "自由キャンバス · 縦向きTV",
      canvas_tablet: "自由キャンバス · タブレット",
    },
    pickupStages: {
      preparing: "準備中の注文",
      ready: "お渡し待ちの注文",
    },
    frames: {
      header: "ヘッダー",
      column_1: "1列目",
      column_2: "2列目",
      column_3: "3列目",
      footer: "フッター",
      canvas: "キャンバス",
      stack: "スタック内",
    },
    screens: (count) => `画面${count}台`,
    menusNotLoaded:
      "メニューを読み込めませんでした。ページを再読み込みしてください。",
    menusAndLayers: "メニューとレイヤー",
    menuList: "メニュー一覧",
    layersAndProducts: "レイヤーと商品",
    notAdded: (name) =>
      `${name}をメニュー項目に追加できませんでした。メニュー項目で追加してから、もう一度お試しください。`,
    menuTools: "メニューのツール",
    layout: "レイアウト",
    add: "追加",
    addElement: "要素を追加…",
    undoRedo: "元に戻す・やり直す",
    undo: "元に戻す",
    redo: "やり直す",
    inspector: "インスペクター",
    people: (others) =>
      others === 0
        ? "このメニューにいるのはあなただけです"
        : `このメニューに${others + 1}人`,
    versionHistory: "版の履歴",
    publishing: "公開中…",
    publish: "公開",
    publishTo: (screens) => `${screens}に公開`,
    notPublished: "まだ公開していません。",
    publishedRevision: (revision, changed) =>
      `版${revision}を公開済み${changed ? " · 未公開の変更あり" : ""}。`,
    chooseScreen: "画面を選ぶ",
    unplaced: (count) =>
      `このレイアウトに配置できない要素が${count}件あります。`,
    moveBeforePublish: "公開する前に移動してください。",
    placeOnCanvas: "キャンバスに配置",
    moveToFirstColumn: "1列目に移動",
    published: (revision) =>
      `版${revision}を公開しました。数秒以内に画面が切り替わります。`,
    readOnly:
      "このメニューは閲覧のみできます。変更できるのはスタッフ、管理者、オーナーです。",
    cornerNames: { square: "四角", rounded: "角丸", round: "丸" },
    looks: {
      card: "カード",
      row: "行",
      tile: "タイル",
      price: "大きな価格",
      story: "写真パネル",
    },
    selected: (element) => `選択中の${element}`,
    smallLineAbove: "上の小さな行",
    title: "タイトル",
    lineOnRight: "右側の行",
    noteUnderTitle: "タイトルの下の注記",
    menuDefault: (row) => `メニューの既定（${row}）`,
    sectionNote:
      "商品、価格、売り切れ表示は、公開済みのメニュー項目から取得します。枠に入りきらない長いリストは、まず文字が小さくなり、次に説明文が表示されなくなります。説明文を表示するには、枠を大きくしてください。",
    look: "見た目",
    item: "商品",
    label: "ラベル",
    note: "注記",
    priceNote:
      "価格はショップから取得します。新しい価格はオーナーの承認に回ります。",
    fit: "合わせ方",
    fill: "全体に広げる",
    fitInside: "枠内に収める",
    opacity: "不透明度",
    corners: "角",
    useAsBackground: "背景にする",
    altText: "画像の内容",
    altTextNote: "画像が見えない人のために、画面がこのテキストを読み上げます。",
    detail: "詳細",
    storyNote:
      "タブレットでは、ページの商品をタップすると、ここにその商品が表示されます。",
    contentsNote:
      "メニューの各ページを表示します。タブレットでは、タップでページが開きます。横に動くメニューでは、セクションを表示します。",
    stripNote:
      "メニュー項目のすべてのセクションを横に並べます。タブレットでは、指で横に動かします。タイトルと詳細は、最後の注文コードの横に表示されます。",
    showSection: "ここに表示",
    shows: "表示する内容",
    pickupNote:
      "画面にはショップの最新の受け取り番号が表示されます。ここにある番号は例です。",
    place: "配置",
    bringToFront: "最前面へ",
    sendToBack: "最背面へ",
    moveUp: "上へ",
    moveDown: "下へ",
    removeElement: "この要素を削除",
    publishFailure: {
      unreadable: "メニューを読み込めませんでした。もう一度お試しください。",
      role: "メニューを公開できるのはスタッフ、管理者、オーナーだけです。",
      changed:
        "ほかの人がメニューを変更しました。プレビューを確認してから、もう一度公開してください。",
      conflict:
        "ほかの人が同時にメニューを変更または公開しました。プレビューを確認してから、もう一度公開してください。",
      unplaced: "配置できない要素を移動してから、公開してください。",
      empty: "各ページに要素を1つ以上追加してから、公開してください。",
      binding:
        "メニュー項目にないセクションまたは商品を指定している要素があります。別のものを選んでから、公開してください。",
      failed: "メニューを公開できませんでした。もう一度お試しください。",
    },
    connecting: "接続中…",
    reconnecting: "再接続中…",
    failure: {
      access_ended: CAFE_MESSAGES.ja.sharedMenu.accessEnded,
      not_applied:
        "その変更を適用できませんでした。メニューを再読み込みして、もう一度お試しください。",
      room_full: CAFE_MESSAGES.ja.sharedMenu.roomFull,
      unavailable: "共有メニューは一時的に利用できません。",
      not_synced: CAFE_MESSAGES.ja.sharedMenu.notSynced,
    },
  },
});

type Messages = (typeof MESSAGES)["en"];

type PublishFailure = keyof Messages["publishFailure"];

type PublishState =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "publishing" }>
  | Readonly<{ kind: "published"; releaseRevision: number }>
  | Readonly<{ kind: "failed"; reason: PublishFailure }>;

const EMPTY_MENU: MenuDraftSnapshot = { title: "Café menu", sections: [], items: [] };

export function MenuBoardsPanel(props: Readonly<{
  organisationId: string;
  menuLinks?: React.ReactNode;
  sheet?: React.ReactNode;
  boardId: string | null;
  onBoard: (boardId: string | null) => void;
  gallery: boolean;
  onGallery: (shown: boolean) => void;
  onScreens?: () => void;
  onMenuItems?: () => void;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(MENU_BOARD_MESSAGES);
  const sheetOpen = props.sheet !== undefined && props.sheet !== null;
  const [boards, setBoards] = React.useState<BoardsState>({ kind: "loading" });
  const selected = props.boardId;
  const setSelected = props.onBoard;
  const [menu, setMenu] = React.useState<MenuDraftSnapshot>(EMPTY_MENU);
  const [facts, setFacts] = React.useState<MenuScreenFacts | null>(null);
  const [creating, setCreating] = React.useState<Readonly<{ place: ShopPlace | null }> | null>(null);
  const { gallery, onGallery: setGallery } = props;
  const [layersHost, setLayersHost] = React.useState<HTMLElement | null>(null);
  const addToMenu = useMenuDraftAdder(props.organisationId, setMenu);
  const reload = React.useCallback(async () => {
    setBoards(await readBoards(props.organisationId));
  }, [props.organisationId]);
  React.useEffect(() => {
    let current = true;
    void reload();
    void readMenuDraft(props.organisationId).then((draft) => {
      if (current && draft !== null) setMenu(draft.draft);
    });
    void readFacts(props.organisationId).then((read) => {
      if (current) setFacts(read);
    });
    return () => {
      current = false;
    };
  }, [props.organisationId, reload, sheetOpen]);
  const list = boards.kind === "ready" ? boards.boards : [];
  const board = list.find((candidate) => candidate.boardId === selected) ?? null;
  useSurfaceRecord(
    "menus",
    board === null
      ? null
      : { kind: "menu_board", id: board.boardId, label: board.title },
  );
  const archived = boards.kind === "ready" ? boards.archived : [];
  const starting = creating !== null || (!gallery && boards.kind === "ready" && list.length === 0);
  const home = boards.kind === "ready" && !starting && (gallery || board === null);
  const openGallery = (): void => {
    setCreating(null);
    setGallery(true);
  };
  const startBoard = (place: ShopPlace | null = null): void => setCreating({ place });
  const chrome = useCanvasChrome();
  return <section className="menu-board-workspace" data-canvas-workspace="" aria-label={shared.menus} data-canvas-chrome={chrome === null ? undefined : ""}><div className="menu-board-workspace-body">
    {chrome === null ? null : <CanvasMenu chrome={chrome} title={board?.title ?? null} onNewBoard={() => startBoard()} onAllBoards={openGallery} />}
    {chrome === null ? null : <CanvasConsole chrome={chrome} />}
    <aside className="menu-board-panel menu-board-panel-start" data-canvas-start="" aria-label={messages.menusAndLayers}>
      {starting || home ? null : props.menuLinks}
      <section className="menu-board-panel-section menu-boards-list" aria-label={messages.menuList}>
        <header>
          <h3>{shared.menus}</h3>
          <button
            type="button"
            className="menu-board-text-button"
            aria-expanded={creating !== null}
            onClick={() => (creating === null ? startBoard() : setCreating(null))}
          >
            <Plus size={14} aria-hidden="true" />
            {shared.newMenu}
          </button>
        </header>
        {boards.kind === "failed" ? <p className="description-draft-error" role="alert">
          {messages.menusNotLoaded}
        </p> : null}
        {list.length > 0 ? <div className="menu-boards-chips" role="group" aria-label={shared.menus}>
          {list.map((summary) => <button
            key={summary.boardId}
            type="button"
            aria-pressed={summary.boardId === selected}
            onClick={setSelected.bind(null, summary.boardId)}
          >
            {summary.title}
            <span>{messages.screens(summary.screens)}</span>
          </button>)}
        </div> : null}
        {list.length === 0 ? null : <button type="button" className="menu-board-text-button menu-boards-all" onClick={openGallery}>
          <LayoutGrid size={14} aria-hidden="true" />
          {shared.allMenus}
        </button>}
      </section>
      <div className="menu-board-layers-host" ref={setLayersHost} />
    </aside>
    {starting ? <StartBoard
      key={creating?.place ?? "floor"}
      organisationId={props.organisationId}
      initialPlace={creating?.place ?? null}
      menuLinks={props.menuLinks}
      {...(props.onMenuItems === undefined ? {} : { onMenuItems: props.onMenuItems })}
      onCancel={list.length === 0 ? null : () => setCreating(null)}
      menu={menu}
      facts={facts}
      screens={list.reduce((total, summary) => total + summary.screens, 0)}
      deleted={list.length === 0 && archived.length > 0 ? { count: archived.length, open: openGallery } : null}
      onCreated={async (boardId) => {
        await reload();
        setCreating(null);
        setSelected(boardId);
      }}
    /> : null}
    {home ? <BoardGallery
      organisationId={props.organisationId}
      boards={list}
      archived={archived}
      openBoardId={board?.boardId ?? null}
      menu={menu}
      facts={facts}
      menuLinks={props.menuLinks}
      onOpen={setSelected}
      onNewDesign={startBoard}
      onClose={gallery ? () => setGallery(false) : null}
      onChanged={reload}
    /> : null}
    {board === null ? <div className="pantry-canvas-viewport pantry-canvas-viewport-empty" /> : <BoardEditor
      key={board.boardId}
      organisationId={props.organisationId}
      summary={board}
      menu={menu}
      facts={facts}
      layersHost={layersHost}
      addToMenu={addToMenu}
      onPublished={reload}
      {...(props.onScreens === undefined ? {} : { onScreens: props.onScreens })}
    />}
    {props.sheet}
  </div></section>;
}

const INITIAL_VIEW: MenuBoardView = {
  kind: "connecting",
  board: { title: "", layout: "three_columns", style: {}, pages: MENU_BOARD_ONE_PAGE, elements: [], unplaced: [] },
  participants: [],
  agents: [],
  access: "read",
  documentRevision: null,
  changedSinceRevision: false,
  notice: null,
};

function BoardEditor(props: Readonly<{
  organisationId: string;
  summary: MenuBoardSummary;
  menu: MenuDraftSnapshot;
  facts: MenuScreenFacts | null;
  layersHost: HTMLElement | null;
  addToMenu: (product: Readonly<{ productId: string; name: string }>) => Promise<string | null>;
  onPublished: () => Promise<void>;
  onScreens?: () => void;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(MENU_BOARD_MESSAGES);
  const cafe = useMessages(CAFE_MESSAGES);
  const surface = React.useRef<HTMLDivElement>(null);
  const agentRequest = useChatAgentRequest();
  const [toolsHost, setToolsHost] = React.useState<HTMLElement | null>(null);
  const [shapeHost, setShapeHost] = React.useState<HTMLElement | null>(null);
  const [designTools, setDesignTools] = useDesignTools();
  const [layersSlot, setLayersSlot] = React.useState<HTMLElement | null>(null);
  const [leftTab, setLeftTab] = React.useState<"layers" | "products" | "images">("layers");
  const shopImages = useShopImages(props.organisationId);
  const [productError, setProductError] = React.useState<string | null>(null);
  const client = React.useRef<MenuBoardClient | null>(null);
  const [view, setView] = React.useState<MenuBoardView>(INITIAL_VIEW);
  const [selection, setSelection] = React.useState<readonly string[]>([]);
  const [showing, setShowing] = React.useState<MenuLanguage | null>(null);
  const language = shownLanguage(props.menu, showing);
  const languageSwitch = <BoardLanguageSwitch menu={props.menu} showing={showing} onShow={setShowing} />;
  const selected = selection.length === 1 ? (selection[0] ?? null) : null;
  const [publish, setPublish] = React.useState<PublishState>({ kind: "idle" });
  const preview = React.useRef<HTMLDivElement>(null);
  const boardArea = React.useRef<HTMLDivElement>(null);
  const comments = useBoardComments(props.organisationId, props.summary.boardId);
  const [historyOpen, setHistoryOpen] = React.useState(false);
  useSurfacePlace({ page: "menus", selected: selection });
  const pageView = React.useMemo(() => new BoardPageViewSource(), []);
  React.useEffect(() => {
    pageView.register();
    return () => pageView.unregister();
  }, [pageView]);
  React.useEffect(() => {
    if (surface.current === null) return;
    const connected = new MenuBoardClient(props.organisationId, props.summary.boardId, surface.current, setView);
    client.current = connected;
    return () => {
      client.current = null;
      connected.dispose();
    };
  }, [props.organisationId, props.summary.boardId]);
  const [pageId, setPageId] = React.useState<string | null>(null);
  const shown = boardOnPage(view.board, pageId);
  const board = shown?.board ?? view.board;
  const page = shown?.page ?? MENU_BOARD_ONE_PAGE[0];
  const [stripSectionId, setStripSectionId] = React.useState<string | undefined>(undefined);
  pageView.snapshot = {
    organisationId: props.organisationId,
    boardId: props.summary.boardId,
    board: view.board,
    pageId: page?.id ?? null,
    selection,
    names: MENU_BOARD_MESSAGES.en.elementNames,
  };
  const editable = view.access === "edit" && view.kind !== "failed";
  const selectedElements = selection.flatMap((id) => {
    const found = [...board.elements, ...board.unplaced].find((candidate) => candidate.id === id);
    return found === undefined ? [] : [found];
  });
  const prompt = selectedElements.length === 0 ? null : <PromptEdit
    key={selection.join(",")}
    organisationId={props.organisationId}
    board={board}
    selection={selectedElements}
    agents={view.agents}
    editable={editable}
    client={client}
  />;
  const element = board.elements.find((candidate) => candidate.id === selected) ??
    board.unplaced.find((candidate) => candidate.id === selected) ?? null;
  const selectMany = (elementIds: readonly string[]): void => {
    setSelection(elementIds);
    const first = elementIds[0];
    client.current?.select(first === undefined ? null : { kind: "element", elementId: first });
  };
  const select = (elementId: string | null): void => selectMany(elementId === null ? [] : [elementId]);
  const onPage = <Element extends MenuBoardElement>(added: Element): Element =>
    page === undefined ? added : elementOnPage(page, added);
  const showPage = (next: string): void => {
    select(null);
    setPageId(next);
  };
  const openElement = (elementId: string): void => {
    const found = [...view.board.elements, ...view.board.unplaced].find((candidate) => candidate.id === elementId);
    if (found !== undefined) setPageId(menuBoardElementPageId(found));
    select(elementId);
  };
  const canvas = MENU_BOARD_LAYOUTS[board.layout].canvas;
  const changeLayout = (layout: MenuBoardLayout): void => {
    const target = MENU_BOARD_LAYOUTS[layout];
    const all = [...view.board.elements, ...view.board.unplaced];
    if (layout === board.layout) return;
    if (target.canvas && canvas) client.current?.arrangeLayout(layout, toShape(all, board.layout, layout));
    else if (target.canvas) {
      const measured = measureElements(preview.current, MENU_BOARD_SCREEN_SIZES[MENU_BOARD_LAYOUTS[board.layout].shape].width);
      const size = MENU_BOARD_SCREEN_SIZES[MENU_BOARD_LAYOUTS[board.layout].shape];
      client.current?.arrangeLayout(layout, view.board.pages.flatMap((each) => {
        const own = boardOnPage(view.board, each.id)?.board;
        return own === undefined || each.id === page?.id
          ? []
          : toCanvas([...own.elements, ...own.unplaced.filter((loose) => !board.unplaced.includes(loose))], measured, size, layout);
      }).concat(toCanvas([...board.elements, ...board.unplaced], measured, size, layout)));
    } else if (canvas) {
      const size = MENU_BOARD_SCREEN_SIZES[MENU_BOARD_LAYOUTS[board.layout].shape];
      const rects = menuBoardCanvasRects(all, size, size);
      const stacks = all.filter((candidate) => candidate.kind === "stack").map((candidate) => candidate.id);
      const out = new Map(stacks.flatMap((stackId) => unstackPlacements(all, stackId, rects))
        .map((entry) => [entry.elementId, entry.placement] as const));
      const flat = all
        .filter((candidate) => candidate.kind !== "stack")
        .map((candidate) => ({ ...candidate, placement: out.get(candidate.id) ?? candidate.placement }) as MenuBoardElement);
      client.current?.arrangeLayout(layout, toFrames(flat, size, layout), stacks);
    }
    else client.current?.setLayout(layout);
  };
  const release = props.summary.release;
  const changed = release === null || view.documentRevision === null ||
    view.documentRevision !== release.documentRevision || view.changedSinceRevision || view.kind === "syncing";
  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (!editable || isTypingTarget(event.target)) return;
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    if (!mod || (key !== "z" && key !== "y")) return;
    event.preventDefault();
    if (key === "y" || event.shiftKey) client.current?.redo();
    else client.current?.undo();
  };
  const addProduct = async (product: BoardProduct, point: Readonly<{ x: number; y: number }> | null): Promise<void> => {
    setProductError(null);
    const itemId = product.kind === "item"
      ? product.itemId
      : await props.addToMenu({ productId: product.productId, name: product.name });
    if (itemId === null) {
      setProductError(messages.notAdded(product.name));
      return;
    }
    const added = onPage(productElement(board, itemId, point));
    client.current?.addElement(added);
    select(added.id);
  };
  const addImage = (image: ShopImage, point: Readonly<{ x: number; y: number }> | null): void => {
    if (!canvas) return;
    const added = onPage(imageElement(board, image, point));
    client.current?.addElement(added);
    select(added.id);
  };
  const productDrop = {
    accepts: (event: React.DragEvent) => editable && (event.dataTransfer.types.includes(PRODUCT_DRAG_TYPE) ||
      (canvas && event.dataTransfer.types.includes(IMAGE_DRAG_TYPE))),
    onDrop: (event: React.DragEvent) => {
      const frame = boardArea.current?.querySelector<HTMLElement>(".menu-board-frame")?.getBoundingClientRect();
      const size = MENU_BOARD_SCREEN_SIZES[MENU_BOARD_LAYOUTS[board.layout].shape];
      const point = frame === undefined || frame.width === 0
        ? null
        : { x: ((event.clientX - frame.left) / frame.width) * size.width, y: ((event.clientY - frame.top) / frame.height) * size.height };
      const image = parseShopImage(event.dataTransfer.getData(IMAGE_DRAG_TYPE));
      if (image !== null) {
        addImage(image, point);
        return;
      }
      const product = parseBoardProduct(event.dataTransfer.getData(PRODUCT_DRAG_TYPE));
      if (product !== null) void addProduct(product, point);
    },
  };
  const left = props.layersHost === null ? null : createPortal(<div className="menu-board-left">
    <div className="menu-board-left-tabs" role="tablist" aria-label={messages.layersAndProducts}>
      {canvas ? <button type="button" role="tab" aria-selected={leftTab === "layers"} onClick={() => setLeftTab("layers")}>{shared.layers}</button> : null}
      <button type="button" role="tab" aria-selected={leftTab === "products" || !canvas} onClick={() => setLeftTab("products")}>{shared.products}</button>
      {canvas ? <button type="button" role="tab" aria-selected={leftTab === "images"} onClick={() => setLeftTab("images")}>{shared.images}</button> : null}
    </div>
    <div className="menu-board-left-slot" ref={setLayersSlot} hidden={!canvas || leftTab !== "layers"} />
    {canvas && leftTab === "images" ? <ImagesPanel
      organisationId={props.organisationId}
      shop={shopImages}
      editable={editable}
      onAdd={(image) => addImage(image, null)}
    /> : null}
    {leftTab === "products" || !canvas ? <ProductsPanel
      organisationId={props.organisationId}
      menu={props.menu}
      facts={props.facts}
      editable={editable}
      onAdd={(product) => void addProduct(product, null)}
    /> : null}
  </div>, props.layersHost);
  const content = boardPageContent(localizeBoardContent(
    draftBoardContent(
      { title: board.title, layout: board.layout, style: board.style, ...menuBoardPagedContent(view.board) },
      props.menu,
      shopImages.mediaBase,
    ),
    language === null ? [] : [language],
  ), page?.id);
  const boardFacts = { facts: props.facts, verified: true, pickup: SAMPLE_PICKUP };
  const pins = <CommentPins area={boardArea} threads={comments.threads} revision={board} onOpen={select} />;
  const others = view.participants.filter((participant) => !participant.isSelf);
  const inspector = historyOpen ? <BoardHistoryPanel
    organisationId={props.organisationId}
    boardId={props.summary.boardId}
    editable={editable}
    documentRevision={view.documentRevision}
    onClose={() => setHistoryOpen(false)}
  /> : element === null ? <div className="menu-boards-side">
    {languageSwitch}
    {prompt}
    <BoardCommentList
      comments={comments}
      elements={[...view.board.elements, ...view.board.unplaced]}
      onOpen={openElement}
      editable={editable}
    />
    <BoardStylePanel style={board.style} editable={editable} client={client} designTools={designTools} onDesignTools={setDesignTools} />
  </div> : <ElementDrawer
    element={element}
    layout={board.layout}
    style={board.style}
    menu={props.menu}
    editable={editable}
    client={client}
    comments={comments}
    prompt={prompt}
    language={language}
    languageSwitch={languageSwitch}
    designTools={designTools}
    elements={[...board.elements, ...board.unplaced]}
    paging={page === undefined ? null : <ElementPageFields
      element={element}
      elements={[...board.elements, ...board.unplaced]}
      board={view.board}
      sections={props.menu.sections}
      page={page}
      editable={editable}
      client={client}
      onMoved={() => select(null)}
    />}
    onShowSection={setStripSectionId}
    onClose={() => select(null)}
    onRemove={() => {
      if (element.kind === "stack") {
        const size = MENU_BOARD_SCREEN_SIZES[MENU_BOARD_LAYOUTS[board.layout].shape];
        const all = [...board.elements, ...board.unplaced];
        client.current?.unstack(element.id, unstackPlacements(all, element.id, menuBoardCanvasRects(all, size, size)));
      } else client.current?.removeElement(element.id);
      select(null);
    }}
    nextOrder={(frameId) => nextOrder(board, frameId)}
  />;
  return <div className="menu-boards-editor" ref={surface} onKeyDown={onKeyDown} data-canvas={canvas ? "true" : undefined}>
    {canvas ? <CanvasEditor
      board={board}
      content={content}
      stripSectionId={stripSectionId}
      facts={boardFacts}
      editable={editable}
      client={client}
      participants={view.participants}
      agents={view.agents}
      agentRequest={agentRequest === null ? null : {
        agentSessionId: agentRequest.sessionId,
        latestLine: agentRequest.latestLine,
        stopping: agentRequest.stopping,
        stop: agentRequest.stop,
      }}
      selection={selection}
      onSelect={selectMany}
      toolsHost={toolsHost}
      layersHost={layersSlot}
      shapeHost={shapeHost}
      designTools={designTools}
      drop={productDrop}
      stageChildren={pins}
      stageRef={boardArea}
      fitKey={board.layout}
    /> : <CanvasViewport
      design={MENU_BOARD_SCREEN_SIZES[MENU_BOARD_LAYOUTS[board.layout].shape]}
      fitKey={board.layout}
      stageChildren={pins}
      stageRef={boardArea}
      label={`${board.title} · ${messages.layouts[board.layout]}`}
      onBackgroundClick={() => select(null)}
      drop={productDrop}
    >
      {(width) => <div className="menu-boards-preview" ref={preview} style={{ width }} onClick={() => select(null)}>
        <ScaledBoard
          content={content}
          facts={boardFacts}
          selectedElementId={selected}
          onSelectElement={editable ? select : undefined}
        />
      </div>}
    </CanvasViewport>}
    <div className="menu-board-float menu-board-toolbar menu-boards-toolbar" data-canvas-toolbar="" role="toolbar" aria-label={messages.menuTools}>
      {canvas ? <>
        <span className="menu-board-toolbar-shape" ref={setShapeHost} />
        <span className="menu-board-toolbar-divider" aria-hidden="true" />
      </> : null}
      {designTools || !canvas ? <><label className="menu-board-toolbar-field">
        <span>{messages.layout}</span>
        <Select.Root
          items={messages.layouts}
          value={board.layout}
          disabled={!editable}
          onValueChange={(value) => {
            if (value !== null) changeLayout(value);
          }}
        >
          <Select.Trigger variant="ghost"><Select.Value /></Select.Trigger>
          <Select.Popup>{(Object.keys(messages.layouts) as MenuBoardLayout[]).map((key) => <Select.Item key={key} value={key}>{messages.layouts[key]}</Select.Item>)}</Select.Popup>
        </Select.Root>
      </label>
      <span className="menu-board-toolbar-divider" aria-hidden="true" /></> : null}
      <label className="menu-board-toolbar-field">
        <span>{messages.add}</span>
        <Select.Root
          items={{ "": messages.addElement, ...shared.elementNames }}
          value=""
          disabled={!editable}
          onValueChange={(value) => {
            if (value === null) return;
            const added = newElement(value, board, props.menu);
            if (added === null) return;
            client.current?.addElement(onPage(added));
            select(added.id);
          }}
        >
          <Select.Trigger variant="ghost"><Select.Value /></Select.Trigger>
          <Select.Popup>
            <Select.Item value="">{messages.addElement}</Select.Item>
            {(Object.keys(shared.elementNames) as MenuBoardElement["kind"][]).map((kind) => <Select.Item key={kind} value={kind}>{shared.elementNames[kind]}</Select.Item>)}
          </Select.Popup>
        </Select.Root>
      </label>
      <span className="menu-board-toolbar-divider" aria-hidden="true" />
      <span className="menu-boards-history" role="group" aria-label={messages.undoRedo}>
        <button type="button" className="menu-board-icon-button" aria-label={messages.undo} title={`${messages.undo} (Ctrl Z)`} disabled={!editable || client.current?.canUndo() !== true} onClick={() => client.current?.undo()}>
          <Undo2 size={16} aria-hidden="true" />
        </button>
        <button type="button" className="menu-board-icon-button" aria-label={messages.redo} title={`${messages.redo} (Ctrl Shift Z)`} disabled={!editable || client.current?.canRedo() !== true} onClick={() => client.current?.redo()}>
          <Redo2 size={16} aria-hidden="true" />
        </button>
      </span>
    </div>
    <aside className="menu-board-panel menu-board-panel-end" data-canvas-end="" aria-label={messages.inspector}>
      <header className="menu-board-panel-actions">
        <span className="menu-board-people" aria-label={messages.people(others.length)}>
          {others.slice(0, 4).map((participant) => <span
            key={participant.sessionId}
            className="menu-board-person"
            title={participant.displayName}
            style={{ "--participant": participantColor(participant.userId) } as React.CSSProperties}
          >
            {initialsOf(participant.displayName)}
          </span>)}
        </span>
        <span className="description-draft-sync-status" data-state={view.kind}>{connectionLabel(view, messages, cafe)}</span>
        <button
          type="button"
          className="menu-board-icon-button"
          aria-label={shared.history}
          aria-pressed={historyOpen}
          title={messages.versionHistory}
          onClick={() => setHistoryOpen(!historyOpen)}
        >
          <History size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="menu-boards-primary"
          disabled={!editable || publish.kind === "publishing" || view.board.unplaced.length > 0 || view.kind !== "synced" || !changed}
          onClick={() => void publishBoard(props.organisationId, props.summary, client.current, setPublish, props.onPublished)}
        >
          {publish.kind === "publishing"
            ? messages.publishing
            : props.summary.screens === 0
              ? messages.publish
              : messages.publishTo(messages.screens(props.summary.screens))}
        </button>
      </header>
      <p className="menu-boards-publish">
        <span>{release === null
          ? messages.notPublished
          : messages.publishedRevision(release.releaseRevision, changed)}</span>
        {props.summary.screens === 0 && props.onScreens !== undefined ? <button type="button" className="menu-board-text-button" onClick={props.onScreens}>
          {messages.chooseScreen}
        </button> : null}
      </p>
      {designTools ? <div className="menu-board-align-row" ref={setToolsHost} /> : null}
      <div className="menu-board-panel-body">{inspector}</div>
    </aside>
    {left}
    <div className="menu-board-notices">
      {productError === null ? null : <p className="menu-board-float description-draft-error" role="alert">{productError}</p>}
      {board.unplaced.length > 0 ? <div className="menu-board-float menu-boards-unplaced" role="alert">
        <strong>{messages.unplaced(board.unplaced.length)}</strong>
        <span>{messages.moveBeforePublish}</span>
        <ul>
          {board.unplaced.map((loose) => <li key={loose.id}>
            {shared.elementNames[loose.kind]}
            <button
              type="button"
              className="secondary"
              disabled={!editable}
              onClick={() => {
                if (page !== undefined && !view.board.pages.some((each) => each.id === menuBoardElementPageId(loose)))
                  client.current?.setElementPages([loose.id], page.id);
                client.current?.moveElement(loose.id, canvas
                  ? newCanvasPlacement(board)
                  : { frameId: firstColumn(board.layout), order: nextOrder(board, firstColumn(board.layout)) });
              }}
            >
              {canvas ? messages.placeOnCanvas : messages.moveToFirstColumn}
            </button>
          </li>)}
        </ul>
      </div> : null}
      {publish.kind === "failed" ? <p className="menu-board-float description-draft-error" role="alert">{messages.publishFailure[publish.reason]}</p> : null}
      {publish.kind === "published" ? <p className="menu-board-float content-studio-published" role="status">
        {messages.published(publish.releaseRevision)}
      </p> : null}
      {!editable ? <p className="menu-board-float menu-boards-hint">{messages.readOnly}</p> : null}
      <PageNotice notice={view.notice} />
      {page === undefined ? null : <PageStrip board={view.board} sections={props.menu.sections} page={page} editable={editable} client={client} onPage={showPage} />}
    </div>
  </div>;
}

const IMAGE_OPACITIES = ["100", "75", "50", "25"] as const;
const IMAGE_CORNERS: readonly Readonly<{ name: keyof Messages["cornerNames"]; radius: string }>[] = [
  { name: "square", radius: "0" },
  { name: "rounded", radius: "24" },
  { name: "round", radius: "80" },
];

function productElement(
  board: MenuBoardView["board"],
  itemId: string,
  point: Readonly<{ x: number; y: number }> | null,
): MenuBoardElement {
  const id = `element_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
  if (!MENU_BOARD_LAYOUTS[board.layout].canvas) {
    const frameId = firstColumn(board.layout);
    return { id, kind: "featured", placement: { frameId, order: nextOrder(board, frameId) }, itemId, label: "", note: "", look: "row" };
  }
  const size = MENU_BOARD_SCREEN_SIZES[MENU_BOARD_LAYOUTS[board.layout].shape];
  const width = Math.round(Math.min(size.width, size.height) / 2.6);
  const height = Math.round(width * 0.75);
  const center = point ?? { x: size.width / 2, y: size.height / 2 };
  const rect: MenuBoardRect = {
    x: Math.round(Math.max(0, Math.min(size.width - width, center.x - width / 2))),
    y: Math.round(Math.max(0, Math.min(size.height - height, center.y - height / 2))),
    width,
    height,
  };
  const order = [...board.elements, ...board.unplaced].reduce((highest, element) => Math.max(highest, element.placement.order + 1), 0);
  return { id, kind: "featured", placement: { frameId: "canvas", order, rect, constraints: MENU_BOARD_DEFAULT_CONSTRAINTS }, itemId, label: "", note: "", look: "card" };
}

function parseBoardProduct(raw: string): BoardProduct | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || typeof value.name !== "string") return null;
    if (value.kind === "item" && typeof value.itemId === "string") return { kind: "item", itemId: value.itemId, name: value.name };
    if (value.kind === "product" && typeof value.productId === "string") return { kind: "product", productId: value.productId, name: value.name };
    return null;
  } catch {
    return null;
  }
}

function initialsOf(name: string): string {
  return name.split(/\s+/u).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function ElementDrawer(props: Readonly<{
  element: MenuBoardElement;
  layout: MenuBoardLayout;
  style: MenuBoardStyle;
  menu: MenuDraftSnapshot;
  editable: boolean;
  client: React.RefObject<MenuBoardClient | null>;
  comments: BoardComments;
  prompt: React.ReactNode;
  language: MenuLanguage | null;
  languageSwitch: React.ReactNode;
  designTools: boolean;
  elements: readonly MenuBoardElement[];
  paging: React.ReactNode;
  onShowSection: (sectionId: string) => void;
  onClose: () => void;
  onRemove: () => void;
  nextOrder: (frameId: MenuBoardFramePlacement["frameId"]) => number;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(MENU_BOARD_MESSAGES);
  const { element } = props;
  const placement = element.placement;
  const change = (key: string, value: string): void => {
    props.client.current?.updateElement(element.id, { [key]: value });
  };
  const text = (key: string, label: string, value: string): React.ReactNode => props.language !== null ? <TranslationField
    key={key}
    element={element}
    prop={key}
    label={label}
    language={props.language}
    editable={props.editable}
    client={props.client}
  /> : <label key={key}>
    <span>{label}</span>
    <input
      value={value}
      maxLength={MENU_BOARD_TEXT_LIMIT}
      disabled={!props.editable}
      onChange={(event) => change(key, event.target.value)}
    />
  </label>;
  return <aside className="menu-boards-drawer" aria-label={messages.selected(shared.elementNames[element.kind])}>
    <header>
      <div>
        <span>{messages.frames[element.placement.frameId]}</span>
        <h3>{shared.elementNames[element.kind]}</h3>
      </div>
      <button type="button" className="secondary" onClick={props.onClose}>{shared.done}</button>
    </header>
    {props.languageSwitch}
    {props.prompt}
    {element.kind === "heading" ? <>
      {text("eyebrow", messages.smallLineAbove, element.eyebrow)}
      {text("title", messages.title, element.title)}
      {text("detail", messages.lineOnRight, element.detail)}
    </> : null}
    {element.kind === "section" ? <>
      <label>
        <span>{shared.elementNames.section}</span>
        <Select.Root items={props.menu.sections.map((section) => ({ value: section.id, label: section.title }))} value={element.sectionId} disabled={!props.editable} onValueChange={(value) => { if (value !== null) change("sectionId", value); }}>
          <Select.Trigger><Select.Value /></Select.Trigger>
          <Select.Popup>{props.menu.sections.map((section) => <Select.Item key={section.id} value={section.id}>{section.title}</Select.Item>)}</Select.Popup>
        </Select.Root>
      </label>
      {text("note", messages.noteUnderTitle, element.note)}
      <label>
        <span>{shared.itemRows}</span>
        <Select.Root
          items={{ "": messages.menuDefault(shared.itemRowNames[props.style.itemRow ?? "line"]), ...shared.itemRowNames }}
          value={element.row ?? ""}
          disabled={!props.editable}
          onValueChange={(value) => { if (value !== null) change("row", value); }}
        >
          <Select.Trigger><Select.Value /></Select.Trigger>
          <Select.Popup>
            <Select.Item value="">{messages.menuDefault(shared.itemRowNames[props.style.itemRow ?? "line"])}</Select.Item>
            {MENU_BOARD_ITEM_ROWS.map((row) => <Select.Item key={row} value={row}>{shared.itemRowNames[row]}</Select.Item>)}
          </Select.Popup>
        </Select.Root>
      </label>
      <p className="menu-boards-drawer-note">{messages.sectionNote}</p>
    </> : null}
    {element.kind === "featured" ? <>
      <div className="menu-board-looks" role="group" aria-label={messages.look}>
        {MENU_BOARD_PRODUCT_LOOKS.map((look) => <button
          key={look}
          type="button"
          aria-pressed={(element.look ?? "card") === look}
          disabled={!props.editable}
          onClick={() => change("look", look)}
        >
          {messages.looks[look]}
        </button>)}
      </div>
      <label>
        <span>{messages.item}</span>
        <Select.Root items={props.menu.items.map((item) => ({ value: item.id, label: item.displayName }))} value={element.itemId} disabled={!props.editable} onValueChange={(value) => { if (value !== null) change("itemId", value); }}>
          <Select.Trigger><Select.Value /></Select.Trigger>
          <Select.Popup>{props.menu.items.map((item) => <Select.Item key={item.id} value={item.id}>{item.displayName}</Select.Item>)}</Select.Popup>
        </Select.Root>
      </label>
      {text("label", messages.label, element.label)}
      {text("note", messages.note, element.note)}
      <p className="menu-boards-drawer-note">{element.look === "story" ? messages.storyNote : messages.priceNote}</p>
    </> : null}
    {element.kind === "image" ? <>
      <div className="menu-board-looks" role="group" aria-label={messages.fit}>
        {(["cover", "contain"] as const).map((fit) => <button
          key={fit}
          type="button"
          aria-pressed={element.fit === fit}
          disabled={!props.editable}
          onClick={() => change("fit", fit)}
        >
          {fit === "cover" ? messages.fill : messages.fitInside}
        </button>)}
      </div>
      <div className="menu-board-image-style">
        <span id="menu-board-image-opacity">{messages.opacity}</span>
        <div className="menu-board-looks" role="group" aria-labelledby="menu-board-image-opacity">
          {IMAGE_OPACITIES.map((opacity) => <button
            key={opacity}
            type="button"
            aria-pressed={(element.opacity ?? "100") === opacity}
            disabled={!props.editable}
            onClick={() => change("opacity", opacity === "100" ? "" : opacity)}
          >
            {opacity}%
          </button>)}
        </div>
        <span id="menu-board-image-corners">{messages.corners}</span>
        <div className="menu-board-looks" role="group" aria-labelledby="menu-board-image-corners" data-count="3">
          {IMAGE_CORNERS.map((corner) => <button
            key={corner.radius}
            type="button"
            aria-pressed={(element.radius ?? "0") === corner.radius}
            disabled={!props.editable}
            onClick={() => change("radius", corner.radius === "0" ? "" : corner.radius)}
          >
            {messages.cornerNames[corner.name]}
          </button>)}
        </div>
      </div>
      {placement.frameId === "canvas" ? <button
        type="button"
        className="secondary"
        disabled={!props.editable}
        onClick={() => {
          const size = MENU_BOARD_SCREEN_SIZES[MENU_BOARD_LAYOUTS[props.layout].shape];
          const full: MenuBoardPlacement = {
            ...placement,
            rect: { x: 0, y: 0, width: size.width, height: size.height },
            constraints: { horizontal: "stretch", vertical: "stretch" },
          };
          const moved = restack(
            props.elements.map((other) => other.id === element.id ? { ...element, placement: full } as MenuBoardElement : other),
            new Set([element.id]),
            "back",
          );
          props.client.current?.placeElements(moved.some((entry) => entry.elementId === element.id)
            ? moved
            : [{ elementId: element.id, placement: full }, ...moved]);
          if (element.fit !== "cover") change("fit", "cover");
        }}
      >
        {messages.useAsBackground}
      </button> : null}
      {text("altText", messages.altText, element.altText)}
      <p className="menu-boards-drawer-note">{messages.altTextNote}</p>
    </> : null}
    {element.kind === "order_qr" || element.kind === "contents" || element.kind === "strip" ? <>
      {text("title", messages.title, element.title)}
      {text("detail", messages.detail, element.detail)}
      {element.kind === "order_qr" ? null : <p className="menu-boards-drawer-note">
        {element.kind === "strip" ? messages.stripNote : messages.contentsNote}
      </p>}
    </> : null}
    {element.kind === "strip" ? <div className="menu-board-looks" data-of="sections" role="group" aria-label={messages.showSection}>
      {props.menu.sections.map((section) => <button key={section.id} type="button" onClick={() => props.onShowSection(section.id)}>
        {section.title}
      </button>)}
    </div> : null}
    {element.kind === "pickup_codes" ? <>
      <label>
        <span>{messages.shows}</span>
        <Select.Root items={messages.pickupStages} value={element.stage} disabled={!props.editable} onValueChange={(value) => { if (value !== null) change("stage", value); }}>
          <Select.Trigger><Select.Value /></Select.Trigger>
          <Select.Popup>{Object.entries(messages.pickupStages).map(([value, label]) => <Select.Item key={value} value={value}>{label}</Select.Item>)}</Select.Popup>
        </Select.Root>
      </label>
      {text("title", messages.title, element.title)}
      <p className="menu-boards-drawer-note">{messages.pickupNote}</p>
    </> : null}
    {element.kind === "text" ? text("text", shared.elementNames.text, element.text) : null}
    {element.kind === "stack" ? <StackFields element={element} elements={props.elements} editable={props.editable} client={props.client} onUnstacked={props.onClose} /> : null}
    {placement.frameId === "stack"
      ? <StackChildFields element={element} placement={placement} elements={props.elements} editable={props.editable} client={props.client} />
      : placement.frameId === "canvas"
      ? props.designTools ? <CanvasPlacementFields element={element} placement={placement} editable={props.editable} client={props.client} /> : null
      : <label>
        <span>{messages.place}</span>
        <Select.Root
          items={messages.frames}
          value={placement.frameId}
          disabled={!props.editable}
          onValueChange={(value) => {
            if (value === null) return;
            const frameId = value as MenuBoardFramePlacement["frameId"];
            props.client.current?.moveElement(element.id, { frameId, order: props.nextOrder(frameId) });
          }}
        >
          <Select.Trigger><Select.Value /></Select.Trigger>
          <Select.Popup>{MENU_BOARD_LAYOUTS[props.layout].frames.filter(isFrame).map((frame) => <Select.Item key={frame} value={frame}>{messages.frames[frame]}</Select.Item>)}</Select.Popup>
        </Select.Root>
      </label>}
    {props.paging}
    <div className="menu-boards-drawer-actions">
      {placement.frameId === "canvas" ? <>
        <button
          type="button"
          className="secondary"
          disabled={!props.editable}
          onClick={() => props.client.current?.placeElements(restack(props.elements, new Set([element.id]), "front"))}
        >
          {messages.bringToFront}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={!props.editable}
          onClick={() => props.client.current?.placeElements(restack(props.elements, new Set([element.id]), "back"))}
        >
          {messages.sendToBack}
        </button>
      </> : null}
      {placement.frameId === "canvas" || placement.frameId === "stack" ? null : <>
        <button
          type="button"
          className="secondary"
          disabled={!props.editable || placement.order === 0}
          onClick={() => props.client.current?.moveElement(element.id, { ...placement, order: Math.max(0, placement.order - 1) })}
        >
          {messages.moveUp}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={!props.editable}
          onClick={() => props.client.current?.moveElement(element.id, { ...placement, order: placement.order + 1 })}
        >
          {messages.moveDown}
        </button>
      </>}
      <button type="button" className="secondary" disabled={!props.editable} onClick={props.onRemove}>
        {messages.removeElement}
      </button>
    </div>
    <ElementComments elementId={element.id} comments={props.comments} editable={props.editable} />
  </aside>;
}

function newElement(
  kind: string,
  board: MenuBoardView["board"],
  menu: MenuDraftSnapshot,
): MenuBoardElement | null {
  const id = `element_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const frameId: MenuBoardFramePlacement["frameId"] = kind === "heading" ? "header" : firstColumn(board.layout);
  const placement: MenuBoardPlacement = MENU_BOARD_LAYOUTS[board.layout].canvas
    ? newCanvasPlacement(board)
    : { frameId, order: nextOrder(board, frameId) };
  switch (kind) {
    case "heading":
      return { id, kind, placement, eyebrow: "", title: board.title, detail: "" };
    case "section": {
      const section = menu.sections[0];
      return section === undefined ? null : { id, kind, placement, sectionId: section.id, note: "" };
    }
    case "featured": {
      const item = menu.items[0];
      return item === undefined ? null : { id, kind, placement, itemId: item.id, label: "Today’s pick", note: "" };
    }
    case "order_qr":
      return { id, kind, placement, title: "Order ahead", detail: "Scan to order and pay on your phone." };
    case "contents":
      return { id, kind, placement, title: "", detail: "" };
    case "strip":
      return { id, kind, placement, title: "", detail: "" };
    case "pickup_codes":
      return { id, kind, placement, stage: "ready", title: "Ready" };
    case "text":
      return { id, kind, placement, text: "" };
    default:
      return null;
  }
}

function newCanvasPlacement(board: MenuBoardView["board"]): MenuBoardPlacement {
  const size = MENU_BOARD_SCREEN_SIZES[MENU_BOARD_LAYOUTS[board.layout].shape];
  const width = Math.round(size.width / 3);
  const height = Math.round(size.height / 4);
  const rect: MenuBoardRect = {
    x: Math.round((size.width - width) / 2),
    y: Math.round((size.height - height) / 2),
    width,
    height,
  };
  const order = [...board.elements, ...board.unplaced].reduce(
    (highest, element) => Math.max(highest, element.placement.order + 1),
    0,
  );
  return { frameId: "canvas", order, rect, constraints: MENU_BOARD_DEFAULT_CONSTRAINTS };
}

function isTypingTarget(target: EventTarget): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement || (target instanceof HTMLElement && target.isContentEditable);
}

function firstColumn(layout: MenuBoardLayout): MenuBoardFramePlacement["frameId"] {
  return MENU_BOARD_LAYOUTS[layout].frames.filter(isFrame).find((frame) => frame.startsWith("column_")) ?? "column_1";
}

function isFrame(frame: MenuBoardFrameId): frame is MenuBoardFramePlacement["frameId"] {
  return frame !== "canvas";
}

function nextOrder(board: MenuBoardView["board"], frameId: MenuBoardFrameId): number {
  let order = -1;
  for (const element of [...board.elements, ...board.unplaced])
    if (element.placement.frameId === frameId) order = Math.max(order, element.placement.order);
  return order + 1;
}

function measureElements(preview: HTMLElement | null, boardWidth: number): Map<string, MenuBoardRect> {
  const measured = new Map<string, MenuBoardRect>();
  const surface = preview?.querySelector<HTMLElement>(".menu-board");
  if (surface === null || surface === undefined) return measured;
  const box = surface.getBoundingClientRect();
  if (box.width === 0) return measured;
  const scale = box.width / boardWidth;
  for (const element of surface.querySelectorAll<HTMLElement>("[data-element-id]")) {
    const id = element.dataset.elementId;
    if (id === undefined) continue;
    const rect = element.getBoundingClientRect();
    measured.set(id, {
      x: Math.round((rect.left - box.left) / scale),
      y: Math.round((rect.top - box.top) / scale),
      width: Math.max(16, Math.round(rect.width / scale)),
      height: Math.max(16, Math.round(rect.height / scale)),
    });
  }
  return measured;
}

async function publishBoard(
  organisationId: string,
  summary: MenuBoardSummary,
  client: MenuBoardClient | null,
  setPublish: (state: PublishState) => void,
  onPublished: () => Promise<void>,
): Promise<void> {
  setPublish({ kind: "publishing" });
  const shown = await (client?.checkShown() ?? Promise.resolve({ kind: "unavailable" } as const));
  if (shown.kind !== "current") {
    setPublish({ kind: "failed", reason: shown.kind === "changed" ? "changed" : "unreadable" });
    return;
  }
  const listed = await readBoards(organisationId);
  const current = listed.kind === "ready"
    ? listed.boards.find((candidate) => candidate.boardId === summary.boardId)
    : undefined;
  if (current === undefined) {
    setPublish({ kind: "failed", reason: "unreadable" });
    return;
  }
  const answer = await controlAnswer(
    requestOperation(
      organisationId,
      "menu_board.publish",
      {
        boardId: summary.boardId,
        documentRevision: shown.documentRevision,
        expectedReleaseRevision: current.release?.releaseRevision ?? null,
      },
      `portal-${crypto.randomUUID()}`,
    ),
  );
  const raw = answer.body;
  if (answer.ok && isRecord(raw) && isPositiveInteger(raw.releaseRevision)) {
    setPublish({ kind: "published", releaseRevision: raw.releaseRevision });
    await onPublished();
    return;
  }
  setPublish({ kind: "failed", reason: publishFailure(raw) });
}

function publishFailure(raw: unknown): PublishFailure {
  switch (isRecord(raw) ? raw.error : undefined) {
    case "organisation_role_insufficient":
      return "role";
    case "menu_board_changed":
      return "changed";
    case "menu_board_release_conflict":
      return "conflict";
    case "menu_board_unplaced":
      return "unplaced";
    case "menu_board_empty":
      return "empty";
    case "menu_board_binding_missing":
      return "binding";
    default:
      return "failed";
  }
}

function connectionLabel(view: MenuBoardView, messages: Messages, cafe: CafeMessages): string {
  switch (view.kind) {
    case "connecting":
      return messages.connecting;
    case "syncing":
      return cafe.saving;
    case "synced":
      return cafe.saved;
    case "reconnecting":
      return messages.reconnecting;
    case "failed":
      return `${messages.failure[view.failure.reason]} ${cafe.failureCode(view.failure.code)}`;
    default:
      return view satisfies never;
  }
}

async function readBoards(organisationId: string): Promise<BoardsState> {
  const answer = await controlAnswer(controlRead(controlPath(organisationId, "menu-boards")));
  const raw = answer.body;
  const boards = answer.ok && isRecord(raw) ? parseMenuBoardSummaries(raw.boards) : null;
  return boards === null || !isRecord(raw)
    ? { kind: "failed" }
    : { kind: "ready", boards, archived: parseArchivedBoards(raw.archivedBoards) };
}

async function readFacts(organisationId: string): Promise<MenuScreenFacts | null> {
  const answer = await controlAnswer(controlRead(controlPath(organisationId, "menu-boards/facts")));
  const raw = answer.body;
  return answer.ok && isRecord(raw) && raw.facts !== null ? parseMenuScreenFacts(raw.facts) : null;
}
