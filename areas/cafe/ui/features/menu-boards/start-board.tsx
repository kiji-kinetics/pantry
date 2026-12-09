import React from "react";
import type { MenuScreenFacts } from "@kiji-kinetics/cafe-control-api";
import {
  MENU_BOARD_DESIGNS,
  MENU_BOARD_TEXT_LIMIT,
  type MenuBoardDesign,
  type MenuBoardLayout,
  type MenuBoardStart,
} from "@kiji-kinetics/menu-board-crdt/board";
import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import { isRecord } from "@kiji-kinetics/std";
import { Button } from "@kiji-kinetics/ui/index";
import { ArrowLeft, X } from "lucide-react";
import { controlAnswer, controlWrite } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { defineMessages } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { MENU_BOARD_MESSAGES } from "./menu-board-messages";
import { OrderPageSetup, placeAddress } from "./order-page-setup";
import { SHOP_PLACE_MESSAGES, ShopFloor, ShopPlaceStage, type ShopPlace } from "./shop-floor";
import { StylePicture } from "./style-picture";
import "./start-board.css";

/**
 * The start of Menu Designer (Plan 40B): "How do customers order in your
 * shop?". The shop floor shows the four places where a customer meets the
 * menu, each drawn with the shop's own menu. The person picks a place, reads
 * what it does and opens it. Each step shows the device of its place:
 *
 * - The menu screen picks a style and names a new board. The device and each
 *   style row draw the board that the choice makes, from the shop's own menu
 *   and live prices: they and the server use the same template, so the
 *   agent's menu_board_create makes the same board. The pickup board is a
 *   style of the menu screen, and a blank canvas stays as one quiet choice.
 * - The order kiosk and the table tablet are shop tablets that open the
 *   order page in its kiosk mode; the QR order page is the same page on the
 *   customer's phone. They make no board: they show the address to open.
 */

/** A style of the menu screen: a design of the board's own, or the plain pickup board. */
type Option = Readonly<{
  layout: MenuBoardLayout;
  start: MenuBoardStart;
}>;

const CANVAS: MenuBoardLayout = "canvas_landscape";

const MESSAGES = defineMessages({
  en: {
    designMenu: "Design a menu",
    heading: "How do customers order in your shop?",
    lead: "Choose a place in the shop. Then design how your menu looks there.",
    oneMenu: (items: number, sections: number) =>
      `One menu for every place: ${items === 1 ? "1 product" : `${items} products`} in ${sections === 1 ? "1 section" : `${sections} sections`}`,
    emptyMenu: "Your menu has no items yet. Add them in Menu items.",
    asCustomer: "See it as a customer",
    allPlaces: "All places",
    status: {
      screens: (count: number) => (count === 1 ? "1 screen" : `${count} screens`),
      noScreen: "No screen yet",
      on: "On",
      noAddress: "No order page yet",
      ready: "Opens the order page",
    },
    /** A design's line under its name; the name is the design's own. */
    designDetail: (design: MenuBoardDesign) =>
      MENU_BOARD_DESIGNS[design].detail,
    pickup: "Pickup codes",
    pickupDetail: "Two lists of codes",
    pickStyle: "Pick a style",
    startBlank: "Start from a blank canvas",
    creating: "Creating…",
    create: "Create menu",
    deletedMenus: (count: number) =>
      count === 1 ? "1 deleted menu" : `${count} deleted menus`,
    canRestore: "You can restore a deleted menu.",
    role: "Only staff, admins and owners can make a menu.",
    limit: "This shop has 12 menus. Delete one before you make another.",
    failed: "The menu could not be made. Try again.",
  },
  ja: {
    designMenu: "メニューをデザイン",
    heading: "お客様はお店でどのように注文しますか？",
    lead: "お店の場所を選び、そこでのメニューの見え方をデザインします。",
    oneMenu: (items, sections) =>
      `すべての場所で1つのメニュー：商品${items}件、セクション${sections}件`,
    emptyMenu: "メニューにはまだ商品がありません。「メニュー項目」で追加してください。",
    asCustomer: "お客様の画面で見る",
    allPlaces: "すべての場所",
    status: {
      screens: (count) => `画面${count}台`,
      noScreen: "画面はまだありません",
      on: "公開中",
      noAddress: "注文ページはまだありません",
      ready: "注文ページを開きます",
    },
    designDetail: (design) => DESIGN_DETAILS_JA[design],
    pickup: "受け取り番号",
    pickupDetail: "番号の2つのリスト",
    pickStyle: "スタイルを選ぶ",
    startBlank: "白紙のキャンバスから始める",
    creating: "作成中…",
    create: "メニューを作成",
    deletedMenus: (count) => `削除したメニュー${count}件`,
    canRestore: "削除したメニューは復元できます。",
    role: "メニューを作れるのはスタッフ、管理者、オーナーだけです。",
    limit:
      "このショップのメニューは12件です。新しく作る前に、1件削除してください。",
    failed: "メニューを作れませんでした。もう一度お試しください。",
  },
});

