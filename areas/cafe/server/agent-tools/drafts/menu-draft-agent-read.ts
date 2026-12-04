// Plan 103 D10: what menu_draft_read gives the agent. The draft, and each
// source text with the state of its translation in each menu language, so
// the agent sees which texts need a translation without reading digests.
import {
  menuTexts,
  translationState,
  type MenuDraftSnapshot,
  type MenuTextTarget,
} from "@kiji-kinetics/menu-draft-crdt";
import { assertNever } from "@kiji-kinetics/std";
import type { MenuDraftRead } from "../../actors/menu-draft";

/**
 * A menu read for the agent: the draft, and each source text with the state
 * of its translation in each menu language (Plan 103 D10).
 */
export function menuDraftReadWithTranslations(read: MenuDraftRead): unknown {
  const draft: MenuDraftSnapshot = read.draft;
  const languages = draft.languages ?? [];
  return {
    ...read,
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
              translations: Object.fromEntries(
                languages.map((language) => {
                  const translation = text.translations[language];
                  return [
                    language,
                    {
                      text: translation?.text ?? null,
                      state: translationState(text.source, translation),
                      by: translation?.by ?? null,
                    },
                  ];
                }),
              ),
            })),
  };
}

/** The draft without its stored translations: `texts` gives them once. */
function withoutTranslations(draft: MenuDraftSnapshot): unknown {
  return {
    title: draft.title,
    sections: draft.sections.map(({ translations: _, ...section }) => section),
    items: draft.items.map(({ translations: _, ...item }) => item),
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
    default:
      return assertNever(target);
  }
}
