import {
  normalizePlainText,
  sharedDocFailure as failure,
  sharedDocSuccess as success,
  type SharedDocResult,
} from "@kiji-kinetics/collaboration";
import { isMenuLanguage, type MenuLanguage } from "@kiji-kinetics/std/language";
import * as Y from "yjs";
import {
  hasOnlyKnownKeys,
  newTranslation,
  readTranslations,
  translationKey,
  type MenuTranslations,
} from "./translations.ts";
import { MENU_TEXT_LIMIT, validId, validOrder, validText } from "./values.ts";
import {
  markOptionStock,
  optionStockInDraft,
  parseOptionStock,
  readOptionStock,
  validStoredOptionStock,
  type MenuOptionStockChange,
} from "./option-stock.ts";

export const MENU_OPTION_GROUP_LIMIT = 20;
export const MENU_OPTION_LIMIT = 12;
export const MENU_ITEM_OPTION_GROUP_LIMIT = 4;
export const MENU_OPTION_PRICE_LIMIT = 1_000_000;

const NAME_FIELDS: readonly "name"[] = ["name"];
const FLAG = "optionsInDraft";
export const MENU_OPTIONS_FLAG = FLAG;

export type MenuOption = Readonly<{
  id: string;
  name: string;
  price: number;
  order: number;
  stock?: readonly MenuOptionStockChange[];
  translations?: MenuTranslations<"name">;
}>;

export type MenuOptionGroup = Readonly<{
  id: string;
  name: string;
  order: number;
  minimum: number;
  maximum: number;
  options: readonly MenuOption[];
  translations?: MenuTranslations<"name">;
}>;

export type MenuOptionGroupInput = Readonly<{
  id: string;
  name: string;
  order: number;
  minimum: number;
  maximum: number;
}>;

export type MenuOptionGroupChange = Readonly<{
  name?: string;
  order?: number;
  minimum?: number;
  maximum?: number;
}>;

export type MenuOptionInput = Readonly<{
  id: string;
  name: string;
  price: number;
  order: number;
}>;

export type MenuOptionChange = Readonly<{
  name?: string;
  price?: number;
  order?: number;
}>;

type MenuOptionNameTranslation = Readonly<{
  language: string;
  name: string;
}>;

export type MenuOptionImport = Readonly<{
  groups: readonly Readonly<{
    id: string;
    name: string;
    minimum: number;
    maximum: number;
    translations: readonly MenuOptionNameTranslation[];
    options: readonly Readonly<{
      id: string;
      name: string;
      price: number;
      stock: readonly MenuOptionStockChange[];
      translations: readonly MenuOptionNameTranslation[];
    }>[];
  }>[];
  links: readonly Readonly<{
    menuEntryId: string;
    productId: string | null;
    groupIds: readonly string[];
  }>[];
  latestStock: readonly Readonly<{
    groupId: string;
    optionId: string;
    stock: readonly MenuOptionStockChange[];
  }>[];
}>;

type OptionFailure =
  | "invalid_document_shape"
  | "collection_limit"
  | "text_too_long"
  | "record_conflict";
type OptionResult<T> = SharedDocResult<T, OptionFailure>;

export function optionsInDraft(menu: Y.Map<unknown>): boolean {
  return menu.get(FLAG) === true;
}

export function validOptionsFlag(menu: Y.Map<unknown>): boolean {
  const flag = menu.get(FLAG);
  return flag === undefined || flag === true;
}

export function validateOptionGroups(
  groups: Y.Map<unknown>,
): "invalid_document_shape" | "collection_limit" | null {
  if (groups.size > MENU_OPTION_GROUP_LIMIT) return "collection_limit";
  for (const [id, group] of groups) {
    if (
      !(group instanceof Y.Map) ||
      !validId(id) ||
      !validText(group.get("name")) ||
      !validOrder(group.get("order")) ||
      !validMinimum(group.get("minimum")) ||
      !validMaximum(group.get("maximum")) ||
      !hasOnlyKnownKeys(group, ["name", "order", "minimum", "maximum", "options"], NAME_FIELDS, validText)
    )
      return "invalid_document_shape";
    const options = group.get("options");
    if (!(options instanceof Y.Map)) return "invalid_document_shape";
    if (options.size > MENU_OPTION_LIMIT) return "collection_limit";
    for (const [optionId, option] of options) {
      if (
        !(option instanceof Y.Map) ||
        !validId(optionId) ||
        !validText(option.get("name")) ||
        !validPrice(option.get("price")) ||
        !validOrder(option.get("order")) ||
        !validStoredOptionStock(option.get("stock")) ||
        !hasOnlyKnownKeys(option, ["name", "price", "order", "stock"], NAME_FIELDS, validText)
      )
        return "invalid_document_shape";
    }
  }
  return null;
}

