import {
  checkDocumentSize,
  defineSharedDoc,
  normalizePlainText,
  sharedDocFailure as failure,
  sharedDocSuccess as success,
  splicePlainText,
  type SharedDocEncoding,
  type SharedDocError,
  type SharedDocResult,
} from "@kiji-kinetics/collaboration";
import { assertNever } from "@kiji-kinetics/std";
import type { MenuLanguage } from "@kiji-kinetics/std/language";
import * as Y from "yjs";
import {
  deleteTranslations,
  hasOnlyKnownKeys,
  newTranslation,
  parseMenuLanguageList,
  parseMenuTranslation,
  readTranslations,
  swapSourceLanguage,
  translationKey,
  translationState,
  writeTranslation,
  type MenuTranslation,
  type MenuTranslationAuthor,
  type MenuTranslations,
} from "./translations.ts";
import {
  addOption,
  addOptionGroup,
  deleteOption,
  deleteOptionGroup,
  editOption,
  editOptionGroup,
  MENU_OPTIONS_FLAG,
  needsLiveOptions,
  optionNameRecords,
  optionRecord,
  optionsInDraft,
  readItemOptionGroupIds,
  readOptionGroups,
  setItemOptionGroups,
  setOptionStock,
  takeLiveOptions,
  validateOptionGroups,
  validOptionGroupIds,
  validOptionsFlag,
  type MenuOptionChange,
  type MenuOptionGroup,
  type MenuOptionGroupChange,
  type MenuOptionGroupInput,
  type MenuOptionImport,
  type MenuOptionInput,
} from "./options.ts";
import {
  MENU_OPTION_STOCK_FLAG,
  validOptionStockFlag,
  type MenuOptionStockChange,
} from "./option-stock.ts";
import {
  isStoredMenuLanguage,
  validId,
  validOrder,
  validSharedText,
  validText,
} from "./values.ts";

export { MENU_TEXT_LIMIT } from "./values.ts";
export {
  MENU_ITEM_OPTION_GROUP_LIMIT,
  MENU_OPTION_GROUP_LIMIT,
  MENU_OPTION_LIMIT,
  MENU_OPTION_PRICE_LIMIT,
  type MenuOption,
  type MenuOptionChange,
  type MenuOptionGroup,
  type MenuOptionGroupChange,
  type MenuOptionGroupInput,
  type MenuOptionImport,
  type MenuOptionInput,
} from "./options.ts";
export {
  MENU_OPTION_STOCK_LIMIT,
  MENU_STOCK_UNITS,
  parseOptionStock,
  parseStockQuantity,
  stockQuantityText,
  type MenuOptionStockChange,
  type MenuStockUnit,
} from "./option-stock.ts";
export {
  parseMenuTranslationsJson,
  translatedText,
  translationState,
  type MenuTranslation,
  type MenuTranslations,
  type MenuTranslationState,
} from "./translations.ts";

export const MENU_DRAFT_SCHEMA = "menu_draft_crdt.v2";
export const MENU_SECTION_LIMIT = 20;
export const MENU_ITEM_LIMIT = 200;
const MENU_STATE_LIMIT = 768 * 1024;
export const MENU_UPDATE_LIMIT = MENU_STATE_LIMIT;
export const MENU_STATE_VECTOR_LIMIT = 64 * 1024;

/** The text fields of a menu item that a translation can have. */
type MenuItemTextField = "displayName" | "description";
const ITEM_TEXT_FIELDS: readonly MenuItemTextField[] = ["displayName", "description"];
const TITLE_FIELDS: readonly "title"[] = ["title"];
const NAME_FIELDS: readonly "name"[] = ["name"];

/**
 * A read gives `translations` only for a record that has a translation in
 * one of the menu's languages.
 */
export type MenuSection = Readonly<{
  id: string;
  title: string;
  order: number;
  translations?: MenuTranslations<"title">;
}>;
export type MenuItemPlacement = Readonly<{ sectionId: string; order: number }>;
export type MenuItem = Readonly<{
  id: string;
  productId: string;
  displayName: string;
  description: string;
  placement: MenuItemPlacement;
  /**
   * Plan 108: the item's option groups, in order. A read gives them only
   * when the draft holds options (`optionGroups`).
   */
  optionGroupIds?: readonly string[];
  translations?: MenuTranslations<MenuItemTextField>;
}>;
/**
 * `sourceLanguage` is the language in which people write the menu; absent
 * until a person names it. `languages` are its translations (Plan 103).
 */
