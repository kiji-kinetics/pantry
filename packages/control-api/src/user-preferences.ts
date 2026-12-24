import {
  assertNever,
  hasExactKeys,
  isPositiveInteger,
  isRecord,
} from "@kiji-kinetics/std";
import {
  DEFAULT_LANGUAGE,
  isLanguage,
  type Language,
} from "@kiji-kinetics/std/language";
import { isUserId, type UserId } from "./ids.ts";

export type PreferenceArea =
  "appearance" | "chat" | "kitchen" | "language" | "recipes";
/** Each palette is a data-pantry-theme value in packages/frontend-themes. */
const PORTAL_PALETTES = ["paper", "slate-coral", "espresso"] as const;
export type PortalPalette = (typeof PORTAL_PALETTES)[number];
export type AppearancePreferences = Readonly<{
  mode: "system" | "light" | "dark";
  palette: PortalPalette;
}>;
type LanguagePreferences = Readonly<{ language: Language }>;
export type AppearanceOverride =
  | Readonly<{ kind: "inherit"; value?: never }>
  | Readonly<{ kind: "custom"; value: AppearancePreferences }>;
export type PreferenceValues = Readonly<{
  appearance: AppearancePreferences;
  chat: Readonly<{
    dockedPanelWidthPx: number;
    fullscreenSidebarWidthPx: number;
  }>;
  kitchen: Readonly<{
    appearance: AppearanceOverride;
    scene: Readonly<{ labels: "auto" | "all" | "off"; minimap: boolean }>;
  }>;
  /** The language of the Portal and of Sous Chef's answers (Plan 101). */
  language: LanguagePreferences;
  /** The view of the Recipes page: whether each recipe shows its method. */
  recipes: Readonly<{ methodShown: boolean }>;
}>;
type PreferenceDocument<A extends PreferenceArea> = Readonly<{
  userId: UserId;
  area: A;
  schemaVersion: 1;
  revision: number;
  updatedAt: number;
  values: PreferenceValues[A];
}>;
export type UserPreferenceDocument = {
  [A in PreferenceArea]: PreferenceDocument<A>;
}[PreferenceArea];

type AppearanceCommand =
  | Readonly<{ kind: "set_appearance"; value: AppearancePreferences }>
  | Readonly<{ kind: "reset" }>;
type ChatPreferenceCommand =
  | Readonly<{ kind: "set_docked_chat_width"; widthPx: number }>
  | Readonly<{ kind: "set_fullscreen_chat_sidebar_width"; widthPx: number }>
  | Readonly<{ kind: "reset" }>;
type BakeryPreferenceCommand =
  | Readonly<{ kind: "set_scene_labels"; labels: "auto" | "all" | "off" }>
  | Readonly<{ kind: "set_minimap"; visible: boolean }>
  | Readonly<{ kind: "set_surface_appearance"; value: AppearanceOverride }>
  | Readonly<{ kind: "reset" }>;
type LanguageCommand =
  | Readonly<{ kind: "set_language"; language: Language }>
  | Readonly<{ kind: "reset" }>;
type RecipesPreferenceCommand =
  | Readonly<{ kind: "set_method_shown"; shown: boolean }>
  | Readonly<{ kind: "reset" }>;
type PreferenceCommands = {
  appearance: AppearanceCommand;
  chat: ChatPreferenceCommand;
  kitchen: BakeryPreferenceCommand;
  language: LanguageCommand;
  recipes: RecipesPreferenceCommand;
};
export type UserPreferenceEdit = {
  [A in PreferenceArea]: Readonly<{ area: A; command: PreferenceCommands[A] }>;
}[PreferenceArea];
type PreferenceParseResult =
  | Readonly<{ ok: true; value: UserPreferenceDocument }>
  | Readonly<{
      ok: false;
      code: "preferences_invalid" | "preferences_version_unsupported";
    }>;
export type PreferenceSaveResult =
  | Readonly<{ kind: "saved"; document: UserPreferenceDocument }>
  | Readonly<{ kind: "conflict"; document: UserPreferenceDocument }>;

/** Paper is the default theme. The startup script of the Portal
 * (apps/portal/index.html) paints it before the account preferences load. */
