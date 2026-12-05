// Plan 103 D10: Sous Chef translates the shared menu and the menu boards, and
// a person checks the result. One call writes many translations of one
// document as one change, so one call is one permission prompt. The tool
// writes only translations: it never changes a source text, and it never
// publishes.
import { textLimit } from "@kiji-kinetics/contract-schema";
import type {
  MenuTextTarget,
  MenuTranslationWrite,
} from "@kiji-kinetics/menu-draft-crdt";
import {
  MENU_BOARD_TEXT_PROPS,
  type MenuBoardTranslationWrite,
} from "@kiji-kinetics/menu-board-crdt";
import { assertNever, hasExactKeys, isRecord } from "@kiji-kinetics/std";
import {
  isMenuLanguage,
  MENU_LANGUAGES,
  type MenuLanguage,
} from "@kiji-kinetics/std/language";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import { STORED_ACCESS_ENDED_NOTE } from "@kiji-kinetics/agent-tools/tool-effect";
import { defineMenuTool } from "./drafts";

const DRAFT_TARGETS = [
  "menu_title",
  "section_title",
  "item_name",
  "item_description",
  "option_group_name",
  "option_name",
] as const;
/** Each text prop of a board element that a translation can target. */
const BOARD_TEXT_PROPS = [
  ...new Set(Object.values(MENU_BOARD_TEXT_PROPS).flat()),
];
const ID_PATTERN = /^[A-Za-z0-9_:-]{1,128}$/u;
/** A draft text id; an option's id is `<groupId>/<optionId>` (Plan 108). */
const DRAFT_ID = "^[A-Za-z0-9_:-]{1,128}(?:/[A-Za-z0-9_:-]{1,128})?$";
const WRITE_LIMIT = 200;

/** One call writes the translations of one document: the menu or one board. */
type TranslationWriteRequest =
  | Readonly<{ kind: "menu"; translations: readonly MenuTranslationWrite[] }>
  | Readonly<{
      kind: "board";
      boardId: string;
      translations: readonly MenuBoardTranslationWrite[];
    }>;

