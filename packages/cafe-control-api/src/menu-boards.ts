import {
  isMenuBoardLayout,
  isMenuBoardText,
  parseMenuBoardElement,
  type MenuBoardElement,
  type MenuBoardLayout,
  type MenuBoardPage,
  parseMenuBoardStyle,
  type MenuBoardStyle,
} from "@kiji-kinetics/menu-board-crdt/board";
import {
  menuBoardPagesFit,
  parseMenuBoardPages,
} from "@kiji-kinetics/menu-board-crdt/pages";
import { menuBoardPlainContent } from "@kiji-kinetics/menu-board-crdt/plain";
import {
  hasExactKeys,
  isNonNegativeInteger,
  isPositiveInteger,
  isRecord,
} from "@kiji-kinetics/std";
import {
  isMenuLanguage,
  type MenuLanguage,
} from "@kiji-kinetics/std/language";
import {
  translationState,
  type MenuItem,
  type MenuSection,
  type MenuTranslation,
} from "@kiji-kinetics/menu-draft-crdt";

export type MenuBoardSummary = Readonly<{
  boardId: string;
  title: string;
  layout: MenuBoardLayout;
  documentRevision: number;
  release: MenuBoardReleaseSummary | null;
  screens: number;
}>;

type MenuBoardReleaseSummary = Readonly<{
  releaseRevision: number;
  documentRevision: number;
  publishedAt: number;
}>;

export type MenuBoardPicture = Readonly<{
  boardId: string;
  documentRevision: number;
  title: string;
  layout: MenuBoardLayout;
  style: MenuBoardStyle;
  pages?: readonly MenuBoardPage[];
  elements: readonly MenuBoardElement[];
}>;

export type MenuScreenSummary = Readonly<{
  screenId: string;
  name: string;
  boardId: string;
  pairedAt: number;
  lastSeenAt: number | null;
  connected: boolean;
  languages: readonly MenuLanguage[];
}>;

export type MenuScreenPairing = Readonly<{
  pairingId: string;
  code: string;
  secret: string;
  expiresAt: number;
}>;

export type MenuScreenPairingState =
  | Readonly<{ state: "waiting"; expiresAt: number; token?: never }>
  | Readonly<{ state: "paired"; token: string; expiresAt?: never }>;

export type MenuBoardRelease = Readonly<{
  boardId: string;
  releaseRevision: number;
  digest: string;
  publishedAt: number;
  title: string;
  layout: MenuBoardLayout;
  style: MenuBoardStyle;
  pages?: readonly MenuBoardPage[];
  elements: readonly MenuBoardElement[];
  sections: readonly MenuBoardReleaseSection[];
  items: readonly MenuBoardReleaseItem[];
  mediaBase?: string;
  sourceLanguage?: MenuLanguage;
}>;

export type MenuBoardReleaseSection = Readonly<{
  sectionId: string;
  title: string;
  itemIds: readonly string[];
  translations?: Readonly<Partial<Record<MenuLanguage, string>>>;
}>;

export type MenuBoardReleaseItem = Readonly<{
  itemId: string;
  name: string;
  description: string;
  translations?: Readonly<
    Partial<Record<MenuLanguage, Readonly<{ name?: string; description?: string }>>>
  >;
}>;

export function releaseSection(
  section: MenuSection,
  itemIds: readonly string[],
): MenuBoardReleaseSection {
  const translations: Partial<Record<MenuLanguage, string>> = {};
  for (const [language, fields] of translationEntries(section.translations)) {
    const title = currentText(section.title, fields.title);
    if (title !== undefined) translations[language] = title;
  }
  return {
    sectionId: section.id,
    title: section.title,
    itemIds,
    ...(Object.keys(translations).length === 0 ? {} : { translations }),
  };
}

export function releaseItem(item: MenuItem): MenuBoardReleaseItem {
  const translations: Partial<
    Record<MenuLanguage, { name?: string; description?: string }>
  > = {};
  for (const [language, fields] of translationEntries(item.translations)) {
    const name = currentText(item.displayName, fields.displayName);
    const description = currentText(item.description, fields.description);
    if (name === undefined && description === undefined) continue;
    translations[language] = {
      ...(name === undefined ? {} : { name }),
      ...(description === undefined ? {} : { description }),
    };
  }
  return {
    itemId: item.id,
    name: item.displayName,
    description: item.description,
    ...(Object.keys(translations).length === 0 ? {} : { translations }),
  };
}

