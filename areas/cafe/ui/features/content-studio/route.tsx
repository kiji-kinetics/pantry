import { useSurfacePlace } from "@kiji-kinetics/ui/features/surface-observation";
import { Select } from "@kiji-kinetics/ui/select";
import { Button, SideDrawer } from "@kiji-kinetics/ui/index";
import { ProductThumb } from "@kiji-kinetics/ui/index";
import React from "react";
import {
  MENU_HOUR_DAYS,
  parseMenuHours,
  type MenuHourDay,
  type MenuHours,
} from "@kiji-kinetics/control-api";
import { useLocation, useNavigate } from "react-router";
import { LeaveGuard } from "@kiji-kinetics/ui/leave-guard";
import { pageAddress, pageLink } from "@kiji-kinetics/ui/page-address";
import { controlRead, controlRefusal, controlWrite } from "@kiji-kinetics/control/portal/control-client";
import {
  MENU_ITEM_LIMIT,
  MENU_SECTION_LIMIT,
  MENU_TEXT_LIMIT,
  type MenuDraftSnapshot,
  type MenuItem,
  type MenuSection,
} from "@kiji-kinetics/menu-draft-crdt";
import {
  DraftMousePointers,
  DraftParticipants,
  type DraftPresenceView,
} from "@kiji-kinetics/collaboration/portal/draft-presence";
import { MenuDraftClient, type MenuDraftView } from "./menu-client";
import {
  MenuLanguageBar,
  MenuSourceTextNote,
  MenuTranslationSheet,
} from "./menu-languages";
import { OrderAheadPanel } from "./order-ahead-panel";
import { MenuItemOptionsField, MenuOptionsPanel } from "./menu-options";
import { parseMenuStockItems, type MenuStockItem } from "./menu-option-stock";
import { formatMoneyMinorEnglish } from "@kiji-kinetics/ui/formatting";
import { MenuBoardsPanel } from "../menu-boards/boards-panel";
import { MenuScreensPanel } from "../menu-boards/screens-panel";
import { GoogleProfilePanel } from "./google-profile-panel";
import "@kiji-kinetics/area-commerce-contract/ui/features/commerce/description-draft/styles.css";
import "./styles.css";
import {
  assertNever,
  isNonNegativeInteger,
  isPositiveInteger,
  isRecord,
} from "@kiji-kinetics/std";
import {
  type MenuDraftReview,
  parseMenuReview,
  parseMenuSnapshot,
} from "@kiji-kinetics/cafe-control-api/portal/content-studio-menu";
import { defineMessages, isMenuLanguage, type MenuLanguage } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { CAFE_MESSAGES } from "../cafe-messages";

/*
 * The text of the Menu items sheet (Plan 101): the menu draft, its
 * publication, the shop address and the serving hours. The menu's title,
 * section names and item names are the shop's content.
 */
