import React from "react";
import { formatMoneyMinorEnglish } from "@kiji-kinetics/ui/formatting";
import {
  releaseItem,
  releaseSection,
  type MenuBoardReleaseItem,
  type MenuBoardReleaseSection,
  type MenuScreenEntry,
  type MenuScreenFacts,
  type MenuScreenPhoto,
} from "@kiji-kinetics/cafe-control-api";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { qrCode } from "@kiji-kinetics/std/qr-code";
import type { Variant } from "@kiji-kinetics/type-utils";

export { localizeBoardContent } from "./board-languages";
import type { MenuScreenPickup } from "@kiji-kinetics/control-api";
import {
  MENU_BOARD_ITEM_ROWS,
  MENU_BOARD_LAYOUTS,
  MENU_BOARD_SCREEN_SIZES,
  MENU_BOARD_DEFAULT_STYLE,
  READABLE_CONTRAST,
  contrastRatio,
  frameElements,
  isMenuBoardPhotoRow,
  isMenuBoardPickupLayout,
  menuBoardBandGrid,
  menuBoardCanvasRects,
  type MenuBoardElement,
  type MenuBoardFrameId,
  type MenuBoardLayout,
  type MenuBoardPage,
  type MenuBoardRect,
  type MenuBoardFontFamily,
  type MenuBoardItemRow,
  type MenuBoardScreenShape,
  type MenuBoardStyle,
} from "@kiji-kinetics/menu-board-crdt/board";
import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import { fitLists } from "./board-fit";
import "./board-fonts";
import type { BoardContent } from "./board-languages";
import { BoardTap, boardPageContent, type BoardTapHandler } from "./board-tap";
import "./board-view.css";

export type { BoardContent };

const BOARD_WORDS = defineMessages({
  en: {
    soldOut: "Sold out",
    notServing: "Not serving now",
    orderQr: "QR code for the order page",
    sectionMissing: "This section is not in Menu items.",
    productMissing: "This product is not in Menu items.",
    featuredMissing: "The featured item is not in Menu items.",
    wasPrice: (price: string) => `Was ${price}`,
    pickupOffline: "Offline. These order codes are not verified.",
    pickup: {
      preparing: { hint: "We are making these orders now.", empty: "No order is in the kitchen." },
      ready: { hint: "Please collect at the counter.", empty: "No order is ready yet." },
    },
  },
  ja: {
    soldOut: "売り切れ",
    notServing: "ただいま販売時間外です",
    orderQr: "注文ページのQRコード",
    sectionMissing: "このセクションはメニュー項目にありません。",
    productMissing: "この商品はメニュー項目にありません。",
    featuredMissing: "おすすめの商品はメニュー項目にありません。",
    wasPrice: (price) => `以前の価格 ${price}`,
    pickupOffline: "オフラインです。この受け取り番号は確認されていません。",
    pickup: {
      preparing: { hint: "ただいまご用意しています。", empty: "準備中のご注文はありません。" },
      ready: { hint: "カウンターでお受け取りください。", empty: "ご用意できたご注文はまだありません。" },
    },
  },
});

function boardWords(content: BoardContent): (typeof BOARD_WORDS)["en"] {
  return BOARD_WORDS[content.language ?? "en"];
}

function secondLine(content: BoardContent, text: string | undefined): React.ReactNode {
  return text === undefined || content.second === undefined
    ? null
    : <small className="menu-board-second" lang={content.second.language}>{text}</small>;
}

export type BoardFactsView = Readonly<{
  facts: MenuScreenFacts | null;
  verified: boolean;
  pickup?: MenuScreenPickup | null;
}>;

export const SAMPLE_PICKUP: MenuScreenPickup = {
  observedAt: 0,
  preparing: ["F-062", "K-418", "B-205"],
  ready: ["T-731"],
};

export type BoardSize = Readonly<{ width: number; height: number }>;

const CANVAS_ASPECT_LIMITS = { min: 0.4, max: 3 } as const;

