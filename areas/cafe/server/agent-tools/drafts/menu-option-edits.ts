// Plan 108 D9: the option operations of menu_draft_edit. Sous Chef adds,
// changes and removes option groups and options, and links groups to items,
// in the room that people edit, with the capability that every menu draft
// edit has.
import {
  MENU_ITEM_OPTION_GROUP_LIMIT,
  MENU_OPTION_LIMIT,
  MENU_OPTION_PRICE_LIMIT,
} from "@kiji-kinetics/menu-draft-crdt";
import type { MenuOptionEdit } from "../../actors/menu-draft";

export const MENU_OPTION_EDIT_KINDS = [
  "add_option_group",
  "edit_option_group",
  "remove_option_group",
  "add_option",
  "edit_option",
  "remove_option",
  "set_item_option_groups",
] as const;

type OptionEditKind = (typeof MENU_OPTION_EDIT_KINDS)[number];

/** The fields that only the option operations read. */
export const MENU_OPTION_EDIT_FIELDS = [
  "groupId",
  "optionId",
  "price",
  "minimum",
  "maximum",
  "groupIds",
] as const;

const ID = "^[A-Za-z0-9_:-]{1,128}$";
const ID_PATTERN = new RegExp(ID, "u");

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
} as const;

export const MENU_OPTION_EDIT_DESCRIPTION =
  "Options are the choices of an item, for example a milk for a latte. add_option_group: give title (the group name), minimum (0, or 1 when a guest must choose) and maximum (how many options a guest may choose, 1 to 12). " +
  "edit_option_group: give groupId and any of title, minimum and maximum; null keeps a field. remove_option_group: give groupId; it also leaves every item. " +
  "add_option: give groupId, title (the option name) and price, the price change in the minor unit of the shop's currency (yen: 100 is ¥100), from 0. edit_option: give groupId, optionId and title or price; null keeps a field. remove_option: give groupId and optionId. " +
  "set_item_option_groups: give itemId and groupIds, the item's groups in the order that a guest sees them (at most 4; an empty list removes them). " +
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
  }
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
