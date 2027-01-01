import {
  MENU_BOARD_TEXT_LIMIT,
  type MenuBoardCanvasPlacement,
  type MenuBoardElement,
  type MenuBoardPage,
  type MenuBoardStyle,
} from "./board.ts";
import { menuBoardFirstPageContent } from "./pages.ts";

type PlainBoard = Readonly<{
  style: MenuBoardStyle;
  pages?: readonly MenuBoardPage[];
  elements: readonly MenuBoardElement[];
  sections: readonly Readonly<{
    sectionId: string;
    itemIds: readonly string[];
  }>[];
}>;

const COLUMNS = 3;
const GAP = 32;

export function menuBoardPlainContent<Content extends PlainBoard>(
  content: Content,
): Omit<Content, "pages"> {
  const first = menuBoardFirstPageContent(content);
  const sectionIds = content.sections
    .filter(({ itemIds }) => itemIds.length > 0)
    .map(({ sectionId }) => sectionId);
  return {
    ...first,
    style: plainStyle(content.style),
    elements: first.elements.flatMap(plainElements.bind(null, sectionIds)),
  };
}

function plainStyle(style: MenuBoardStyle): MenuBoardStyle {
  return {
    ...style,
    ...(style.itemRow === "journal" ? { itemRow: "stacked" } : {}),
    ...(style.fontDisplay === "condensed" ? { fontDisplay: "sans" } : {}),
    ...(style.fontBody === "condensed" ? { fontBody: "sans" } : {}),
  };
}

function plainElements(
  sectionIds: readonly string[],
  element: MenuBoardElement,
): readonly MenuBoardElement[] {
  switch (element.kind) {
    case "contents":
      return plainWords(element);
    case "strip":
      return element.placement.frameId === "canvas"
        ? stripSections(sectionIds, element.id, element.placement)
        : [];
    case "section":
      return [
        element.row === "journal" ? { ...element, row: "stacked" } : element,
      ];
    case "featured":
      return [
        element.look === "story"
          ? { ...element, look: "card", note: "" }
          : element,
      ];
    default:
      return [element];
  }
}

function plainWords(
  element: Pick<MenuBoardElement, "id" | "placement"> &
    Readonly<{ title: string; detail: string }>,
): readonly MenuBoardElement[] {
  const { id, placement } = element;
  if (placement.frameId !== "canvas") return [];
  const { x, y, width, height } = placement.rect;
  const text = [element.title, element.detail]
    .filter((words) => words.length > 0)
    .join(" · ")
    .slice(0, MENU_BOARD_TEXT_LIMIT);
  const rect = { x: x + GAP, y: y + GAP / 2, width: width - 2 * GAP, height };
  return text.length === 0
    ? []
    : [{ id, kind: "text", placement: { ...placement, rect }, text }];
}

function stripSections(
  sectionIds: readonly string[],
  stripId: string,
  placement: MenuBoardCanvasPlacement,
): readonly MenuBoardElement[] {
  const { rect } = placement;
  const across = Math.min(COLUMNS, sectionIds.length);
  const down = Math.ceil(sectionIds.length / Math.max(1, across));
  const width = Math.floor((rect.width - (across + 1) * GAP) / across);
  const height = Math.floor((rect.height - (down + 1) * GAP) / down);
  return sectionIds.map((sectionId, index) => ({
    id: `${stripId.slice(0, 100)}_${String(index)}`,
    kind: "section",
    placement: {
      ...placement,
      constraints: { horizontal: "scale", vertical: "scale" },
      order: placement.order + index,
      rect: {
        x: rect.x + GAP + (index % across) * (width + GAP),
        y: rect.y + GAP + Math.floor(index / across) * (height + GAP),
        width,
        height,
      },
    },
    sectionId,
    note: "",
  }));
}