function translationEntries<Field extends string>(
  translations:
    | Readonly<Partial<Record<MenuLanguage, Readonly<Partial<Record<Field, MenuTranslation>>>>>>
    | undefined,
): readonly (readonly [MenuLanguage, Readonly<Partial<Record<Field, MenuTranslation>>>])[] {
  const entries: [MenuLanguage, Readonly<Partial<Record<Field, MenuTranslation>>>][] = [];
  for (const [language, fields] of Object.entries(translations ?? {})) {
    if (isMenuLanguage(language) && fields !== undefined)
      entries.push([language, fields as Readonly<Partial<Record<Field, MenuTranslation>>>]);
  }
  return entries;
}

function currentText(
  source: string,
  translation: MenuTranslation | undefined,
): string | undefined {
  return translation !== undefined &&
    source.trim().length > 0 &&
    translationState(source, translation) === "current"
    ? translation.text
    : undefined;
}

type MenuScreenMoney = Readonly<{
  amountMinor: number;
  currency: string;
}>;

export type MenuScreenEntry = Readonly<{
  menuEntryId: string;
  price: MenuScreenMoney;
  compareAtPrice?: MenuScreenMoney | null;
  availability: "available" | "unavailable";
  image?: MenuScreenPhoto | null;
}>;

export type MenuScreenPhoto = Readonly<{
  url: string;
  altText: string;
}>;

export type MenuScreenFacts = Readonly<{
  observedAt: number;
  entries: readonly MenuScreenEntry[];
  orderUrl: string | null;
}>;

export type MenuScreenFeed = Readonly<{
  screen: Readonly<{
    screenId: string;
    name: string;
    languages: readonly MenuLanguage[];
  }>;
  release: MenuBoardRelease | null;
  facts: MenuScreenFacts | null;
}>;

export const MENU_SCREEN_PAGES_HEADER = "x-pantry-screen-pages";

export function menuBoardPlainRelease(
  release: MenuBoardRelease,
): MenuBoardRelease {
  return menuBoardPlainContent(release);
}

export const MENU_SCREEN_SIGNAL = "menu_screen_changed";

export const MENU_SCREEN_SOCKET_PROTOCOL = "pantry-screen.v1";

export const MENU_SCREEN_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function isMenuScreenCode(value: unknown): value is string {
  return typeof value === "string" && /^[A-HJ-NP-Z2-9]{6}$/u.test(value);
}

export function parseMenuScreenSignal(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  try {
    const value: unknown = JSON.parse(raw);
    return (
      isRecord(value) &&
      hasExactKeys(value, ["kind"]) &&
      value.kind === MENU_SCREEN_SIGNAL
    );
  } catch {
    return false;
  }
}

export function parseMenuScreenPairing(
  value: unknown,
): MenuScreenPairing | null {
  return isRecord(value) &&
    hasExactKeys(value, ["pairingId", "code", "secret", "expiresAt"]) &&
    isShortId(value.pairingId) &&
    isMenuScreenCode(value.code) &&
    isSecret(value.secret) &&
    isPositiveInteger(value.expiresAt)
    ? {
        pairingId: value.pairingId,
        code: value.code,
        secret: value.secret,
        expiresAt: value.expiresAt,
      }
    : null;
}

export function parseMenuScreenPairingState(
  value: unknown,
  purpose: "menu" | "panel",
): MenuScreenPairingState | null {
  if (!isRecord(value)) return null;
  if (value.state === "waiting")
    return hasExactKeys(value, ["state", "expiresAt"]) &&
      isPositiveInteger(value.expiresAt)
      ? { state: "waiting", expiresAt: value.expiresAt }
      : null;
  if (value.state === "paired")
    return hasExactKeys(value, ["state", "token"]) && isScreenToken(value.token, purpose)
      ? { state: "paired", token: value.token }
      : null;
  return null;
}

