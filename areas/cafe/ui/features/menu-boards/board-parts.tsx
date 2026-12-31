import React from "react";
import type {
  MenuBoardReleaseItem,
  MenuBoardReleaseSection,
  MenuScreenEntry,
  MenuScreenPhoto,
} from "@kiji-kinetics/cafe-control-api";
import type { MenuScreenPickup } from "@kiji-kinetics/control-api";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { qrCode } from "@kiji-kinetics/std/qr-code";
import { formatMoneyMinorEnglish } from "@kiji-kinetics/ui/formatting";
import type { BoardContent } from "./board-languages";
import type { BoardStripView } from "./board-strip-view";
import type { BoardTapHandler } from "./board-tap";

const BOARD_WORDS = defineMessages({
  en: {
    soldOut: "Sold out",
    notServing: "Not serving now",
    orderQr: "QR code for the order page",
    sectionMissing: "This section is not in Menu items.",
    productMissing: "This product is not in Menu items.",
    featuredMissing: "The featured item is not in Menu items.",
    contents: "Contents",
    wholeMenu: "The whole menu, from left to right",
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
    contents: "目次",
    wholeMenu: "メニュー全体（左から右へ）",
    wasPrice: (price) => `以前の価格 ${price}`,
    pickupOffline: "オフラインです。この受け取り番号は確認されていません。",
    pickup: {
      preparing: { hint: "ただいまご用意しています。", empty: "準備中のご注文はありません。" },
      ready: { hint: "カウンターでお受け取りください。", empty: "ご用意できたご注文はまだありません。" },
    },
  },
});

export function boardWords(content: BoardContent): (typeof BOARD_WORDS)["en"] {
  return BOARD_WORDS[content.language ?? "en"];
}

export function secondLine(content: BoardContent, text: string | undefined): React.ReactNode {
  return text === undefined || content.second === undefined
    ? null
    : <small className="menu-board-second" lang={content.second.language}>{text}</small>;
}

export type RenderContext = Readonly<{
  content: BoardContent;
  entries: ReadonlyMap<string, MenuScreenEntry> | null;
  notServing: boolean;
  verified: boolean;
  orderUrl: string | null;
  pickup: MenuScreenPickup | null;
  selectedElementId: string | null;
  onSelectElement: ((elementId: string) => void) | undefined;
  onTap: BoardTapHandler | undefined;
  itemId: string | null;
  strip: BoardStripView;
}>;

export function sectionOf(context: RenderContext, sectionId: string): MenuBoardReleaseSection | undefined {
  return context.content.sections.find((section) => section.sectionId === sectionId);
}

export function shownItems(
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

export function renderPhoto(photo: MenuScreenPhoto, name: string): React.ReactNode {
  return <img
    className="menu-board-photo"
    src={photo.url}
    alt={photo.altText.trim().length > 0 ? photo.altText : name}
    loading="eager"
    decoding="async"
    draggable={false}
  />;
}

export function renderPrice(context: RenderContext, entry: MenuScreenEntry): React.ReactNode {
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

export function money(price: Readonly<{ amountMinor: number; currency: string }>): string {
  return formatMoneyMinorEnglish(price.amountMinor, price.currency);
}

export function twoDigits(number: number): string {
  return String(number).padStart(2, "0");
}
