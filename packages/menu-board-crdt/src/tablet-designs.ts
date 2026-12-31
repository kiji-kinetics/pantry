import type { MenuDraftSnapshot } from "@kiji-kinetics/menu-draft-crdt";
import {
  MENU_BOARD_SCREEN_SIZES,
  type MenuBoardElement,
  type MenuBoardPage,
} from "./board.ts";
import { MENU_BOARD_PAGE_LIMIT, MENU_BOARD_ROOT_PAGE_ID } from "./pages.ts";
import { splitInOrder } from "./split-in-order.ts";
import {
  PRICES_INCLUDE_TAX,
  contentsElement,
  featuredElement,
  itemCount,
  placer,
  sectionElement,
  stripElement,
  type MenuBoardTemplate,
  type Placer,
} from "./template-elements.ts";

const { width: WIDTH, height: HEIGHT } = MENU_BOARD_SCREEN_SIZES.tablet;

const STORY_WIDTH = 448;
const PAGE = { left: 506, right: 54, top: 36, bottom: 124, gap: 24 } as const;
const PAGE_WIDTH = WIDTH - PAGE.left - PAGE.right;
const CONTENTS_HEIGHT = 108;
const TITLE_ROWS = 3;
const ONE_COLUMN_ITEMS = 5;
const TWO_COLUMN_ITEMS = 14;

export function journalColumns(items: number): number {
  return items <= ONE_COLUMN_ITEMS ? 1 : items <= TWO_COLUMN_ITEMS ? 2 : 3;
}

function listRows(items: number): number {
  return Math.ceil(items / journalColumns(items));
}

export function journalTemplate(menu: MenuDraftSnapshot): MenuBoardTemplate {
  const filled = menu.sections.filter(({ id }) => itemCount(menu, id) > 0);
  const sections = (filled.length > 0 ? filled : menu.sections).map(
    ({ id }) => ({ id, rows: TITLE_ROWS + listRows(itemCount(menu, id)) }),
  );
  const parts = splitInOrder(sections, MENU_BOARD_PAGE_LIMIT);
  const shown = parts.length === 0 ? [[]] : parts;
  const pages: readonly MenuBoardPage[] = shown.map((_part, index) => ({
    id: index === 0 ? MENU_BOARD_ROOT_PAGE_ID : `page_${String(index + 1)}`,
    title: "",
  }));
  const paged = pages.length > 1;
  return {
    ...(paged ? { pages } : {}),
    elements: shown.flatMap((part, index) => {
      const pageId = pages[index]?.id;
      return journalPage(menu, part).map((element) =>
        paged && pageId !== undefined && index > 0
          ? { ...element, pageId }
          : element,
      );
    }),
  };
}

function journalPage(
  menu: MenuDraftSnapshot,
  sections: readonly Readonly<{ id: string; rows: number }>[],
): MenuBoardElement[] {
  const place = placer();
  const first = sections
    .flatMap(({ id }) =>
      menu.items.filter((item) => item.placement.sectionId === id),
    )
    .at(0);
  return [
    ...(first === undefined
      ? []
      : [
          featuredElement(
            first.id,
            place(
              { x: 0, y: 0, width: STORY_WIDTH, height: HEIGHT },
              { horizontal: "scale", vertical: "stretch" },
            ),
            { label: "", note: PRICES_INCLUDE_TAX, look: "story" },
          ),
        ]),
    ...journalSections(sections, place),
    contentsElement(
      place(
        {
          x: PAGE.left,
          y: HEIGHT - CONTENTS_HEIGHT,
          width: PAGE_WIDTH,
          height: CONTENTS_HEIGHT,
        },
        { horizontal: "scale", vertical: "bottom" },
      ),
      { title: "", detail: "" },
    ),
  ];
}

function journalSections(
  sections: readonly Readonly<{ id: string; rows: number }>[],
  place: Placer,
): MenuBoardElement[] {
  const room =
    HEIGHT -
    PAGE.top -
    PAGE.bottom -
    Math.max(0, sections.length - 1) * PAGE.gap;
  const total = sections.reduce((sum, { rows }) => sum + rows, 0);
  let y: number = PAGE.top;
  return sections.map(({ id, rows }) => {
    const height = Math.floor((room * rows) / total);
    const rect = { x: PAGE.left, y, width: PAGE_WIDTH, height };
    y += height + PAGE.gap;
    return sectionElement(
      id,
      place(rect, {
        horizontal: "scale",
        vertical: sections.length === 1 ? "stretch" : "scale",
      }),
      "journal",
    );
  });
}

const BAR_HEIGHT = 72;

export function slipTemplate(): MenuBoardTemplate {
  const place = placer();
  return {
    elements: [
      stripElement(
        place(
          {
            x: 0,
            y: BAR_HEIGHT,
            width: WIDTH,
            height: HEIGHT - BAR_HEIGHT,
          },
          { horizontal: "stretch", vertical: "stretch" },
        ),
      ),
      contentsElement(
        place(
          { x: 0, y: 0, width: WIDTH, height: BAR_HEIGHT },
          { horizontal: "stretch", vertical: "top" },
        ),
        { title: "Menu", detail: PRICES_INCLUDE_TAX },
      ),
    ],
  };
}
