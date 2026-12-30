import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { DRAFT_EDIT_ID_PATTERN } from "@kiji-kinetics/collaboration";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { MenuBoardVersionSummary } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  MENU_BOARD_TEXT_PROPS,
  isMenuBoardText,
  type MenuBoardTranslationWrite,
} from "@kiji-kinetics/menu-board-crdt";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf } from "@kiji-kinetics/operations/read";
import { MENU_LANGUAGES } from "@kiji-kinetics/std/language";
import { Type } from "typebox";
import {
  ACCESS_ENDED,
  BOARD_MISSING,
  cardRefusal,
  changeBoard,
  notChanged,
  type RoomError,
} from "./menu-board-edits";
import { boardCommand } from "./menu-boards";

/**
 * The versions and the translations of a menu board (CAFE-01), as operations
 * (FND-12). A restore and a translation are changes of the draft in the room
 * that people edit (FND-10): each has a record, and `menu_board.edit_undo`
 * takes it back. A saved version changes no draft.
 */

const RECORD_ID = "^[A-Za-z0-9_:-]{1,128}$";
const VERSION_NAME_LIMIT = 80;
/** One call writes at most this many translations. */
const TRANSLATION_LIMIT = 200;
/** A card of more translations than this gives the number of the others. */
const MAX_FACT_TRANSLATIONS = 8;

const boardId = Type.String({ pattern: RECORD_ID });

const LABELS = {
  board: { en: "Menu board", ja: "メニューボード" },
  version: { en: "Version", ja: "バージョン" },
  versionName: { en: "Name of the version", ja: "バージョン名" },
  draft: { en: "Draft", ja: "下書き" },
  more: { en: "More translations", ja: "ほかの翻訳" },
} as const satisfies Readonly<Record<string, Words>>;

const VERSION_KIND: Readonly<Record<MenuBoardVersionSummary["kind"], Words>> = {
  created: { en: "The new board", ja: "作成時" },
  named: { en: "A named version", ja: "名前付きのバージョン" },
  published: { en: "A published version", ja: "公開したバージョン" },
  before_restore: { en: "The draft before a restore", ja: "復元前の下書き" },
  auto: { en: "An automatic version", ja: "自動保存のバージョン" },
};

const VERSION_MISSING = {
  status: 404,
  words: {
    en: "The board has no such version.",
    ja: "そのバージョンはこのボードにありません。",
  },
  agent: "Call menu_board_read for the versions of the board.",
} as const;

type BoardNow = Readonly<{ title: string; documentRevision: number }>;

/** The board of now, or null when the shop has no such active board. */
async function readBoard(
  context: OperationCardContext<Env>,
  id: string,
): Promise<BoardNow | null> {
  const listed = await boardCommand(context, { kind: "list_boards" });
  if (!listed.ok) throw new Error(listed.error.code);
  return listed.value.boards.find((each) => each.boardId === id) ?? null;
}

// The title of a board is text of a person, so it is the value of the line.
function boardFact(board: BoardNow): OperationFact {
  return { label: LABELS.board, before: null, after: board.title, written: true };
}

type SaveRefusal =
  | "menu_board_missing"
  | "menu_board_version_invalid"
  | "menu_board_access_ended";

