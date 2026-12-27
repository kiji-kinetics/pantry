import { textLimit } from "@kiji-kinetics/contract-schema";
import { isRecord } from "@kiji-kinetics/std";
import type { MenuDraftEdit } from "./actors/menu-draft";
import {
  isMenuOptionEditKind,
  MENU_OPTION_EDIT_FIELDS,
  MENU_OPTION_EDIT_KINDS,
  MENU_OPTION_EDIT_PROPERTIES,
  MENU_OPTION_EDIT_REQUIRED_FIELDS,
  menuOptionEditFields,
  parseMenuOptionEdit,
} from "./menu-option-edits";

/**
 * What a caller gives for one change of the shared menu draft: a kind, and
 * the fields of that kind. Each other field is null, so that a model fills a
 * flat object and no caller gives a field that its kind does not read.
 */

const RECORD_ID = "^[A-Za-z0-9_:-]{1,128}$";

export const MENU_DRAFT_EDIT_KINDS = [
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

/** The flat object, as JSON Schema. `stock` came later, so it is optional. */
export const MENU_DRAFT_EDIT_INPUT = {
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
  required: [
    "kind",
    "itemId",
    "sectionId",
    "productId",
    "title",
    "description",
    "order",
    ...MENU_OPTION_EDIT_REQUIRED_FIELDS,
  ],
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
export function parseMenuDraftEdit(raw: unknown): MenuDraftEdit {
  const fields = [
    "itemId",
    "sectionId",
    "productId",
    "title",
    "description",
    "order",
  ];
  // A script of before Plan 108 leaves out the option fields, and a script
  // of its phase 2 leaves out stock: an absent field counts as null.
  const known: readonly string[] = [
    "kind",
    ...fields,
    ...MENU_OPTION_EDIT_FIELDS,
  ];
  if (
    !isRecord(raw) ||
    !["kind", ...fields].every((key) => Object.hasOwn(raw, key)) ||
    !Object.keys(raw).every((key) => known.includes(key))
  ) {
    throw new TypeError("menu_draft_edit arguments are invalid");
  }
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
        `menu_draft_edit ${key} must be null for ${edit.kind}`,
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
