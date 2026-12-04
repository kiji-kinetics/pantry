// Plan 103 D10: Sous Chef translates the shared menu, and a person checks
// the result. One call writes many translations as one change of the draft,
// so one call is one permission prompt. The tool writes only translations:
// it never changes a source text, and it never publishes.
import { textLimit } from "@kiji-kinetics/contract-schema";
import type {
  MenuTextTarget,
  MenuTranslationWrite,
} from "@kiji-kinetics/menu-draft-crdt";
import { assertNever, hasExactKeys, isRecord } from "@kiji-kinetics/std";
import { isMenuLanguage, MENU_LANGUAGES } from "@kiji-kinetics/std/language";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import { STORED_ACCESS_ENDED_NOTE } from "@kiji-kinetics/agent-tools/tool-effect";
import { defineMenuTool } from "./drafts";

const TARGET_KINDS = [
  "menu_title",
  "section_title",
  "item_name",
  "item_description",
] as const;
const ID_PATTERN = /^[A-Za-z0-9_:-]{1,128}$/u;
const WRITE_LIMIT = 200;

export const menuTranslationWrite = defineMenuTool({
  name: "menu_translation_write",
  description:
    "Write translations of the shared menu's texts, many in one call, in the room that people edit. " +
    "Each translation names target (menu_title, section_title, item_name or item_description), id (the sectionId for section_title, the itemId for an item, null for menu_title), language and text. " +
    "The language must be one of the menu's languages in menu_draft_read; a person adds a language in Menu items. An empty text deletes a translation. " +
    "menu_draft_read lists each text with its translations and their state: current, outdated (the source text changed after the translation) or missing. A guest reads the source text for an outdated or missing translation. " +
    "This never changes a source text and never publishes. The editor marks each translation 'Translated by Sous Chef' until a person checks it. " +
    "Translate the meaning for a guest in a café; keep product names that are brand names, and keep every allergen and ingredient exact." +
    STORED_ACCESS_ENDED_NOTE,
  input: jsonSchema({
    type: "object",
    properties: {
      translations: {
        type: "array",
        minItems: 1,
        maxItems: WRITE_LIMIT,
        items: {
          type: "object",
          properties: {
            target: { type: "string", enum: [...TARGET_KINDS] },
            id: { type: ["string", "null"], pattern: "^[A-Za-z0-9_:-]{1,128}$" },
            language: { type: "string", enum: [...MENU_LANGUAGES] },
            text: textLimit({ type: "string", maxLength: 1000 }),
          },
          required: ["target", "id", "language", "text"],
          additionalProperties: false,
        },
      },
    },
    required: ["translations"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseTranslationWriteArgs(input),
  effect: "draft",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
  },
  unavailable: "menu translation write is unavailable",
  prepare: ({ editMenuDraft }) =>
    editMenuDraft === undefined
      ? undefined
      : (translations, call) =>
          editMenuDraft(
            { kind: "write_translations", translations },
            call.operationId,
            call.execution,
          ),
});

function parseTranslationWriteArgs(
  input: unknown,
): readonly MenuTranslationWrite[] {
  if (
    !isRecord(input) ||
    !hasExactKeys(input, ["translations"]) ||
    !Array.isArray(input.translations) ||
    input.translations.length === 0 ||
    input.translations.length > WRITE_LIMIT
  )
    throw new TypeError("menu_translation_write arguments are invalid");
  return input.translations.map(parseTranslationWrite);
}

function parseTranslationWrite(raw: unknown): MenuTranslationWrite {
  if (
    !isRecord(raw) ||
    !hasExactKeys(raw, ["target", "id", "language", "text"]) ||
    !isMenuLanguage(raw.language) ||
    typeof raw.text !== "string" ||
    raw.text.length > 1_000
  )
    throw new TypeError("menu_translation_write translation is invalid");
  return {
    target: parseTarget(raw.target, raw.id),
    language: raw.language,
    text: raw.text,
  };
}

function parseTarget(kind: unknown, id: unknown): MenuTextTarget {
  const target = TARGET_KINDS.find((candidate) => candidate === kind);
  if (target === undefined)
    throw new TypeError("menu_translation_write target is invalid");
  if (target === "menu_title") {
    if (id !== null)
      throw new TypeError("menu_translation_write id must be null for menu_title");
    return { kind: target };
  }
  if (typeof id !== "string" || !ID_PATTERN.test(id))
    throw new TypeError(`menu_translation_write id is invalid for ${target}`);
  switch (target) {
    case "section_title":
      return { kind: target, sectionId: id };
    case "item_name":
    case "item_description":
      return { kind: target, itemId: id };
    default:
      return assertNever(target);
  }
}