export const DEFAULT_APPEARANCE: AppearancePreferences = {
  mode: "system",
  palette: "paper",
};
export const DEFAULT_CHAT_PREFERENCES: PreferenceValues["chat"] = {
  dockedPanelWidthPx: 600,
  fullscreenSidebarWidthPx: 360,
};
const DEFAULT_BAKERY_PREFERENCES: PreferenceValues["kitchen"] = {
  appearance: { kind: "inherit" },
  scene: { labels: "auto", minimap: false },
};
const DEFAULT_LANGUAGE_PREFERENCES: LanguagePreferences = {
  language: DEFAULT_LANGUAGE,
};
/** The Recipes page is mostly for costs and margins: the method stays hidden
 * until the person asks for it. */
const DEFAULT_RECIPES_PREFERENCES: PreferenceValues["recipes"] = {
  methodShown: false,
};
/** What a person has before they choose anything. */
export const DEFAULT_PREFERENCES: PreferenceValues = {
  appearance: DEFAULT_APPEARANCE,
  chat: DEFAULT_CHAT_PREFERENCES,
  kitchen: DEFAULT_BAKERY_PREFERENCES,
  language: DEFAULT_LANGUAGE_PREFERENCES,
  recipes: DEFAULT_RECIPES_PREFERENCES,
};
export const MAX_PREFERENCE_BYTES = 8192;