export function parseMenuScreenFeed(value: unknown): MenuScreenFeed | null {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["screen", "release", "facts"]) ||
    !isRecord(value.screen) ||
    !hasExactKeys(value.screen, ["screenId", "name", "languages"]) ||
    !isShortId(value.screen.screenId) ||
    !isMenuBoardText(value.screen.name)
  )
    return null;
  const languages = parseScreenLanguages(value.screen.languages);
  if (languages === null) return null;
  const release =
    value.release === null ? null : parseMenuBoardRelease(value.release);
  const facts = value.facts === null ? null : parseMenuScreenFacts(value.facts);
  if (
    (value.release !== null && release === null) ||
    (value.facts !== null && facts === null)
  )
    return null;
  return {
    screen: {
      screenId: value.screen.screenId,
      name: value.screen.name,
      languages,
    },
    release,
    facts,
  };
}

function parseMenuBoardRelease(value: unknown): MenuBoardRelease | null {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "boardId",
      "releaseRevision",
      "digest",
      "publishedAt",
      "title",
      "layout",
      "style",
      "elements",
      "sections",
      "items",
      ...(Object.hasOwn(value, "pages") ? ["pages"] : []),
      ...(Object.hasOwn(value, "mediaBase") ? ["mediaBase"] : []),
      ...(Object.hasOwn(value, "sourceLanguage") ? ["sourceLanguage"] : []),
    ]) ||
    (Object.hasOwn(value, "sourceLanguage") &&
      !isMenuLanguage(value.sourceLanguage)) ||
    !isShortId(value.boardId) ||
    !isPositiveInteger(value.releaseRevision) ||
    typeof value.digest !== "string" ||
    !/^[0-9a-f]{64}$/u.test(value.digest) ||
    !isNonNegativeInteger(value.publishedAt) ||
    !isMenuBoardText(value.title) ||
    !isMenuBoardLayout(value.layout) ||
    !Array.isArray(value.elements) ||
    !Array.isArray(value.sections) ||
    !Array.isArray(value.items)
  )
    return null;
  const elements: MenuBoardElement[] = [];
  for (const raw of value.elements) {
    const element = parseMenuBoardElement(raw);
    if (element === null) return null;
    elements.push(element);
  }
  const pages = parseElementPages(value, elements);
  if (pages === null) return null;
  const sections: MenuBoardReleaseSection[] = [];
  for (const raw of value.sections) {
    const translations = isRecord(raw)
      ? parseNameTranslations(raw.translations)
      : null;
    if (
      !isRecord(raw) ||
      translations === null ||
      !hasExactKeys(raw, [
        "sectionId",
        "title",
        "itemIds",
        ...(Object.hasOwn(raw, "translations") ? ["translations"] : []),
      ]) ||
      !isShortId(raw.sectionId) ||
      !isMenuText(raw.title) ||
      !Array.isArray(raw.itemIds) ||
      !raw.itemIds.every(isShortId)
    )
      return null;
    sections.push({
      sectionId: raw.sectionId,
      title: raw.title,
      itemIds: raw.itemIds,
      ...(Object.hasOwn(raw, "translations") ? { translations } : {}),
    });
  }
  const items: MenuBoardReleaseItem[] = [];
  for (const raw of value.items) {
    const translations = isRecord(raw)
      ? parseItemTranslations(raw.translations)
      : null;
    if (
      !isRecord(raw) ||
      translations === null ||
      !hasExactKeys(raw, [
        "itemId",
        "name",
        "description",
        ...(Object.hasOwn(raw, "translations") ? ["translations"] : []),
      ]) ||
      !isShortId(raw.itemId) ||
      !isMenuText(raw.name) ||
      !isMenuText(raw.description)
    )
      return null;
    items.push({
      itemId: raw.itemId,
      name: raw.name,
      description: raw.description,
      ...(Object.hasOwn(raw, "translations") ? { translations } : {}),
    });
  }
  const style = parseMenuBoardStyle(value.style);
  if (style === null) return null;
  if (
    Object.hasOwn(value, "mediaBase") &&
    !(
      typeof value.mediaBase === "string" &&
      /^\/v1\/screens\/media\/[^/?#]{1,200}\/$/u.test(value.mediaBase)
    )
  )
    return null;
  return {
    boardId: value.boardId,
    releaseRevision: value.releaseRevision,
    digest: value.digest,
    publishedAt: value.publishedAt,
    title: value.title,
    layout: value.layout,
    style,
    ...pages,
    elements,
    sections,
    items,
    ...(typeof value.mediaBase === "string"
      ? { mediaBase: value.mediaBase }
      : {}),
    ...(isMenuLanguage(value.sourceLanguage)
      ? { sourceLanguage: value.sourceLanguage }
      : {}),
  };
}