const MESSAGES = defineMessages({
  en: {
    sheets: { items: "Menu items", screens: "Screens", "google-maps": "Google Maps", checkout: "Checkout" },
    leaveMenuDraft: "Leave this menu draft?",
    menuViews: "Menu views",
    menuTitle: "Menu title",
    connection: {
      connecting: "Connecting",
      reconnecting: "Reconnecting",
      syncing: "Saving",
    },
    sectionsAndItems: (sections: number, items: number) =>
      `${sections} sections · ${items} items`,
    addSection: "Add section",
    /** The title of a new section, which the person then renames. */
    newSection: (count: number) => `Section ${count}`,
    noSections: "No sections yet.",
    publish: "Publish",
    shopShowsNothing: "The shop shows no items yet.",
    shopShows: (revision: number, entries: number) =>
      `The shop shows revision ${revision} with ${entries} items.`,
    openShop: "Open shop",
    publishing: "Publishing…",
    publishItems: "Publish items",
    published: (revision: number, entries: number) =>
      `Published revision ${revision} with ${entries} items. Customers see it within a few seconds.`,
    optionPrices: "Option prices",
    newOptionPrice: (price: string) => `${price} (new)`,
    shopAddress: "Shop address",
    shopName: "Shop name",
    shopNameRule:
      "3 to 30 lowercase letters, digits and hyphens. An earlier address keeps working.",
    saveAddress: "Save address",
    addressSaved:
      "Saved. The QR code on your screens shows the new address within a few seconds.",
    addressNotSavedConnection:
      "The address did not save. Check your connection, then try again.",
    shopNameFailure: {
      shop_name_invalid:
        "Use 3 to 30 lowercase letters, digits and single hyphens. Start with a letter.",
      shop_name_reserved: "This name is reserved. Choose another name.",
      shop_name_taken: "Another shop uses this name. Choose another name.",
      shop_name_limit:
        "Your shop has used five names, which is the most it can hold.",
      organisation_role_insufficient:
        "Only an owner or an admin can change the shop address.",
    },
    addressNotSaved: "The address did not save. Try again.",
    days: {
      mon: "Mon",
      tue: "Tue",
      wed: "Wed",
      thu: "Thu",
      fri: "Fri",
      sat: "Sat",
      sun: "Sun",
    } satisfies Record<MenuHourDay, string>,
    servingHours: "Serving hours",
    allDay: "All day",
    hoursNote: (timeZone: string) =>
      `Times are in ${timeZone}. Customers cannot order outside these hours.`,
    hoursSlot: (count: number) => `Hours ${count}`,
    from: "From",
    to: "To",
    remove: "Remove",
    addHours: "Add hours",
    notPublishedConnection:
      "The items could not be published. Check your connection, then try again.",
    publishOnlyAdmin: "Only an owner or an admin can publish the items.",
    publicationFailure: {
      menu_draft_changed:
        "Someone changed the items while you published. Wait for Saved, then publish again.",
      menu_draft_empty: "Add at least one item, then publish.",
      cafe_storefront_missing:
        "This shop has no café pickup storefront, so it cannot show the items.",
      menu_publication_conflict:
        "The shop changed while you published. Publish again.",
    },
    notSellable: (items: readonly string[]) =>
      `The café does not sell ${items.join(", ")}. Remove these items, or add them again from the product list.`,
    optionStockInvalid: (options: readonly string[]) =>
      `The stock change of ${options.join(", ")} names a stock item that is gone or that uses another unit.`,
    notPublished: "The items could not be published. Try again.",
    reviewSnapshot: "Review snapshot",
    reviewNote: "A copy of the saved items. It does not publish them.",
    savingSnapshot: "Saving snapshot…",
    saveSnapshot: "Save snapshot",
    revision: (revision: number) => `Revision ${revision}`,
    notFrozen:
      "The saved items could not be frozen. Wait for Saved, then try again.",
    noProducts: "No products to add",
    addItem: "Add item…",
    addItemTo: (section: string) => `Add an item to ${section}`,
    noItems: "No items.",
    nameOf: (item: string) => `Name of ${item}`,
    descriptionOf: (item: string) => `Description of ${item}`,
    sectionFor: (item: string) => `Section for ${item}`,
    removeItem: (item: string) => `Remove ${item}`,
  },
  ja: {
    sheets: { items: "メニュー項目", screens: "画面", "google-maps": "Google マップ", checkout: "チェックアウト" },
    leaveMenuDraft: "このメニューの下書きを離れますか？",
    menuViews: "メニューの表示",
    menuTitle: "メニュー名",
    connection: {
      connecting: "接続中",
      reconnecting: "再接続中",
      syncing: "保存中",
    },
    sectionsAndItems: (sections, items) =>
      `セクション${sections}件 · 商品${items}件`,
    addSection: "セクションを追加",
    newSection: (count) => `セクション${count}`,
    noSections: "まだセクションがありません。",
    publish: "公開",
    shopShowsNothing: "お店にはまだ商品が表示されていません。",
    shopShows: (revision, entries) =>
      `お店には版${revision}（商品${entries}件）が表示されています。`,
    openShop: "お店を開く",
    publishing: "公開中…",
    publishItems: "商品を公開",
    published: (revision, entries) =>
      `版${revision}（商品${entries}件）を公開しました。数秒以内にお客様に表示されます。`,
    optionPrices: "オプションの価格",
    newOptionPrice: (price) => `${price}（新規）`,
    shopAddress: "お店のアドレス",
    shopName: "お店の名前",
    shopNameRule:
      "英小文字、数字、ハイフンで3〜30文字。以前のアドレスも引き続き使えます。",
    saveAddress: "アドレスを保存",
    addressSaved:
      "保存しました。数秒以内に、画面のQRコードが新しいアドレスになります。",
    addressNotSavedConnection:
      "アドレスを保存できませんでした。接続を確認して、もう一度お試しください。",
    shopNameFailure: {
      shop_name_invalid:
        "英小文字、数字、1つずつのハイフンで3〜30文字にしてください。最初は英字にしてください。",
      shop_name_reserved: "この名前は予約済みです。別の名前を選んでください。",
      shop_name_taken:
        "この名前は別のお店が使っています。別の名前を選んでください。",
      shop_name_limit: "このお店はすでに上限の5つの名前を使っています。",
      organisation_role_insufficient:
        "お店のアドレスを変更できるのはオーナーと管理者だけです。",
    },
    addressNotSaved: "アドレスを保存できませんでした。もう一度お試しください。",
    days: {
      mon: "月",
      tue: "火",
      wed: "水",
      thu: "木",
      fri: "金",
      sat: "土",
      sun: "日",
    },
    servingHours: "提供時間",
    allDay: "終日",
    hoursNote: (timeZone) =>
      `時刻は ${timeZone} の時間です。この時間外にはお客様は注文できません。`,
    hoursSlot: (count) => `時間帯${count}`,
    from: "開始",
    to: "終了",
    remove: "外す",
    addHours: "時間帯を追加",
    notPublishedConnection:
      "商品を公開できませんでした。接続を確認して、もう一度お試しください。",
    publishOnlyAdmin: "商品を公開できるのはオーナーと管理者だけです。",
    publicationFailure: {
      menu_draft_changed:
        "公開中に誰かが商品を変更しました。「保存済み」になるまで待ってから、もう一度公開してください。",
      menu_draft_empty: "商品を1つ以上追加してから、公開してください。",
      cafe_storefront_missing:
        "このお店にはカフェの受け取り用ストアがないため、商品を表示できません。",
      menu_publication_conflict:
        "公開中にお店が変更されました。もう一度公開してください。",
    },
    notSellable: (items) =>
      `カフェでは${items.join("、")}を販売していません。これらの商品を外すか、商品の一覧からもう一度追加してください。`,
    optionStockInvalid: (options) =>
      `${options.join("、")}の在庫の増減に、ない在庫品目か単位の違う在庫品目があります。`,
    notPublished: "商品を公開できませんでした。もう一度お試しください。",
    reviewSnapshot: "スナップショットを確認",
    reviewNote: "保存した商品のコピーです。公開はしません。",
    savingSnapshot: "スナップショットを保存中…",
    saveSnapshot: "スナップショットを保存",
    revision: (revision) => `版${revision}`,
    notFrozen:
      "保存した商品を固定できませんでした。「保存済み」になるまで待ってから、もう一度お試しください。",
    noProducts: "追加できる商品がありません",
    addItem: "商品を追加…",
    addItemTo: (section) => `${section}に商品を追加`,
    noItems: "商品がありません。",
    nameOf: (item) => `${item}の名前`,
    descriptionOf: (item) => `${item}の説明`,
    sectionFor: (item) => `${item}のセクション`,
    removeItem: (item) => `${item}を外す`,
  },
});

type Messages = (typeof MESSAGES)["en"];

/** The messages for code outside a component: the failures and the render helpers. */
function studioMessages(): Messages {
  return MESSAGES[portalLanguage()];
}

type MenuReviewState =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; review: MenuDraftReview }>
  | Readonly<{ kind: "failed"; message: string }>;

/** The products the café sells, for the item picker, and the live menu. */
type CafeMenuOptions =
  | Readonly<{ kind: "loading" }>
  | Readonly<{
      kind: "ready";
      products: readonly CafeMenuProduct[];
      published: Readonly<{ revision: number; entries: number }> | null;
      hours: MenuHours | null;
      shopUrl: string | null;
      /** The shop name and its order page address; null without a domain. */
      shopName: ShopNameAddress | null;
      /** Plan 108 phase 3: the stock items that an option's stock change names. */
      stockItems: readonly MenuStockItem[];
    }>
  | Readonly<{ kind: "failed" }>;

type ShopNameAddress = Readonly<{
  name: string | null;
  prefix: string;
  suffix: string;
}>;