type Messages = (typeof MESSAGES)["en"];

/** The lines under the designs in Japanese; the package holds the English. */
const DESIGN_DETAILS_JA: Readonly<Record<MenuBoardDesign, string>> = {
  poster: "カードごとに写真1枚",
  catalogue: "番号と説明つきの写真",
  gallery: "セクションごとの写真の列",
  price_list: "小さな写真つきの段組み",
  leaflet: "丸い写真のあとにリスト",
  night_market: "受け取り番号とQRコード",
};

const DESIGNS = Object.keys(MENU_BOARD_DESIGNS) as MenuBoardDesign[];
const isPickup = (design: MenuBoardDesign): boolean => MENU_BOARD_DESIGNS[design].arrangement === "pickup";
const designOption = (design: MenuBoardDesign): Option => ({ layout: CANVAS, start: design });

/** The styles of the menu screen: the designed menus, then the pickup codes. */
const STYLES: readonly Option[] = [
  ...DESIGNS.filter((design) => !isPickup(design)).map(designOption),
  ...DESIGNS.filter(isPickup).map(designOption),
  { layout: "pickup_board", start: "template" },
];

const BLANK: Option = { layout: CANVAS, start: "blank" };

/** The name and the line of a style: a design keeps its own name. */
function optionText(option: Option, messages: Messages): Readonly<{ name: string; detail: string }> {
  if (option.start === "template") return { name: messages.pickup, detail: messages.pickupDetail };
  if (option.start === "blank") return { name: messages.startBlank, detail: "" };
  return { name: MENU_BOARD_DESIGNS[option.start].name, detail: messages.designDetail(option.start) };
}

const keyOf = (option: Option): string => `${option.layout}:${option.start}`;

/** What a place's chip says: whether customers meet the menu there now. */
function placeStatus(
  place: ShopPlace,
  facts: MenuScreenFacts | null,
  screens: number,
  messages: Messages,
): Readonly<{ text: string; on: boolean }> | null {
  if (place === "tv")
    return screens > 0
      ? { text: messages.status.screens(screens), on: true }
      : { text: messages.status.noScreen, on: false };
  if (facts === null) return null;
  if (facts.orderUrl === null) return { text: messages.status.noAddress, on: false };
  return place === "qr"
    ? { text: messages.status.on, on: true }
    : { text: messages.status.ready, on: false };
}