export function validOptionGroupIds(value: unknown): boolean {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      value.length <= MENU_ITEM_OPTION_GROUP_LIMIT &&
      value.every(validId) &&
      new Set(value).size === value.length)
  );
}

export function readOptionGroups(
  groups: Y.Map<unknown>,
  languages: readonly MenuLanguage[],
): readonly MenuOptionGroup[] {
  const result: MenuOptionGroup[] = [];
  for (const [id, group] of groups) {
    if (!(group instanceof Y.Map)) continue;
    const options: MenuOption[] = [];
    const stored = group.get("options");
    if (stored instanceof Y.Map) {
      for (const [optionId, option] of stored) {
        if (!(option instanceof Y.Map)) continue;
        const stock = readOptionStock(option);
        options.push({
          id: optionId,
          name: String(option.get("name")),
          price: Number(option.get("price")),
          order: Number(option.get("order")),
          ...(stock === undefined ? {} : { stock }),
          ...nameTranslations(option, languages),
        });
      }
    }
    options.sort(compareOrdered);
    result.push({
      id,
      name: String(group.get("name")),
      order: Number(group.get("order")),
      minimum: Number(group.get("minimum")),
      maximum: Number(group.get("maximum")),
      options,
      ...nameTranslations(group, languages),
    });
  }
  return result.sort(compareOrdered);
}

export function readItemOptionGroupIds(
  item: Y.Map<unknown>,
  groups: Y.Map<unknown>,
): readonly string[] {
  const stored = item.get("optionGroupIds");
  return Array.isArray(stored)
    ? stored.filter((id): id is string => typeof id === "string" && groups.get(id) instanceof Y.Map)
    : [];
}

export function optionRecord(
  doc: Y.Doc,
  groupId: string,
  optionId?: string,
): Y.Map<unknown> | null {
  const group = doc.getMap("optionGroups").get(groupId);
  if (!(group instanceof Y.Map)) return null;
  if (optionId === undefined) return group;
  const options = group.get("options");
  const option = options instanceof Y.Map ? options.get(optionId) : undefined;
  return option instanceof Y.Map ? option : null;
}

export function optionNameRecords(doc: Y.Doc): readonly Y.Map<unknown>[] {
  const records: Y.Map<unknown>[] = [];
  for (const group of doc.getMap("optionGroups").values()) {
    if (!(group instanceof Y.Map)) continue;
    records.push(group);
    const options = group.get("options");
    if (!(options instanceof Y.Map)) continue;
    for (const option of options.values())
      if (option instanceof Y.Map) records.push(option);
  }
  return records;
}

export function addOptionGroup(input: MenuOptionGroupInput, doc: Y.Doc): OptionResult<null> {
  if (!validId(input.id) || !validOrder(input.order) || !validLimits(input.minimum, input.maximum))
    return failure("invalid_document_shape");
  const name = normalizePlainText(input.name);
  if (!validText(name)) return failure("text_too_long");
  const groups = doc.getMap("optionGroups");
  if (groups.has(input.id)) return failure("record_conflict");
  if (groups.size >= MENU_OPTION_GROUP_LIMIT) return failure("collection_limit");
  doc.transact(() => {
    groups.set(input.id, newGroup({ ...input, name }));
    markOptions(doc);
  });
  return success(null);
}

export function editOptionGroup(
  groupId: string,
  change: MenuOptionGroupChange,
  doc: Y.Doc,
): OptionResult<null> {
  const group = optionRecord(doc, groupId);
  if (group === null) return failure("record_conflict");
  const minimum = change.minimum ?? Number(group.get("minimum"));
  const maximum = change.maximum ?? Number(group.get("maximum"));
  if ((change.order !== undefined && !validOrder(change.order)) || !validLimits(minimum, maximum))
    return failure("invalid_document_shape");
  const name = change.name === undefined ? undefined : normalizePlainText(change.name);
  if (name !== undefined && !validText(name)) return failure("text_too_long");
  doc.transact(() => {
    setChanged(group, "name", name);
    setChanged(group, "order", change.order);
    setChanged(group, "minimum", change.minimum);
    setChanged(group, "maximum", change.maximum);
    markOptions(doc);
  });
  return success(null);
}

export function deleteOptionGroup(groupId: string, doc: Y.Doc): OptionResult<null> {
  const groups = doc.getMap("optionGroups");
  if (!groups.has(groupId)) return failure("record_conflict");
  doc.transact(() => {
    groups.delete(groupId);
    for (const item of doc.getMap("items").values()) {
      if (!(item instanceof Y.Map)) continue;
      const linked = item.get("optionGroupIds");
      if (Array.isArray(linked) && linked.includes(groupId))
        item.set("optionGroupIds", linked.filter((id) => id !== groupId));
    }
    markOptions(doc);
  });
  return success(null);
}

