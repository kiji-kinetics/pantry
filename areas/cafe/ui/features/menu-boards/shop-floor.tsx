import React from "react";
import type { MenuScreenFacts } from "@kiji-kinetics/cafe-control-api";
import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { OrderQr, money } from "./board-view";
import "./shop-floor.css";

/**
 * The shop floor of the Menu Designer start: the four places where a
 * customer meets the shop's menu, from the door to the customer's own phone.
 * Each device draws the shop's own menu, photos and live prices at a size
 * that a person can read: the menu screen as a board of sections, and the
 * kiosk, the table tablet and the phone as the order page, which they open
 * (the kiosk and the table tablet in its kiosk mode). A step of the start
 * shows one of the devices alone, on the same wall and floor.
 */

/** A place in the shop where a customer meets the menu. */
export type ShopPlace = "kiosk" | "tv" | "table" | "qr";

/** The places in the order of a visit: the door, the counter, the table, the phone. */
export const SHOP_PLACES: readonly ShopPlace[] = ["kiosk", "tv", "table", "qr"];

type PlaceText = Readonly<{
  name: string;
  where: string;
  line: string;
  action: string;
}>;

export const SHOP_PLACE_MESSAGES = defineMessages({
  en: {
    legend: "Places in the shop",
    places: {
      kiosk: {
        name: "Order kiosk",
        where: "At the door",
        line: "A tablet on a stand near the door. Customers order on it and collect at the counter with their pickup code. Each customer clears the screen for the next one.",
        action: "Set up the order kiosk",
      },
      tv: {
        name: "Menu screen",
        where: "At the counter",
        line: "A large screen above or beside the counter. Customers read your menu while they wait. Prices and sold-out marks change by themselves.",
        action: "Design a menu screen",
      },
      table: {
        name: "Table tablet",
        where: "At the table",
        line: "A tablet on each table. Customers order from their seat and collect at the counter with their pickup code.",
        action: "Set up the table tablets",
      },
      qr: {
        name: "QR order page",
        where: "On their phone",
        line: "Customers scan a code on a table card, in the window or on a menu screen, and order on their own phone. They need no app.",
        action: "Show the QR code",
      },
    } satisfies Record<ShopPlace, PlaceText>,
    orderHere: "Order here",
    order: "Order",
    yourOrder: "Your order",
    viewOrder: "View order",
  },
  ja: {
    legend: "お店の場所",
    places: {
      kiosk: {
        name: "注文キオスク",
        where: "入口",
        line: "入口近くのスタンドに置くタブレットです。お客様はここで注文し、受け取り番号でカウンターで受け取ります。注文が終わると、お客様が次の方のために画面をクリアします。",
        action: "注文キオスクを設定",
      },
      tv: {
        name: "メニュー画面",
        where: "カウンター",
        line: "カウンターの上や横の大きな画面です。お客様は待つあいだにメニューを見ます。価格と売り切れ表示は自動で変わります。",
        action: "メニュー画面をデザイン",
      },
      table: {
        name: "テーブルのタブレット",
        where: "テーブル",
        line: "各テーブルに置くタブレットです。お客様は席から注文し、受け取り番号でカウンターで受け取ります。",
        action: "テーブルのタブレットを設定",
      },
      qr: {
        name: "QR注文ページ",
        where: "スマートフォン",
        line: "テーブルカード、窓、メニュー画面のコードを読み取り、お客様が自分のスマートフォンで注文します。アプリは不要です。",
        action: "QRコードを表示",
      },
    },
    orderHere: "ご注文はこちら",
    order: "注文する",
    yourOrder: "ご注文",
    viewOrder: "注文を見る",
  },
});

type Messages = (typeof SHOP_PLACE_MESSAGES)["en"];

/** One item as a device draws it: the menu's name, the live price and the first photo. */
type PreviewItem = Readonly<{
  id: string;
  sectionId: string;
  name: string;
  price: string | null;
  photo: string | null;
}>;

export function ShopFloor(props: Readonly<{
  menu: MenuDraftSnapshot;
  facts: MenuScreenFacts | null;
  place: ShopPlace;
  onPlace: (place: ShopPlace) => void;
}>): React.ReactNode {
  const messages = useMessages(SHOP_PLACE_MESSAGES);
  return <fieldset className="shop-floor">
    <legend>{messages.legend}</legend>
    <div className="shop-floor-row">
      {SHOP_PLACES.map((place) => <label key={place} className="shop-floor-place" data-place={place}>
        <input
          type="radio"
          name="menu-board-place"
          value={place}
          checked={props.place === place}
          onChange={() => props.onPlace(place)}
        />
        <span className="shop-floor-name">{messages.places[place].name}</span>
        <Device><PlaceScreen place={place} menu={props.menu} facts={props.facts} /></Device>
        <span className="shop-floor-where">{messages.places[place].where}</span>
      </label>)}
    </div>
  </fieldset>;
}