export function ScaledBoard(props: Readonly<{
  content: BoardContent;
  facts: BoardFactsView;
  selectedElementId?: string | null;
  onSelectElement?: (elementId: string) => void;
  pageId?: string;
  onTap?: BoardTapHandler;
  fill?: boolean;
  previewShape?: MenuBoardScreenShape;
  overlay?: (scale: number, size: BoardSize) => React.ReactNode;
}>): React.ReactNode {
  const frame = React.useRef<HTMLDivElement>(null);
  const [box, setBox] = React.useState<BoardSize>({ width: 0, height: 0 });
  const shape = MENU_BOARD_LAYOUTS[props.content.layout];
  const design = MENU_BOARD_SCREEN_SIZES[shape.shape];
  const fill = props.fill === true;
  React.useLayoutEffect(observeBox.bind(null, frame, setBox), []);
  const size = boardSize(props.content.layout, fill ? box : null, props.previewShape);
  const scale = box.width === 0
    ? 0
    : fill
      ? Math.min(box.width / size.width, box.height / size.height)
      : box.width / size.width;
  return <div
    ref={frame}
    className={`menu-board-frame${fill ? " menu-board-frame-fill" : ""}`}
    style={{
      ...styleVariables(props.content.style),
      ...(fill ? {} : { aspectRatio: `${size.width} / ${size.height}` }),
    }}
  >
    <div
      className="menu-board-scaler"
      style={{ width: size.width, height: size.height, transform: `scale(${scale})`, "--board-scale": scale } as React.CSSProperties}
    >
      <BoardSurface {...props} size={size} design={design} shown={scale > 0} />
      {props.overlay?.(scale, size) ?? null}
    </div>
  </div>;
}

function boardSize(
  layout: MenuBoardLayout,
  screen: BoardSize | null,
  previewShape: MenuBoardScreenShape | undefined,
): BoardSize {
  const shape = MENU_BOARD_LAYOUTS[layout];
  const design = MENU_BOARD_SCREEN_SIZES[shape.shape];
  if (!shape.canvas) return design;
  if (previewShape !== undefined) return MENU_BOARD_SCREEN_SIZES[previewShape];
  if (screen === null || screen.width === 0 || screen.height === 0) return design;
  const aspect = Math.min(
    CANVAS_ASPECT_LIMITS.max,
    Math.max(CANVAS_ASPECT_LIMITS.min, screen.width / screen.height),
  );
  return { width: Math.round(design.height * aspect), height: design.height };
}

function observeBox(
  frame: React.RefObject<HTMLDivElement | null>,
  setBox: (box: BoardSize) => void,
): () => void {
  const element = frame.current;
  if (element === null) return noCleanup;
  const measure = (): void => {
    const box = element.getBoundingClientRect();
    setBox({ width: box.width, height: box.height });
  };
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(element);
  return () => observer.disconnect();
}

function BoardSurface(props: Readonly<{
  content: BoardContent;
  facts: BoardFactsView;
  selectedElementId?: string | null;
  onSelectElement?: (elementId: string) => void;
  pageId?: string;
  onTap?: BoardTapHandler;
  size: BoardSize;
  design: BoardSize;
  shown: boolean;
}>): React.ReactNode {
  const content = boardPageContent(props.content, props.pageId);
  const surface = React.useRef<HTMLDivElement>(null);
  const room = listRoom(content, props.facts.facts, props.facts.pickup ?? null);
  React.useLayoutEffect(
    fitSurface.bind(null, surface, props.shown),
    [room, props.size.width, props.size.height, props.shown],
  );
  React.useEffect(fitWithLoadedFonts.bind(null, surface, props.shown), [props.shown]);
  const shape = MENU_BOARD_LAYOUTS[content.layout];
  const entries = new Map<string, MenuScreenEntry>();
  for (const entry of props.facts.facts?.entries ?? []) entries.set(entry.menuEntryId, entry);
  const notServing =
    props.facts.facts !== null && entries.size === 0 && !isMenuBoardPickupLayout(content.layout);
  const context: RenderContext = {
    content,
    entries: props.facts.facts === null ? null : entries,
    notServing,
    verified: props.facts.verified,
    orderUrl: props.facts.facts?.orderUrl ?? null,
    pickup: props.facts.pickup ?? null,
    selectedElementId: props.selectedElementId ?? null,
    onSelectElement: props.onSelectElement,
    onTap: props.onTap,
  };
  const variables = styleVariables(content.style);
  const itemRow = content.style?.itemRow;
  if (shape.canvas) return <div
    ref={surface}
    lang={content.language}
    className={`menu-board menu-board-canvas menu-board-${shape.orientation}`}
    data-verified={props.facts.verified ? "true" : "false"}
    data-item-row={itemRow}
    style={{ ...variables, width: props.size.width, height: props.size.height }}
  >
    {notServing ? <p className="menu-board-not-serving" role="status">{boardWords(content).notServing}</p> : null}
    {renderCanvas(context, canvasElements(content.elements, props.design, props.size))}
    {props.facts.verified ? null : <p className="menu-board-unverified" role="status">
      {unverifiedText(props.facts.facts)}
    </p>}
  </div>;
  const columns = shape.frames.filter(isColumnFrame);
  return <div
    ref={surface}
    lang={content.language}
    className={`menu-board menu-board-${shape.orientation} menu-board-${content.layout}`}
    data-verified={props.facts.verified ? "true" : "false"}
    data-item-row={itemRow}
    style={variables}
  >
    <header className="menu-board-header" data-frame="header">
      {frameElements(content, "header").map(renderElement.bind(null, context))}
    </header>
    {notServing ? <p className="menu-board-not-serving" role="status">{boardWords(content).notServing}</p> : null}
    <div className="menu-board-columns" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
      {columns.map(renderColumn.bind(null, context))}
    </div>
    {shape.frames.includes("footer") ? <footer className="menu-board-footer" data-frame="footer">
      {frameElements(content, "footer").map(renderElement.bind(null, context))}
    </footer> : null}
    {props.facts.verified ? null : <p className="menu-board-unverified" role="status">
      {isMenuBoardPickupLayout(content.layout)
        ? boardWords(content).pickupOffline
        : unverifiedText(props.facts.facts)}
    </p>}
  </div>;
}

