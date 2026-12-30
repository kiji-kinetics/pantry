import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  isMenuScreenCode,
  parseScreenLanguages,
  type MenuBoardSummary,
  type MenuScreenSummary,
} from "@kiji-kinetics/cafe-control-api";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import { isMenuBoardText } from "@kiji-kinetics/menu-board-crdt";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf } from "@kiji-kinetics/operations/read";
import { encodeBase64Url, sha256Hex } from "@kiji-kinetics/std";
import { MENU_LANGUAGES, type MenuLanguage } from "@kiji-kinetics/std/language";
import { Type } from "typebox";
import { menuScreenToken } from "../actors/menu-screens";
import {
  claimScreenPairing,
  readOpenScreenPairing,
} from "../data/screen-pairing";
import { boardCommand } from "./menu-boards";

/**
 * The screens that play a menu board (CAFE-01), as operations (FND-12): a
 * TV or a tablet of the shop. A person pairs a screen with the code that it
 * shows. The board and the languages of a screen change what guests see at
 * once.
 */

const RECORD_ID = "^[A-Za-z0-9_-]{1,128}$";
const SCREEN_NAME_LIMIT = 80;

const screenId = Type.String({ pattern: RECORD_ID });
const boardId = Type.String({ pattern: RECORD_ID });

const LABELS = {
  screen: { en: "Screen", ja: "画面" },
  board: { en: "Menu board on the screen", ja: "画面に表示するボード" },
  languages: { en: "Languages", ja: "言語" },
  pairing: { en: "Pairing", ja: "ペアリング" },
} as const satisfies Readonly<Record<string, Words>>;

const SOURCE_LANGUAGE: Words = {
  en: "the language of the menu",
  ja: "メニューの言語",
};

const SCREEN_MISSING = {
  status: 404,
  words: { en: "No such screen.", ja: "その画面はありません。" },
  agent: "Call menu_screens_read for the screens of the shop.",
} as const;

const BOARD_MISSING = {
  status: 404,
  words: { en: "No such menu board.", ja: "そのメニューボードはありません。" },
  agent: "Call menu_board_read with boardId null for the boards.",
} as const;

type Shop = Readonly<{
  screens: readonly MenuScreenSummary[];
  boards: readonly MenuBoardSummary[];
}>;

/** The screens and the boards of now. Null: the shop did not answer. */
async function readShop(context: OperationCardContext<Env>): Promise<Shop | null> {
  const [screens, boards] = await Promise.all([
    boardCommand(context, { kind: "list_screens" }),
    boardCommand(context, { kind: "list_boards" }),
  ]);
  return screens.ok && boards.ok
    ? { screens: screens.value.screens, boards: boards.value.boards }
    : null;
}

/** The shop for a card. An error: a card with no read shows nothing. */
async function openShop(context: OperationCardContext<Env>): Promise<Shop> {
  const shop = await readShop(context);
  if (shop === null) throw new Error("The screens could not be read");
  return shop;
}

// The name of a screen is text of a person, so it is the value of the line.
function screenFact(screen: MenuScreenSummary): OperationFact {
  return { label: LABELS.screen, before: null, after: screen.name, written: true };
}

function titleOf(shop: Shop, id: string): string | null {
  return shop.boards.find((board) => board.boardId === id)?.title ?? null;
}

function languagesText(languages: readonly MenuLanguage[]): Words | string {
  return languages.length === 0 ? SOURCE_LANGUAGE : languages.join(", ");
}

/**
 * What each change of one screen has: an operator makes it, and its input
 * holds ids and no text.
 */
const SCREEN_STEP = {
  subject: ({ screenId: id }: Readonly<{ screenId: string }>) => ({
    type: "menu_screen",
    id,
  }),
  authority: {
    capability: CAPABILITY_KEYS.commerceMenuDraftEdit,
    role: "operator",
    readRole: "viewer",
  },
  content: {
    scope: "cafe:menu-screens",
    reaches: "organisation",
    readers: "asker",
  },
  readBack: "menu_screens_read",
} as const;

type AssignRefusal = "menu_screen_missing" | "menu_board_missing";

type Assigned = Readonly<{
  screenId: string;
  boardId: string;
  /** The board that the screen showed before: the undo gives it back. */
  previousBoardId: string;
  changed: boolean;
}>;