export type MenuDraftSnapshot = Readonly<{
  title: string;
  sourceLanguage?: MenuLanguage | null;
  languages?: readonly MenuLanguage[];
  translations?: MenuTranslations<"title">;
  sections: readonly MenuSection[];
  items: readonly MenuItem[];
  /**
   * Plan 108: the option groups, after the first option edit or the import
   * of the live options. A draft without them publishes the live options.
   */
  optionGroups?: readonly MenuOptionGroup[];
}>;

/** One source text of a menu, which a translation translates. */
export type MenuTextTarget =
  | Readonly<{ kind: "menu_title" }>
  | Readonly<{ kind: "section_title"; sectionId: string }>
  | Readonly<{ kind: "item_name"; itemId: string }>
  | Readonly<{ kind: "item_description"; itemId: string }>
  | Readonly<{ kind: "option_group_name"; groupId: string }>
  | Readonly<{ kind: "option_name"; groupId: string; optionId: string }>;

/** A translation to write; an empty text deletes the translation. */
export type MenuTranslationWrite = Readonly<{
  target: MenuTextTarget;
  language: MenuLanguage;
  text: string;
}>;

/** A source text of the menu with its translation in each menu language. */
export type MenuText = Readonly<{
  target: MenuTextTarget;
  source: string;
  translations: Readonly<Partial<Record<MenuLanguage, MenuTranslation>>>;
}>;
export type MenuPresenceSelection =
  | Readonly<{ kind: "section"; sectionId: string }>
  | Readonly<{ kind: "item"; itemId: string }>;

/** The document's own failures, beside the failures of an encoding. */
const FAILURES = [
  "invalid_document_shape",
  "collection_limit",
  "text_too_long",
  "record_conflict",
] as const;
export type MenuDraftCrdtError = SharedDocError<(typeof FAILURES)[number]>;
export type MenuDraftCrdtResult<T> = SharedDocResult<T, MenuDraftCrdtError["code"]>;

const ENCODING_LIMITS = {
  state: MENU_STATE_LIMIT,
  update: MENU_UPDATE_LIMIT,
  stateVector: MENU_STATE_VECTOR_LIMIT,
} as const;

export const menuDraftDocument = defineSharedDoc({
  schema: MENU_DRAFT_SCHEMA,
  limits: ENCODING_LIMITS,
  failures: FAILURES,
  roots: { menu: "map", sections: "map", items: "map", optionGroups: "map" },
  shapeFailure: "invalid_document_shape",
  validate: validateDocument,
  unchangedFailure: "record_conflict",
});

type Schema = typeof MENU_DRAFT_SCHEMA;
type MenuDraftState = SharedDocEncoding<"state", Schema>;
export type MenuDraftUpdate = SharedDocEncoding<"update", Schema>;
export type MenuDraftStateVector = SharedDocEncoding<"state_vector", Schema>;

export const parseMenuDraftState = menuDraftDocument.parseState;

export class MenuDraftDoc extends menuDraftDocument.Doc {
  static create(title = "Café menu"): MenuDraftCrdtResult<MenuDraftDoc> {
    const normalized = normalizePlainText(title);
    if (!validText(normalized)) return failure("text_too_long");
    const doc = menuDraftDocument.emptyDocument();
    doc.getMap("menu").set("title", normalized);
    return success(new MenuDraftDoc(doc));
  }

  static createReplica(): MenuDraftDoc {
    return new MenuDraftDoc(menuDraftDocument.emptyDocument());
  }

  static restore(state: MenuDraftState): MenuDraftCrdtResult<MenuDraftDoc> {
    const doc = menuDraftDocument.restore(state);
    return doc.ok ? success(new MenuDraftDoc(doc.value)) : doc;
  }