type RenderContext = Readonly<{
  content: BoardContent;
  entries: ReadonlyMap<string, MenuScreenEntry> | null;
  notServing: boolean;
  verified: boolean;
  orderUrl: string | null;
  pickup: MenuScreenPickup | null;
  selectedElementId: string | null;
  onSelectElement: ((elementId: string) => void) | undefined;
  onTap: BoardTapHandler | undefined;
}>;

function listRoom(content: BoardContent, facts: MenuScreenFacts | null, pickup: MenuScreenPickup | null): string {
  const elements = content.elements.flatMap(({ placement, ...element }): unknown[] => {
    if (placement.frameId !== "canvas") return [[element, placement]];
    if (element.kind !== "section" && element.kind !== "stack") return [];
    return [[element, placement.rect.width, placement.rect.height]];
  });
  const { layout, style, sections, items, language, second } = content;
  return JSON.stringify([layout, style, sections, items, language, second, elements, facts?.entries, pickup?.preparing, pickup?.ready]);
}

function fitSurface(surface: React.RefObject<HTMLDivElement | null>, shown: boolean): void {
  if (shown && surface.current !== null) fitLists(surface.current);
}

function fitWithLoadedFonts(surface: React.RefObject<HTMLDivElement | null>, shown: boolean): () => void {
  const fonts = surface.current?.ownerDocument.fonts;
  if (!shown || fonts === undefined) return noCleanup;
  const fit = fitSurface.bind(null, surface, shown);
  fonts.addEventListener("loadingdone", fit);
  return () => fonts.removeEventListener("loadingdone", fit);
}

function isColumnFrame(frame: MenuBoardFrameId): boolean {
  return frame.startsWith("column_");
}

function renderColumn(context: RenderContext, frame: MenuBoardFrameId): React.ReactNode {
  return <section key={frame} className="menu-board-column" data-frame={frame}>
    {frameElements(context.content, frame).map(renderElement.bind(null, context))}
  </section>;
}

function renderElement(context: RenderContext, element: MenuBoardElement): React.ReactNode {
  const selected = context.selectedElementId === element.id;
  const select = context.onSelectElement;
  return <div
    key={element.id}
    className={`menu-board-element menu-board-element-${element.kind}`}
    data-element-id={element.id}
    data-selected={selected ? "true" : undefined}
    onClick={select === undefined ? undefined : selectElement.bind(null, select, element.id)}
  >
    {renderElementBody(context, element)}
    <BoardTap content={context.content} element={element} onTap={context.onTap} />
  </div>;
}

