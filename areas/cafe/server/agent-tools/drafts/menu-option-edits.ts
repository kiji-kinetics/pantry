// Plan 108 D9: the option operations of menu_draft_edit. Sous Chef adds,
// changes and removes option groups and options, links groups to items, and
// sets the stock effect of an option (phase 3), in the room that people
// edit, with the capability that every menu draft edit has.
import {
  MENU_ITEM_OPTION_GROUP_LIMIT,
  MENU_OPTION_LIMIT,
  MENU_OPTION_PRICE_LIMIT,
  MENU_OPTION_STOCK_LIMIT,
  MENU_STOCK_UNITS,
  parseOptionStock,
  parseStockQuantity,
  type MenuOptionStockChange,
} from "@kiji-kinetics/menu-draft-crdt";
import { isRecord } from "@kiji-kinetics/std";
import type { MenuOptionEdit } from "../../actors/menu-draft";

export const MENU_OPTION_EDIT_KINDS = [
  "add_option_group",
  "edit_option_group",
  "remove_option_group",
  "add_option",
  "edit_option",
  "remove_option",
  "set_item_option_groups",
  "set_option_stock",
] as const;

type OptionEditKind = (typeof MENU_OPTION_EDIT_KINDS)[number];

/**
 * The fields that only the option operations read and that a call gives.
 * `stock` came in phase 3, after the first callers, so it is optional.
 */
export const MENU_OPTION_EDIT_REQUIRED_FIELDS = [
  "groupId",
  "optionId",
  "price",
  "minimum",
  "maximum",
  "groupIds",
] as const;

/** The fields that only the option operations read. */
export const MENU_OPTION_EDIT_FIELDS = [...MENU_OPTION_EDIT_REQUIRED_FIELDS, "stock"] as const;

const ID = "^[A-Za-z0-9_:-]{1,128}$";
const ID_PATTERN = new RegExp(ID, "u");
const QUANTITY = "^[0-9]{1,15}(\\.[0-9]{1,6})?$";

/** The JSON schema of the option fields, beside the fields of every edit. */
export const MENU_OPTION_EDIT_PROPERTIES = {
  groupId: { type: ["string", "null"], pattern: ID },
  optionId: { type: ["string", "null"], pattern: ID },
  price: { type: ["integer", "null"], minimum: 0, maximum: MENU_OPTION_PRICE_LIMIT },
  minimum: { type: ["integer", "null"], minimum: 0, maximum: MENU_OPTION_LIMIT },
  maximum: { type: ["integer", "null"], minimum: 1, maximum: MENU_OPTION_LIMIT },
  groupIds: {
    type: ["array", "null"],
    maxItems: MENU_ITEM_OPTION_GROUP_LIMIT,
    items: { type: "string", pattern: ID },
  },
  stock: {
    type: ["array", "null"],
    maxItems: MENU_OPTION_STOCK_LIMIT,
    items: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["add", "reduce"] },
        inventoryItemId: { type: "string", pattern: ID },
        quantity: { type: "string", pattern: QUANTITY },
        unit: { type: "string", enum: MENU_STOCK_UNITS },
      },
      required: ["kind", "inventoryItemId", "quantity", "unit"],
      additionalProperties: false,
    },
  },
} as const;

export const MENU_OPTION_EDIT_DESCRIPTION =
  "Options are the choices of an item, for example a milk for a latte. add_option_group: give title (the group name), minimum (0, or 1 when a guest must choose) and maximum (how many options a guest may choose, 1 to 12). " +
  "edit_option_group: give groupId and any of title, minimum and maximum; null keeps a field. remove_option_group: give groupId; it also leaves every item. " +
  "add_option: give groupId, title (the option name) and price, the price change in the minor unit of the shop's currency (yen: 100 is ¥100), from 0. edit_option: give groupId, optionId and title or price; null keeps a field. remove_option: give groupId and optionId. " +
  "set_item_option_groups: give itemId and groupIds, the item's groups in the order that a guest sees them (at most 4; an empty list removes them). " +
  "set_option_stock: give groupId, optionId and stock, the option's whole stock effect, which replaces the old one; an empty list means that the option changes no stock. " +
  "Each stock change is { kind, inventoryItemId, quantity, unit }: kind reduce when the option uses less of a stock item than the plain item (the whole milk that oat milk replaces), add when it uses more (the oat milk). " +
  "quantity is a decimal text in the item's unit, for example \"210\" or \"0.5\", and unit must be the item's unit: call menu_draft_read with stockItems true for the ids, names and units. At most 8 changes, and one change of each kind for an item. " +
  "An option whose stock is as_published keeps the stock effect of the live option. " +
  "A guest sees a change of the options only after the next publication. ";

export function isMenuOptionEditKind(kind: unknown): kind is OptionEditKind {
  return MENU_OPTION_EDIT_KINDS.some((candidate) => candidate === kind);
}