  read(): MenuDraftSnapshot {
    const sections: MenuSection[] = [];
    for (const [id, raw] of this.doc.getMap("sections")) {
      if (raw instanceof Y.Map) sections.push(readSection(id, raw));
    }
    const items: MenuItem[] = [];
    for (const [id, raw] of this.doc.getMap("items")) {
      if (raw instanceof Y.Map) items.push(readItem(id, raw));
    }
    sections.sort(compareOrderedRecord);
    items.sort(compareMenuItems);
    const menu = this.doc.getMap("menu");
    const { sourceLanguage, languages } = readMenuLanguages(menu);
    // A menu in one language reads as before Plan 103: no language keys. A
    // draft without options reads as before Plan 108: no option keys.
    const options = optionsInDraft(menu);
    const groups = this.doc.getMap("optionGroups");
    return {
      title: String(menu.get("title") ?? "Café menu"),
      ...(sourceLanguage === null ? {} : { sourceLanguage, languages }),
      ...withTranslations(readTranslations(menu, TITLE_FIELDS, languages, validText)),
      sections: sections.map(withSectionTranslations.bind(null, this.doc, languages)),
      items: items.map((item) =>
        withItemTranslations(
          this.doc,
          languages,
          options ? withOptionGroupIds(this.doc, groups, item) : item,
        ),
      ),
      ...(options ? { optionGroups: readOptionGroups(groups, languages) } : {}),
    };
  }

  /**
   * Names the source language and the translation languages. A change of
   * the source language moves each text (see `swapSourceLanguage`); a
   * removed language loses its translations.
   */
  setLanguages(
    sourceLanguage: MenuLanguage,
    languages: readonly MenuLanguage[],
  ): MenuDraftCrdtResult<MenuDraftUpdate> {
    if (parseMenuLanguageList([...languages], sourceLanguage) === null) {
      return failure("invalid_document_shape");
    }
    return this.mutate(setMenuLanguages.bind(null, sourceLanguage, languages));
  }

  /** Writes translations in one change; each language must be on the menu. */
  translate(
    writes: readonly MenuTranslationWrite[],
    by: MenuTranslationAuthor,
  ): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(writeMenuTranslations.bind(null, writes, by));
  }

  /**
   * A person checks a translation: it then counts as the person's, and as
   * current for the source text as it is now.
   */
  confirmTranslation(
    target: MenuTextTarget,
    language: MenuLanguage,
  ): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(confirmMenuTranslation.bind(null, target, language));
  }

  rename(title: string): MenuDraftCrdtResult<MenuDraftUpdate> {
    const normalized = normalizePlainText(title);
    if (!validText(normalized)) return failure("text_too_long");
    return this.mutate(setMenuTitle.bind(null, normalized));
  }

  addSection(section: MenuSection): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(addMenuSection.bind(null, section));
  }

  addItem(item: MenuItem): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(addMenuItem.bind(null, item));
  }

  renameItem(itemId: string, displayName: string): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(editMenuItemText.bind(null, itemId, "displayName", displayName));
  }

  describeItem(itemId: string, description: string): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(editMenuItemText.bind(null, itemId, "description", description));
  }

  moveItem(itemId: string, placement: MenuItemPlacement): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(moveMenuItem.bind(null, itemId, placement));
  }

  deleteItem(itemId: string): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(deleteMenuItem.bind(null, itemId));
  }

  /** Plan 108: a new option group, with no options yet. */
  addOptionGroup(group: MenuOptionGroupInput): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(addOptionGroup.bind(null, group));
  }

  editOptionGroup(groupId: string, change: MenuOptionGroupChange): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(editOptionGroup.bind(null, groupId, change));
  }

  /** Deletes a group and its link from every item. */
  deleteOptionGroup(groupId: string): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(deleteOptionGroup.bind(null, groupId));
  }

  addOption(groupId: string, option: MenuOptionInput): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(addOption.bind(null, groupId, option));
  }

  editOption(groupId: string, optionId: string, change: MenuOptionChange): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(editOption.bind(null, groupId, optionId, change));
  }

  deleteOption(groupId: string, optionId: string): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(deleteOption.bind(null, groupId, optionId));
  }

  /** The option groups of an item, in the order that a guest sees them. */
  setItemOptionGroups(itemId: string, groupIds: readonly string[]): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(setItemOptionGroups.bind(null, itemId, groupIds));
  }

  /** Plan 108 phase 3: the whole stock effect of an option; [] means none. */
  setOptionStock(
    groupId: string,
    optionId: string,
    stock: readonly MenuOptionStockChange[],
  ): MenuDraftCrdtResult<MenuDraftUpdate> {
    return this.mutate(setOptionStock.bind(null, groupId, optionId, stock));
  }

  /**
   * Plan 108: the live options of the shop, in one change: the import of D4
   * into a draft that has no options yet, or the one-time stock fill of a
   * draft of phase 2. Null when it changes nothing.
   */
  takeLiveOptions(live: MenuOptionImport): MenuDraftCrdtResult<MenuDraftUpdate | null> {
    return this.mutateIfChanged(takeLiveOptions.bind(null, live));
  }

  /** Whether the draft waits for the live options; else no read of them is necessary. */
  needsLiveOptions(): boolean {
    return needsLiveOptions(this.doc.getMap("menu"));
  }
}