function canvasElements(
  elements: readonly MenuBoardElement[],
  design: BoardSize,
  size: BoardSize,
): readonly Readonly<{ element: MenuBoardElement; rect: MenuBoardRect; layer: number }>[] {
  const rects = menuBoardCanvasRects(elements, design, size);
  const layers = new Map<string, number>();
  for (const element of elements)
    if (element.placement.frameId === "canvas") layers.set(element.id, element.placement.order);
  return elements
    .flatMap((element) => {
      const rect = rects.get(element.id);
      if (rect === undefined) return [];
      const layer = element.placement.frameId === "stack"
        ? (layers.get(element.placement.stackId) ?? 0) + 0.5
        : element.placement.order;
      return [{ element, rect, layer }];
    })
    .sort((first, second) => first.layer - second.layer ||
      first.element.placement.order - second.element.placement.order ||
      first.element.id.localeCompare(second.element.id));
}

type PlacedElement = Readonly<{ element: MenuBoardElement; rect: MenuBoardRect; layer: number }>;

function renderCanvas(context: RenderContext, placed: readonly PlacedElement[]): React.ReactNode {
  return placed.map(renderCanvasElement.bind(null, context, photoBands(context, placed)));
}

function renderCanvasElement(
  context: RenderContext,
  bands: ReadonlyMap<string, PhotoBand>,
  placed: PlacedElement,
): React.ReactNode {
  const { element, rect } = placed;
  const select = context.onSelectElement;
  const band = bands.get(element.id);
  return <React.Fragment key={element.id}><div
    className={`menu-board-element menu-board-canvas-element menu-board-element-${element.kind}`}
    data-element-id={element.id}
    data-selected={context.selectedElementId === element.id ? "true" : undefined}
    data-names={band?.namesAtLeft === true ? "left" : undefined}
    style={{
      left: rect.x,
      top: rect.y,
      width: rect.width,
      height: rect.height,
      zIndex: Math.floor(placed.layer) + 1,
    }}
    onClick={select === undefined ? undefined : selectElement.bind(null, select, element.id)}
  >
    {renderElementBody(context, element, band)}
  </div><BoardTap
    content={context.content}
    element={element}
    onTap={context.onTap}
    canvas={{ rect, layer: Math.floor(placed.layer) + 1 }}
  /></React.Fragment>;
}

type PhotoBand = Readonly<{ columns: number; rows: number; namesAtLeft: boolean }>;

function photoBands(context: RenderContext, placed: readonly PlacedElement[]): ReadonlyMap<string, PhotoBand> {
  const rows = new Map<MenuBoardItemRow, { id: string; width: number; height: number; items: number }[]>();
  for (const { element, rect } of placed) {
    if (element.kind !== "section") continue;
    const row = itemRowOf(context, element);
    const section = sectionOf(context, element.sectionId);
    if (!isMenuBoardPhotoRow(row) || section === undefined) continue;
    const band = {
      id: element.id,
      width: rect.width,
      height: rect.height,
      items: shownItems(context.content, context.entries, section).length,
    };
    rows.set(row, [...(rows.get(row) ?? []), band]);
  }
  const bands = new Map<string, PhotoBand>();
  for (const [row, own] of rows) {
    const { cells, namesAtLeft } = menuBoardBandGrid(row, own);
    own.forEach((band, index) => {
      const cell = cells[index];
      if (cell !== undefined) bands.set(band.id, { ...cell, namesAtLeft });
    });
  }
  return bands;
}

function itemRowOf(context: RenderContext, element: Variant<MenuBoardElement, "section">): MenuBoardItemRow {
  return element.row ?? context.content.style?.itemRow ?? "line";
}

function sectionOf(context: RenderContext, sectionId: string): MenuBoardReleaseSection | undefined {
  return context.content.sections.find((section) => section.sectionId === sectionId);
}

function selectElement(select: (elementId: string) => void, elementId: string, event: React.MouseEvent): void {
  event.stopPropagation();
  select(elementId);
}