export function addOption(groupId: string, input: MenuOptionInput, doc: Y.Doc): OptionResult<null> {
  const group = optionRecord(doc, groupId);
  const options = group?.get("options");
  if (!(options instanceof Y.Map)) return failure("record_conflict");
  if (!validId(input.id) || !validPrice(input.price) || !validOrder(input.order))
    return failure("invalid_document_shape");
  const name = normalizePlainText(input.name);
  if (!validText(name)) return failure("text_too_long");
  if (options.has(input.id)) return failure("record_conflict");
  if (options.size >= MENU_OPTION_LIMIT) return failure("collection_limit");
  doc.transact(() => {
    options.set(input.id, newOption({ ...input, name }, []));
    markOptions(doc);
  });
  return success(null);
}

export function setOptionStock(
  groupId: string,
  optionId: string,
  stock: readonly MenuOptionStockChange[],
  doc: Y.Doc,
): OptionResult<null> {
  const option = optionRecord(doc, groupId, optionId);
  if (option === null) return failure("record_conflict");
  const parsed = parseOptionStock(stock);
  if (parsed === null) return failure("invalid_document_shape");
  doc.transact(() => {
    option.set("stock", parsed);
    markOptions(doc);
  });
  return success(null);
}

export function editOption(
  groupId: string,
  optionId: string,
  change: MenuOptionChange,
  doc: Y.Doc,
): OptionResult<null> {
  const option = optionRecord(doc, groupId, optionId);
  if (option === null) return failure("record_conflict");
  if (
    (change.price !== undefined && !validPrice(change.price)) ||
    (change.order !== undefined && !validOrder(change.order))
  )
    return failure("invalid_document_shape");
  const name = change.name === undefined ? undefined : normalizePlainText(change.name);
  if (name !== undefined && !validText(name)) return failure("text_too_long");
  doc.transact(() => {
    setChanged(option, "name", name);
    setChanged(option, "price", change.price);
    setChanged(option, "order", change.order);
    markOptions(doc);
  });
  return success(null);
}

export function deleteOption(groupId: string, optionId: string, doc: Y.Doc): OptionResult<null> {
  const options = optionRecord(doc, groupId)?.get("options");
  if (!(options instanceof Y.Map) || !options.has(optionId)) return failure("record_conflict");
  doc.transact(() => {
    options.delete(optionId);
    markOptions(doc);
  });
  return success(null);
}

export function setItemOptionGroups(
  itemId: string,
  groupIds: readonly string[],
  doc: Y.Doc,
): OptionResult<null> {
  const item = doc.getMap("items").get(itemId);
  if (!(item instanceof Y.Map)) return failure("record_conflict");
  if (!validOptionGroupIds([...groupIds])) return failure("invalid_document_shape");
  const groups = doc.getMap("optionGroups");
  if (!groupIds.every((id) => groups.get(id) instanceof Y.Map)) return failure("record_conflict");
  doc.transact(() => {
    item.set("optionGroupIds", [...groupIds]);
    markOptions(doc);
  });
  return success(null);
}

export function needsLiveOptions(menu: Y.Map<unknown>): boolean {
  return !optionsInDraft(menu) || !optionStockInDraft(menu);
}

export function takeLiveOptions(live: MenuOptionImport, doc: Y.Doc): OptionResult<boolean> {
  const menu = doc.getMap("menu");
  if (!optionsInDraft(menu)) return importOptionGroups(live, doc);
  if (optionStockInDraft(menu)) return success(false);
  fillOptionStock(live, doc);
  return success(true);
}

function fillOptionStock(live: MenuOptionImport, doc: Y.Doc): void {
  doc.transact(() => {
    for (const [groupId, group] of doc.getMap("optionGroups")) {
      const options = group instanceof Y.Map ? group.get("options") : undefined;
      if (!(options instanceof Y.Map)) continue;
      for (const [optionId, option] of options) {
        if (!(option instanceof Y.Map) || option.get("stock") !== undefined) continue;
        const latest = live.latestStock.find(
          (candidate) => candidate.groupId === groupId && candidate.optionId === optionId,
        );
        const stock = parseOptionStock(latest?.stock ?? []);
        if (stock !== null) option.set("stock", stock);
      }
    }
    markOptionStock(doc.getMap("menu"));
  });
}