type ShopNameSaveState =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "saving" }>
  | Readonly<{ kind: "saved" }>
  | Readonly<{ kind: "failed"; message: string }>;

export type CafeMenuProduct = Readonly<{
  productId: string;
  title: string;
  /** The product's first photo in the shop, or null (Plan 40B). */
  image: Readonly<{ url: string; altText: string }> | null;
}>;

type MenuPublishState =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "publishing" }>
  | Readonly<{
      kind: "published";
      revision: number;
      entries: number;
      sourceTextCounts: Readonly<Partial<Record<MenuLanguage, number>>>;
      /** Plan 108: each changed or new option price of the publication. */
      priceChanges: readonly OptionPriceChange[];
    }>
  | Readonly<{ kind: "failed"; message: string }>;

type Money = Readonly<{ amountMinor: number; currency: string }>;
type OptionPriceChange = Readonly<{ option: string; before: Money | null; after: Money }>;

const INITIAL_MENU_VIEW: MenuDraftView = {
  kind: "connecting",
  draft: { title: "Café menu", sections: [], items: [] },
  participants: [],
  access: "read",
  documentRevision: null,
};

/**
 * The sheets that open over the Menu Designer canvas (Plan 40B): the menu draft's
 * items, with the shop's publication and serving hours, and the screens.
 * The address names the open sheet as `?tab=items` or `?tab=screens`, as
 * the Menus tabs of before did, and the gallery of every board as
 * `?tab=all-menus`. `?tab=google-maps` is the shop's Google profile beside
 * what Pantry has (Plan 105). `?tab=checkout` is the checkout builder of
 * Commerce, which the Portal gives to this page (Plan 170). `?menu=<board id>` names the board that the
 * editor shows; with no board, the page shows the home with every design.
 */
type MenuSheet = "items" | "screens" | "google-maps" | "checkout";

const MENU_SHEETS: readonly MenuSheet[] = ["items", "screens", "google-maps", "checkout"];

export function MenuDraftRoute(
  props: Readonly<{
    organisationId: string;
    /** The checkout builder for the shop's page; absent: no such sheet. */
    checkoutBuilder?: (shopUrl: string | null) => React.ReactNode;
  }>,
): React.ReactNode {
  const client = React.useRef<MenuDraftClient | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const messages = useMessages(MESSAGES);
  // With the chat open, the address of the page beside it names the sheet,
  // so the canvas and an open sheet stay while the chat opens and closes.
  const page = pageAddress(location);
  const search = new URLSearchParams(page.search);
  const requested = search.get("tab");
  const boardId = search.get("menu");
  const sheets = MENU_SHEETS.filter((id) => id !== "checkout" || props.checkoutBuilder !== undefined);
  const sheet: MenuSheet | null = sheets.find((id) => id === requested) ?? null;
  // A move keeps the other part of the address: a sheet keeps the open
  // board, and a board closes the sheet or the gallery over it.
  const go = (change: (next: URLSearchParams) => void): void => {
    const next = new URLSearchParams(page.search);
    change(next);
    const query = next.toString();
    const link = pageLink(location, query === "" ? page.pathname : `${page.pathname}?${query}`);
    void navigate(link.to, { state: link.state });
  };
  const open = (next: MenuSheet | "all-menus" | null): void =>
    go((params) => (next === null ? params.delete("tab") : params.set("tab", next)));
  const openBoard = (next: string | null): void =>
    go((params) => {
      params.delete("tab");
      if (next === null) params.delete("menu");
      else params.set("menu", next);
    });
  useSurfacePlace({
    page: "menus",
    tab: {
      open: sheet ?? (requested === "all-menus" ? "all-menus" : "boards"),
      show: (tab) => open(tab === "boards" ? null : tab),
    },
  });
  // The canvas is the Menu Designer page; these open the sheets over it.
  const links = <nav className="menu-tabs menu-tabs-segmented menu-board-menu-links" aria-label={messages.menuViews}>
    {sheets.map((id) => <button
      key={id}
      type="button"
      aria-pressed={sheet === id}
      onClick={() => open(sheet === id ? null : id)}
    >
      {messages.sheets[id]}
    </button>)}
  </nav>;
  const label = sheet === null ? "" : messages.sheets[sheet];
  // The Portal's side drawer, from the inline end over the canvas: Escape,
  // the close button and a click beside it go back to the canvas.
  const sheetView = sheet === null ? null : <SideDrawer
    open
    title={label}
    close={() => open(null)}
    className={`menu-board-sheet-drawer menu-board-sheet-${sheet}`}
  >
    <div className="side-drawer-body menu-board-sheet-body">
      {sheet === "items"
        ? <MenuDraftEditor organisationId={props.organisationId} client={client} />
        : sheet === "screens"
          ? <MenuScreensPanel organisationId={props.organisationId} />
          : sheet === "checkout"
          ? <CheckoutBuilderSheet organisationId={props.organisationId} builder={props.checkoutBuilder} />
          : <GoogleProfilePanel
              organisationId={props.organisationId}
              returnPath={`${page.pathname}?tab=google-maps`}
              signInFailed={new URLSearchParams(page.search).has("google_profile")}
            />}
    </div>
  </SideDrawer>;
  return (
    <div className="content-studio-stack">
      <MenuBoardsPanel
        organisationId={props.organisationId}
        menuLinks={links}
        sheet={sheetView}
        boardId={boardId}
        onBoard={openBoard}
        gallery={requested === "all-menus"}
        onGallery={(shown) => open(shown ? "all-menus" : null)}
        onScreens={() => open("screens")}
        onMenuItems={() => open("items")}
      />
      <LeaveGuard
        page="menus"
        unsaved={hasUnsyncedMenu.bind(null, client)}
        title={messages.leaveMenuDraft}
      />
    </div>
  );
}

/** The checkout builder with the address of the shop's order page. */
function CheckoutBuilderSheet(
  props: Readonly<{
    organisationId: string;
    builder: ((shopUrl: string | null) => React.ReactNode) | undefined;
  }>,
): React.ReactNode {
  const [options, setOptions] = React.useState<CafeMenuOptions>({ kind: "loading" });
  React.useEffect(loadCafeMenuOptions.bind(null, props.organisationId, setOptions), [props.organisationId]);
  if (options.kind === "loading") return null;
  return props.builder?.(options.kind === "ready" ? options.shopUrl : null);
}

