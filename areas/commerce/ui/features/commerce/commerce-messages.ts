import type { Quantity } from "@kiji-kinetics/commerce-contracts";
import { defineMessages } from "@kiji-kinetics/std/language";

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

function shortUnit(unit: string): string {
  return isQuantityUnit(unit) ? UNIT_LABELS[unit] : unit;
}

function japaneseUnit(unit: string): string {
  return unit === "each" ? "個" : shortUnit(unit);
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
    unit: (unit: Quantity["unit"]): string => UNIT_LABELS[unit],
    quantity: (amount: string, unit: Quantity["unit"]): string =>
      `${amount} ${UNIT_LABELS[unit]}`,
    unitName: shortUnit,
    amountName: (amount: string, unit: string): string =>
      `${amount} ${shortUnit(unit)}`,
    stockQuantity: (text: string): string => text,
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