function importOptionGroups(live: MenuOptionImport, doc: Y.Doc): OptionResult<boolean> {
  const menu = doc.getMap("menu");
  if (live.groups.length === 0) return success(false);
  const groups = doc.getMap("optionGroups");
  const imported = new Set<string>();
  doc.transact(() => {
    for (const group of live.groups.slice(0, MENU_OPTION_GROUP_LIMIT)) {
      if (!validId(group.id) || groups.has(group.id) || group.options.length === 0) continue;
      const options = group.options
        .filter((option) => validId(option.id))
        .slice(0, MENU_OPTION_LIMIT);
      const maximum = Math.min(Math.max(group.maximum, 1), MENU_OPTION_LIMIT);
      const name = importedText(group.name);
      groups.set(
        group.id,
        newGroup({
          id: group.id,
          name,
          order: imported.size,
          minimum: Math.min(Math.max(group.minimum, 0), maximum),
          maximum,
        }),
      );
      const record = optionRecord(doc, group.id);
      const optionMap = record?.get("options");
      if (record === null || !(optionMap instanceof Y.Map)) continue;
      writeImportedTranslations(record, name, group.translations);
      for (const [order, option] of options.entries()) {
        const optionName = importedText(option.name);
        optionMap.set(
          option.id,
          newOption(
            {
              id: option.id,
              name: optionName,
              price: Math.min(Math.max(Math.round(option.price), 0), MENU_OPTION_PRICE_LIMIT),
              order,
            },
            parseOptionStock(option.stock),
          ),
        );
        const value = optionMap.get(option.id);
        if (value instanceof Y.Map) writeImportedTranslations(value, optionName, option.translations);
      }
      imported.add(group.id);
    }
    for (const [itemId, item] of doc.getMap("items")) {
      if (!(item instanceof Y.Map)) continue;
      const link =
        live.links.find((candidate) => candidate.menuEntryId === itemId) ??
        live.links.find((candidate) => candidate.productId !== null && candidate.productId === item.get("productId"));
      const groupIds = (link?.groupIds ?? [])
        .filter((id) => imported.has(id))
        .slice(0, MENU_ITEM_OPTION_GROUP_LIMIT);
      if (groupIds.length > 0) item.set("optionGroupIds", [...new Set(groupIds)]);
    }
    menu.set(FLAG, true);
    markOptionStock(menu);
  });
  return success(true);
}

function markOptions(doc: Y.Doc): void {
  const menu = doc.getMap("menu");
  if (optionsInDraft(menu)) return;
  menu.set(FLAG, true);
  markOptionStock(menu);
}

function newGroup(input: MenuOptionGroupInput): Y.Map<unknown> {
  const group = new Y.Map<unknown>();
  group.set("name", input.name);
  group.set("order", input.order);
  group.set("minimum", input.minimum);
  group.set("maximum", input.maximum);
  group.set("options", new Y.Map<unknown>());
  return group;
}

function newOption(
  input: MenuOptionInput,
  stock: readonly MenuOptionStockChange[] | null,
): Y.Map<unknown> {
  const option = new Y.Map<unknown>();
  option.set("name", input.name);
  option.set("price", input.price);
  option.set("order", input.order);
  if (stock !== null) option.set("stock", stock);
  return option;
}

function importedText(text: string): string {
  const normalized = normalizePlainText(text).slice(0, MENU_TEXT_LIMIT);
  return validText(normalized) ? normalized : "";
}

function writeImportedTranslations(
  record: Y.Map<unknown>,
  source: string,
  translations: readonly MenuOptionNameTranslation[],
): void {
  if (source.length === 0) return;
  for (const translation of translations) {
    const text = importedText(translation.name);
    if (!isMenuLanguage(translation.language) || text.length === 0) continue;
    record.set(translationKey("name", translation.language), newTranslation(source, text, "person"));
  }
}

function setChanged(record: Y.Map<unknown>, key: string, value: string | number | undefined): void {
  if (value !== undefined && record.get(key) !== value) record.set(key, value);
}

function nameTranslations(
  record: Y.Map<unknown>,
  languages: readonly MenuLanguage[],
): Readonly<{ translations?: MenuTranslations<"name"> }> {
  const translations = readTranslations(record, NAME_FIELDS, languages, validText);
  return Object.keys(translations).length === 0 ? {} : { translations };
}

function validMinimum(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MENU_OPTION_LIMIT;
}

function validMaximum(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= MENU_OPTION_LIMIT;
}

function validLimits(minimum: number, maximum: number): boolean {
  return validMinimum(minimum) && validMaximum(maximum) && minimum <= maximum;
}

function validPrice(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MENU_OPTION_PRICE_LIMIT;
}

function compareOrdered(
  first: Readonly<{ id: string; order: number }>,
  second: Readonly<{ id: string; order: number }>,
): number {
  return first.order - second.order || first.id.localeCompare(second.id);
}
