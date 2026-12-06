// Plan 103 D10: what menu_draft_read and menu_board_read give the agent. Each
// source text with the state of its translation in each menu language, so
// the agent sees which texts need a translation without reading digests.
import {
  menuTexts,
  stockQuantityText,
  translationState,
  type MenuDraftSnapshot,
  type MenuOptionStockChange,
  type MenuTextTarget,
} from "@kiji-kinetics/menu-draft-crdt";
import type { MenuStockItem } from "@kiji-kinetics/area-cafe-contract/server/menu-options";
import type { MenuTranslation } from "@kiji-kinetics/menu-draft-crdt/translations";
import {
  MENU_BOARD_TEXT_PROPS,
  type MenuBoardElement,
  type MenuBoardSnapshot,
} from "@kiji-kinetics/menu-board-crdt";
import { assertNever } from "@kiji-kinetics/std";
import type { MenuLanguage } from "@kiji-kinetics/std/language";
import type { MenuDraftRead } from "../../actors/menu-draft";

/** One translation of one text as the agent reads it. */
type AgentTranslation = Readonly<{
  text: string | null;
  state: ReturnType<typeof translationState>;
  by: MenuTranslation["by"] | null;
}>;

/**
 * A menu read for the agent: the draft, and each source text with the state
 * of its translation in each menu language (Plan 103 D10), and the shop's
 * stock items when the agent asked for them (Plan 108 phase 3).
 */
export function menuDraftReadWithTranslations(
  read: MenuDraftRead,
  stockItems: readonly MenuStockItem[] | null,
): unknown {
  const draft: MenuDraftSnapshot = read.draft;
  const languages = draft.languages ?? [];
  return {
    ...read,
    ...(stockItems === null ? {} : { stockItems }),
    draft: withoutTranslations(draft),
    sourceLanguage: draft.sourceLanguage ?? null,
    languages,
    texts:
      languages.length === 0
        ? []
        : menuTexts(draft)
            .filter((text) => text.source.trim().length > 0)
            .map((text) => ({
              target: text.target.kind,
              id: targetId(text.target),
              source: text.source,
              translations: agentTranslations(
                text.source,
                (language) => text.translations[language],
                languages,
              ),
            })),
  };
}

/**
 * Each non-empty text prop of each element of a board, with its translation
 * in each of the menu's translation languages (Plan 103 D10).
 */
export function menuBoardTexts(
  board: MenuBoardSnapshot,
  languages: readonly MenuLanguage[],
): unknown[] {
  if (languages.length === 0) return [];
  return [...board.elements, ...board.unplaced].flatMap((element) =>
    MENU_BOARD_TEXT_PROPS[element.kind].flatMap((prop) => {
      const source = (element as Readonly<Record<string, unknown>>)[prop];
      if (typeof source !== "string" || source.trim().length === 0) return [];
      return [
        {
          elementId: element.id,
          prop,
          source,
          translations: agentTranslations(
            source,
            (language) => element.translations?.[language]?.[prop],
            languages,
          ),
        },
      ];
    }),
  );
}

/** A board element without its stored translations: `texts` gives them once. */
export function withoutBoardTranslations(
  element: MenuBoardElement,
): Omit<MenuBoardElement, "translations"> {
  const { translations: _, ...rest } = element;
  return rest;
}

function agentTranslations(
  source: string,
  translation: (language: MenuLanguage) => MenuTranslation | undefined,
  languages: readonly MenuLanguage[],
): Readonly<Partial<Record<MenuLanguage, AgentTranslation>>> {
  return Object.fromEntries(
    languages.map((language) => {
      const stored = translation(language);
      return [
        language,
        {
          text: stored?.text ?? null,
          state: translationState(source, stored),
          by: stored?.by ?? null,
        },
      ];
    }),
  );
}

/**
 * The draft without its stored translations: `texts` gives them once. The
 * option groups are null until the draft holds options (Plan 108). An
 * option's stock is in the shape of set_option_stock, or `as_published`.
 */
function withoutTranslations(draft: MenuDraftSnapshot): unknown {
  return {
    title: draft.title,
    sections: draft.sections.map(({ translations: _, ...section }) => section),
    items: draft.items.map(({ translations: _, ...item }) => item),
    optionGroups:
      draft.optionGroups?.map(({ translations: _, options, ...group }) => ({
        ...group,
        options: options.map(({ translations: __, stock, ...option }) => ({
          ...option,
          stock:
            stock === undefined ? "as_published" : stock.map(agentStockChange),
        })),
      })) ?? null,
  };
}

function agentStockChange(change: MenuOptionStockChange): unknown {
  return {
    kind: change.kind,
    inventoryItemId: change.inventoryItemId,
    quantity: stockQuantityText(change.quantity),
    unit: change.quantity.unit,
  };
}

function targetId(target: MenuTextTarget): string | null {
  switch (target.kind) {
    case "menu_title":
      return null;
    case "section_title":
      return target.sectionId;
    case "item_name":
    case "item_description":
      return target.itemId;
    case "option_group_name":
      return target.groupId;
    // An option id is unique only in its group, so its id names both.
    case "option_name":
      return `${target.groupId}/${target.optionId}`;
    default:
      return assertNever(target);
  }
}
