import { DRAFT_EDIT_ID_PATTERN } from "@kiji-kinetics/collaboration";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  MenuTextTarget,
  MenuTranslationWrite,
} from "@kiji-kinetics/menu-draft-crdt";
import {
  defineOperation,
  refused,
  type OperationCardContext,
  type OperationContext,
  type OperationRefused,
  type OperationRun,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { MENU_LANGUAGES, type MenuLanguage } from "@kiji-kinetics/std/language";
import { Type } from "typebox";
import { translationFacts } from "./menu-board-history";
import {
  ACCESS_ENDED,
  MENU_DRAFT_CHANGE,
  changeDraft,
  notChanged,
} from "./menu-draft";

/**
 * The translations of the shared menu (Plan 103 D10), as an operation
 * (FND-12). One call writes many translations as one change of the draft, in
 * the room that people edit (FND-10): it has a record, and
 * `menu_draft.edit_undo` takes it back. It never changes a source text, and
 * it never publishes. `menu_board_translation.write` translates a board.
 */

const TARGETS = [
  "menu_title",
  "section_title",
  "item_name",
  "item_description",
  "option_group_name",
  "option_name",
] as const;

const ID = /^[A-Za-z0-9_:-]{1,128}$/u;
/** The id of a text; the id of an option is `<groupId>/<optionId>` (Plan 108). */
const TEXT_ID = "^[A-Za-z0-9_:-]{1,128}(?:/[A-Za-z0-9_:-]{1,128})?$";
const TRANSLATION_LIMIT = 200;

type Translation = Readonly<{
  target: (typeof TARGETS)[number];
  id: string | null;
  language: MenuLanguage;
  text: string;
}>;

type Refusal =
  | "menu_translation_invalid"
  | "menu_translation_target_missing"
  | "menu_full"
  | "menu_access_ended";

type Written = Readonly<{ edit: string; changed: boolean; revision: number }>;

export const menuTranslationWrite = defineOperation({
  id: "menu_translation.write",
  title: { en: "Translate the menu", ja: "メニューを翻訳" },
  description:
    "Write translations of the texts of the shared menu, many in one call, in the room that people edit. Each translation names target (menu_title, section_title, item_name, item_description, option_group_name or option_name), id (the sectionId for section_title, the itemId for an item, the groupId for option_group_name, groupId/optionId for option_name, null for menu_title), language and text. menu_draft_read lists these texts with their ids, and each text's translation state: current, outdated (the source text changed after the translation) or missing. A guest reads the source text for an outdated or missing translation. " +
    "The language must be one of the menu's languages in menu_draft_read; a person adds a language in Menu items. An empty text deletes a translation. To translate the texts of a menu board, call menu_board_translation_write. " +
    "This never changes a source text and never publishes. The editor marks each translation 'Translated by Sous Chef' until a person checks it. Translate the meaning for a guest in a café; keep product names that are brand names, and keep every allergen and ingredient exact. " +
    "The result names the edit: menu_draft_edit_undo with it takes the whole call back.",
  input: Type.Object(
    {
      translations: Type.Array(
        Type.Object(
          {
            target: oneOf(TARGETS),
            id: orNull(Type.String({ pattern: TEXT_ID })),
            language: oneOf(MENU_LANGUAGES),
            text: Type.String(textLimit({ maxLength: 1000 })),
          },
          { additionalProperties: false },
        ),
        { minItems: 1, maxItems: TRANSLATION_LIMIT },
      ),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      /** The record of the change: menu_draft_edit_undo takes it. */
      edit: Type.String({ pattern: DRAFT_EDIT_ID_PATTERN }),
      changed: Type.Boolean(),
      revision: Type.Integer({ minimum: 1 }),
    },
    { additionalProperties: false },
  ),
  check: ({ translations }) =>
    translations.every((each) => textTarget(each) !== null)
      ? null
      : "menu_translation_invalid",
  refusals: {
    menu_translation_invalid: {
      status: 422,
      words: {
        en: "A translation of the list does not name its text correctly.",
        ja: "翻訳の一部で、テキストの指定が正しくありません。",
      },
      agent:
        "id is null for menu_title, groupId/optionId for option_name, and one id for each other target.",
    },
    menu_translation_target_missing: {
      status: 409,
      words: {
        en: "A text of the list is not in the menu now, or the menu does not have its language.",
        ja: "指定したテキストがメニューにないか、その言語がメニューにありません。",
      },
      agent:
        "index names the translation, from 0. Call menu_draft_read for the texts and the languages, then send the whole list again: nothing of it was written.",
    },
    menu_full: {
      status: 409,
      words: {
        en: "A translation is too long, or the menu is full.",
        ja: "翻訳が長すぎるか、メニューの容量が上限に達しています。",
      },
      agent: "index names the translation, from 0.",
    },
    menu_access_ended: ACCESS_ENDED,
  },
  ...MENU_DRAFT_CHANGE,
  card: (_context: OperationCardContext<Env>, { translations }) =>
    Promise.resolve({ kind: "card", facts: translationFacts(translations) }),
  say: {
    en: ({ changed }) =>
      changed
        ? "The menu has the translations."
        : "The menu had these translations already.",
    ja: ({ changed }) =>
      changed
        ? "メニューに翻訳を書き込みました。"
        : "メニューにはすでにこの翻訳があります。",
  },
  run: async (
    context: OperationContext<Env>,
    { translations },
  ): Promise<OperationRun<Written, Refusal>> => {
    const writes: MenuTranslationWrite[] = [];
    for (const each of translations) {
      const target = textTarget(each);
      if (target === null) return refused("menu_translation_invalid");
      writes.push({ target, language: each.language, text: each.text });
    }
    const changed = await changeDraft(context, {
      kind: "edit",
      edits: [{ kind: "write_translations", translations: writes }],
    });
    if (changed.ok)
      return {
        kind: "done",
        outcome: {
          edit: changed.value.editId,
          changed: changed.value.changed,
          revision: changed.value.revision,
        },
      };
    return translationRefusal(changed.error.code);
  },
});

function translationRefusal(
  code: string,
): OperationRefused<Refusal> | Readonly<{ kind: "unavailable" }> {
  switch (code) {
    case "record_conflict":
      return refused("menu_translation_target_missing");
    case "text_too_long":
    case "collection_limit":
    case "state_too_large":
    case "update_too_large":
      return refused("menu_full");
    default:
      return notChanged(code);
  }
}

/** The text that a translation names, or null when its id does not fit. */
function textTarget({ target, id }: Translation): MenuTextTarget | null {
  if (target === "menu_title") return id === null ? { kind: target } : null;
  if (id === null) return null;
  if (target === "option_name") {
    const [groupId, optionId, rest] = id.split("/");
    return groupId === undefined || optionId === undefined || rest !== undefined
      ? null
      : { kind: target, groupId, optionId };
  }
  if (!ID.test(id)) return null;
  switch (target) {
    case "section_title":
      return { kind: target, sectionId: id };
    case "item_name":
    case "item_description":
      return { kind: target, itemId: id };
    case "option_group_name":
      return { kind: target, groupId: id };
  }
}