function hasUnsyncedMenu(
  client: React.RefObject<MenuDraftClient | null>,
): boolean {
  return client.current?.hasUnsyncedEdits() ?? false;
}

function MenuDraftEditor(
  props: Readonly<{
    organisationId: string;
    client: React.RefObject<MenuDraftClient | null>;
  }>,
): React.ReactNode {
  const surface = React.useRef<HTMLElement>(null);
  const client = props.client;
  const [view, setView] = React.useState<MenuDraftView>(INITIAL_MENU_VIEW);
  const [review, setReview] = React.useState<MenuReviewState>({ kind: "idle" });
  const [options, setOptions] = React.useState<CafeMenuOptions>({ kind: "loading" });
  const [publication, setPublication] = React.useState<MenuPublishState>({ kind: "idle" });
  const [showing, setShowing] = React.useState<MenuLanguage | null>(null);
  React.useEffect(connectMenuEditor.bind(null, props.organisationId, surface, client, setView), [props.organisationId]);
  React.useEffect(loadCafeMenuOptions.bind(null, props.organisationId, setOptions), [props.organisationId]);
  const products = options.kind === "ready" ? options.products : [];
  const readOnly = view.access === "read" || view.kind === "failed";
  const messages = useMessages(MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  const cafe = useMessages(CAFE_MESSAGES);
  return <section ref={surface} className="content-studio-menu">
    <DraftMousePointers participants={menuPresenceViews(view)} />
    <header className="content-studio-header">
      <input
        className="content-studio-menu-title"
        aria-label={messages.menuTitle}
        value={view.draft.title}
        maxLength={MENU_TEXT_LIMIT}
        readOnly={readOnly}
        onChange={renameMenu.bind(null, client)}
      />
      <div className="content-studio-status">
        <span className="description-draft-sync-status" data-state={view.kind}>{menuConnectionLabel(view, messages, cafe.saved, common.workState.failed)}</span>
        <DraftParticipants participants={menuPresenceViews(view)} />
      </div>
    </header>
    <div className="content-studio-menu-toolbar">
      <span>{messages.sectionsAndItems(view.draft.sections.length, view.draft.items.length)}</span>
      <Button
        variant="secondary"
        disabled={readOnly || view.draft.sections.length >= MENU_SECTION_LIMIT}
        onClick={addMenuSection.bind(null, client, view.draft)}
      >
        {messages.addSection}
      </Button>
    </div>
    <MenuLanguageBar draft={view.draft} readOnly={readOnly} client={client} showing={translationShown(view.draft, showing)} onShow={setShowing} />
    {view.draft.sections.length === 0 ? (
      <p className="content-studio-menu-empty">{messages.noSections}</p>
    ) : null}
    {translationShown(view.draft, showing) === null ? (
      <>
        <div className="content-studio-menu-board">
          {view.draft.sections.map(renderMenuSection.bind(null, client, view.draft, readOnly, products))}
        </div>
        <MenuOptionsPanel
          draft={view.draft}
          readOnly={readOnly}
          client={client}
          stockItems={options.kind === "ready" ? options.stockItems : []}
        />
      </>
    ) : (
      <MenuTranslationSheet draft={view.draft} language={translationShown(view.draft, showing) ?? "en"} readOnly={readOnly} client={client} />
    )}
    {view.kind === "failed" ? <p className="description-draft-error">{view.message}</p> : null}
    <MenuPublishPanel
      options={options}
      state={publication}
      canPublish={view.kind === "synced" && !readOnly && view.draft.items.length > 0}
      onPublish={publishCafeMenu.bind(null, props.organisationId, view.draft, setPublication, setOptions)}
    />
    {options.kind === "ready" ? <OrderAheadPanel
      organisationId={props.organisationId}
      publication={JSON.stringify([options.published?.revision ?? 0, options.hours])}
    /> : null}
    {options.kind === "ready" && options.shopName !== null ? <ShopNamePanel
      organisationId={props.organisationId}
      address={options.shopName}
      setOptions={setOptions}
    /> : null}
    <MenuReviewPanel
      state={review}
      canReview={view.kind === "synced" && !readOnly}
      onReview={requestMenuReview.bind(null, props.organisationId, setReview)}
    />
  </section>;
}

function MenuPublishPanel(props: Readonly<{
  options: CafeMenuOptions;
  state: MenuPublishState;
  canPublish: boolean;
  /** Undefined keeps the menu's hours: this page could not read them. */
  onPublish: (hours: MenuHours | null | undefined) => void;
}>): React.ReactNode {
  const savedHours = props.options.kind === "ready" ? props.options.hours : null;
  // An edit stays until this panel publishes it. A new read of the options
  // (a shop-name save, a publish) replaces only hours that the person did
  // not change, or the hours that this panel sent once the shop has them.
  const savedKey = JSON.stringify(savedHours);
  const [edit, setEdit] = React.useState<Readonly<{ hours: MenuHours | null }> | null>(null);
  const sentFrom = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (sentFrom.current === null || sentFrom.current === savedKey) return;
    sentFrom.current = null;
    setEdit(null);
  }, [savedKey]);
  React.useEffect(() => {
    if (props.state.kind === "failed") sentFrom.current = null;
  }, [props.state.kind]);
  const hours = edit === null ? savedHours : edit.hours;
  const setHours = (next: MenuHours | null): void =>
    setEdit(JSON.stringify(next) === savedKey ? null : { hours: next });
  const publish = (): void => {
    if (props.options.kind !== "ready") return props.onPublish(undefined);
    sentFrom.current = edit === null ? null : savedKey;
    props.onPublish(hours);
  };
  const published = props.options.kind === "ready" ? props.options.published : null;
  const shopUrl = props.options.kind === "ready" ? props.options.shopUrl : null;
  const messages = useMessages(MESSAGES);
  return <div className="content-studio-review content-studio-publish">
    <div>
      <h3>{messages.publish}</h3>
      <p>
        {published === null
          ? messages.shopShowsNothing
          : messages.shopShows(published.revision, published.entries)}
      </p>
      {shopUrl === null ? null : <a className="content-studio-shop-link" href={shopUrl} target="_blank" rel="noopener noreferrer">
        {messages.openShop}
      </a>}
    </div>
    {props.options.kind === "ready" ? <MenuHoursEditor hours={hours} setHours={setHours} /> : null}
    <Button variant="primary" disabled={!props.canPublish || props.state.kind === "publishing"} onClick={publish}>
      {props.state.kind === "publishing" ? messages.publishing : messages.publishItems}
    </Button>
    {props.state.kind === "published" ? <p className="content-studio-published" role="status">
      {messages.published(props.state.revision, props.state.entries)}
    </p> : null}
    {props.state.kind === "published" && props.state.priceChanges.length > 0 ? <div className="content-studio-price-changes">
      <span>{messages.optionPrices}</span>
      <ul>
        {props.state.priceChanges.map((change) => <li key={change.option}>
          {change.option}: {change.before === null
            ? messages.newOptionPrice(moneyText(change.after))
            : `${moneyText(change.before)} → ${moneyText(change.after)}`}
        </li>)}
      </ul>
    </div> : null}
    {props.state.kind === "published" ? <MenuSourceTextNote counts={props.state.sourceTextCounts} /> : null}
    {props.state.kind === "failed" ? <p className="description-draft-error" role="alert">{props.state.message}</p> : null}
  </div>;
}