export const menuScreenAssign = defineOperation({
  id: "menu_screen.assign",
  title: { en: "Show a menu board on a screen", ja: "画面にメニューボードを表示" },
  description:
    "Show another menu board on one screen of the shop, as a person does on the Screens page. Give screenId from menu_screens_read and boardId from menu_board_read. " +
    "The screen shows the newest published release of that board at once. A board that was never published shows nothing: publish it first with menu_board_publish.",
  input: Type.Object({ screenId, boardId }, { additionalProperties: false }),
  outcome: Type.Object(
    {
      screenId,
      boardId,
      previousBoardId: boardId,
      /** False: the screen showed this board already. */
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {
    menu_screen_missing: SCREEN_MISSING,
    menu_board_missing: BOARD_MISSING,
  },
  ...SCREEN_STEP,
  // Guests see the other board at once.
  level: 2,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "menu_screen.assign",
    input: ({ screenId: id }, { previousBoardId }) => ({
      screenId: id,
      boardId: previousBoardId,
    }),
  },
  card: async (
    context: OperationCardContext<Env>,
    { screenId: id, boardId: board },
  ): Promise<OperationCard<AssignRefusal>> => {
    const shop = await openShop(context);
    const screen = shop.screens.find((each) => each.screenId === id);
    if (screen === undefined) return refused("menu_screen_missing");
    const title = titleOf(shop, board);
    if (title === null) return refused("menu_board_missing");
    return {
      kind: "card",
      facts: [
        screenFact(screen),
        {
          label: LABELS.board,
          before: titleOf(shop, screen.boardId),
          after: title,
          written: true,
        },
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The screen shows the other board now."
        : "The screen showed this board already.",
    ja: ({ changed }) =>
      changed
        ? "画面に表示するボードを変更しました。"
        : "この画面はすでにそのボードを表示しています。",
  },
  run: async (
    context: OperationContext<Env>,
    { screenId: id, boardId: board },
  ): Promise<OperationRun<Assigned, AssignRefusal>> => {
    const shop = await readShop(context);
    if (shop === null) return { kind: "unavailable" };
    const screen = shop.screens.find((each) => each.screenId === id);
    if (screen === undefined) return refused("menu_screen_missing");
    const done = (changed: boolean) =>
      ({
        kind: "done",
        outcome: {
          screenId: id,
          boardId: board,
          previousBoardId: screen.boardId,
          changed,
        },
      }) as const;
    // The screen has the board: nothing is written, and no screen reads again.
    if (screen.boardId === board) return done(false);
    const assigned = await boardCommand(context, {
      kind: "assign_screen",
      screenId: id,
      boardId: board,
    });
    if (assigned.ok) return done(true);
    return assigned.error.code === "organisation_placement_conflict"
      ? { kind: "unavailable" }
      : refused(assigned.error.code);
  },
});

type LanguagesSet = Readonly<{
  screenId: string;
  languages: MenuLanguage[];
  previousLanguages: MenuLanguage[];
  changed: boolean;
}>;

const languagesSchema = Type.Array(oneOf(MENU_LANGUAGES), { maxItems: 2 });

export const menuScreenLanguagesSet = defineOperation({
  id: "menu_screen.languages_set",
  title: { en: "Set the languages of a screen", ja: "画面の言語を設定" },
  description:
    "Set the languages of one screen of the shop. Give screenId from menu_screens_read and languages: one language sets the texts of the screen, a second one adds a smaller line under item names and section titles, and an empty list is the language of the menu. " +
    "Use the menu's languages from menu_draft_read. A text with no current translation shows in the language of the menu. The screen changes at once.",
  input: Type.Object(
    { screenId, languages: languagesSchema },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      screenId,
      languages: languagesSchema,
      previousLanguages: languagesSchema,
      /** False: the screen had these languages already. */
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  check: ({ languages }) =>
    parseScreenLanguages(languages) === null
      ? "menu_screen_languages_invalid"
      : null,
  refusals: {
    menu_screen_missing: SCREEN_MISSING,
    menu_screen_languages_invalid: {
      status: 422,
      words: {
        en: "A screen has one language, or two different languages.",
        ja: "画面の言語は1つ、または異なる2つを指定してください。",
      },
    },
  },
  ...SCREEN_STEP,
  // Guests read the screen in another language at once.
  level: 2,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "menu_screen.languages_set",
    input: ({ screenId: id }, { previousLanguages }) => ({
      screenId: id,
      languages: previousLanguages,
    }),
  },
  card: async (
    context: OperationCardContext<Env>,
    { screenId: id, languages },
  ): Promise<OperationCard<"menu_screen_missing">> => {
    const { screens } = await openShop(context);
    const screen = screens.find((each) => each.screenId === id);
    if (screen === undefined) return refused("menu_screen_missing");
    return {
      kind: "card",
      facts: [
        screenFact(screen),
        {
          label: LABELS.languages,
          before: languagesText(screen.languages),
          after: languagesText(languages),
        },
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The screen has the languages now."
        : "The screen had these languages already.",
    ja: ({ changed }) =>
      changed
        ? "画面の言語を変更しました。"
        : "この画面はすでにその言語です。",
  },
  run: async (
    context: OperationContext<Env>,
    { screenId: id, languages },
  ): Promise<OperationRun<LanguagesSet, "menu_screen_missing">> => {
    const shop = await readShop(context);
    if (shop === null) return { kind: "unavailable" };
    const screen = shop.screens.find((each) => each.screenId === id);
    if (screen === undefined) return refused("menu_screen_missing");
    const done = (
      changed: boolean,
    ): OperationRun<LanguagesSet, "menu_screen_missing"> => ({
      kind: "done",
      outcome: {
        screenId: id,
        languages: [...languages],
        previousLanguages: [...screen.languages],
        changed,
      },
    });
    if (screen.languages.join(" ") === languages.join(" ")) return done(false);
    const set = await boardCommand(context, {
      kind: "set_screen_languages",
      screenId: id,
      languages,
    });
    if (set.ok) return done(true);
    return set.error.code === "organisation_placement_conflict"
      ? { kind: "unavailable" }
      : refused("menu_screen_missing");
  },
});

export const menuScreenRemove = defineOperation({
  id: "menu_screen.remove",
  title: { en: "Remove a screen", ja: "画面を削除" },
  description:
    "End the pairing of one screen of the shop, as Remove does on the Screens page. Give screenId from menu_screens_read. " +
    "The screen stops at once and shows a pairing code again. To use it again, a person types that code on the Screens page. Only when the person asks for this screen.",
  input: Type.Object({ screenId }, { additionalProperties: false }),
  outcome: Type.Object(
    {
      screenId,
      /** False: the shop had no such screen. */
      removed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: { menu_screen_missing: SCREEN_MISSING },
  ...SCREEN_STEP,
  // The screen goes dark for guests, and a person must pair it again.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  card: async (
    context: OperationCardContext<Env>,
    { screenId: id },
  ): Promise<OperationCard<"menu_screen_missing">> => {
    const shop = await openShop(context);
    const screen = shop.screens.find((each) => each.screenId === id);
    if (screen === undefined) return refused("menu_screen_missing");
    return {
      kind: "card",
      facts: [
        screenFact(screen),
        {
          label: LABELS.board,
          before: titleOf(shop, screen.boardId),
          after: null,
          written: true,
        },
        {
          label: LABELS.pairing,
          before: { en: "paired", ja: "ペアリング済み" },
          after: { en: "ended", ja: "終了" },
        },
      ],
    };
  },
  say: {
    en: ({ removed }) =>
      removed ? "The screen is removed." : "The shop has no such screen.",
    ja: ({ removed }) =>
      removed ? "画面を削除しました。" : "その画面はありません。",
  },
  run: async (
    context: OperationContext<Env>,
    { screenId: id },
  ): Promise<
    OperationRun<
      Readonly<{ screenId: string; removed: boolean }>,
      "menu_screen_missing"
    >
  > => {
    const removed = await boardCommand(context, {
      kind: "remove_screen",
      screenId: id,
    });
    if (removed.ok)
      return { kind: "done", outcome: { screenId: id, removed: true } };
    // A second run finds the screen gone: the first run removed it.
    return removed.error.code === "menu_screen_missing"
      ? { kind: "done", outcome: { screenId: id, removed: false } }
      : { kind: "unavailable" };
  },
});

type PairRefusal =
  | "menu_screen_invalid"
  | "menu_screen_code_unknown"
  | "menu_screen_code_used"
  | "menu_board_missing"
  | "menu_screen_limit";

export const menuScreenPair = defineOperation({
  id: "menu_screen.pair",
  title: { en: "Pair a screen", ja: "画面をペアリング" },
  description:
    "Pair the screen that shows a code with a menu board. A person types the code of the screen on the Screens page.",
  input: Type.Object(
    {
      code: Type.String(textLimit({ minLength: 1, maxLength: 16 })),
      name: Type.String(
        textLimit({ minLength: 1, maxLength: SCREEN_NAME_LIMIT }),
      ),
      boardId,
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { screenId, boardId },
    { additionalProperties: false },
  ),
  check: ({ code, name }) =>
    !isMenuScreenCode(code.trim().toUpperCase()) ||
    name.trim().length === 0 ||
    !isMenuBoardText(name)
      ? "menu_screen_invalid"
      : null,
  refusals: {
    menu_screen_invalid: {
      status: 422,
      words: {
        en: "Give the six characters of the code and a name for the screen.",
        ja: "コードの6文字と画面の名前を入力してください。",
      },
    },
    menu_screen_code_unknown: {
      status: 404,
      words: {
        en: "No screen shows that code now. A code is good for a short time: read it from the screen again.",
        ja: "そのコードを表示している画面がありません。コードの有効時間は短いため、画面でもう一度確認してください。",
      },
    },
    menu_screen_code_used: {
      status: 409,
      words: {
        en: "That code is used already.",
        ja: "そのコードはすでに使用されています。",
      },
    },
    menu_board_missing: BOARD_MISSING,
    menu_screen_limit: {
      status: 409,
      words: {
        en: "The shop has the highest number of screens. Remove one first.",
        ja: "画面の数が上限に達しています。先に1台削除してください。",
      },
    },
  },
  subject: () => ({ type: "menu_screen", id: null }),
  authority: { capability: null, role: "operator", readRole: "viewer" },
  // The code of a screen is a secret of the room in which it stands: a person
  // reads it there. No chat and no agent gets it.
  humanOnly: "secret",
  content: {
    scope: "cafe:menu-screens",
    reaches: "organisation",
    readers: "asker",
  },
  level: 2,
  repeat: "key",
  undo: {
    kind: "operation",
    id: "menu_screen.remove",
    input: (_input, { screenId: id }) => ({ screenId: id }),
  },
  readBack: "menu_screens_read",
  card: async (
    context: OperationCardContext<Env>,
    { name, boardId: board },
  ): Promise<OperationCard<PairRefusal>> => {
    const title = titleOf(await openShop(context), board);
    if (title === null) return refused("menu_board_missing");
    return {
      kind: "card",
      facts: [
        { label: LABELS.screen, before: null, after: name.trim(), written: true },
        { label: LABELS.board, before: null, after: title, written: true },
      ],
    };
  },
  say: {
    en: () => "The screen is paired.",
    ja: () => "画面をペアリングしました。",
  },
  /**
   * The Actor keeps the new screen first; the pairing then takes its token,
   * one time. A code that another member took meanwhile leaves the new screen
   * removed.
   */
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<Readonly<{ screenId: string; boardId: string }>, PairRefusal>
  > => {
    const { env, scope, now } = context;
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    const board = input.boardId;
    // The screen of this call: a second run finds it and pairs nothing.
    const id = `screen_${(await sha256Hex(`${scope.organisationId}:${context.key}`)).slice(0, 20)}`;
    const shop = await readShop(context);
    if (shop === null) return { kind: "unavailable" };
    const done = { kind: "done", outcome: { screenId: id, boardId: board } } as const;
    if (shop.screens.some((screen) => screen.screenId === id)) return done;
    const pairing = await readOpenScreenPairing(env.DB, code, now);
    if (pairing === null) return refused("menu_screen_code_unknown");
    if (pairing.claimed_at !== null) return refused("menu_screen_code_used");
    const secret = encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    const paired = await boardCommand(context, {
      kind: "pair_screen",
      screenId: id,
      secret,
      name,
      boardId: board,
      userId: context.actor.member.userId,
    });
    if (!paired.ok)
      return paired.error.code === "organisation_placement_conflict"
        ? { kind: "unavailable" }
        : refused(paired.error.code);
    const claimed = await claimScreenPairing(env.DB, {
      pairingId: pairing.pairing_id,
      organisationId: String(scope.organisationId),
      screenToken: menuScreenToken(String(scope.organisationId), id, secret),
      now,
    });
    if (claimed) return done;
    await boardCommand(context, { kind: "remove_screen", screenId: id });
    return refused("menu_screen_code_used");
  },
});