function renderElementBody(context: RenderContext, element: MenuBoardElement, band?: PhotoBand): React.ReactNode {
  switch (element.kind) {
    case "heading":
      return <>
        <div className="menu-board-heading-copy">
          {element.eyebrow.length > 0 ? <span className="menu-board-eyebrow">{element.eyebrow}</span> : null}
          <h1>{element.title.length > 0 ? element.title : context.content.title}</h1>
        </div>
        {element.detail.length > 0 ? <span className="menu-board-detail">{element.detail}</span> : null}
      </>;
    case "section":
      return renderSection(context, element, band);
    case "featured":
      return element.look === undefined || element.look === "card"
        ? renderFeatured(context, element.itemId, element.label, element.note)
        : renderProduct(context, element.itemId, element.look);
    case "order_qr":
      return <div className="menu-board-qr-card">
        {context.orderUrl === null
          ? <div className="menu-board-qr-missing" aria-hidden="true" />
          : <OrderQr url={context.orderUrl} language={context.content.language ?? "en"} />}
        <div className="menu-board-qr-copy">
          <strong>{element.title}</strong>
          <span>{element.detail}</span>
        </div>
      </div>;
    case "pickup_codes":
      return renderPickupCodes(context, element.stage, element.title);
    case "text":
      return <p className="menu-board-text">{element.text}</p>;
    case "image": {
      const address = imageAddress(context.content, element.mediaId);
      return address === null
        ? <div className="menu-board-image-missing" role="img" aria-label={element.altText} />
        : <img
          className="menu-board-image"
          src={address}
          alt={element.altText}
          data-fit={element.fit}
          style={imageStyle(element)}
          loading="eager"
          decoding="async"
          draggable={false}
        />;
    }
    case "stack":
      return null;
    default:
      return element satisfies never;
  }
}

function imageAddress(content: BoardContent, mediaId: string): string | null {
  const own = content.images?.[mediaId];
  if (own !== undefined) return own;
  return content.mediaBase === undefined ? null : `${content.mediaBase}${encodeURIComponent(mediaId)}`;
}

function imageStyle(
  element: Readonly<{ opacity?: string; radius?: string }>,
): React.CSSProperties | undefined {
  if (element.opacity === undefined && element.radius === undefined) return undefined;
  return {
    ...(element.opacity === undefined ? {} : { opacity: Number(element.opacity) / 100 }),
    ...(element.radius === undefined ? {} : { borderRadius: `${element.radius}px` }),
  };
}

function renderPickupCodes(
  context: RenderContext,
  stage: "preparing" | "ready",
  title: string,
): React.ReactNode {
  const codes = context.pickup?.[stage] ?? [];
  const words = boardWords(context.content).pickup[stage];
  return <div className="menu-board-pickup" data-stage={stage}>
    <h2 className="menu-board-section-title">{title}</h2>
    {codes.length === 0 ? <p className="menu-board-pickup-empty">{words.empty}</p> : <>
      <p className="menu-board-pickup-hint">{words.hint}</p>
      <ul className="menu-board-pickup-codes">{codes.map(renderPickupCode)}</ul>
    </>}
  </div>;
}

function renderPickupCode(code: string, index: number): React.ReactNode {
  return <li key={`${code}:${index}`}>{code}</li>;
}

function renderSection(
  context: RenderContext,
  element: Variant<MenuBoardElement, "section">,
  band: PhotoBand | undefined,
): React.ReactNode {
  const section = sectionOf(context, element.sectionId);
  if (section === undefined) return <p className="menu-board-missing">{boardWords(context.content).sectionMissing}</p>;
  const row = itemRowOf(context, element);
  const items = shownItems(context.content, context.entries, section);
  const fillers = band === undefined ? 0 : Math.max(0, band.columns * band.rows - items.length);
  return <>
    <h2 className="menu-board-section-title">
      {section.title}
      {secondLine(context.content, context.content.second?.sections[section.sectionId])}
    </h2>
    {element.note.length > 0 ? <span className="menu-board-note">{element.note}</span> : null}
    <ul
      className="menu-board-items"
      data-row={row}
      style={band === undefined
        ? undefined
        : { "--band-cells": String(band.columns), "--band-rows": String(band.rows) } as React.CSSProperties}
    >
      {items.map(renderItem.bind(null, context, row))}
      {Array.from({ length: fillers }, renderFiller.bind(null, row))}
    </ul>
  </>;
}