function setMenuTitle(title: string, doc: Y.Doc): MenuDraftCrdtResult<null> {
  doc.getMap("menu").set("title", title);
  return success(null);
}

function addMenuSection(section: MenuSection, doc: Y.Doc): MenuDraftCrdtResult<null> {
  if (!validId(section.id) || !validText(section.title) || !validOrder(section.order)) {
    return failure("invalid_document_shape");
  }
  const sections = doc.getMap("sections");
  if (sections.has(section.id)) return failure("record_conflict");
  const value = new Y.Map<unknown>();
  value.set("title", normalizePlainText(section.title));
  value.set("order", section.order);
  sections.set(section.id, value);
  return success(null);
}

function addMenuItem(item: MenuItem, doc: Y.Doc): MenuDraftCrdtResult<null> {
  if (!validItem(item) || !doc.getMap("sections").has(item.placement.sectionId)) {
    return failure("invalid_document_shape");
  }
  const items = doc.getMap("items");
  if (items.has(item.id)) return failure("record_conflict");
  const value = new Y.Map<unknown>();
  value.set("productId", item.productId);
  value.set("displayName", new Y.Text(normalizePlainText(item.displayName)));
  value.set("description", new Y.Text(normalizePlainText(item.description)));
  value.set("placement", encodePlacement(item.placement));
  items.set(item.id, value);
  return success(null);
}

function editMenuItemText(
  itemId: string,
  field: "displayName" | "description",
  value: string,
  doc: Y.Doc,
): MenuDraftCrdtResult<null> {
  const item = doc.getMap("items").get(itemId);
  if (!(item instanceof Y.Map)) return failure("record_conflict");
  const text = item.get(field);
  if (!(text instanceof Y.Text)) return failure("invalid_document_shape");
  const next = normalizePlainText(value);
  if (!validText(next)) return failure("text_too_long");
  doc.transact(splicePlainText.bind(null, text, text.toString(), next, undefined));
  return success(null);
}

function moveMenuItem(itemId: string, placement: MenuItemPlacement, doc: Y.Doc): MenuDraftCrdtResult<null> {
  const item = doc.getMap("items").get(itemId);
  if (!(item instanceof Y.Map) || !doc.getMap("sections").has(placement.sectionId) || !validOrder(placement.order)) {
    return failure("record_conflict");
  }
  setItemPlacement(item, placement);
  return success(null);
}

function setItemPlacement(item: Y.Map<unknown>, placement: MenuItemPlacement): void {
  item.set("placement", encodePlacement(placement));
}

function deleteMenuItem(itemId: string, doc: Y.Doc): MenuDraftCrdtResult<null> {
  const items = doc.getMap("items");
  if (!items.has(itemId)) return failure("record_conflict");
  items.delete(itemId);
  return success(null);
}

/** The check of the content. The shared document checks the roots first. */
function validateDocument(doc: Y.Doc): MenuDraftCrdtResult<null> {
  const menu = doc.getMap("menu");
  if (!validText(menu.get("title")) || !validMenuMap(menu)) return failure("invalid_document_shape");
  const sections = doc.getMap("sections");
  const items = doc.getMap("items");
  if (sections.size > MENU_SECTION_LIMIT || items.size > MENU_ITEM_LIMIT) return failure("collection_limit");
  for (const [id, section] of sections) {
    if (!(section instanceof Y.Map) || !validSectionMap(id, section)) return failure("invalid_document_shape");
  }
  for (const [id, item] of items) {
    if (!(item instanceof Y.Map) || !validItemMap(id, item, sections)) return failure("invalid_document_shape");
  }
  const options = validateOptionGroups(doc.getMap("optionGroups"));
  if (options !== null) return failure(options);
  return checkDocumentSize(doc, ENCODING_LIMITS);
}

