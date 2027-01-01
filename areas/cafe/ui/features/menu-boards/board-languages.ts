import {
  MENU_BOARD_TEXT_PROPS,
  type MenuBoardElement,
  type MenuBoardLayout,
  type MenuBoardPage,
  type MenuBoardStyle,
} from "@kiji-kinetics/menu-board-crdt/board";
import { translatedText } from "@kiji-kinetics/menu-draft-crdt";
import type { MenuLanguage } from "@kiji-kinetics/std/language";
import type {
  MenuBoardReleaseItem,
  MenuBoardReleaseSection,
} from "@kiji-kinetics/cafe-control-api";

export type BoardContent = Readonly<{
  title: string;
  layout: MenuBoardLayout;
  style?: MenuBoardStyle;
  pages?: readonly MenuBoardPage[];
  elements: readonly MenuBoardElement[];
  sections: readonly MenuBoardReleaseSection[];
  items: readonly MenuBoardReleaseItem[];
  mediaBase?: string;
  images?: Readonly<Record<string, string>>;
  sourceLanguage?: MenuLanguage;
  language?: MenuLanguage;
  second?: Readonly<{
    language: MenuLanguage;
    sections: Readonly<Record<string, string>>;
    items: Readonly<Record<string, string>>;
    titles: Readonly<Record<string, string>>;
  }>;
  pageList?: readonly BoardPageEntry[];
}>;

type BoardPageEntry = Readonly<{
  id: string;
  name: string;
  shown: boolean;
}>;

export function localizeBoardContent(
  content: BoardContent,
  languages: readonly MenuLanguage[],
): BoardContent {
  const source = content.sourceLanguage;
  const first = languages[0] ?? source;
  if (source === undefined || first === undefined) return content;
  const second = languages[1];
  const sections = content.sections.map(sectionIn.bind(null, source, first));
  const items = content.items.map(itemIn.bind(null, source, first));
  const elements =
    first === source
      ? content.elements
      : content.elements.map(elementIn.bind(null, first));
  const secondLines =
    second === undefined || second === first
      ? undefined
      : {
          language: second,
          sections: secondTexts(
            content.sections,
            sections,
            (section) => section.sectionId,
            (section) => sectionIn(source, second, section).title,
            (section) => section.title,
          ),
          items: secondTexts(
            content.items,
            items,
            (item) => item.itemId,
            (item) => itemIn(source, second, item).name,
            (item) => item.name,
          ),
          titles: secondTexts(
            content.elements,
            elements,
            (element) => element.id,
            (element) =>
              titleOf(second === source ? element : elementIn(second, element)),
            titleOf,
          ),
        };
  return {
    ...content,
    elements,
    sections,
    items,
    language: first,
    ...(secondLines === undefined ? {} : { second: secondLines }),
  };
}

function sectionIn(
  source: MenuLanguage,
  language: MenuLanguage,
  section: MenuBoardReleaseSection,
): MenuBoardReleaseSection {
  if (language === source) return section;
  return { ...section, title: section.translations?.[language] ?? section.title };
}

function itemIn(
  source: MenuLanguage,
  language: MenuLanguage,
  item: MenuBoardReleaseItem,
): MenuBoardReleaseItem {
  if (language === source) return item;
  const translation = item.translations?.[language];
  return {
    ...item,
    name: translation?.name ?? item.name,
    description: translation?.description ?? item.description,
  };
}

function elementIn(
  language: MenuLanguage,
  element: MenuBoardElement,
): MenuBoardElement {
  const changed: Record<string, string> = {};
  const record = element as unknown as Readonly<Record<string, unknown>>;
  for (const prop of MENU_BOARD_TEXT_PROPS[element.kind]) {
    const source = record[prop];
    if (typeof source !== "string") continue;
    changed[prop] = translatedText(source, element.translations?.[language]?.[prop]);
  }
  return { ...element, ...changed } as MenuBoardElement;
}

function titleOf(element: MenuBoardElement): string {
  return "title" in element ? element.title : "";
}

function secondTexts<Record_>(
  records: readonly Record_[],
  shown: readonly Record_[],
  id: (record: Record_) => string,
  inSecond: (record: Record_) => string,
  inFirst: (record: Record_) => string,
): Readonly<Record<string, string>> {
  const lines: Record<string, string> = {};
  records.forEach((record, index) => {
    const first = shown[index];
    const text = inSecond(record);
    if (first !== undefined && text.trim().length > 0 && text !== inFirst(first))
      lines[id(record)] = text;
  });
  return lines;
}