function shownItems(
  content: BoardContent,
  entries: ReadonlyMap<string, MenuScreenEntry> | null,
  section: MenuBoardReleaseSection,
): readonly MenuBoardReleaseItem[] {
  return section.itemIds.flatMap((itemId) => {
    const item = content.items.find((candidate) => candidate.itemId === itemId);
    if (item === undefined || (entries !== null && !entries.has(itemId))) return [];
    return [item];
  });
}

const PHOTO_SHOWN_ROWS: ReadonlySet<MenuBoardItemRow> = new Set([
  ...MENU_BOARD_ITEM_ROWS.filter(isMenuBoardPhotoRow), "tiles", "thumbnail",
]);

const DESCRIBED_ROWS: ReadonlySet<MenuBoardItemRow> = new Set([
  "stacked", "tiles", "catalogue", "gallery", "thumbnail", "round", "compact",
]);

const COPY_ROWS: ReadonlySet<MenuBoardItemRow> = new Set(["stacked", "tiles", "thumbnail", "compact"]);

function renderItem(context: RenderContext, row: MenuBoardItemRow, item: MenuBoardReleaseItem): React.ReactNode {
  const entry = context.entries?.get(item.itemId);
  const soldOut = entry?.availability === "unavailable";
  const name = <span className="menu-board-item-name">
    {item.name}
    {secondLine(context.content, context.content.second?.items[item.itemId])}
  </span>;
  const price = soldOut
    ? <span className="menu-board-sold-out">{boardWords(context.content).soldOut}</span>
    : entry === undefined
      ? null
      : renderPrice(context, entry);
  const description = DESCRIBED_ROWS.has(row) && item.description.length > 0
    ? <span className="menu-board-item-description">{item.description}</span>
    : null;
  const photoRow = isMenuBoardPhotoRow(row);
  const image = PHOTO_SHOWN_ROWS.has(row) && entry?.image != null ? renderPhoto(entry.image, item.name) : null;
  const photo = image ?? (photoRow ? <span className="menu-board-photo menu-board-photo-empty" aria-hidden="true" /> : null);
  return <li
    key={item.itemId}
    className="menu-board-item"
    data-row={row}
    data-photo={image === null ? undefined : "true"}
    data-sold-out={soldOut ? "true" : undefined}
  >
    {row === "round" ? <span className="menu-board-photo-frame">{photo}</span> : photo}
    {photoRow ? <span className="menu-board-item-label">
      <span className="menu-board-item-copy">{name}{description}</span>
      {price}
    </span> : null}
    {row === "price_first" ? <>{price}{name}</> : null}
    {row === "line" ? <>{name}{price}</> : null}
    {row === "leader" ? <>{name}<span className="menu-board-item-leader" aria-hidden="true" />{price}</> : null}
    {COPY_ROWS.has(row) ? <>
      <span className="menu-board-item-copy">{name}{description}</span>
      {price}
    </> : null}
  </li>;
}

function renderFiller(row: MenuBoardItemRow, _value: unknown, index: number): React.ReactNode {
  const photo = <span className="menu-board-photo menu-board-photo-empty" />;
  return <li key={`filler:${index}`} className="menu-board-item" data-row={row} data-filler="true" aria-hidden="true">
    {row === "round" ? <span className="menu-board-photo-frame">{photo}</span> : photo}
    <span className="menu-board-item-label">
      <span className="menu-board-item-copy"><span className="menu-board-item-name">{" "}</span></span>
      <span className="menu-board-price">{" "}</span>
    </span>
  </li>;
}

function renderProduct(context: RenderContext, itemId: string, look: "row" | "tile" | "price"): React.ReactNode {
  const item = context.content.items.find((candidate) => candidate.itemId === itemId);
  const entry = context.entries?.get(itemId);
  if (context.notServing) return null;
  if (item === undefined || (context.entries !== null && entry === undefined))
    return <p className="menu-board-missing">{boardWords(context.content).productMissing}</p>;
  if (look !== "price") {
    const row = look === "row" ? "leader" : "tiles";
    return <ul className="menu-board-items menu-board-product-items" data-row={row}>
      {renderItem(context, row, item)}
    </ul>;
  }
  const soldOut = entry?.availability === "unavailable";
  return <div className="menu-board-product-price" data-sold-out={soldOut ? "true" : undefined}>
    <span className="menu-board-product-price-name">
      {item.name}
      {secondLine(context.content, context.content.second?.items[item.itemId])}
    </span>
    {soldOut
      ? <span className="menu-board-sold-out">{boardWords(context.content).soldOut}</span>
      : entry === undefined
        ? null
        : renderPrice(context, entry)}
  </div>;
}