/**
 * The menu map: its title, its languages when an owner named them, and the
 * title's translations. A translation key for a language that the menu no
 * longer has stays valid: two people can change the languages and a
 * translation at the same time.
 */
function validMenuMap(menu: Y.Map<unknown>): boolean {
  const source = menu.get("sourceLanguage");
  if (source !== undefined && !isStoredMenuLanguage(source)) return false;
  const languages = menu.get("languages");
  if (
    languages !== undefined &&
    (source === undefined || parseMenuLanguageList(languages, source) === null)
  )
    return false;
  return validOptionsFlag(menu) && validOptionStockFlag(menu) &&
    hasOnlyKnownKeys(
      menu,
      ["title", "sourceLanguage", "languages", MENU_OPTIONS_FLAG, MENU_OPTION_STOCK_FLAG],
      TITLE_FIELDS,
      validText,
    );
}

function validSectionMap(id: string, section: Y.Map<unknown>): boolean {
  return validId(id) && validText(section.get("title")) && validOrder(section.get("order")) &&
    hasOnlyKnownKeys(section, ["title", "order"], TITLE_FIELDS, validText);
}

function validItemMap(id: string, item: Y.Map<unknown>, sections: Y.Map<unknown>): boolean {
  const placement = parsePlacement(item.get("placement"));
  return validId(id) && validId(item.get("productId")) &&
    validSharedText(item.get("displayName")) && validSharedText(item.get("description")) &&
    placement !== null && sections.has(placement.sectionId) && validOptionGroupIds(item.get("optionGroupIds")) &&
    hasOnlyKnownKeys(
      item,
      ["productId", "displayName", "description", "placement", "optionGroupIds"],
      ITEM_TEXT_FIELDS,
      validText,
    );
}


function validItem(item: MenuItem): boolean {
  return validId(item.id) && validId(item.productId) && validText(item.displayName) &&
    validText(item.description) && validId(item.placement.sectionId) && validOrder(item.placement.order);
}





function readSection(id: string, section: Y.Map<unknown>): MenuSection {
  return { id, title: String(section.get("title")), order: Number(section.get("order")) };
}

function readItem(id: string, item: Y.Map<unknown>): MenuItem {
  const placement = parsePlacement(item.get("placement"));
  if (placement === null) throw new Error("invalid menu item placement");
  return {
    id,
    productId: String(item.get("productId")),
    displayName: String(item.get("displayName")),
    description: String(item.get("description")),
    placement,
  };
}

function parsePlacement(value: unknown): MenuItemPlacement | null {
  if (typeof value !== "string") return null;
  const separator = value.lastIndexOf("@");
  if (separator < 1) return null;
  const sectionId = value.slice(0, separator);
  const order = Number(value.slice(separator + 1));
  return validId(sectionId) && validOrder(order) ? { sectionId, order } : null;
}

function encodePlacement(placement: MenuItemPlacement): string {
  return `${placement.sectionId}@${placement.order}`;
}

function compareOrderedRecord(first: MenuSection, second: MenuSection): number {
  return first.order - second.order || first.id.localeCompare(second.id);
}

function compareMenuItems(first: MenuItem, second: MenuItem): number {
  return first.placement.sectionId.localeCompare(second.placement.sectionId) ||
    first.placement.order - second.placement.order || first.id.localeCompare(second.id);
}

function readMenuLanguages(menu: Y.Map<unknown>): Readonly<{
  sourceLanguage: MenuLanguage | null;
  languages: readonly MenuLanguage[];
}> {
  const source = menu.get("sourceLanguage");
  const sourceLanguage = isStoredMenuLanguage(source) ? source : null;
  const languages = sourceLanguage === null
    ? []
    : parseMenuLanguageList(menu.get("languages") ?? [], sourceLanguage) ?? [];
  return { sourceLanguage, languages };
}