export const menuBoardVersionSave = defineOperation({
  id: "menu_board_version.save",
  title: {
    en: "Save a version of a menu board",
    ja: "メニューボードのバージョンを保存",
  },
  description:
    "Keep the draft of a menu board as it is now, as a named version that a person or you can restore later. Give boardId and name, at most 80 characters. " +
    "menu_board_read lists each board's versions, newest first: versionId, kind (created, named, published, before_restore or auto), label, documentRevision and time. A board keeps its 40 newest versions. " +
    "A version changes no draft and no screen. A board also keeps versions by itself: before a restore, at a publication and from time to time.",
  input: Type.Object(
    {
      boardId,
      name: Type.String(
        textLimit({ minLength: 1, maxLength: VERSION_NAME_LIMIT }),
      ),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      boardId,
      versionId: Type.String({ pattern: RECORD_ID }),
      documentRevision: Type.Integer({ minimum: 1 }),
      /** False: an earlier run of this call saved the version. */
      saved: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  check: ({ name }) =>
    name.trim().length === 0 || !isMenuBoardText(name) || name.includes("\r")
      ? "menu_board_version_invalid"
      : null,
  refusals: {
    menu_board_missing: BOARD_MISSING,
    menu_board_version_invalid: {
      status: 422,
      words: {
        en: "A version needs a name of 1 to 80 characters.",
        ja: "バージョン名は1〜80文字で入力してください。",
      },
    },
    menu_board_access_ended: ACCESS_ENDED,
  },
  subject: ({ boardId: id }) => ({ type: "menu_board", id }),
  authority: {
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
    role: "operator",
    readRole: "viewer",
  },
  // The name goes into a list that each member reads.
  content: {
    scope: "menu-board:versions",
    reaches: "organisation",
    readers: "every_member",
  },
  // No step takes a version away again.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "menu_board_read",
  card: async (
    context: OperationCardContext<Env>,
    { boardId: id, name },
  ): Promise<OperationCard<SaveRefusal>> => {
    const board = await readBoard(context, id);
    if (board === null) return refused("menu_board_missing");
    return {
      kind: "card",
      facts: [
        boardFact(board),
        { label: LABELS.versionName, before: null, after: name.trim(), written: true },
        {
          label: LABELS.draft,
          before: null,
          after: `#${String(board.documentRevision)}`,
        },
      ],
    };
  },
  say: {
    en: ({ saved }) =>
      saved ? "The version is saved." : "The version was saved already.",
    ja: ({ saved }) =>
      saved ? "バージョンを保存しました。" : "このバージョンは保存済みです。",
  },
  run: async (
    context: OperationContext<Env>,
    { boardId: id, name },
  ): Promise<
    OperationRun<
      Readonly<{
        boardId: string;
        versionId: string;
        documentRevision: number;
        saved: boolean;
      }>,
      SaveRefusal
    >
  > => {
    const kept = await changeBoard(context, id, {
      kind: "save_version",
      label: name.trim(),
    });
    if (!kept.ok) {
      const { code } = kept.error;
      return code === "menu_board_missing" || code === "menu_board_version_invalid"
        ? refused(code)
        : notChanged(code);
    }
    const { version, changed } = kept.value;
    if (version === undefined)
      throw new Error("The menu board did not confirm the version");
    return {
      kind: "done",
      outcome: {
        boardId: id,
        versionId: version.versionId,
        documentRevision: version.documentRevision,
        saved: changed,
      },
    };
  },
});

const draftChangeSchema = Type.Object(
  {
    /** The record of the change: menu_board_edit_undo takes it. */
    edit: Type.String({ pattern: DRAFT_EDIT_ID_PATTERN }),
    changed: Type.Boolean(),
    revision: Type.Integer({ minimum: 1 }),
  },
  { additionalProperties: false },
);

type DraftChange = Readonly<{ edit: string; changed: boolean; revision: number }>;

type RestoreRefusal =
  | "menu_board_missing"
  | "menu_board_version_missing"
  | "menu_board_access_ended";

export const menuBoardVersionRestore = defineOperation({
  id: "menu_board_version.restore",
  title: {
    en: "Restore a version of a menu board",
    ja: "メニューボードのバージョンを復元",
  },
  description:
    "Make the draft of a menu board equal to one of its saved versions, in one change that open editors see at once. Give boardId and versionId from menu_board_read. " +
    "The board first keeps the draft of now as a before_restore version. A restore changes the draft only: screens keep the published board until a person publishes it. " +
    "The result names the edit: menu_board_edit_undo with it takes the restore back, and each later change of a person stays. Tell the person what the restore changed.",
  input: Type.Object(
    { boardId, versionId: Type.String({ pattern: RECORD_ID }) },
    { additionalProperties: false },
  ),
  outcome: draftChangeSchema,
  refusals: {
    menu_board_missing: BOARD_MISSING,
    menu_board_version_missing: VERSION_MISSING,
    menu_board_access_ended: ACCESS_ENDED,
  },
  subject: ({ boardId: id }) => ({ type: "menu_board", id }),
  authority: {
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
    role: "operator",
    readRole: "viewer",
  },
  // Ids: the draft gets only what the board kept before.
  content: {
    scope: "menu-board:draft",
    reaches: "organisation",
    readers: "asker",
  },
  // A change of the draft with a record: the undo takes it back.
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "menu_board.edit_undo",
    input: ({ boardId: id }, { edit }) => ({ boardId: id, edit }),
  },
  readBack: "menu_board_read",
  card: async (
    context: OperationCardContext<Env>,
    { boardId: id, versionId },
  ): Promise<OperationCard<RestoreRefusal>> => {
    const board = await readBoard(context, id);
    if (board === null) return refused("menu_board_missing");
    const listed = await boardCommand(context, {
      kind: "list_versions",
      boardId: id,
    });
    if (!listed.ok) return cardRefusal(restoreRefusal(listed.error));
    const version = listed.value.versions.find(
      (each) => each.versionId === versionId,
    );
    if (version === undefined) return refused("menu_board_version_missing");
    return {
      kind: "card",
      facts: [
        boardFact(board),
        { label: LABELS.version, before: null, after: VERSION_KIND[version.kind] },
        // The name of a version is text of a person.
        ...(version.label === ""
          ? []
          : [
              {
                label: LABELS.versionName,
                before: null,
                after: version.label,
                written: true,
              } as const,
            ]),
        {
          label: LABELS.draft,
          before: `#${String(board.documentRevision)}`,
          after: `#${String(version.documentRevision)}`,
        },
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The draft of the board is the version now."
        : "The draft of the board was equal to that version already.",
    ja: ({ changed }) =>
      changed
        ? "ボードの下書きをそのバージョンに戻しました。"
        : "ボードの下書きはすでにそのバージョンと同じです。",
  },
  run: async (
    context: OperationContext<Env>,
    { boardId: id, versionId },
  ): Promise<OperationRun<DraftChange, RestoreRefusal>> => {
    const restored = await changeBoard(context, id, {
      kind: "restore",
      versionId,
    });
    return restored.ok
      ? draftChanged(restored.value)
      : restoreRefusal(restored.error);
  },
});

function draftChanged(
  changed: Readonly<{ editId: string; changed: boolean; revision: number }>,
): OperationRun<DraftChange, never> {
  return {
    kind: "done",
    outcome: {
      edit: changed.editId,
      changed: changed.changed,
      revision: changed.revision,
    },
  };
}

type TranslationRefusal =
  | "menu_board_missing"
  | "menu_board_element_missing"
  | "menu_board_language_missing"
  | "menu_board_translation_invalid"
  | "menu_board_access_ended";

/** The refusal of the room for a restore. */
function restoreRefusal(
  error: RoomError,
): OperationRefused<RestoreRefusal> | Readonly<{ kind: "unavailable" }> {
  switch (error.code) {
    case "menu_board_missing":
    case "menu_board_version_missing":
      return refused(error.code);
    default:
      return notChanged(error.code);
  }
}

/** The refusal of the room for a list of translations. */
function translationRefusal(
  error: RoomError,
): OperationRefused<TranslationRefusal> | Readonly<{ kind: "unavailable" }> {
  const detail = error.index === undefined ? undefined : { index: error.index };
  switch (error.code) {
    case "menu_board_missing":
      return refused(error.code);
    case "menu_board_element_missing":
    case "menu_board_language_missing":
      return refused(error.code, detail);
    case "menu_board_edit_invalid":
      return refused("menu_board_translation_invalid", detail);
    default:
      return notChanged(error.code);
  }
}

/** Each text prop of a board element that a translation can name. */
const BOARD_TEXT_PROPS = [
  ...new Set(Object.values(MENU_BOARD_TEXT_PROPS).flat()),
];

const BOARD_TEXT_LIMIT = 280;

export const menuBoardTranslationWrite = defineOperation({
  id: "menu_board_translation.write",
  title: {
    en: "Translate the texts of a menu board",
    ja: "メニューボードのテキストを翻訳",
  },
  description:
    "Write translations of the texts of one menu board, many in one call, in the room that people edit. Give boardId and translations: each names elementId, prop (the text prop of that element, for example a heading's title or detail), language and text. menu_board_read lists each board's texts with elementId and prop, and each text's translation state: current, outdated (the source text changed after the translation) or missing. " +
    "A board shows item names and section titles from the menu: translate those with menu_translation_write. The language must be one of the menu's languages in menu_draft_read; a person adds a language in Menu items. An empty text deletes a translation. A text has at most 280 characters. " +
    "This never changes a source text and never publishes. The editor marks each translation 'Translated by Sous Chef' until a person checks it. Translate the meaning for a guest in a café; keep product names that are brand names, and keep every allergen and ingredient exact. " +
    "The result names the edit: menu_board_edit_undo with it takes the whole call back.",
  input: Type.Object(
    {
      boardId,
      translations: Type.Array(
        Type.Object(
          {
            elementId: Type.String({ pattern: RECORD_ID }),
            prop: oneOf(BOARD_TEXT_PROPS),
            language: oneOf(MENU_LANGUAGES),
            text: Type.String(textLimit({ maxLength: BOARD_TEXT_LIMIT })),
          },
          { additionalProperties: false },
        ),
        { minItems: 1, maxItems: TRANSLATION_LIMIT },
      ),
    },
    { additionalProperties: false },
  ),
  outcome: draftChangeSchema,
  refusals: {
    menu_board_missing: BOARD_MISSING,
    menu_board_element_missing: {
      status: 409,
      words: {
        en: "An element of the list is not on the board now.",
        ja: "指定した要素は現在ボードにありません。",
      },
      agent:
        "index names the translation, from 0. Call menu_board_read, then send the whole list again: nothing of it was written.",
    },
    menu_board_language_missing: {
      status: 422,
      words: {
        en: "The menu does not have that language. A person adds a language in Menu items.",
        ja: "その言語はメニューにありません。「メニュー項目」で言語を追加してください。",
      },
      agent:
        "index names the translation, from 0. menu_draft_read lists the languages of the menu.",
    },
    menu_board_translation_invalid: {
      status: 422,
      words: {
        en: "A translation of the list names a text that its element does not have.",
        ja: "翻訳の一部が、その要素にないテキストを指定しています。",
      },
      agent:
        "index names the translation, from 0. menu_board_read lists the texts of each element with their prop.",
    },
    menu_board_access_ended: ACCESS_ENDED,
  },
  subject: ({ boardId: id }) => ({ type: "menu_board", id }),
  authority: {
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
    role: "operator",
    readRole: "viewer",
  },
  // The texts go into a draft that each member reads.
  content: {
    scope: "menu-board:draft",
    reaches: "organisation",
    readers: "every_member",
  },
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "menu_board.edit_undo",
    input: ({ boardId: id }, { edit }) => ({ boardId: id, edit }),
  },
  readBack: "menu_board_read",
  card: async (
    context: OperationCardContext<Env>,
    { boardId: id, translations },
  ): Promise<OperationCard<TranslationRefusal>> => {
    const board = await readBoard(context, id);
    if (board === null) return refused("menu_board_missing");
    return {
      kind: "card",
      facts: [boardFact(board), ...translationFacts(translations)],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The board has the translations."
        : "The board had these translations already.",
    ja: ({ changed }) =>
      changed
        ? "ボードに翻訳を書き込みました。"
        : "ボードにはすでにこの翻訳があります。",
  },
  run: async (
    context: OperationContext<Env>,
    { boardId: id, translations },
  ): Promise<OperationRun<DraftChange, TranslationRefusal>> => {
    const written = await changeBoard(context, id, {
      kind: "translate",
      translations: translations satisfies readonly MenuBoardTranslationWrite[],
    });
    return written.ok
      ? draftChanged(written.value)
      : translationRefusal(written.error);
  },
});

/** One line for each translation: its language, and its text as the value. */
export function translationFacts(
  translations: readonly Readonly<{ language: string; text: string }>[],
): readonly OperationFact[] {
  const shown = translations.slice(0, MAX_FACT_TRANSLATIONS);
  return [
    ...shown.map(
      ({ language, text }): OperationFact => ({
        label: {
          en: `Translation (${language})`,
          ja: `翻訳（${language}）`,
        },
        before: null,
        after: text === "" ? { en: "removed", ja: "削除" } : text,
        written: true,
      }),
    ),
    ...(translations.length > shown.length
      ? [
          {
            label: LABELS.more,
            before: null,
            after: String(translations.length - shown.length),
          },
        ]
      : []),
  ];
}