export const menuTranslationWrite = defineMenuTool({
  name: "menu_translation_write",
  description:
    "Write translations of the shared menu's texts or of one menu board's texts, many in one call, in the room that people edit. One call writes one document. " +
    "For the menu, give boardId null; each translation names target (menu_title, section_title, item_name, item_description, option_group_name or option_name), id (the sectionId for section_title, the itemId for an item, the groupId for option_group_name, groupId/optionId for option_name, null for menu_title), prop null, language and text. menu_draft_read lists these texts with their ids. " +
    "For a board, give the boardId; each translation names target board_text, id (the elementId), prop (the text prop of that element, for example a heading's title or detail), language and text. menu_board_read lists each board's texts with elementId and prop. A board shows item names and section titles from the menu, so translate those with boardId null. " +
    "The language must be one of the menu's languages in menu_draft_read; a person adds a language in Menu items. An empty text deletes a translation. A board text has at most 280 characters. " +
    "Each read gives each text's translation state: current, outdated (the source text changed after the translation) or missing. A guest reads the source text for an outdated or missing translation. " +
    "This never changes a source text and never publishes. The editor marks each translation 'Translated by Sous Chef' until a person checks it. " +
    "Translate the meaning for a guest in a café; keep product names that are brand names, and keep every allergen and ingredient exact." +
    STORED_ACCESS_ENDED_NOTE,
  input: jsonSchema({
    type: "object",
    properties: {
      boardId: { type: ["string", "null"], pattern: "^[A-Za-z0-9_:-]{1,128}$" },
      translations: {
        type: "array",
        minItems: 1,
        maxItems: WRITE_LIMIT,
        items: {
          type: "object",
          properties: {
            target: { type: "string", enum: [...DRAFT_TARGETS, "board_text"] },
            id: {
              type: ["string", "null"],
              pattern: DRAFT_ID,
            },
            prop: {
              type: ["string", "null"],
              enum: [...BOARD_TEXT_PROPS, null],
            },
            language: { type: "string", enum: [...MENU_LANGUAGES] },
            text: textLimit({ type: "string", maxLength: 1000 }),
          },
          required: ["target", "id", "prop", "language", "text"],
          additionalProperties: false,
        },
      },
    },
    required: ["boardId", "translations"],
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
  prepare: ({ editMenuDraft, translateMenuBoard }) =>
    editMenuDraft === undefined || translateMenuBoard === undefined
      ? undefined
      : (request, call) =>
          request.kind === "menu"
            ? editMenuDraft(
                {
                  kind: "write_translations",
                  translations: request.translations,
                },
                call.operationId,
                call.execution,
              )
            : translateMenuBoard(
                {
                  boardId: request.boardId,
                  translations: request.translations,
                },
                call.operationId,
                call.execution,
              ),
});

function parseTranslationWriteArgs(input: unknown): TranslationWriteRequest {
  if (
    !isRecord(input) ||
    !hasExactKeys(input, ["boardId", "translations"]) ||
    !Array.isArray(input.translations) ||
    input.translations.length === 0 ||
    input.translations.length > WRITE_LIMIT
  )
    throw new TypeError("menu_translation_write arguments are invalid");
  const boardId = input.boardId;
  if (boardId === null)
    return {
      kind: "menu",
      translations: input.translations.map(parseDraftTranslation),
    };
  if (typeof boardId !== "string" || !ID_PATTERN.test(boardId))
    throw new TypeError("menu_translation_write boardId is invalid");
  return {
    kind: "board",
    boardId,
    translations: input.translations.map(parseBoardTranslation),
  };
}

/** The fields that every translation has, with the language and text checked. */
function parseTranslationFields(raw: unknown): Readonly<{
  target: unknown;
  id: unknown;
  prop: unknown;
  language: MenuLanguage;
  text: string;
}> {
  if (
    !isRecord(raw) ||
    !hasExactKeys(raw, ["target", "id", "prop", "language", "text"]) ||
    !isMenuLanguage(raw.language) ||
    typeof raw.text !== "string" ||
    raw.text.length > 1_000
  )
    throw new TypeError("menu_translation_write translation is invalid");
  return {
    target: raw.target,
    id: raw.id,
    prop: raw.prop,
    language: raw.language,
    text: raw.text,
  };
}

function parseDraftTranslation(raw: unknown): MenuTranslationWrite {
  const fields = parseTranslationFields(raw);
  if (fields.prop !== null)
    throw new TypeError(
      "menu_translation_write prop must be null when boardId is null",
    );
  return {
    target: parseDraftTarget(fields.target, fields.id),
    language: fields.language,
    text: fields.text,
  };
}

function parseBoardTranslation(raw: unknown): MenuBoardTranslationWrite {
  const fields = parseTranslationFields(raw);
  if (fields.target !== "board_text")
    throw new TypeError(
      "menu_translation_write target must be board_text when boardId is a board",
    );
  if (typeof fields.id !== "string" || !ID_PATTERN.test(fields.id))
    throw new TypeError("menu_translation_write id must be the elementId");
  const prop = BOARD_TEXT_PROPS.find((candidate) => candidate === fields.prop);
  if (prop === undefined)
    throw new TypeError("menu_translation_write prop must be a text prop");
  return {
    elementId: fields.id,
    prop,
    language: fields.language,
    text: fields.text,
  };
}

function parseDraftTarget(kind: unknown, id: unknown): MenuTextTarget {
  const target = DRAFT_TARGETS.find((candidate) => candidate === kind);
  if (target === undefined)
    throw new TypeError("menu_translation_write target is invalid");
  if (target === "menu_title") {
    if (id !== null)
      throw new TypeError("menu_translation_write id must be null for menu_title");
    return { kind: target };
  }
  if (target === "option_name") {
    const [groupId, optionId, rest] = typeof id === "string" ? id.split("/") : [];
    if (
      groupId === undefined ||
      optionId === undefined ||
      rest !== undefined ||
      !ID_PATTERN.test(groupId) ||
      !ID_PATTERN.test(optionId)
    )
      throw new TypeError(
        "menu_translation_write id must be groupId/optionId for option_name",
      );
    return { kind: target, groupId, optionId };
  }
  if (typeof id !== "string" || !ID_PATTERN.test(id))
    throw new TypeError(`menu_translation_write id is invalid for ${target}`);
  switch (target) {
    case "section_title":
      return { kind: target, sectionId: id };
    case "item_name":
    case "item_description":
      return { kind: target, itemId: id };
    case "option_group_name":
      return { kind: target, groupId: id };
    default:
      return assertNever(target);
  }
}
