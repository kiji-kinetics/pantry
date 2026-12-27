import { textLimit } from "@kiji-kinetics/contract-schema";
import { isRecord } from "@kiji-kinetics/std";
import type { MenuDraftEdit } from "./actors/menu-draft";
import {
  isMenuOptionEditKind,
  MENU_OPTION_EDIT_FIELDS,
  MENU_OPTION_EDIT_KINDS,
  MENU_OPTION_EDIT_PROPERTIES,
  menuOptionEditFields,
  parseMenuOptionEdit,
} from "./menu-option-edits";

/**
 * What a caller gives for the changes of the shared menu draft: a list of
 * changes. One change is a flat object with a kind and the fields of that
 * kind. A field that the kind does not read is absent or null, so that a
 * model writes only what the change needs.
 */

/** As many changes as one call holds. */
export const MENU_DRAFT_CHANGES_LIMIT = 20;

const RECORD_ID = "^[A-Za-z0-9_:-]{1,128}$";

const MENU_DRAFT_EDIT_KINDS = [
  "rename_menu",
  "add_section",
  "add_item",
  "rename_item",
  "describe_item",
  "move_item",
  "remove_item",
  ...MENU_OPTION_EDIT_KINDS,
] as const;

export type MenuDraftEditKind = (typeof MENU_DRAFT_EDIT_KINDS)[number];

/** One change, as JSON Schema. */
const MENU_DRAFT_CHANGE = {
  type: "object",
  properties: {
    kind: { type: "string", enum: MENU_DRAFT_EDIT_KINDS },
    itemId: { type: ["string", "null"], pattern: RECORD_ID },
    sectionId: { type: ["string", "null"], pattern: RECORD_ID },
    productId: { type: ["string", "null"], pattern: RECORD_ID },
    title: textLimit({ type: ["string", "null"], maxLength: 1000 }),
    description: textLimit({ type: ["string", "null"], maxLength: 1000 }),
    order: { type: ["integer", "null"], minimum: 0, maximum: 1000000 },
    ...MENU_OPTION_EDIT_PROPERTIES,
  },
  required: ["kind"],
  additionalProperties: false,
} as const;

/** The input of `menu_draft.edit`: the changes of one request. */
export const MENU_DRAFT_EDIT_INPUT = {
  type: "object",
  properties: {
    edits: {
      type: "array",
      items: MENU_DRAFT_CHANGE,
      minItems: 1,
      maxItems: MENU_DRAFT_CHANGES_LIMIT,
    },
  },
  required: ["edits"],
  additionalProperties: false,
} as const;

const MENU_ID_PATTERN = /^[A-Za-z0-9_:-]{1,128}$/u;

function menuIdArg(raw: Record<string, unknown>, key: string): string {
  const value = raw[key];
  if (typeof value !== "string" || !MENU_ID_PATTERN.test(value)) {
    throw new TypeError(`menu_draft_edit ${key} is invalid`);
  }
  return value;
}

function menuTextArg(raw: Record<string, unknown>, key: string): string {
  const value = raw[key];
  if (typeof value !== "string" || value.length > 1_000) {
    throw new TypeError(`menu_draft_edit ${key} is invalid`);
  }
  return value;
}

/** Each kind reads its own fields, and every other field must be null. */
export function parseMenuDraftEdit(given: unknown): MenuDraftEdit {
  const fields = [
    "itemId",
    "sectionId",
    "productId",
    "title",
    "description",
    "order",
  ];
  const known: readonly string[] = [
    "kind",
    ...fields,
    ...MENU_OPTION_EDIT_FIELDS,
  ];
  if (
    !isRecord(given) ||
    !Object.keys(given).every((key) => known.includes(key))
  ) {
    throw new TypeError("menu_draft_edit: a change has a kind and its fields");
  }
  // An absent field counts as null.
  const raw: Record<string, unknown> = Object.fromEntries(
    known.map((key) => [key, given[key] ?? null]),
  );
  const kind = raw.kind;
  const edit = isMenuOptionEditKind(kind)
    ? parseMenuOptionEdit(kind, raw)
    : menuDraftEditOfKind(raw);
  const used = isMenuOptionEditKind(kind)
    ? menuOptionEditFields(kind)
    : fields.filter((key) =>
        key === "title"
          ? "title" in edit || "displayName" in edit
          : key in edit,
      );
  for (const key of [...fields, ...MENU_OPTION_EDIT_FIELDS]) {
    if (!used.includes(key) && raw[key] !== null && raw[key] !== undefined) {
      throw new TypeError(
        `menu_draft_edit ${key} must be left out for ${edit.kind}`,
      );
    }
  }
  return edit;
}

function menuDraftEditOfKind(raw: Record<string, unknown>): MenuDraftEdit {
  switch (raw.kind) {
    case "rename_menu":
      return { kind: raw.kind, title: menuTextArg(raw, "title") };
    case "add_section":
      return { kind: raw.kind, title: menuTextArg(raw, "title") };
    case "add_item":
      return {
        kind: raw.kind,
        productId: menuIdArg(raw, "productId"),
        displayName: menuTextArg(raw, "title"),
        description: menuTextArg(raw, "description"),
        sectionId: menuIdArg(raw, "sectionId"),
      };
    case "rename_item":
      return {
        kind: raw.kind,
        itemId: menuIdArg(raw, "itemId"),
        displayName: menuTextArg(raw, "title"),
      };
    case "describe_item":
      return {
        kind: raw.kind,
        itemId: menuIdArg(raw, "itemId"),
        description: menuTextArg(raw, "description"),
      };
    case "move_item": {
      if (
        typeof raw.order !== "number" ||
        !Number.isSafeInteger(raw.order) ||
        raw.order < 0 ||
        raw.order > 1_000_000
      ) {
        throw new TypeError("menu_draft_edit order is invalid");
      }
      return {
        kind: raw.kind,
        itemId: menuIdArg(raw, "itemId"),
        sectionId: menuIdArg(raw, "sectionId"),
        order: raw.order,
      };
    }
    case "remove_item":
      return { kind: raw.kind, itemId: menuIdArg(raw, "itemId") };
    default:
      throw new TypeError("menu_draft_edit kind is invalid");
  }
}