export function StartBoard(props: Readonly<{
  organisationId: string;
  /** The place whose step opens at once, from a place of the home; null opens the shop floor. */
  initialPlace?: ShopPlace | null;
  /** The buttons that open the Menu Designer sheets: the layer covers the board list. */
  menuLinks?: React.ReactNode;
  /** Opens the Menu items sheet. */
  onMenuItems?: () => void;
  /** Null when the shop has no board yet. */
  onCancel: (() => void) | null;
  onCreated: (boardId: string) => Promise<void>;
  /** The shop's menu and its live prices, for the pictures. */
  menu: MenuDraftSnapshot;
  facts: MenuScreenFacts | null;
  /** The paired screens that play a board of the shop. */
  screens: number;
  /** The deleted boards, when the shop has no other board: the way to the gallery. */
  deleted?: Readonly<{ count: number; open: () => void }> | null;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const places = useMessages(SHOP_PLACE_MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  const [place, setPlace] = React.useState<ShopPlace>(props.initialPlace ?? "tv");
  const [open, setOpen] = React.useState(props.initialPlace !== undefined && props.initialPlace !== null);
  const text = places.places[place];
  const status = placeStatus(place, props.facts, props.screens, messages);
  const orderUrl = props.facts?.orderUrl ?? null;
  const items = props.menu.items.length;
  return <div className="menu-board-start-layer">
    <section className="menu-board-start" aria-label={messages.designMenu} data-closable={props.onCancel !== null}>
      {props.onCancel === null ? null : <button
        type="button"
        className="menu-board-icon-button menu-board-start-close"
        aria-label={common.close}
        onClick={props.onCancel}
      >
        <X size={18} aria-hidden="true" />
      </button>}
      <header>
        <div>
          {open ? <button type="button" className="menu-board-text-button menu-board-start-back" onClick={() => setOpen(false)}>
            <ArrowLeft size={14} aria-hidden="true" />
            {messages.allPlaces}
          </button> : null}
          <h2>{open ? text.name : messages.heading}</h2>
          <p>{open ? text.line : messages.lead}</p>
        </div>
        <div className="menu-board-start-aside">
          <span>{items === 0 ? messages.emptyMenu : messages.oneMenu(items, props.menu.sections.length)}</span>
          {props.menuLinks === undefined ? null : <div className="menu-board-start-tabs">{props.menuLinks}</div>}
        </div>
      </header>
      {!open ? <>
        <ShopFloor menu={props.menu} facts={props.facts} place={place} onPlace={setPlace} />
        <div className="menu-board-start-place" aria-live="polite">
          <div key={place}>
            <div className="menu-board-start-place-head">
              <h3>{text.name}</h3>
              {status === null ? null : <span className="menu-board-start-status" data-on={status.on}>{status.text}</span>}
            </div>
            <p>{text.line}</p>
          </div>
          <div className="menu-board-start-place-actions">
            {place === "tv" || orderUrl === null ? null : <a
              className="pantry-button"
              data-variant="secondary"
              data-size="md"
              href={placeAddress(orderUrl, place)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {messages.asCustomer}
            </a>}
            <Button variant="primary" onClick={() => setOpen(true)}>{text.action}</Button>
          </div>
        </div>
      </> : place === "tv"
        ? <MenuScreenStart
          organisationId={props.organisationId}
          menu={props.menu}
          facts={props.facts}
          onCreated={props.onCreated}
        />
        : <OrderPageSetup
          place={place}
          orderUrl={orderUrl}
          picture={<ShopPlaceStage place={place} menu={props.menu} facts={props.facts} />}
          {...(props.onMenuItems === undefined ? {} : { onMenuItems: props.onMenuItems })}
          onDone={props.onCancel ?? (() => setOpen(false))}
        />}
    </section>
    {props.deleted === undefined || props.deleted === null ? null : <p className="menu-board-start-deleted">
      <button type="button" className="menu-board-text-button" onClick={props.deleted.open}>
        {messages.deletedMenus(props.deleted.count)}
      </button>
      {messages.canRestore}
    </p>}
  </div>;
}

/** The menu screen: pick a style, name the board, and make it. */
function MenuScreenStart(props: Readonly<{
  organisationId: string;
  menu: MenuDraftSnapshot;
  facts: MenuScreenFacts | null;
  onCreated: (boardId: string) => Promise<void>;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(MENU_BOARD_MESSAGES);
  const [chosen, setChosen] = React.useState<string>(keyOf(STYLES[0] ?? BLANK));
  const [title, setTitle] = React.useState(shared.exampleMenuName);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const option = [...STYLES, BLANK].find((candidate) => keyOf(candidate) === chosen);
  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (option === undefined) return;
    setBusy(true);
    setError(null);
    const answer = await controlAnswer(controlWrite(controlPath(props.organisationId, "menu-boards"), "POST", {
      title: title.trim(),
      layout: option.layout,
      start: option.start,
    }));
    setBusy(false);
    const raw = answer.body;
    if (answer.ok && isRecord(raw) && isRecord(raw.board) && typeof raw.board.boardId === "string") {
      await props.onCreated(raw.board.boardId);
      return;
    }
    const code = isRecord(raw) ? raw.error : undefined;
    setError(code === "organisation_role_insufficient"
      ? messages.role
      : code === "menu_board_limit"
        ? messages.limit
        : messages.failed);
  };
  const shownTitle = title.trim().length === 0 ? "Menu" : title.trim();
  return <form className="menu-board-start-form" onSubmit={(event) => void submit(event)}>
    <div className="menu-board-start-step">
      <ShopPlaceStage
        place="tv"
        menu={props.menu}
        facts={props.facts}
        screen={option === undefined ? undefined : <StylePicture
          className="shop-device-board"
          layout={option.layout}
          start={option.start}
          title={shownTitle}
          menu={props.menu}
          facts={props.facts}
        />}
      />
      <fieldset className="menu-board-start-grid">
        <legend>{messages.pickStyle}</legend>
        {STYLES.map((candidate) => <label key={keyOf(candidate)} className="menu-board-start-card">
          <input
            type="radio"
            name="menu-board-start"
            value={keyOf(candidate)}
            data-layout={candidate.layout}
            checked={keyOf(candidate) === chosen}
            onChange={() => setChosen(keyOf(candidate))}
          />
          <StylePicture
            layout={candidate.layout}
            start={candidate.start}
            title={shownTitle}
            menu={props.menu}
            facts={props.facts}
          />
          <span className="menu-board-start-card-text">
            <span className="menu-board-start-name">{optionText(candidate, messages).name}</span>
            <span className="menu-board-start-detail">{optionText(candidate, messages).detail}</span>
          </span>
        </label>)}
      </fieldset>
    </div>
    <footer>
      <label className="menu-board-start-title">
        <span>{shared.name}</span>
        <input value={title} maxLength={MENU_BOARD_TEXT_LIMIT} required onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="menu-board-start-blank">
        <input
          type="radio"
          name="menu-board-start"
          value={keyOf(BLANK)}
          data-layout={BLANK.layout}
          checked={keyOf(BLANK) === chosen}
          onChange={() => setChosen(keyOf(BLANK))}
        />
        {messages.startBlank}
      </label>
      <Button type="submit" variant="primary" disabled={busy || title.trim().length === 0 || option === undefined}>
        {busy ? messages.creating : messages.create}
      </Button>
    </footer>
    {error === null ? null : <p className="description-draft-error" role="alert">{error}</p>}
  </form>;
}