function parseScreenMoney(value: unknown): MenuScreenMoney | null {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["amountMinor", "currency"]) ||
    !isNonNegativeInteger(value.amountMinor) ||
    typeof value.currency !== "string" ||
    !/^[A-Z]{3}$/u.test(value.currency)
  )
    return null;
  return { amountMinor: value.amountMinor, currency: value.currency };
}

const SCREEN_ENTRY_KEYS: ReadonlySet<string> = new Set([
  "menuEntryId",
  "price",
  "compareAtPrice",
  "availability",
  "image",
]);

function parseScreenPhoto(value: unknown): MenuScreenPhoto | null {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["url", "altText"]) ||
    !isHttpUrl(value.url) ||
    typeof value.altText !== "string" ||
    value.altText.length > 512
  )
    return null;
  return { url: value.url, altText: value.altText };
}

export function parseMenuScreenFacts(value: unknown): MenuScreenFacts | null {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["observedAt", "entries", "orderUrl"]) ||
    !isNonNegativeInteger(value.observedAt) ||
    !Array.isArray(value.entries) ||
    (value.orderUrl !== null && !isHttpUrl(value.orderUrl))
  )
    return null;
  const entries: MenuScreenEntry[] = [];
  for (const raw of value.entries) {
    if (
      !isRecord(raw) ||
      !Object.keys(raw).every((key) => SCREEN_ENTRY_KEYS.has(key)) ||
      !isShortId(raw.menuEntryId) ||
      (raw.availability !== "available" && raw.availability !== "unavailable")
    )
      return null;
    const price = parseScreenMoney(raw.price);
    const compareAtPrice =
      raw.compareAtPrice === undefined || raw.compareAtPrice === null
        ? null
        : parseScreenMoney(raw.compareAtPrice);
    const image =
      raw.image === undefined || raw.image === null
        ? null
        : parseScreenPhoto(raw.image);
    if (
      price === null ||
      (raw.compareAtPrice != null &&
        (compareAtPrice === null ||
          compareAtPrice.currency !== price.currency)) ||
      (raw.image != null && image === null)
    )
      return null;
    entries.push({
      menuEntryId: raw.menuEntryId,
      price,
      compareAtPrice,
      availability: raw.availability,
      image,
    });
  }
  return {
    observedAt: value.observedAt,
    entries,
    orderUrl: value.orderUrl,
  };
}

export function parseMenuBoardSummaries(
  value: unknown,
): readonly MenuBoardSummary[] | null {
  if (!Array.isArray(value)) return null;
  const boards: MenuBoardSummary[] = [];
  for (const raw of value) {
    if (
      !isRecord(raw) ||
      !hasExactKeys(raw, [
        "boardId",
        "title",
        "layout",
        "documentRevision",
        "release",
        "screens",
      ]) ||
      !isShortId(raw.boardId) ||
      !isMenuBoardText(raw.title) ||
      !isMenuBoardLayout(raw.layout) ||
      !isPositiveInteger(raw.documentRevision) ||
      !isNonNegativeInteger(raw.screens)
    )
      return null;
    const release = raw.release;
    if (
      release !== null &&
      (!isRecord(release) ||
        !hasExactKeys(release, [
          "releaseRevision",
          "documentRevision",
          "publishedAt",
        ]) ||
        !isPositiveInteger(release.releaseRevision) ||
        !isPositiveInteger(release.documentRevision) ||
        !isNonNegativeInteger(release.publishedAt))
    )
      return null;
    boards.push({
      boardId: raw.boardId,
      title: raw.title,
      layout: raw.layout,
      documentRevision: raw.documentRevision,
      release:
        release === null
          ? null
          : {
              releaseRevision: release.releaseRevision as number,
              documentRevision: release.documentRevision as number,
              publishedAt: release.publishedAt as number,
            },
      screens: raw.screens,
    });
  }
  return boards;
}