/**
 * The address of the shop's QR order page. Customers open it from the QR
 * code on the shop's screens and table cards; an earlier address keeps
 * opening the shop.
 */
function ShopNamePanel(props: Readonly<{
  organisationId: string;
  address: ShopNameAddress;
  setOptions: React.Dispatch<React.SetStateAction<CafeMenuOptions>>;
}>): React.ReactNode {
  const [name, setName] = React.useState(props.address.name ?? "");
  const [state, setState] = React.useState<ShopNameSaveState>({ kind: "idle" });
  const unchanged = name === (props.address.name ?? "");
  const messages = useMessages(MESSAGES);
  const cafe = useMessages(CAFE_MESSAGES);
  const save = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void saveShopName(props.organisationId, name, setState, props.setOptions);
  };
  return <form className="content-studio-review content-studio-shop-name" onSubmit={save}>
    <div>
      <h3>{messages.shopAddress}</h3>
      <label className="content-studio-shop-address">
        <span aria-hidden="true">{props.address.prefix}</span>
        <input
          aria-label={messages.shopName}
          value={name}
          maxLength={30}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          placeholder="your-shop"
          aria-describedby="content-studio-shop-address-rule"
          onChange={(event) => {
            setName(event.currentTarget.value.toLowerCase());
            setState({ kind: "idle" });
          }}
        />
        <span aria-hidden="true">{props.address.suffix}</span>
      </label>
      <p id="content-studio-shop-address-rule" className="content-studio-shop-rule">
        {messages.shopNameRule}
      </p>
    </div>
    <Button variant="secondary" type="submit" disabled={unchanged || name.length === 0 || state.kind === "saving"}>
      {state.kind === "saving" ? cafe.saving : messages.saveAddress}
    </Button>
    {state.kind === "saved" ? <p className="content-studio-published" role="status">
      {messages.addressSaved}
    </p> : null}
    {state.kind === "failed" ? <p className="description-draft-error" role="alert">{state.message}</p> : null}
  </form>;
}

async function saveShopName(
  organisationId: string,
  name: string,
  setState: React.Dispatch<React.SetStateAction<ShopNameSaveState>>,
  setOptions: React.Dispatch<React.SetStateAction<CafeMenuOptions>>,
): Promise<void> {
  setState({ kind: "saving" });
  try {
    const raw = await controlWrite(
      `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/shop-name`,
      "PUT",
      { name },
    );
    if (isRecord(raw) && raw.ok === true) {
      setState({ kind: "saved" });
      const options = await readCafeMenuOptions(organisationId);
      setOptions(options);
      return;
    }
    setState({ kind: "failed", message: shopNameFailure(isRecord(raw) ? raw.error : undefined) });
  } catch (error) {
    const refused = controlRefusal(error);
    setState(refused === null
      ? { kind: "failed", message: studioMessages().addressNotSavedConnection }
      : { kind: "failed", message: shopNameFailure(isRecord(refused.body) ? refused.body.error : undefined) });
  }
}

function shopNameFailure(error: unknown): string {
  const messages = studioMessages();
  return (
    wordsForCode(messages.shopNameFailure, error) ?? messages.addressNotSaved
  );
}

/** The words of a refusal code that the catalogue knows, else null. */
function wordsForCode(
  words: Readonly<Record<string, string>>,
  code: unknown,
): string | null {
  return Object.entries(words).find(([key]) => key === code)?.[1] ?? null;
}

function loadCafeMenuOptions(
  organisationId: string,
  setOptions: React.Dispatch<React.SetStateAction<CafeMenuOptions>>,
): () => void {
  let current = true;
  void readCafeMenuOptions(organisationId).then(
    (options) => {
      if (current) setOptions(options);
    },
    () => {
      if (current) setOptions({ kind: "failed" });
    },
  );
  return () => {
    current = false;
  };
}

/** All day, or repeating hours on the shop's clock. Each slot ends the day it starts. */
function MenuHoursEditor(props: Readonly<{
  hours: MenuHours | null;
  setHours: (hours: MenuHours | null) => void;
}>): React.ReactNode {
  const { hours, setHours } = props;
  const messages = useMessages(MESSAGES);
  const newSlot = { days: [...MENU_HOUR_DAYS], startsAt: "07:00", endsAt: "11:00" };
  const setSlot = (index: number, slot: MenuHours["slots"][number]): void => {
    if (hours !== null)
      setHours({ ...hours, slots: hours.slots.map((current, at) => at === index ? slot : current) });
  };
  return <fieldset className="content-studio-hours">
    <legend>{messages.servingHours}</legend>
    <label>
      <input
        type="checkbox"
        checked={hours === null}
        onChange={(event) => setHours(event.target.checked
          ? null
          : { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, slots: [newSlot] })}
      />
      {messages.allDay}
    </label>
    {hours === null ? null : <>
      <p>{messages.hoursNote(hours.timeZone)}</p>
      {hours.slots.map((slot, index) => <div key={index} className="content-studio-hours-slot" role="group" aria-label={messages.hoursSlot(index + 1)}>
        <div className="content-studio-hours-days">
          {MENU_HOUR_DAYS.map((day) => <label key={day}>
            <input
              type="checkbox"
              checked={slot.days.includes(day)}
              onChange={(event) => setSlot(index, {
                ...slot,
                days: MENU_HOUR_DAYS.filter((candidate) =>
                  candidate === day ? event.target.checked : slot.days.includes(candidate)),
              })}
            />
            {messages.days[day]}
          </label>)}
        </div>
        <label>{messages.from} <input type="time" value={slot.startsAt} onChange={(event) => setSlot(index, { ...slot, startsAt: event.target.value })} /></label>
        <label>{messages.to} <input type="time" value={slot.endsAt === "24:00" ? "23:59" : slot.endsAt} onChange={(event) => setSlot(index, { ...slot, endsAt: event.target.value })} /></label>
        {hours.slots.length === 1 ? null : <Button
          variant="secondary"
          onClick={() => setHours({ ...hours, slots: hours.slots.filter((_, at) => at !== index) })}
        >{messages.remove}</Button>}
      </div>)}
      <Button variant="secondary" onClick={() => setHours({ ...hours, slots: [...hours.slots, newSlot] })}>{messages.addHours}</Button>
    </>}
  </fieldset>;
}

