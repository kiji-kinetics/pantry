import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import type {
  MenuBoardElement,
  MenuBoardItemRow,
} from "@kiji-kinetics/menu-board-crdt/board";

/*
 * The text that several parts of the menu board editor share (Plan 101):
 * the names of the elements, the item rows, the panels and the common
 * buttons. Each file keeps the text that only it shows. The board itself is
 * the shop's content and keeps its own language: none of its text is here.
 */
export const MENU_BOARD_MESSAGES = defineMessages({
  en: {
    menus: "Menus",
    newMenu: "New menu",
    allMenus: "All menus",
    layers: "Layers",
    products: "Products",
    images: "Images",
    history: "History",
    done: "Done",
    delete: "Delete",
    keep: "Keep",
    restore: "Restore",
    restoreNamed: (name: string) => `Restore ${name}`,
    name: "Name",
    /** The name that a new menu starts with, and the example of a version name. */
    exampleMenuName: "Morning menu",
    width: "Width",
    height: "Height",
    itemRows: "Item rows",
    dragOntoMenu: "Drag onto the menu",
    addToMenu: (name: string) => `Add ${name} to the menu`,
    productCount: (count: number) =>
      count === 1 ? "1 product" : `${count} products`,
    /** An agent's name and what it does now, as one line. */
    agentActs: (name: string, action: string) =>
      `${name}, an AI agent, is ${action}`,
    elementNames: {
      heading: "Heading",
      section: "Menu section",
      featured: "Product",
      order_qr: "Order QR code",
      pickup_codes: "Order codes",
      text: "Text",
      image: "Image",
      stack: "Stack",
    } satisfies Record<MenuBoardElement["kind"], string>,
    /** The names of the item-row variants, for the board and each section. */
    itemRowNames: {
      line: "Name and price",
      leader: "Dot leaders to the price",
      stacked: "Description under the name",
      price_first: "Price first",
      tiles: "Tiles",
      poster: "Photo cards",
      catalogue: "Photos with numbers",
      gallery: "Photos on the ground",
      thumbnail: "Small round photos",
      round: "Round photos",
      compact: "Short list in columns",
    } satisfies Record<MenuBoardItemRow, string>,
    /** The alignment tools of a selection, and the alignment of a stack. */
    align: {
      left: "Left",
      center: "Centre",
      right: "Right",
      top: "Top",
      middle: "Middle",
      bottom: "Bottom",
    },
    /** The direction of a stack. */
    direction: { vertical: "Down", horizontal: "Across" },
  },
  ja: {
    menus: "メニュー",
    newMenu: "新しいメニュー",
    allMenus: "すべてのメニュー",
    layers: "レイヤー",
    products: "商品",
    images: "画像",
    history: "履歴",
    done: "完了",
    delete: "削除",
    keep: "残す",
    restore: "復元",
    restoreNamed: (name) => `${name}を復元`,
    name: "名前",
    exampleMenuName: "朝のメニュー",
    width: "幅",
    height: "高さ",
    itemRows: "商品の行",
    dragOntoMenu: "メニューにドラッグ",
    addToMenu: (name) => `${name}をメニューに追加`,
    productCount: (count) => `商品${count}件`,
    agentActs: (name, action) => `${name}（AIエージェント）：${action}`,
    elementNames: {
      heading: "見出し",
      section: "メニューセクション",
      featured: "商品",
      order_qr: "注文用QRコード",
      pickup_codes: "受け取り番号",
      text: "テキスト",
      image: "画像",
      stack: "スタック",
    },
    itemRowNames: {
      line: "名前と価格",
      leader: "価格までの点線",
      stacked: "名前の下に説明",
      price_first: "価格を先に",
      tiles: "タイル",
      poster: "写真カード",
      catalogue: "番号つきの写真",
      gallery: "床に並べた写真",
      thumbnail: "小さな丸い写真",
      round: "丸い写真",
      compact: "段組みの短いリスト",
    },
    align: {
      left: "左揃え",
      center: "中央揃え",
      right: "右揃え",
      top: "上揃え",
      middle: "上下中央揃え",
      bottom: "下揃え",
    },
    direction: { vertical: "縦", horizontal: "横" },
  },
});

export type MenuBoardMessages = (typeof MENU_BOARD_MESSAGES)["en"];

/** A time of a comment, a version or a screen: "3 Dec, 14:05". */
export function formatBoardTime(at: number): string {
  return new Date(at).toLocaleString(portalLocale(), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