function withSectionTranslations(
  doc: Y.Doc,
  languages: readonly MenuLanguage[],
  section: MenuSection,
): MenuSection {
  const record = doc.getMap("sections").get(section.id);
  return record instanceof Y.Map
    ? { ...section, ...withTranslations(readTranslations(record, TITLE_FIELDS, languages, validText)) }
    : section;
}

/** `{ translations }` when a record has one, else nothing. */
function withTranslations<Field extends string>(
  translations: MenuTranslations<Field>,
): Readonly<{ translations?: MenuTranslations<Field> }> {
  return Object.keys(translations).length === 0 ? {} : { translations };
}

function withItemTranslations(
  doc: Y.Doc,
  languages: readonly MenuLanguage[],
  item: MenuItem,
): MenuItem {
  const record = doc.getMap("items").get(item.id);
  return record instanceof Y.Map
    ? { ...item, ...withTranslations(readTranslations(record, ITEM_TEXT_FIELDS, languages, validText)) }
    : item;
}

/** An item with the groups that it links and that the draft still holds. */
function withOptionGroupIds(doc: Y.Doc, groups: Y.Map<unknown>, item: MenuItem): MenuItem {
  const record = doc.getMap("items").get(item.id);
  return record instanceof Y.Map
    ? { ...item, optionGroupIds: readItemOptionGroupIds(record, groups) }
    : item;
}

/** Each translatable record of the document with its text fields. */
function translatableRecords(
  doc: Y.Doc,
): readonly Readonly<{ record: Y.Map<unknown>; fields: readonly string[] }>[] {
  const records: { record: Y.Map<unknown>; fields: readonly string[] }[] = [
    { record: doc.getMap("menu"), fields: TITLE_FIELDS },
  ];
  for (const section of doc.getMap("sections").values()) {
    if (section instanceof Y.Map) records.push({ record: section, fields: TITLE_FIELDS });
  }
  for (const item of doc.getMap("items").values()) {
    if (item instanceof Y.Map) records.push({ record: item, fields: ITEM_TEXT_FIELDS });
  }
  for (const record of optionNameRecords(doc)) records.push({ record, fields: NAME_FIELDS });
  return records;
}

function setMenuLanguages(
  sourceLanguage: MenuLanguage,
  languages: readonly MenuLanguage[],
  doc: Y.Doc,
): MenuDraftCrdtResult<null> {
  const menu = doc.getMap("menu");
  const previous = readMenuLanguages(menu).sourceLanguage;
  doc.transact(() => {
    for (const { record, fields } of translatableRecords(doc)) {
      if (previous !== null && previous !== sourceLanguage) {
        swapSourceLanguage(
          record,
          fields,
          previous,
          sourceLanguage,
          (field) => String(record.get(field) ?? ""),
          writeSourceText.bind(null, record),
          validText,
        );
      }
      deleteTranslations(record, languages);
    }
    menu.set("sourceLanguage", sourceLanguage);
    menu.set("languages", [...languages]);
  });
  return success(null);
}

function writeSourceText(record: Y.Map<unknown>, field: string, text: string): void {
  const current = record.get(field);
  if (current instanceof Y.Text) splicePlainText(current, current.toString(), text, undefined);
  else record.set(field, text);
}

/** The record and field of a target, or null when the menu has no such text. */
function targetField(
  doc: Y.Doc,
  target: MenuTextTarget,
): Readonly<{ record: Y.Map<unknown>; field: string }> | null {
  switch (target.kind) {
    case "menu_title":
      return { record: doc.getMap("menu"), field: "title" };
    case "section_title": {
      const section = doc.getMap("sections").get(target.sectionId);
      return section instanceof Y.Map ? { record: section, field: "title" } : null;
    }
    case "item_name":
    case "item_description": {
      const item = doc.getMap("items").get(target.itemId);
      return item instanceof Y.Map
        ? { record: item, field: target.kind === "item_name" ? "displayName" : "description" }
        : null;
    }
    case "option_group_name": {
      const group = optionRecord(doc, target.groupId);
      return group === null ? null : { record: group, field: "name" };
    }
    case "option_name": {
      const option = optionRecord(doc, target.groupId, target.optionId);
      return option === null ? null : { record: option, field: "name" };
    }
    default:
      return assertNever(target);
  }
}