export function isPreferenceArea(raw: unknown): raw is PreferenceArea {
  return (
    raw === "appearance" ||
    raw === "chat" ||
    raw === "kitchen" ||
    raw === "language" ||
    raw === "recipes"
  );
}
function isDockedChatWidth(raw: unknown): raw is number {
  return isPositiveInteger(raw) && raw >= 340;
}
function isFullscreenSidebarWidth(raw: unknown): raw is number {
  return isPositiveInteger(raw) && raw >= 200 && raw <= 500;
}
function isSceneLabels(raw: unknown): raw is "auto" | "all" | "off" {
  return raw === "auto" || raw === "all" || raw === "off";
}
export function isPortalPalette(raw: unknown): raw is PortalPalette {
  return PORTAL_PALETTES.some((palette) => palette === raw);
}
function parseAppearance(raw: unknown): AppearancePreferences | null {
  if (
    !isRecord(raw) ||
    !hasExactKeys(raw, ["mode", "palette"]) ||
    (raw.mode !== "system" && raw.mode !== "light" && raw.mode !== "dark")
  )
    return null;
  // "sage" was the only palette before themes could be chosen; stored
  // preferences and older clients still send it, and it always meant Slate,
  // the default theme of that time. "porcelain" was Espresso's first name.
  const palette =
    raw.palette === "sage"
      ? "slate-coral"
      : raw.palette === "porcelain"
        ? "espresso"
        : raw.palette;
  return isPortalPalette(palette) ? { mode: raw.mode, palette } : null;
}
function parseAppearanceOverride(raw: unknown): AppearanceOverride | null {
  if (!isRecord(raw)) return null;
  if (raw.kind === "inherit" && hasExactKeys(raw, ["kind"]))
    return { kind: "inherit" };
  if (raw.kind !== "custom" || !hasExactKeys(raw, ["kind", "value"]))
    return null;
  const value = parseAppearance(raw.value);
  return value === null ? null : { kind: "custom", value };
}
export function resolveSurfaceAppearance(
  account: AppearancePreferences,
  override: AppearanceOverride,
): AppearancePreferences {
  switch (override.kind) {
    case "inherit":
      return account;
    // A surface chooses its own light or dark mode; the theme stays the
    // account's.
    case "custom":
      return { mode: override.value.mode, palette: account.palette };
    default:
      return assertNever(override);
  }
}
export function parseUserPreferenceDocument(
  raw: unknown,
): PreferenceParseResult {
  if (
    !isRecord(raw) ||
    !hasExactKeys(raw, [
      "userId",
      "area",
      "schemaVersion",
      "revision",
      "updatedAt",
      "values",
    ]) ||
    !isUserId(raw.userId) ||
    !isPreferenceArea(raw.area) ||
    !isPositiveInteger(raw.revision) ||
    typeof raw.updatedAt !== "number" ||
    !Number.isSafeInteger(raw.updatedAt) ||
    raw.updatedAt < 0 ||
    new TextEncoder().encode(JSON.stringify(raw)).byteLength >
      MAX_PREFERENCE_BYTES
  )
    return { ok: false, code: "preferences_invalid" };
  if (raw.schemaVersion !== 1)
    return { ok: false, code: "preferences_version_unsupported" };
  const envelope = {
    userId: raw.userId,
    schemaVersion: 1 as const,
    revision: raw.revision,
    updatedAt: raw.updatedAt,
  };
  switch (raw.area) {
    case "appearance": {
      const values = parseAppearance(raw.values);
      return values === null
        ? { ok: false, code: "preferences_invalid" }
        : { ok: true, value: { ...envelope, area: "appearance", values } };
    }
    case "chat": {
      const values = raw.values;
      if (
        !isRecord(values) ||
        !hasExactKeys(values, [
          "dockedPanelWidthPx",
          "fullscreenSidebarWidthPx",
        ]) ||
        !isDockedChatWidth(values.dockedPanelWidthPx) ||
        !isFullscreenSidebarWidth(values.fullscreenSidebarWidthPx)
      )
        return { ok: false, code: "preferences_invalid" };
      return {
        ok: true,
        value: {
          ...envelope,
          area: "chat",
          values: {
            dockedPanelWidthPx: values.dockedPanelWidthPx,
            fullscreenSidebarWidthPx: values.fullscreenSidebarWidthPx,
          },
        },
      };
    }
    case "language": {
      const values = raw.values;
      if (
        !isRecord(values) ||
        !hasExactKeys(values, ["language"]) ||
        !isLanguage(values.language)
      )
        return { ok: false, code: "preferences_invalid" };
      return {
        ok: true,
        value: {
          ...envelope,
          area: "language",
          values: { language: values.language },
        },
      };
    }
    case "recipes": {
      const values = raw.values;
      if (
        !isRecord(values) ||
        !hasExactKeys(values, ["methodShown"]) ||
        typeof values.methodShown !== "boolean"
      )
        return { ok: false, code: "preferences_invalid" };
      return {
        ok: true,
        value: {
          ...envelope,
          area: "recipes",
          values: { methodShown: values.methodShown },
        },
      };
    }
    case "kitchen": {
      const values = raw.values;
      if (
        !isRecord(values) ||
        !hasExactKeys(values, ["appearance", "scene"]) ||
        !isRecord(values.scene) ||
        !hasExactKeys(values.scene, ["labels", "minimap"]) ||
        !isSceneLabels(values.scene.labels) ||
        typeof values.scene.minimap !== "boolean"
      )
        return { ok: false, code: "preferences_invalid" };
      const appearance = parseAppearanceOverride(values.appearance);
      if (appearance === null)
        return { ok: false, code: "preferences_invalid" };
      return {
        ok: true,
        value: {
          ...envelope,
          area: "kitchen",
          values: {
            appearance,
            scene: {
              labels: values.scene.labels,
              minimap: values.scene.minimap,
            },
          },
        },
      };
    }
    default:
      return assertNever(raw.area);
  }
}
export function defaultPreferenceDocument(
  userId: UserId,
  area: PreferenceArea,
  now: number,
): UserPreferenceDocument {
  switch (area) {
    case "appearance":
      return {
        userId,
        area,
        schemaVersion: 1,
        revision: 1,
        updatedAt: now,
        values: DEFAULT_APPEARANCE,
      };
    case "chat":
      return {
        userId,
        area,
        schemaVersion: 1,
        revision: 1,
        updatedAt: now,
        values: DEFAULT_CHAT_PREFERENCES,
      };
    case "kitchen":
      return {
        userId,
        area,
        schemaVersion: 1,
        revision: 1,
        updatedAt: now,
        values: DEFAULT_BAKERY_PREFERENCES,
      };
    case "language":
      return {
        userId,
        area,
        schemaVersion: 1,
        revision: 1,
        updatedAt: now,
        values: DEFAULT_LANGUAGE_PREFERENCES,
      };
    case "recipes":
      return {
        userId,
        area,
        schemaVersion: 1,
        revision: 1,
        updatedAt: now,
        values: DEFAULT_RECIPES_PREFERENCES,
      };
    default:
      return assertNever(area);
  }
}
export function parsePreferenceEdit(
  area: PreferenceArea,
  raw: unknown,
): UserPreferenceEdit | null {
  if (!isRecord(raw)) return null;
  if (raw.kind === "reset" && hasExactKeys(raw, ["kind"]))
    return { area, command: { kind: "reset" } };
  switch (area) {
    case "appearance": {
      if (
        raw.kind !== "set_appearance" ||
        !hasExactKeys(raw, ["kind", "value"])
      )
        return null;
      const value = parseAppearance(raw.value);
      return value === null
        ? null
        : { area, command: { kind: "set_appearance", value } };
    }
    case "chat":
      if (
        (raw.kind === "set_docked_chat_width" &&
          isDockedChatWidth(raw.widthPx)) ||
        (raw.kind === "set_fullscreen_chat_sidebar_width" &&
          isFullscreenSidebarWidth(raw.widthPx))
      ) {
        if (!hasExactKeys(raw, ["kind", "widthPx"])) return null;
        return { area, command: { kind: raw.kind, widthPx: raw.widthPx } };
      }
      return null;
    case "kitchen":
      if (
        raw.kind === "set_scene_labels" &&
        hasExactKeys(raw, ["kind", "labels"]) &&
        isSceneLabels(raw.labels)
      )
        return { area, command: { kind: raw.kind, labels: raw.labels } };
      if (
        raw.kind === "set_minimap" &&
        hasExactKeys(raw, ["kind", "visible"]) &&
        typeof raw.visible === "boolean"
      )
        return { area, command: { kind: raw.kind, visible: raw.visible } };
      if (
        raw.kind === "set_surface_appearance" &&
        hasExactKeys(raw, ["kind", "value"])
      ) {
        const value = parseAppearanceOverride(raw.value);
        return value === null
          ? null
          : { area, command: { kind: raw.kind, value } };
      }
      return null;
    case "language":
      return raw.kind === "set_language" &&
        hasExactKeys(raw, ["kind", "language"]) &&
        isLanguage(raw.language)
        ? { area, command: { kind: raw.kind, language: raw.language } }
        : null;
    case "recipes":
      return raw.kind === "set_method_shown" &&
        hasExactKeys(raw, ["kind", "shown"]) &&
        typeof raw.shown === "boolean"
        ? { area, command: { kind: raw.kind, shown: raw.shown } }
        : null;
    default:
      return assertNever(area);
  }
}
export function applyPreferenceEdit(
  document: UserPreferenceDocument,
  edit: UserPreferenceEdit,
): UserPreferenceDocument {
  switch (edit.area) {
    case "appearance": {
      if (document.area !== "appearance")
        throw new Error("preferences_area_mismatch");
      const values =
        edit.command.kind === "reset" ? DEFAULT_APPEARANCE : edit.command.value;
      return { ...document, values };
    }
    case "chat": {
      if (document.area !== "chat")
        throw new Error("preferences_area_mismatch");
      switch (edit.command.kind) {
        case "reset":
          return { ...document, values: DEFAULT_CHAT_PREFERENCES };
        case "set_docked_chat_width":
          return {
            ...document,
            values: {
              dockedPanelWidthPx: edit.command.widthPx,
              fullscreenSidebarWidthPx:
                document.values.fullscreenSidebarWidthPx,
            },
          };
        case "set_fullscreen_chat_sidebar_width":
          return {
            ...document,
            values: {
              dockedPanelWidthPx: document.values.dockedPanelWidthPx,
              fullscreenSidebarWidthPx: edit.command.widthPx,
            },
          };
        default:
          return assertNever(edit.command);
      }
    }
    case "kitchen": {
      if (document.area !== "kitchen")
        throw new Error("preferences_area_mismatch");
      switch (edit.command.kind) {
        case "reset":
          return { ...document, values: DEFAULT_BAKERY_PREFERENCES };
        case "set_scene_labels":
          return {
            ...document,
            values: {
              appearance: document.values.appearance,
              scene: {
                labels: edit.command.labels,
                minimap: document.values.scene.minimap,
              },
            },
          };
        case "set_minimap":
          return {
            ...document,
            values: {
              appearance: document.values.appearance,
              scene: {
                labels: document.values.scene.labels,
                minimap: edit.command.visible,
              },
            },
          };
        case "set_surface_appearance":
          return {
            ...document,
            values: {
              appearance: edit.command.value,
              scene: document.values.scene,
            },
          };
        default:
          return assertNever(edit.command);
      }
    }
    case "language": {
      if (document.area !== "language")
        throw new Error("preferences_area_mismatch");
      const values =
        edit.command.kind === "reset"
          ? DEFAULT_LANGUAGE_PREFERENCES
          : { language: edit.command.language };
      return { ...document, values };
    }
    case "recipes": {
      if (document.area !== "recipes")
        throw new Error("preferences_area_mismatch");
      const values =
        edit.command.kind === "reset"
          ? DEFAULT_RECIPES_PREFERENCES
          : { methodShown: edit.command.shown };
      return { ...document, values };
    }
    default:
      return assertNever(edit);
  }
}
