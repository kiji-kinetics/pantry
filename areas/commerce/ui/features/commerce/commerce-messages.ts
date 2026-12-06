import type { Quantity } from "@kiji-kinetics/commerce-contracts";
import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The words that the commerce pages share (Plan 101): the stock pages and
 * dialogs, the product dialogs, the price allowances, the production plan and
 * the description draft. Cancel, Close and Try again are in `COMMON_MESSAGES`
 * of `@kiji-kinetics/ui/common-messages`. A stock quantity keeps its digits;
 * only the name of its unit changes, so "12 each" reads "12個".
 */

const UNIT_LABELS: Readonly<Record<Quantity["unit"], string>> = {
  each: "each",
  gram: "g",
  kilogram: "kg",
  milliliter: "ml",
  liter: "L",
};

function isQuantityUnit(unit: string): unit is Quantity["unit"] {
  return Object.hasOwn(UNIT_LABELS, unit);
}

/**
 * Japanese counts pieces with 個 and writes the short name of the other
 * units. A unit that the engine does not name stays as it is.
 */
function japaneseUnit(unit: string): string {
  if (unit === "each") return "個";
  return isQuantityUnit(unit) ? UNIT_LABELS[unit] : unit;
}

function japaneseQuantity(amount: string, unit: string): string {
  return unit === "each" ? `${amount}個` : `${amount} ${japaneseUnit(unit)}`;
}

export const COMMERCE_MESSAGES = defineMessages({
  en: {
    retry: "Retry",
    done: "Done",
    discardChanges: "Discard changes",
    saving: "Saving…",
    connecting: "Connecting…",
    reconnecting: "Reconnecting…",
    /** The short name of a unit: "each", "g", "ml". */
    unit: (unit: Quantity["unit"]): string => UNIT_LABELS[unit],
    /** An amount and its unit: "12 each", "500 g". */
    quantity: (amount: string, unit: Quantity["unit"]): string =>
      `${amount} ${UNIT_LABELS[unit]}`,
    /**
     * The unit and an amount in the stock dialogs and the stock approval
     * card, where English writes the unit as the engine names it: "500 gram".
     * Japanese uses the short name.
     */
    unitName: (unit: string): string => unit,
    amountName: (amount: string, unit: string): string => `${amount} ${unit}`,
    /** A quantity as the stock read writes it: "24 each", "8,000 ml". */
    stockQuantity: (text: string): string => text,
    /** A required field with the unit of its quantity: "Quantity received (each) *". */
    withUnit: (label: string, unit: string): string => `${label} (${unit}) *`,
  },
  ja: {
    retry: "再試行",
    done: "完了",
    discardChanges: "変更を破棄",
    saving: "保存中…",
    connecting: "接続中…",
    reconnecting: "再接続中…",
    unit: japaneseUnit,
    quantity: japaneseQuantity,
    unitName: japaneseUnit,
    amountName: japaneseQuantity,
    stockQuantity: (text) => text.replace(/^(.*\d)\s*each$/u, "$1個"),
    withUnit: (label, unit) => `${label}（${unit}）*`,
  },
});