function writeMenuTranslations(
  writes: readonly MenuTranslationWrite[],
  by: MenuTranslationAuthor,
  doc: Y.Doc,
): MenuDraftCrdtResult<null> {
  const { languages } = readMenuLanguages(doc.getMap("menu"));
  const resolved: { record: Y.Map<unknown>; field: string; language: MenuLanguage; text: string }[] = [];
  for (const write of writes) {
    const field = targetField(doc, write.target);
    if (field === null || !languages.includes(write.language)) return failure("record_conflict");
    const text = normalizePlainText(write.text);
    if (!validText(text)) return failure("text_too_long");
    resolved.push({ ...field, language: write.language, text });
  }
  doc.transact(() => {
    for (const write of resolved) {
      writeTranslation(
        write.record,
        write.field,
        write.language,
        String(write.record.get(write.field) ?? ""),
        write.text,
        by,
      );
    }
  });
  return success(null);
}

function confirmMenuTranslation(
  target: MenuTextTarget,
  language: MenuLanguage,
  doc: Y.Doc,
): MenuDraftCrdtResult<null> {
  const field = targetField(doc, target);
  if (field === null) return failure("record_conflict");
  const translation = parseMenuTranslation(
    field.record.get(translationKey(field.field, language)),
    validText,
  );
  if (translation === null) return failure("record_conflict");
  field.record.set(
    translationKey(field.field, language),
    newTranslation(String(field.record.get(field.field) ?? ""), translation.text, "person"),
  );
  return success(null);
}

/**
 * Every source text of a read menu with its translations: the title, then
 * each section title, then each item's name and description.
 */
export function menuTexts(draft: MenuDraftSnapshot): readonly MenuText[] {
  const texts: MenuText[] = [
    { target: { kind: "menu_title" }, source: draft.title, translations: byLanguage(draft.translations, "title") },
  ];
  for (const section of draft.sections) {
    texts.push({
      target: { kind: "section_title", sectionId: section.id },
      source: section.title,
      translations: byLanguage(section.translations, "title"),
    });
  }
  for (const item of draft.items) {
    texts.push({
      target: { kind: "item_name", itemId: item.id },
      source: item.displayName,
      translations: byLanguage(item.translations, "displayName"),
    });
    texts.push({
      target: { kind: "item_description", itemId: item.id },
      source: item.description,
      translations: byLanguage(item.translations, "description"),
    });
  }
  // Plan 108: the option group names and the option names, after the items.
  for (const group of draft.optionGroups ?? []) {
    texts.push({
      target: { kind: "option_group_name", groupId: group.id },
      source: group.name,
      translations: byLanguage(group.translations, "name"),
    });
    for (const option of group.options) {
      texts.push({
        target: { kind: "option_name", groupId: group.id, optionId: option.id },
        source: option.name,
        translations: byLanguage(option.translations, "name"),
      });
    }
  }
  return texts;
}

function byLanguage<Field extends string>(
  translations: MenuTranslations<Field> | undefined,
  field: Field,
): Partial<Record<MenuLanguage, MenuTranslation>> {
  const result: Partial<Record<MenuLanguage, MenuTranslation>> = {};
  for (const [language, fields] of Object.entries(translations ?? {})) {
    const translation = (fields as Partial<Record<Field, MenuTranslation>> | undefined)?.[field];
    if (translation !== undefined && isStoredMenuLanguage(language)) result[language] = translation;
  }
  return result;
}

/**
 * For each translation language, how many texts a reader sees in the source
 * language: a translation is missing or outdated. An empty text counts for
 * no language.
 */
export function sourceTextCounts(
  draft: MenuDraftSnapshot,
): Readonly<Partial<Record<MenuLanguage, number>>> {
  const counts: Partial<Record<MenuLanguage, number>> = {};
  for (const language of draft.languages ?? []) counts[language] = 0;
  for (const text of menuTexts(draft)) {
    if (text.source.trim().length === 0) continue;
    for (const language of draft.languages ?? []) {
      if (translationState(text.source, text.translations[language]) !== "current") {
        counts[language] = (counts[language] ?? 0) + 1;
      }
    }
  }
  return counts;
}