export function parseMenuBoardPicture(value: unknown): MenuBoardPicture | null {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "boardId",
      "documentRevision",
      "title",
      "layout",
      "style",
      "elements",
      ...(Object.hasOwn(value, "pages") ? ["pages"] : []),
    ]) ||
    !isShortId(value.boardId) ||
    !isPositiveInteger(value.documentRevision) ||
    !isMenuBoardText(value.title) ||
    !isMenuBoardLayout(value.layout) ||
    !Array.isArray(value.elements)
  )
    return null;
  const style = parseMenuBoardStyle(value.style);
  if (style === null) return null;
  const elements: MenuBoardElement[] = [];
  for (const raw of value.elements) {
    const element = parseMenuBoardElement(raw);
    if (element === null) return null;
    elements.push(element);
  }
  const pages = parseElementPages(value, elements);
  if (pages === null) return null;
  return {
    boardId: value.boardId,
    documentRevision: value.documentRevision,
    title: value.title,
    layout: value.layout,
    style,
    ...pages,
    elements,
  };
}

function parseElementPages(
  value: Readonly<Record<string, unknown>>,
  elements: readonly MenuBoardElement[],
): Readonly<{ pages?: readonly MenuBoardPage[] }> | null {
  const pages = Object.hasOwn(value, "pages")
    ? parseMenuBoardPages(value.pages)
    : undefined;
  if (pages === null || !menuBoardPagesFit(pages, elements)) return null;
  return pages === undefined ? {} : { pages };
}

export function parseMenuScreenSummaries(
  value: unknown,
): readonly MenuScreenSummary[] | null {
  if (!Array.isArray(value)) return null;
  const screens: MenuScreenSummary[] = [];
  for (const raw of value) {
    if (
      !isRecord(raw) ||
      !hasExactKeys(raw, [
        "screenId",
        "name",
        "boardId",
        "pairedAt",
        "lastSeenAt",
        "connected",
        "languages",
      ]) ||
      parseScreenLanguages(raw.languages) === null ||
      !isShortId(raw.screenId) ||
      !isMenuBoardText(raw.name) ||
      !isShortId(raw.boardId) ||
      !isNonNegativeInteger(raw.pairedAt) ||
      (raw.lastSeenAt !== null && !isNonNegativeInteger(raw.lastSeenAt)) ||
      typeof raw.connected !== "boolean"
    )
      return null;
    screens.push({
      screenId: raw.screenId,
      name: raw.name,
      boardId: raw.boardId,
      pairedAt: raw.pairedAt,
      lastSeenAt: raw.lastSeenAt,
      connected: raw.connected,
      languages: parseScreenLanguages(raw.languages) ?? [],
    });
  }
  return screens;
}

export function parseScreenLanguages(
  value: unknown,
): readonly MenuLanguage[] | null {
  if (!Array.isArray(value) || value.length > 2) return null;
  if (!value.every(isMenuLanguage)) return null;
  return value.length === 2 && value[0] === value[1] ? null : value;
}

function parseNameTranslations(
  value: unknown,
): Readonly<Partial<Record<MenuLanguage, string>>> | null {
  if (value === undefined) return {};
  if (!isRecord(value)) return null;
  const result: Partial<Record<MenuLanguage, string>> = {};
  for (const [language, text] of Object.entries(value)) {
    if (!isMenuLanguage(language) || !isMenuText(text)) return null;
    result[language] = text;
  }
  return result;
}

function parseItemTranslations(
  value: unknown,
): Readonly<
  Partial<Record<MenuLanguage, Readonly<{ name?: string; description?: string }>>>
> | null {
  if (value === undefined) return {};
  if (!isRecord(value)) return null;
  const result: Partial<Record<MenuLanguage, { name?: string; description?: string }>> = {};
  for (const [language, fields] of Object.entries(value)) {
    if (
      !isMenuLanguage(language) ||
      !isRecord(fields) ||
      !Object.keys(fields).every((key) => key === "name" || key === "description") ||
      (fields.name !== undefined && !isMenuText(fields.name)) ||
      (fields.description !== undefined && !isMenuText(fields.description))
    )
      return null;
    result[language] = {
      ...(typeof fields.name === "string" ? { name: fields.name } : {}),
      ...(typeof fields.description === "string"
        ? { description: fields.description }
        : {}),
    };
  }
  return result;
}

function isShortId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_:-]{1,128}$/u.test(value);
}

function isMenuText(value: unknown): value is string {
  return typeof value === "string" && value.length <= 1_000;
}

function isSecret(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{32,128}$/u.test(value);
}

function isScreenToken(value: unknown, purpose: "menu" | "panel"): value is string {
  return (
    typeof value === "string" && value.length <= 512 &&
    value.startsWith(purpose === "menu" ? "scr1." : "pnl1.")
  );
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2_048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}