export async function readCafeMenuOptions(organisationId: string): Promise<CafeMenuOptions> {
  const raw = await controlRead(cafeMenuPublicationPath(organisationId)).catch(refusedAsNull);
  if (!isRecord(raw) || raw.ok !== true || !Array.isArray(raw.products)) return { kind: "failed" };
  const products: CafeMenuProduct[] = [];
  for (const product of raw.products) {
    if (isRecord(product) && typeof product.productId === "string" && typeof product.title === "string")
      products.push({ productId: product.productId, title: product.title, image: productPhoto(product.image) });
  }
  const published = isRecord(raw.published) && isPositiveInteger(raw.published.revision) &&
    isNonNegativeInteger(raw.published.entries)
    ? { revision: raw.published.revision, entries: raw.published.entries }
    : null;
  const shopUrl = typeof raw.shopUrl === "string" && raw.shopUrl.startsWith("http") ? raw.shopUrl : null;
  const shopName = isRecord(raw.shopName) &&
    (raw.shopName.name === null || typeof raw.shopName.name === "string") &&
    typeof raw.shopName.prefix === "string" && typeof raw.shopName.suffix === "string"
    ? { name: raw.shopName.name, prefix: raw.shopName.prefix, suffix: raw.shopName.suffix }
    : null;
  const hours = parseMenuHours(raw.hours);
  const stockItems = parseMenuStockItems(raw.stockItems);
  return { kind: "ready", products, published, hours, shopUrl, shopName, stockItems };
}

function productPhoto(value: unknown): CafeMenuProduct["image"] {
  if (!isRecord(value) || typeof value.url !== "string" || typeof value.altText !== "string") return null;
  return value.url.startsWith("https://") || value.url.startsWith("http://") ? { url: value.url, altText: value.altText } : null;
}

/**
 * Publishes the saved draft revision that matches the menu on the screen,
 * so the shop shows what the person saw.
 */
async function publishCafeMenu(
  organisationId: string,
  shown: MenuDraftSnapshot,
  setPublication: React.Dispatch<React.SetStateAction<MenuPublishState>>,
  setOptions: React.Dispatch<React.SetStateAction<CafeMenuOptions>>,
  hours: MenuHours | null | undefined,
): Promise<void> {
  setPublication({ kind: "publishing" });
  try {
    const saved = await readSavedMenu(organisationId);
    if (saved === null || JSON.stringify(saved.draft) !== JSON.stringify(shown)) {
      setPublication({ kind: "failed", message: publicationFailure(409, { error: "menu_draft_changed" }) });
      return;
    }
    const documentRevision = saved.revision;
    const raw = await controlWrite(cafeMenuPublicationPath(organisationId), "POST", { documentRevision, hours });
    if (isRecord(raw) && isRecord(raw.menu) && isPositiveInteger(raw.menu.revision) &&
      isNonNegativeInteger(raw.menu.entries)) {
      setPublication({
        kind: "published",
        revision: raw.menu.revision,
        entries: raw.menu.entries,
        sourceTextCounts: parseSourceTextCounts(raw.menu.sourceTextCounts),
        priceChanges: parsePriceChanges(raw.menu.priceChanges),
      });
      setOptions(await readCafeMenuOptions(organisationId));
      return;
    }
    // A response that Pantry accepted is not a 403.
    setPublication({ kind: "failed", message: publicationFailure(200, raw) });
  } catch (error) {
    const refused = controlRefusal(error);
    setPublication(refused === null
      ? { kind: "failed", message: studioMessages().notPublishedConnection }
      : { kind: "failed", message: publicationFailure(refused.status, refused.body) });
  }
}

async function readSavedMenu(
  organisationId: string,
): Promise<Readonly<{ revision: number; draft: MenuDraftSnapshot }> | null> {
  const raw = await controlRead(
    `/v1/control/organisations/${encodeURIComponent(organisationId)}/collaboration/menu-draft`,
  ).catch(refusedAsNull);
  if (!isRecord(raw) || raw.ok !== true || !isRecord(raw.value) || !isPositiveInteger(raw.value.revision))
    return null;
  const draft = parseMenuSnapshot(raw.value.draft);
  return draft === null ? null : { revision: raw.value.revision, draft };
}

function publicationFailure(status: number, raw: unknown): string {
  const messages = studioMessages();
  const error = isRecord(raw) ? raw.error : undefined;
  if (status === 403) return messages.publishOnlyAdmin;
  if (error === "menu_items_not_sellable") {
    const items =
      isRecord(raw) && Array.isArray(raw.items)
        ? raw.items.filter(isMenuText)
        : [];
    return messages.notSellable(items);
  }
  // Plan 108 phase 3: the options whose stock change Commerce would refuse.
  if (error === "menu_option_stock_invalid") {
    const options =
      isRecord(raw) && Array.isArray(raw.options)
        ? raw.options.filter(isMenuText)
        : [];
    return messages.optionStockInvalid(options);
  }
  return (
    wordsForCode(messages.publicationFailure, error) ?? messages.notPublished
  );
}

function isMenuText(value: unknown): value is string {
  return typeof value === "string";
}

function cafeMenuPublicationPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/menu-publication`;
}

function MenuReviewPanel(props: Readonly<{
  state: MenuReviewState;
  canReview: boolean;
  onReview: () => void;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return <div className="content-studio-review">
    <div>
      <h3>{messages.reviewSnapshot}</h3>
      <p>{messages.reviewNote}</p>
    </div>
    <Button variant="secondary" disabled={!props.canReview || props.state.kind === "loading"} onClick={props.onReview}>
      {props.state.kind === "loading" ? messages.savingSnapshot : messages.saveSnapshot}
    </Button>
    {props.state.kind === "ready" ? <div className="content-studio-reviewed">
      <strong>{messages.revision(props.state.review.documentRevision)}</strong>
      <span>{props.state.review.draft.title}</span>
      <p>{messages.sectionsAndItems(props.state.review.draft.sections.length, props.state.review.draft.items.length)}</p>
    </div> : null}
    {props.state.kind === "failed" ? <p className="description-draft-error">{props.state.message}</p> : null}
  </div>;
}

async function requestMenuReview(
  organisationId: string,
  setReview: React.Dispatch<React.SetStateAction<MenuReviewState>>,
): Promise<void> {
  setReview({ kind: "loading" });
  try {
    const raw = await requestFrozenReview(
      `/v1/control/organisations/${encodeURIComponent(organisationId)}/collaboration/menu-draft/review`,
    );
    const review = parseMenuReview(raw);
    if (review === null) throw new Error("review unavailable");
    setReview({ kind: "ready", review });
  } catch {
    setReview({ kind: "failed", message: studioMessages().notFrozen });
  }
}

function renderMenuSection(
  client: React.RefObject<MenuDraftClient | null>,
  draft: MenuDraftSnapshot,
  readOnly: boolean,
  products: readonly CafeMenuProduct[],
  section: MenuSection,
): React.ReactNode {
  const messages = studioMessages();
  const items = draft.items.filter(menuItemInSection.bind(null, section.id));
  const additions = [{ value: "", label: products.length === 0 ? messages.noProducts : messages.addItem }, ...products.map(productItem)];
  return <div
    key={section.id}
    className="content-studio-menu-section"
    onDragOver={allowMenuDrop}
    onDrop={dropMenuItem.bind(null, client, section.id, items.length)}
    onFocus={selectMenuSection.bind(null, client, section.id)}
    onBlur={clearMenuSelection.bind(null, client)}
  >
    <div className="content-studio-menu-section-header">
      <h3>{section.title}</h3>
      <Select.Root
        items={additions}
        value=""
        disabled={readOnly || draft.items.length >= MENU_ITEM_LIMIT || products.length === 0}
        onValueChange={addMenuProduct.bind(null, client, products, section.id, items.length)}
      >
        <Select.Trigger aria-label={messages.addItemTo(section.title)} className="content-studio-menu-add"><Select.Value /></Select.Trigger>
        <Select.Popup>{additions.map(renderMenuSelectItem)}</Select.Popup>
      </Select.Root>
    </div>
    <div className="content-studio-menu-items">
      {items.length === 0 ? <p className="content-studio-menu-empty">{messages.noItems}</p> : null}
      {items.map(renderMenuItem.bind(null, client, draft, readOnly, products))}
    </div>
  </div>;
}

function renderMenuItem(
  client: React.RefObject<MenuDraftClient | null>,
  draft: MenuDraftSnapshot,
  readOnly: boolean,
  products: readonly CafeMenuProduct[],
  item: MenuItem,
): React.ReactNode {
  const messages = studioMessages();
  const photo = products.find((product) => product.productId === item.productId)?.image ?? null;
  return <article
    key={item.id}
    className="content-studio-menu-item"
    draggable={!readOnly}
    onDragStart={startMenuDrag.bind(null, client, item.id)}
    onFocus={selectMenuItem.bind(null, client, item.id)}
    onBlur={clearMenuSelection.bind(null, client)}
  >
    <span className="content-studio-menu-grip" aria-hidden="true">⋮⋮</span>
    <ProductThumb title={item.displayName} imageUrl={photo?.url} size="row" />
    <input
      aria-label={messages.nameOf(item.displayName)}
      value={item.displayName}
      maxLength={MENU_TEXT_LIMIT}
      readOnly={readOnly}
      onChange={editMenuItemName.bind(null, client, item)}
    />
    <textarea
      aria-label={messages.descriptionOf(item.displayName)}
      rows={2}
      value={item.description}
      maxLength={MENU_TEXT_LIMIT}
      readOnly={readOnly}
      onChange={editMenuItemDescription.bind(null, client, item)}
    />
    <div className="content-studio-menu-placement">
      <Select.Root
        items={draft.sections.map(menuSectionItem)}
        value={item.placement.sectionId}
        disabled={readOnly}
        onValueChange={moveMenuItemToSection.bind(null, client, draft, item)}
      >
        <Select.Trigger aria-label={messages.sectionFor(item.displayName)}><Select.Value /></Select.Trigger>
        <Select.Popup>{draft.sections.map(renderMenuSectionOption)}</Select.Popup>
      </Select.Root>
    </div>
    <MenuItemOptionsField item={item} draft={draft} readOnly={readOnly} client={client} />
    <Button variant="secondary" aria-label={messages.removeItem(item.displayName)} disabled={readOnly} onClick={deleteMenuItem.bind(null, client, item.id)}>
      {messages.remove}
    </Button>
  </article>;
}

function menuSectionItem(section: MenuSection): { value: string; label: string } {
  return { value: section.id, label: section.title };
}

function renderMenuSectionOption(section: MenuSection): React.ReactNode {
  return <Select.Item key={section.id} value={section.id}>{section.title}</Select.Item>;
}

function moveMenuItemToSection(
  client: React.RefObject<MenuDraftClient | null>,
  draft: MenuDraftSnapshot,
  item: MenuItem,
  sectionId: string | null,
): void {
  for (const section of draft.sections) {
    if (section.id !== sectionId) continue;
    let order = 0;
    for (const existing of draft.items) {
      if (existing.placement.sectionId === sectionId) order += 1;
    }
    client.current?.moveItem(item.id, { sectionId, order });
    return;
  }
}

function connectMenuEditor(
  organisationId: string,
  surface: React.RefObject<HTMLElement | null>,
  clientRef: React.RefObject<MenuDraftClient | null>,
  setView: React.Dispatch<React.SetStateAction<MenuDraftView>>,
): () => void {
  if (surface.current === null) return noCleanup;
  const client = new MenuDraftClient(organisationId, surface.current, setView);
  clientRef.current = client;
  return disconnectMenuEditor.bind(null, clientRef, client);
}

function disconnectMenuEditor(ref: React.RefObject<MenuDraftClient | null>, client: MenuDraftClient): void {
  ref.current = null;
  client.dispose();
}

function renameMenu(client: React.RefObject<MenuDraftClient | null>, event: React.ChangeEvent<HTMLInputElement>): void {
  client.current?.rename(event.currentTarget.value);
}

function addMenuSection(client: React.RefObject<MenuDraftClient | null>, draft: MenuDraftSnapshot): void {
  client.current?.addSection({
    id: `section_${crypto.randomUUID().replaceAll("-", "")}`,
    title: studioMessages().newSection(draft.sections.length + 1),
    order: draft.sections.length,
  });
}

function productItem(product: CafeMenuProduct): { value: string; label: string } {
  return { value: product.productId, label: product.title };
}

function renderMenuSelectItem(item: { value: string; label: string }): React.ReactNode {
  return <Select.Item key={item.value} value={item.value}>{item.label}</Select.Item>;
}

/** An item names a product that the café sells, so the menu can publish. */
function addMenuProduct(
  client: React.RefObject<MenuDraftClient | null>,
  products: readonly CafeMenuProduct[],
  sectionId: string,
  order: number,
  productId: string | null,
): void {
  const product = products.find((candidate) => candidate.productId === productId);
  if (product === undefined) return;
  client.current?.addItem({
    id: `item_${crypto.randomUUID().replaceAll("-", "")}`,
    productId: product.productId,
    displayName: product.title,
    description: "",
    placement: { sectionId, order },
  });
}

function editMenuItemName(
  client: React.RefObject<MenuDraftClient | null>,
  item: MenuItem,
  event: React.ChangeEvent<HTMLInputElement>,
): void {
  client.current?.renameItem(item.id, event.currentTarget.value);
}

function editMenuItemDescription(
  client: React.RefObject<MenuDraftClient | null>,
  item: MenuItem,
  event: React.ChangeEvent<HTMLTextAreaElement>,
): void {
  client.current?.describeItem(item.id, event.currentTarget.value);
}

function deleteMenuItem(client: React.RefObject<MenuDraftClient | null>, itemId: string): void {
  client.current?.deleteItem(itemId);
}

function startMenuDrag(
  client: React.RefObject<MenuDraftClient | null>,
  itemId: string,
  event: React.DragEvent<HTMLElement>,
): void {
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("application/x-pantry-menu-item", itemId);
  client.current?.select({ kind: "item", itemId });
}

function allowMenuDrop(event: React.DragEvent<HTMLElement>): void {
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
}

function dropMenuItem(
  client: React.RefObject<MenuDraftClient | null>,
  sectionId: string,
  order: number,
  event: React.DragEvent<HTMLElement>,
): void {
  event.preventDefault();
  const itemId = event.dataTransfer.getData("application/x-pantry-menu-item");
  if (itemId.length === 0) return;
  client.current?.moveItem(itemId, { sectionId, order });
  client.current?.select({ kind: "item", itemId });
}

function selectMenuSection(client: React.RefObject<MenuDraftClient | null>, sectionId: string): void {
  client.current?.select({ kind: "section", sectionId });
}

function selectMenuItem(client: React.RefObject<MenuDraftClient | null>, itemId: string): void {
  client.current?.select({ kind: "item", itemId });
}

function clearMenuSelection(
  client: React.RefObject<MenuDraftClient | null>,
  event: React.FocusEvent<HTMLElement>,
): void {
  if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
  client.current?.select(null);
}

function menuItemInSection(sectionId: string, item: MenuItem): boolean {
  return item.placement.sectionId === sectionId;
}

function menuPresenceViews(view: MenuDraftView): readonly DraftPresenceView[] {
  return view.participants.map(menuPresenceView);
}

function menuPresenceView(participant: MenuDraftView["participants"][number]): DraftPresenceView {
  return { ...participant, selection: null };
}

function menuConnectionLabel(
  view: MenuDraftView,
  messages: Messages,
  saved: string,
  failed: string,
): string {
  switch (view.kind) {
    case "connecting":
    case "reconnecting":
    case "syncing":
      return messages.connection[view.kind];
    case "synced":
      return saved;
    case "failed":
      return failed;
    default:
      return assertNever(view, "Unexpected content studio state");
  }
}

function requestFrozenReview(path: string): Promise<unknown> {
  return controlWrite(path, "POST", {});
}

/** A read that Pantry refused with a JSON body reads as nothing; any other failure stays one. */
function refusedAsNull(error: unknown): null {
  if (controlRefusal(error) !== null) return null;
  throw error;
}

function noCleanup(): void {}

/** The language that the sheet shows; null shows the menu in its source language. */
function translationShown(
  draft: MenuDraftSnapshot,
  showing: MenuLanguage | null,
): MenuLanguage | null {
  return showing !== null && (draft.languages ?? []).includes(showing) ? showing : null;
}

/** The publication's count of texts in the source language, by language. */
function parseSourceTextCounts(value: unknown): Readonly<Partial<Record<MenuLanguage, number>>> {
  const counts: Partial<Record<MenuLanguage, number>> = {};
  if (!isRecord(value)) return counts;
  for (const [language, count] of Object.entries(value)) {
    if (isMenuLanguage(language) && isNonNegativeInteger(count)) counts[language] = count;
  }
  return counts;
}

/** The publication's option price changes (Plan 108); a bad entry is left out. */
function parsePriceChanges(value: unknown): readonly OptionPriceChange[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((change: unknown) => {
    if (!isRecord(change) || typeof change.option !== "string") return [];
    const after = parseMoney(change.after);
    const before = change.before === null ? null : parseMoney(change.before);
    return after === null || (change.before !== null && before === null)
      ? []
      : [{ option: change.option, before, after }];
  });
}

function parseMoney(value: unknown): Money | null {
  return isRecord(value) && isNonNegativeInteger(value.amountMinor) && typeof value.currency === "string"
    ? { amountMinor: value.amountMinor, currency: value.currency }
    : null;
}

function moneyText(money: Money): string {
  return formatMoneyMinorEnglish(money.amountMinor, money.currency);
}