/** One option operation; the caller checks that each other field is null. */
export function parseMenuOptionEdit(
  kind: OptionEditKind,
  raw: Record<string, unknown>,
): MenuOptionEdit {
  switch (kind) {
    case "add_option_group":
      return {
        kind,
        name: text(raw, "title"),
        minimum: integer(raw, "minimum", 0, MENU_OPTION_LIMIT) ?? 0,
        maximum: integer(raw, "maximum", 1, MENU_OPTION_LIMIT) ?? 1,
      };
    case "edit_option_group":
      return {
        kind,
        groupId: id(raw, "groupId"),
        name: raw.title === null ? null : text(raw, "title"),
        minimum: integer(raw, "minimum", 0, MENU_OPTION_LIMIT),
        maximum: integer(raw, "maximum", 1, MENU_OPTION_LIMIT),
      };
    case "remove_option_group":
      return { kind, groupId: id(raw, "groupId") };
    case "add_option": {
      const price = integer(raw, "price", 0, MENU_OPTION_PRICE_LIMIT);
      if (price === null) throw new TypeError("menu_draft_edit price is required for add_option");
      return { kind, groupId: id(raw, "groupId"), name: text(raw, "title"), price };
    }
    case "edit_option":
      return {
        kind,
        groupId: id(raw, "groupId"),
        optionId: id(raw, "optionId"),
        name: raw.title === null ? null : text(raw, "title"),
        price: integer(raw, "price", 0, MENU_OPTION_PRICE_LIMIT),
      };
    case "remove_option":
      return { kind, groupId: id(raw, "groupId"), optionId: id(raw, "optionId") };
    case "set_option_stock":
      return {
        kind,
        groupId: id(raw, "groupId"),
        optionId: id(raw, "optionId"),
        stock: stockChanges(raw.stock),
      };
    case "set_item_option_groups": {
      const groupIds = raw.groupIds;
      if (
        !Array.isArray(groupIds) ||
        groupIds.length > MENU_ITEM_OPTION_GROUP_LIMIT ||
        !groupIds.every((value) => typeof value === "string" && ID_PATTERN.test(value)) ||
        new Set(groupIds).size !== groupIds.length
      )
        throw new TypeError("menu_draft_edit groupIds must list at most 4 different group ids");
      return { kind, itemId: id(raw, "itemId"), groupIds };
    }
  }
}

/** The edit keys that an option operation reads, for the null check of the rest. */
export function menuOptionEditFields(kind: OptionEditKind): readonly string[] {
  switch (kind) {
    case "add_option_group":
      return ["title", "minimum", "maximum"];
    case "edit_option_group":
      return ["groupId", "title", "minimum", "maximum"];
    case "remove_option_group":
      return ["groupId"];
    case "add_option":
      return ["groupId", "title", "price"];
    case "edit_option":
      return ["groupId", "optionId", "title", "price"];
    case "remove_option":
      return ["groupId", "optionId"];
    case "set_item_option_groups":
      return ["itemId", "groupIds"];
    case "set_option_stock":
      return ["groupId", "optionId", "stock"];
  }
}

/** The stock changes of set_option_stock, with each quantity as amount and scale. */
function stockChanges(value: unknown): readonly MenuOptionStockChange[] {
  if (!Array.isArray(value))
    throw new TypeError("menu_draft_edit stock must be a list of stock changes; an empty list means none");
  const changes = value.map((entry: unknown) => {
    if (
      !isRecord(entry) ||
      (entry.kind !== "add" && entry.kind !== "reduce") ||
      typeof entry.inventoryItemId !== "string" ||
      typeof entry.quantity !== "string" ||
      !MENU_STOCK_UNITS.some((unit) => unit === entry.unit)
    )
      throw new TypeError(
        "menu_draft_edit stock: each change needs kind add or reduce, inventoryItemId, quantity as a decimal text and unit (each, gram, kilogram, milliliter or liter)",
      );
    const quantity = parseStockQuantity(entry.quantity, entry.unit as MenuOptionStockChange["quantity"]["unit"]);
    if (quantity === null)
      throw new TypeError("menu_draft_edit stock quantity must be a positive decimal text with at most 6 decimals, for example \"210\" or \"0.5\"");
    return { kind: entry.kind, inventoryItemId: entry.inventoryItemId, quantity };
  });
  const parsed = parseOptionStock(changes);
  if (parsed === null)
    throw new TypeError(
      "menu_draft_edit stock has at most 8 changes, valid item ids, and one change of each kind for an item",
    );
  return parsed;
}

function id(raw: Record<string, unknown>, key: string): string {
  const value = raw[key];
  if (typeof value !== "string" || !ID_PATTERN.test(value))
    throw new TypeError(`menu_draft_edit ${key} is invalid`);
  return value;
}

function text(raw: Record<string, unknown>, key: string): string {
  const value = raw[key];
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 1_000)
    throw new TypeError(`menu_draft_edit ${key} must be a name of 1 to 1000 characters`);
  return value;
}

function integer(
  raw: Record<string, unknown>,
  key: string,
  minimum: number,
  maximum: number,
): number | null {
  const value = raw[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > maximum)
    throw new TypeError(`menu_draft_edit ${key} must be a whole number from ${minimum} to ${maximum}`);
  return value;
}