function renderFeatured(context: RenderContext, itemId: string, label: string, note: string): React.ReactNode {
  const item = context.content.items.find((candidate) => candidate.itemId === itemId);
  const entry = context.entries?.get(itemId);
  if (context.notServing) return null;
  if (item === undefined || (context.entries !== null && entry === undefined))
    return <p className="menu-board-missing">{boardWords(context.content).featuredMissing}</p>;
  const soldOut = entry?.availability === "unavailable";
  const photo = entry?.image != null ? renderPhoto(entry.image, item.name) : null;
  return <div
    className="menu-board-featured"
    data-photo={photo === null ? undefined : "true"}
    data-sold-out={soldOut ? "true" : undefined}
  >
    {photo}
    {label.length > 0 ? <span className="menu-board-featured-label">{label}</span> : null}
    <div className="menu-board-featured-line">
      <span className="menu-board-featured-name">
        {item.name}
        {secondLine(context.content, context.content.second?.items[item.itemId])}
      </span>
      {soldOut
        ? <span className="menu-board-sold-out">{boardWords(context.content).soldOut}</span>
        : entry === undefined
          ? null
          : renderPrice(context, entry)}
    </div>
    {note.length > 0 ? <p>{note}</p> : item.description.length > 0 ? <p>{item.description}</p> : null}
  </div>;
}

function renderPhoto(photo: MenuScreenPhoto, name: string): React.ReactNode {
  return <img
    className="menu-board-photo"
    src={photo.url}
    alt={photo.altText.trim().length > 0 ? photo.altText : name}
    loading="eager"
    decoding="async"
    draggable={false}
  />;
}

function renderPrice(context: RenderContext, entry: MenuScreenEntry): React.ReactNode {
  const verified = context.verified ? undefined : "false";
  if (entry.compareAtPrice === undefined || entry.compareAtPrice === null)
    return <span className="menu-board-price" data-verified={verified}>{money(entry.price)}</span>;
  return <span className="menu-board-price menu-board-deal" data-verified={verified}>
    <s className="menu-board-was-price" aria-label={boardWords(context.content).wasPrice(money(entry.compareAtPrice))}>{money(entry.compareAtPrice)}</s>{" "}
    <span>{money(entry.price)}</span>
  </span>;
}

export function OrderQr(props: Readonly<{ url: string; language: Language }>): React.ReactNode {
  const cells = React.useMemo(qrCode.bind(null, props.url, "M"), [props.url]);
  return <svg
    className="menu-board-qr"
    viewBox={`0 0 ${cells.size} ${cells.size}`}
    role="img"
    aria-label={BOARD_WORDS[props.language].orderQr}
    shapeRendering="crispEdges"
  >
    <rect width={cells.size} height={cells.size} fill="#F2EBDD" />
    {cells.dark.map(renderQrCell)}
  </svg>;
}

function renderQrCell(cell: readonly [number, number]): React.ReactNode {
  return <rect key={`${cell[0]}:${cell[1]}`} x={cell[0]} y={cell[1]} width={1} height={1} fill="#17140F" />;
}

