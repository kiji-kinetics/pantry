import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  PREFERENCES_SIGNAL,
  type AppearancePreferences,
  type PreferenceArea,
  type PreferenceValues,
  type UserId,
  type UserPreferenceEdit,
} from "@kiji-kinetics/control-api";
import { signalChat } from "@kiji-kinetics/conversation/chat/signals";
import type { GlobalDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import type { Language } from "@kiji-kinetics/std/language";
import { Type, type Static } from "typebox";
import {
  readChosenPreferences,
  readUserPreferences,
  updateUserPreferences,
} from "../data/user-preferences";

type Mode = AppearancePreferences["mode"];

const MODES = ["system", "light", "dark"] as const;
const KITCHEN_MODES = ["as_pantry", ...MODES] as const;

const SETTINGS = Type.Object(
  {
    language: orNull(oneOf(["en", "ja"] as const)),
    mode: orNull(oneOf(MODES)),
    theme: orNull(oneOf(["paper", "slate-coral", "espresso"] as const)),
    kitchenMode: orNull(oneOf(KITCHEN_MODES)),
    kitchenLabels: orNull(oneOf(["auto", "all", "off"] as const)),
    kitchenSmallMap: orNull(Type.Boolean()),
    recipesShowMethod: orNull(Type.Boolean()),
  },
  { additionalProperties: false },
);

type Settings = Static<typeof SETTINGS>;
type Setting = keyof Settings;
type Current = { [K in Setting]: NonNullable<Settings[K]> };

const ORDER = [
  "language",
  "mode",
  "theme",
  "kitchenMode",
  "kitchenLabels",
  "kitchenSmallMap",
  "recipesShowMethod",
] as const satisfies readonly Setting[];

const LABELS: Readonly<Record<Setting, Words>> = {
  language: { en: "Language", ja: "言語" },
  mode: { en: "Mode", ja: "モード" },
  theme: { en: "Theme", ja: "テーマ" },
  kitchenMode: { en: "Mode of the kitchen scene", ja: "キッチン画面のモード" },
  kitchenLabels: {
    en: "Labels in the kitchen scene",
    ja: "キッチン画面のラベル",
  },
  kitchenSmallMap: {
    en: "Small map of the kitchen scene",
    ja: "キッチン画面の小さな地図",
  },
  recipesShowMethod: {
    en: "Method in the recipes",
    ja: "レシピの作り方",
  },
};

const MODE_WORDS: Readonly<Record<Mode, Words>> = {
  system: { en: "As the device", ja: "デバイスの設定に合わせる" },
  light: { en: "Light", ja: "ライト" },
  dark: { en: "Dark", ja: "ダーク" },
};

const LANGUAGE_WORDS: Readonly<Record<Language, Words>> = {
  en: { en: "English", ja: "英語" },
  ja: { en: "Japanese", ja: "日本語" },
};

const THEME_WORDS: Readonly<Record<Current["theme"], Words>> = {
  paper: { en: "Paper", ja: "Paper" },
  "slate-coral": { en: "Slate", ja: "Slate" },
  espresso: { en: "Espresso", ja: "Espresso" },
};

const LABEL_WORDS: Readonly<Record<Current["kitchenLabels"], Words>> = {
  auto: { en: "Automatic", ja: "自動" },
  all: { en: "All", ja: "すべて" },
  off: { en: "Off", ja: "オフ" },
};

const shown = (on: boolean): Words =>
  on ? { en: "Shown", ja: "表示" } : { en: "Hidden", ja: "非表示" };

const VALUE_WORDS: { [K in Setting]: (value: Current[K]) => Words } = {
  language: (value) => LANGUAGE_WORDS[value],
  mode: (value) => MODE_WORDS[value],
  theme: (value) => THEME_WORDS[value],
  kitchenMode: (value) =>
    value === "as_pantry"
      ? { en: "As Pantry", ja: "Pantryに合わせる" }
      : MODE_WORDS[value],
  kitchenLabels: (value) => LABEL_WORDS[value],
  kitchenSmallMap: shown,
  recipesShowMethod: shown,
};

function settingsOf({
  appearance,
  kitchen,
  language,
  recipes,
}: PreferenceValues): Current {
  return {
    language: language.language,
    mode: appearance.mode,
    theme: appearance.palette,
    kitchenMode:
      kitchen.appearance.kind === "custom"
        ? kitchen.appearance.value.mode
        : "as_pantry",
    kitchenLabels: kitchen.scene.labels,
    kitchenSmallMap: kitchen.scene.minimap,
    recipesShowMethod: recipes.methodShown,
  };
}

function factOf<K extends Setting>(
  setting: K,
  before: Current[K],
  after: Current[K],
): OperationFact {
  const words = VALUE_WORDS[setting];
  return {
    label: LABELS[setting],
    before: words(before),
    after: words(after),
  };
}

function factsOf(now: Current, input: Settings): readonly OperationFact[] {
  const change = <K extends Setting>(setting: K): readonly OperationFact[] => {
    const next = input[setting];
    return next === null
      ? []
      : [factOf(setting, now[setting], next as Current[K])];
  };
  return ORDER.flatMap((setting) => change(setting));
}

function keepBefore(now: Current, input: Settings): Settings {
  return {
    language: input.language === null ? null : now.language,
    mode: input.mode === null ? null : now.mode,
    theme: input.theme === null ? null : now.theme,
    kitchenMode: input.kitchenMode === null ? null : now.kitchenMode,
    kitchenLabels: input.kitchenLabels === null ? null : now.kitchenLabels,
    kitchenSmallMap:
      input.kitchenSmallMap === null ? null : now.kitchenSmallMap,
    recipesShowMethod:
      input.recipesShowMethod === null ? null : now.recipesShowMethod,
  };
}

function editsOf(
  input: Settings,
  { appearance }: PreferenceValues,
): readonly UserPreferenceEdit[] {
  const edits: UserPreferenceEdit[] = [];
  const value = {
    mode: input.mode ?? appearance.mode,
    palette: input.theme ?? appearance.palette,
  };
  if (input.language !== null)
    edits.push({
      area: "language",
      command: { kind: "set_language", language: input.language },
    });
  if (input.mode !== null || input.theme !== null)
    edits.push({
      area: "appearance",
      command: { kind: "set_appearance", value },
    });
  if (input.kitchenMode !== null)
    edits.push({
      area: "kitchen",
      command: {
        kind: "set_surface_appearance",
        value:
          input.kitchenMode === "as_pantry"
            ? { kind: "inherit" }
            : {
                kind: "custom",
                value: { mode: input.kitchenMode, palette: value.palette },
              },
      },
    });
  if (input.kitchenLabels !== null)
    edits.push({
      area: "kitchen",
      command: { kind: "set_scene_labels", labels: input.kitchenLabels },
    });
  if (input.kitchenSmallMap !== null)
    edits.push({
      area: "kitchen",
      command: { kind: "set_minimap", visible: input.kitchenSmallMap },
    });
  if (input.recipesShowMethod !== null)
    edits.push({
      area: "recipes",
      command: { kind: "set_method_shown", shown: input.recipesShowMethod },
    });
  return edits;
}

const SAVE_TRIES = 3;

async function saveEdit(
  db: GlobalDatabase,
  userId: UserId,
  edit: UserPreferenceEdit,
): Promise<boolean> {
  const area: PreferenceArea = edit.area;
  let { revision } = await readUserPreferences(db, userId, area);
  for (let attempt = 0; attempt < SAVE_TRIES; attempt += 1) {
    const saved = await updateUserPreferences(db, userId, edit, revision);
    if (saved.kind === "saved") return true;
    revision = saved.document.revision;
  }
  return false;
}

type PreferenceContext = OperationCardContext<Pick<Env, "DB">>;

type Saved = Readonly<{ before: Settings; changed: boolean }>;

function hasSettings(now: Current, input: Settings): boolean {
  return ORDER.every(
    (setting) => input[setting] === null || input[setting] === now[setting],
  );
}

function sameSettings(
  now: Current,
  input: Settings,
): Readonly<{ kind: "done"; outcome: Saved }> {
  return {
    kind: "done",
    outcome: { before: keepBefore(now, input), changed: false },
  };
}

const REFUSALS = {
  nothing_given: {
    status: 422,
    words: {
      en: "Choose at least one setting. Nothing changed.",
      ja: "設定を1つ以上選んでください。変更していません。",
    },
  },
} as const;

type Refusal = keyof typeof REFUSALS;

export const preferencesSet = defineOperation({
  id: "preferences.set",
  title: { en: "Change my settings of Pantry", ja: "自分の表示設定を変更" },
  description:
    "Change how Pantry looks and speaks for the person who asks, and for no other person: the language of the pages, the light or dark mode, the theme, the mode, the labels and the small map of the kitchen scene, and whether each recipe shows its method. Give null for each setting that stays. mode system follows the device, and kitchenMode as_pantry follows the mode of Pantry. The settings are the same in each shop of this person, and the open pages change at once.",
  words: {
    en: "dark mode, light mode, make the screen dark, change the language, speak Japanese on the pages, change the theme, hide the labels, show the method",
    ja: "ダークモードにする、ライトモード、画面を暗くする、言語を変える、英語にする、テーマを変える、ラベルを消す、作り方を表示",
  },
  refusals: REFUSALS,
  subject: () => ({ type: "preferences", id: null }),
  authority: {
    capability: CAPABILITY_KEYS.memberPreferencesSet,
    role: "operator",
    readRole: "asker",
  },
  content: {
    scope: "organisation:preferences",
    reaches: "organisation",
    readers: "asker",
  },
  level: 1,
  repeat: "value",
  readBack: "preferences_read",
  input: SETTINGS,
  outcome: Type.Object(
    { before: SETTINGS, changed: Type.Boolean() },
    { additionalProperties: false },
  ),
  undo: {
    kind: "operation",
    id: "preferences.set",
    input: (_input, { before }) => before,
  },
  check: (input) =>
    ORDER.every((setting) => input[setting] === null) ? "nothing_given" : null,
  card: async (
    { env, actor }: PreferenceContext,
    input,
  ): Promise<OperationCard<Refusal, Saved>> => {
    const now = settingsOf(
      await readChosenPreferences(env.DB, personOf(actor)),
    );
    const facts = factsOf(now, input);
    return hasSettings(now, input)
      ? { ...sameSettings(now, input), kind: "unchanged", facts }
      : { kind: "card", facts };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "Your settings are changed."
        : "Your settings had these values already.",
    ja: ({ changed }) =>
      changed ? "あなたの設定を変更しました。" : "設定はすでにこの内容です。",
  },
  run: async (
    { env, actor, scope }: OperationContext<Pick<Env, "DB">>,
    input,
  ): Promise<OperationRun<Saved, Refusal>> => {
    const { userId } = actor.member;
    const values = await readChosenPreferences(env.DB, userId);
    const now = settingsOf(values);
    if (hasSettings(now, input)) return sameSettings(now, input);
    for (const edit of editsOf(input, values))
      if (!(await saveEdit(env.DB, userId, edit)))
        throw new Error("preferences_save_conflict");
    signalChat(scope, { kind: "user", userId }, PREFERENCES_SIGNAL);
    return {
      kind: "done",
      outcome: { before: keepBefore(now, input), changed: true },
    };
  },
});

function personOf(actor: PreferenceContext["actor"]): UserId {
  if (actor.kind !== "person")
    throw new Error("The settings of a person change only for that person");
  return actor.member.userId;
}
