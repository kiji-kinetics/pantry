import { isRecord } from "@kiji-kinetics/std";

import {
  isMenuBoardId,
  isMenuBoardText,
  type MenuBoardElement,
  type MenuBoardPage,
  type MenuBoardSnapshot,
  type MenuBoardTapTarget,
} from "./board.ts";

export const MENU_BOARD_PAGE_LIMIT = 8;

export const MENU_BOARD_BOARD_ELEMENT_LIMIT = 88;

export const MENU_BOARD_ROOT_PAGE_ID = "page_root";

export const MENU_BOARD_ONE_PAGE: readonly MenuBoardPage[] = [
  { id: MENU_BOARD_ROOT_PAGE_ID, title: "" },
];

type PagedElement = Readonly<{ pageId?: string; tap?: MenuBoardTapTarget }>;

export function parseMenuBoardPages(
  value: unknown,
): readonly MenuBoardPage[] | null {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > MENU_BOARD_PAGE_LIMIT
  )
    return null;
  const pages: MenuBoardPage[] = [];
  for (const raw of value) {
    if (
      !isRecord(raw) ||
      Object.keys(raw).length !== 2 ||
      !isMenuBoardId(raw.id) ||
      !isMenuBoardText(raw.title) ||
      pages.some((page) => page.id === raw.id)
    )
      return null;
    pages.push({ id: raw.id, title: raw.title });
  }
  return pages;
}

export function menuBoardPagesFit(
  pages: readonly MenuBoardPage[] | undefined,
  elements: readonly PagedElement[],
): boolean {
  if (pages === undefined)
    return elements.every(
      (element) => element.pageId === undefined && element.tap === undefined,
    );
  const known = new Set(pages.map((page) => page.id));
  return elements.every(
    (element) =>
      known.has(menuBoardElementPageId(element)) &&
      (element.tap === undefined || known.has(element.tap.pageId)),
  );
}

export function menuBoardElementPageId(element: PagedElement): string {
  return element.pageId ?? MENU_BOARD_ROOT_PAGE_ID;
}

export function menuBoardPageName(
  page: MenuBoardPage,
  elements: readonly MenuBoardElement[],
  sections: readonly Readonly<{ sectionId: string; title: string }>[],
): string {
  const title = page.title.trim();
  if (title.length > 0) return title;
  return elements
    .flatMap((element) =>
      element.kind === "section" && menuBoardElementPageId(element) === page.id
        ? sections.filter(({ sectionId }) => sectionId === element.sectionId)
        : [],
    )
    .map((section) => section.title.trim())
    .join(" · ");
}

export function menuBoardPageElements<Element extends PagedElement>(
  pages: readonly MenuBoardPage[] | undefined,
  elements: readonly Element[],
  pageId?: string,
): readonly Element[] {
  const first = pages?.[0]?.id;
  if (pages === undefined || first === undefined) return elements;
  const shown = pages.some((page) => page.id === pageId) ? pageId : first;
  return elements.filter(
    (element) => menuBoardElementPageId(element) === shown,
  );
}

export function menuBoardPagedContent(
  board: Pick<MenuBoardSnapshot, "pages" | "elements">,
): Readonly<{
  pages?: readonly MenuBoardPage[];
  elements: readonly MenuBoardElement[];
}> {
  if (board.pages.length < 2)
    return { elements: board.elements.map(withoutPaging) };
  return {
    pages: board.pages,
    elements: board.elements.map((element) =>
      element.pageId === MENU_BOARD_ROOT_PAGE_ID
        ? withoutPage(element)
        : element,
    ),
  };
}

export function menuBoardFirstPageContent<
  Content extends Readonly<{
    pages?: readonly MenuBoardPage[];
    elements: readonly MenuBoardElement[];
  }>,
>(content: Content): Omit<Content, "pages"> {
  const { pages, ...rest } = content;
  return {
    ...rest,
    elements: menuBoardPageElements(pages, content.elements).map(withoutPaging),
  };
}

function withoutPage(element: MenuBoardElement): MenuBoardElement {
  const { pageId: _pageId, ...rest } = element;
  return rest as MenuBoardElement;
}

function withoutPaging(element: MenuBoardElement): MenuBoardElement {
  const { pageId: _pageId, tap: _tap, ...rest } = element;
  return rest as MenuBoardElement;
}
