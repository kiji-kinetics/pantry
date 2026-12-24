// A menu board in one or two languages (Plan 103 D8). The first language
// sets every text of the board; a second language adds a smaller line under
// each section title and item name. A text with no current translation in a
// language shows its source text (D6). The `/tv` player and the board
// editor's preview both use this, so a person sees what the screen shows.
import {
  MENU_BOARD_TEXT_PROPS,
  type MenuBoardElement,
  type MenuBoardLayout,
  type MenuBoardStyle,
} from "@kiji-kinetics/menu-board-crdt/board";
import { translatedText } from "@kiji-kinetics/menu-draft-crdt";
import type { MenuLanguage } from "@kiji-kinetics/std/language";
import type {
  MenuBoardReleaseItem,
  MenuBoardReleaseSection,
} from "@kiji-kinetics/cafe-control-api";

/** One board's content, as `board-view` draws it. */
export type BoardContent = Readonly<{
  title: string;
  layout: MenuBoardLayout;
  /** Style tokens (Plan 40B phase 5); absent or empty for the default look. */
  style?: MenuBoardStyle;
  elements: readonly MenuBoardElement[];
  sections: readonly MenuBoardReleaseSection[];
  items: readonly MenuBoardReleaseItem[];
  /**
   * Where the shop serves its media library (Plan 40B, the image element),
   * ending in "/"; absent on a board with no image.
   */
  mediaBase?: string;
  /**
   * The address of single library images, by media ID. It wins over
   * `mediaBase`: the screenshot of a draft carries its images with it.
   */
  images?: Readonly<Record<string, string>>;
  /** Plan 103: the language of the menu's text, when the menu names one. */
  sourceLanguage?: MenuLanguage;
  /** The language that the texts show in (`localizeBoardContent`). */
  language?: MenuLanguage;
  /** A second language, as a smaller line under section titles and item names. */
  second?: Readonly<{
    language: MenuLanguage;
    sections: Readonly<Record<string, string>>;
    items: Readonly<Record<string, string>>;
  }>;
}>;

/**
 * The content in `languages`: the first one, then an optional second one.
 * Empty languages, or a board whose menu names no source language, keep the
 * content as it is.
 */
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
        };
  return {
    ...content,
    elements:
      first === source
        ? content.elements
        : content.elements.map(elementIn.bind(null, first)),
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

/** An element's text props in `language`, each falling back to its source. */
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

/**
 * The second line of each record: only where it says something that the
 * first line does not, so a missing translation shows no repeated line.
 */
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
