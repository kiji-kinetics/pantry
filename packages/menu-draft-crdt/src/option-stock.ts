import { isRecord } from "@kiji-kinetics/std";
import * as Y from "yjs";
import { validId } from "./values.ts";

export const MENU_OPTION_STOCK_LIMIT = 8;
const MENU_STOCK_SCALE_LIMIT = 6;
export const MENU_STOCK_UNITS = [
  "each",
  "gram",
  "kilogram",
  "milliliter",
  "liter",
] as const;
export type MenuStockUnit = (typeof MENU_STOCK_UNITS)[number];

export type MenuOptionStockChange = Readonly<{
  kind: "add" | "reduce";
  inventoryItemId: string;
  quantity: Readonly<{ amount: number; scale: number; unit: MenuStockUnit }>;
}>;

const STOCK_FLAG = "optionStockInDraft";
export const MENU_OPTION_STOCK_FLAG = STOCK_FLAG;

export function optionStockInDraft(menu: Y.Map<unknown>): boolean {
  return menu.get(STOCK_FLAG) === true;
}

export function validOptionStockFlag(menu: Y.Map<unknown>): boolean {
  const flag = menu.get(STOCK_FLAG);
  return flag === undefined || flag === true;
}

export function markOptionStock(menu: Y.Map<unknown>): void {
  if (!optionStockInDraft(menu)) menu.set(STOCK_FLAG, true);
}

export function parseOptionStock(
  value: unknown,
): readonly MenuOptionStockChange[] | null {
  if (!Array.isArray(value) || value.length > MENU_OPTION_STOCK_LIMIT)
    return null;
  const changes: MenuOptionStockChange[] = [];
  const seen = new Set<string>();
  for (const entry of value as readonly unknown[]) {
    const change = parseStockChange(entry);
    if (change === null) return null;
    const key = `${change.kind}\u0000${change.inventoryItemId}`;
    if (seen.has(key)) return null;
    seen.add(key);
    changes.push(change);
  }
  return changes;
}

export function readOptionStock(
  option: Y.Map<unknown>,
): readonly MenuOptionStockChange[] | undefined {
  const stored = option.get("stock");
  return stored === undefined ? undefined : (parseOptionStock(stored) ?? []);
}

export function validStoredOptionStock(value: unknown): boolean {
  return value === undefined || parseOptionStock(value) !== null;
}

export function parseStockQuantity(
  text: string,
  unit: MenuStockUnit,
): MenuOptionStockChange["quantity"] | null {
  const match = /^(\d{1,15})(?:\.(\d{1,6}))?$/u.exec(text.trim());
  if (match === null) return null;
  const decimals = (match[2] ?? "").replace(/0+$/u, "");
  const amount = Number(`${match[1]}${decimals}`);
  return Number.isSafeInteger(amount) && amount > 0
    ? { amount, scale: decimals.length, unit }
    : null;
}

export function stockQuantityText(
  quantity: MenuOptionStockChange["quantity"],
): string {
  const digits = String(quantity.amount).padStart(quantity.scale + 1, "0");
  if (quantity.scale === 0) return digits;
  const whole = digits.slice(0, digits.length - quantity.scale);
  const fraction = digits
    .slice(digits.length - quantity.scale)
    .replace(/0+$/u, "");
  return fraction.length === 0 ? whole : `${whole}.${fraction}`;
}

function parseStockChange(value: unknown): MenuOptionStockChange | null {
  if (
    !isRecord(value) ||
    !hasKeys(value, ["kind", "inventoryItemId", "quantity"])
  )
    return null;
  const { kind, inventoryItemId, quantity } = value;
  if ((kind !== "add" && kind !== "reduce") || !validId(inventoryItemId))
    return null;
  if (!isRecord(quantity) || !hasKeys(quantity, ["amount", "scale", "unit"]))
    return null;
  const { amount, scale, unit } = quantity;
  if (
    typeof amount !== "number" ||
    !Number.isSafeInteger(amount) ||
    amount < 1 ||
    typeof scale !== "number" ||
    !Number.isSafeInteger(scale) ||
    scale < 0 ||
    scale > MENU_STOCK_SCALE_LIMIT ||
    !MENU_STOCK_UNITS.some((candidate) => candidate === unit)
  )
    return null;
  return {
    kind,
    inventoryItemId,
    quantity: { amount, scale, unit: unit as MenuStockUnit },
  };
}

function hasKeys(
  value: Readonly<Record<string, unknown>>,
  keys: readonly string[],
): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key));
}