/**
 * One device alone on the wall and the floor, for the step of its place.
 * `screen` replaces what the place's screen draws: the menu screen step
 * draws the board of the chosen style there. As a `thumb`, the device is a
 * small picture of its place, for a card or a tile of the home.
 */
export function ShopPlaceStage(props: Readonly<{
  place: ShopPlace;
  menu: MenuDraftSnapshot;
  facts: MenuScreenFacts | null;
  screen?: React.ReactNode;
  thumb?: boolean;
}>): React.ReactNode {
  return <span className={`shop-floor ${props.thumb === true ? "shop-floor-thumb" : "shop-floor-single"}`} aria-hidden="true">
    <span className="shop-floor-row">
      <span className="shop-floor-place" data-place={props.place}>
        <Device>
          {props.screen ?? <PlaceScreen place={props.place} menu={props.menu} facts={props.facts} />}
        </Device>
        {props.thumb === true ? null : <span className="shop-floor-where" />}
      </span>
    </span>
  </span>;
}

/** A device and its stand; the screen is a picture, so it takes no focus. */
function Device(props: Readonly<{ children: React.ReactNode }>): React.ReactNode {
  return <>
    <span className="shop-device" aria-hidden="true" inert>
      <span className="shop-device-screen">{props.children}</span>
    </span>
    <span className="shop-device-stand" aria-hidden="true" />
  </>;
}

/** What the screen of a place draws, from the shop's menu. */
function PlaceScreen(props: Readonly<{
  place: ShopPlace;
  menu: MenuDraftSnapshot;
  facts: MenuScreenFacts | null;
}>): React.ReactNode {
  const messages = useMessages(SHOP_PLACE_MESSAGES);
  const { menu, facts } = props;
  const items = React.useMemo(() => previewItems(menu, facts), [menu, facts]);
  const sections = React.useMemo(
    () => [...menu.sections].sort((left, right) => left.order - right.order),
    [menu.sections],
  );
  switch (props.place) {
    case "kiosk":
      return <KioskScreen title={menu.title} sections={sections.map((section) => section.title)} items={items} messages={messages} />;
    case "tv":
      return <MenuScreen title={menu.title} sections={sections} items={items} orderUrl={facts?.orderUrl ?? null} />;
    case "table":
      return <TableScreen items={items} messages={messages} />;
    case "qr":
      return <PhoneScreen title={menu.title} items={items} messages={messages} />;
  }
}

/** The menu's items in menu order, with their live price and photo when the shop shows them. */
function previewItems(menu: MenuDraftSnapshot, facts: MenuScreenFacts | null): PreviewItem[] {
  const entries = new Map((facts?.entries ?? []).map((entry) => [entry.menuEntryId, entry]));
  const sectionOrder = new Map(menu.sections.map((section) => [section.id, section.order]));
  return [...menu.items]
    .sort((left, right) =>
      (sectionOrder.get(left.placement.sectionId) ?? 0) - (sectionOrder.get(right.placement.sectionId) ?? 0) ||
      left.placement.order - right.placement.order)
    .map((item) => {
      const entry = entries.get(item.id);
      return {
        id: item.id,
        sectionId: item.placement.sectionId,
        name: item.displayName,
        price: entry === undefined ? null : money(entry.price),
        photo: entry?.image?.url ?? null,
      };
    });
}

/** The first `count` items, with empty tiles where the menu has fewer. */
function firstItems(items: readonly PreviewItem[], count: number): readonly (PreviewItem | null)[] {
  return Array.from({ length: count }, (_, index) => items[index] ?? null);
}

function Photo(props: Readonly<{ item: PreviewItem | null; className: string }>): React.ReactNode {
  const photo = props.item?.photo ?? null;
  return photo === null
    ? <span className={props.className} />
    : <img className={props.className} src={photo} alt="" loading="lazy" decoding="async" />;
}

function Tile(props: Readonly<{ item: PreviewItem | null }>): React.ReactNode {
  return <span className="shop-screen-tile">
    <Photo item={props.item} className="shop-screen-photo" />
    <span className="shop-screen-name">{props.item?.name ?? ""}</span>
    <span className="shop-screen-price">{props.item?.price ?? ""}</span>
  </span>;
}