function unverifiedText(facts: MenuScreenFacts | null): string {
  if (facts === null) return "Prices and sold-out marks are not verified.";
  const time = new Date(facts.observedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return `Offline since ${time}. Prices and sold-out marks are not verified.`;
}

export function money(price: Readonly<{ amountMinor: number; currency: string }>): string {
  return formatMoneyMinorEnglish(price.amountMinor, price.currency);
}

export function draftBoardContent(
  board: Readonly<{
    title: string;
    layout: MenuBoardLayout;
    style?: MenuBoardStyle;
    pages?: readonly MenuBoardPage[];
    elements: readonly MenuBoardElement[];
  }>,
  menu: MenuDraftSnapshot,
  mediaBase: string | null = null,
): BoardContent {
  const sections: MenuBoardReleaseSection[] = menu.sections.map((section) =>
    releaseSection(
      section,
      menu.items.filter((item) => item.placement.sectionId === section.id).map((item) => item.id),
    ),
  );
  const items: MenuBoardReleaseItem[] = menu.items.map(releaseItem);
  return {
    title: board.title,
    layout: board.layout,
    style: board.style,
    ...(board.pages === undefined ? {} : { pages: board.pages }),
    elements: board.elements,
    sections,
    items,
    ...(mediaBase === null ? {} : { mediaBase }),
    ...(menu.sourceLanguage === undefined || menu.sourceLanguage === null
      ? {}
      : { sourceLanguage: menu.sourceLanguage }),
  };
}

const FONT_STACKS: Readonly<Record<MenuBoardFontFamily, string>> = {
  serif: "var(--board-serif)",
  sans: "var(--board-sans)",
  rounded: "var(--board-rounded)",
  mono: "var(--board-mono)",
};

const TYPE_STEPS = [-1, 0, 1, 2, 3, 4, 5, 6, 7] as const;

function styleVariables(style: MenuBoardStyle = {}): React.CSSProperties {
  const variables: Record<string, string> = {};
  const defaults = MENU_BOARD_DEFAULT_STYLE;
  const { background, ink, accent, surface } = boardColors(style);
  variables["--board-bg"] = background;
  variables["--board-ink"] = ink;
  variables["--board-surface"] = surface;
  variables["--board-accent"] = accent;
  variables["--board-muted-80"] = mix(ink, background, 0.8);
  variables["--board-muted-62"] = mix(ink, background, 0.62);
  variables["--board-muted-50"] = mix(ink, background, 0.5);
  variables["--board-muted-42"] = mix(ink, background, 0.42);
  variables["--board-rule"] = mix(ink, background, 0.12);
  variables["--board-rule-strong"] = mix(ink, background, 0.25);
  variables["--board-badge-bg"] = mix(accent, background, 0.25);
  variables["--board-badge-ink"] = mix(accent, ink, 0.6);
  const ready = readyColors({ background, ink, accent, surface });
  variables["--board-ready-bg"] = ready.ground;
  variables["--board-ready-ink"] = ready.ink;
  variables["--board-ready-code"] = ready.code;
  if (style.fontDisplay !== undefined) variables["--board-font-display"] = FONT_STACKS[style.fontDisplay];
  if (style.fontBody !== undefined) variables["--board-font-body"] = FONT_STACKS[style.fontBody];
  if (style.typeBase !== undefined || style.typeRatio !== undefined) {
    const base = style.typeBase ?? defaults.typeBase;
    const ratio = Number(style.typeRatio ?? defaults.typeRatio);
    for (const step of TYPE_STEPS)
      variables[`--board-step-${step < 0 ? `m${-step}` : step}`] = `${Math.round(base * ratio ** step * 10) / 10}px`;
  }
  return variables as React.CSSProperties;
}

export function boardColors(style: MenuBoardStyle): Readonly<{
  background: string;
  surface: string;
  ink: string;
  accent: string;
}> {
  const defaults = MENU_BOARD_DEFAULT_STYLE;
  const anyColor = style.background !== undefined || style.ink !== undefined || style.accent !== undefined;
  const background = style.background ?? defaults.background;
  const ink = style.ink ?? defaults.ink;
  return {
    background,
    ink,
    accent: style.accent ?? defaults.accent,
    surface: style.surface ?? (anyColor ? mix(ink, background, 0.06) : defaults.surface),
  };
}

type BoardColors = ReturnType<typeof boardColors>;

function readyColors({ background, surface, ink, accent }: BoardColors): Readonly<{ ground: string; ink: string; code: string }> {
  const lightGround = contrastRatio(background, "#000000") > contrastRatio(ink, "#000000");
  if (lightGround && contrastRatio(background, accent) >= READABLE_CONTRAST)
    return { ground: accent, ink: background, code: background };
  return { ground: surface, ink, code: contrastRatio(accent, surface) >= READABLE_CONTRAST ? accent : ink };
}

function mix(first: string, second: string, amount: number): string {
  const channel = (color: string, offset: number): number => Number.parseInt(color.slice(offset, offset + 2), 16);
  let result = "#";
  for (const offset of [1, 3, 5]) {
    const value = Math.round(channel(first, offset) * amount + channel(second, offset) * (1 - amount));
    result += value.toString(16).padStart(2, "0");
  }
  return result;
}

function noCleanup(): void {}
