import {
  MENU_BOARD_DEFAULT_CONSTRAINTS,
  type MenuBoardCanvasPlacement,
  type MenuBoardConstraints,
  type MenuBoardElement,
  type MenuBoardItemRow,
  type MenuBoardPage,
  type MenuBoardProductLook,
  type MenuBoardRect,
} from "./board.ts";
import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";

export type MenuBoardTemplate = Readonly<{
  pages?: readonly MenuBoardPage[];
  elements: readonly MenuBoardElement[];
}>;

export const PRICES_INCLUDE_TAX = "Prices include tax";

const ORDER_WORDS = {
  title: "Order ahead",
  detail: "Scan, pay, and collect at the counter with your pickup code.",
} as const;

export type Placer = (
  rect: MenuBoardRect,
  constraints?: MenuBoardConstraints,
) => MenuBoardCanvasPlacement;

export function placer(): Placer {
  let order = 0;
  return (rect, constraints = MENU_BOARD_DEFAULT_CONSTRAINTS) => ({
    frameId: "canvas",
    order: order++,
    rect,
    constraints,
  });
}

export function elementId(): string {
  return `element_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

export function heading(
  title: string,
  placement: MenuBoardElement["placement"],
): MenuBoardElement {
  return {
    id: elementId(),
    kind: "heading",
    placement,
    eyebrow: "",
    title: title.slice(0, 280),
    detail: PRICES_INCLUDE_TAX,
  };
}

export function featuredElement(
  itemId: string,
  placement: MenuBoardElement["placement"],
  words: Readonly<{
    label: string;
    note: string;
    look?: MenuBoardProductLook;
  }> = { label: "Today’s pick", note: "" },
): MenuBoardElement {
  return { id: elementId(), kind: "featured", placement, itemId, ...words };
}

export function sectionElement(
  sectionId: string,
  placement: MenuBoardElement["placement"],
  row?: MenuBoardItemRow,
): MenuBoardElement {
  return {
    id: elementId(),
    kind: "section",
    placement,
    sectionId,
    note: "",
    ...(row === undefined ? {} : { row }),
  };
}

export function orderQr(
  placement: MenuBoardElement["placement"],
): MenuBoardElement {
  return { id: elementId(), kind: "order_qr", placement, ...ORDER_WORDS };
}

export function stripElement(
  placement: MenuBoardElement["placement"],
): MenuBoardElement {
  return { id: elementId(), kind: "strip", placement, ...ORDER_WORDS };
}

export function contentsElement(
  placement: MenuBoardElement["placement"],
  words: Readonly<{ title: string; detail: string }>,
): MenuBoardElement {
  return { id: elementId(), kind: "contents", placement, ...words };
}

export function itemCount(menu: MenuDraftSnapshot, sectionId: string): number {
  return menu.items.filter((item) => item.placement.sectionId === sectionId)
    .length;
}