/** The columns of the menu screen, and the most rows of a column. */
const MENU_SCREEN_COLUMNS = 3;
const MENU_SCREEN_ROWS = 4;

/**
 * The menu screen: three sections of the menu as columns of photo rows. The
 * sections with the most items show, in menu order, so that no column stands
 * nearly empty beside a full one.
 */
function MenuScreen(props: Readonly<{
  title: string;
  sections: readonly Readonly<{ id: string; title: string }>[];
  items: readonly PreviewItem[];
  orderUrl: string | null;
}>): React.ReactNode {
  const language = useLanguage();
  const withItems = props.sections
    .map((section, index) => ({ ...section, index, items: props.items.filter((item) => item.sectionId === section.id) }))
    .filter((section) => section.items.length > 0);
  const filled = [...withItems]
    .sort((left, right) => right.items.length - left.items.length || left.index - right.index)
    .slice(0, MENU_SCREEN_COLUMNS)
    .sort((left, right) => left.index - right.index);
  // A menu with no item yet shows the shape of the board.
  const columns = filled.length > 0
    ? filled
    : Array.from({ length: MENU_SCREEN_COLUMNS }, (_, index) => ({ id: String(index), title: "", items: [] as readonly PreviewItem[] }));
  return <span className="shop-screen shop-screen-tv">
    <span className="shop-screen-head">
      <span className="shop-screen-title">{props.title}</span>
      {props.orderUrl === null ? null : <OrderQr url={props.orderUrl} language={language} />}
    </span>
    <span className="shop-screen-columns">
      {columns.map((section) => <span key={section.id} className="shop-screen-column">
        <span className="shop-screen-section">{section.title}</span>
        {firstItems(section.items, filled.length > 0 ? Math.min(MENU_SCREEN_ROWS, section.items.length) : MENU_SCREEN_ROWS - 1).map((item, index) => <span key={item?.id ?? index} className="shop-screen-row">
          <Photo item={item} className="shop-screen-photo" />
          <span className="shop-screen-row-text">
            <span className="shop-screen-name">{item?.name ?? ""}</span>
            <span className="shop-screen-price">{item?.price ?? ""}</span>
          </span>
        </span>)}
      </span>)}
    </span>
  </span>;
}

function KioskScreen(props: Readonly<{
  title: string;
  sections: readonly string[];
  items: readonly PreviewItem[];
  messages: Messages;
}>): React.ReactNode {
  return <span className="shop-screen shop-screen-kiosk">
    <span className="shop-screen-kicker">{props.title}</span>
    <span className="shop-screen-title">{props.messages.orderHere}</span>
    <span className="shop-screen-chips">
      {props.sections.slice(0, 3).map((section, index) => <span key={section} data-on={index === 0}>{section}</span>)}
    </span>
    <span className="shop-screen-grid">
      {firstItems(props.items, 6).map((item, index) => <Tile key={item?.id ?? index} item={item} />)}
    </span>
    <span className="shop-screen-button">{props.messages.order}</span>
  </span>;
}

function TableScreen(props: Readonly<{ items: readonly PreviewItem[]; messages: Messages }>): React.ReactNode {
  const basket = props.items.slice(0, 2);
  return <span className="shop-screen shop-screen-table">
    <span className="shop-screen-grid">
      {firstItems(props.items, 6).map((item, index) => <Tile key={item?.id ?? index} item={item} />)}
    </span>
    <span className="shop-screen-basket">
      <span className="shop-screen-basket-title">{props.messages.yourOrder}</span>
      {basket.map((item) => <span key={item.id} className="shop-screen-line">
        <span>{item.name}</span>
        <span>{item.price ?? ""}</span>
      </span>)}
      <span className="shop-screen-button">{props.messages.order}</span>
    </span>
  </span>;
}

function PhoneScreen(props: Readonly<{
  title: string;
  items: readonly PreviewItem[];
  messages: Messages;
}>): React.ReactNode {
  return <span className="shop-screen shop-screen-phone">
    <span className="shop-screen-title">{props.title}</span>
    <span className="shop-screen-rows">
      {firstItems(props.items, 5).map((item, index) => <span key={item?.id ?? index} className="shop-screen-row">
        <Photo item={item} className="shop-screen-photo" />
        <span className="shop-screen-row-text">
          <span className="shop-screen-name">{item?.name ?? ""}</span>
          <span className="shop-screen-price">{item?.price ?? ""}</span>
        </span>
        <span className="shop-screen-add">+</span>
      </span>)}
    </span>
    <span className="shop-screen-button">{props.messages.viewOrder}</span>
  </span>;
}
