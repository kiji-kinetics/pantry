import type { Quantity } from "@kiji-kinetics/commerce-contracts";

/** The exact decimal text of a quantity, without trailing zeros. */
export function quantityText(
  quantity: Readonly<{ amount: number; scale: number }>,
): string {
  const digits = String(quantity.amount).padStart(quantity.scale + 1, "0");
  const whole = digits.slice(0, digits.length - quantity.scale);
  const fraction = digits
    .slice(digits.length - quantity.scale)
    .replace(/0+$/u, "");
  return fraction.length === 0 ? whole : `${whole}.${fraction}`;
}

const UNIT_SYMBOLS: Readonly<Record<Quantity["unit"], string>> = {
  each: "",
  gram: " g",
  kilogram: " kg",
  milliliter: " ml",
  liter: " L",
};

/** A decimal text with its unit, such as `200 g`, or `12` for pieces. */
export function textWithUnit(text: string, unit: Quantity["unit"]): string {
  return `${text}${UNIT_SYMBOLS[unit]}`;
}

/** `200 g`, or `12` for pieces: the same text in each language. */
export function quantityWithUnit(quantity: Quantity): string {
  return textWithUnit(quantityText(quantity), quantity.unit);
}

/** A plain amount with its unit, such as `1,000 g`: the text of a pack on a card. */
export function amountWithUnit(amount: number, unit: Quantity["unit"]): string {
  const number = amount.toLocaleString("en", { maximumFractionDigits: 6 });
  return `${number}${UNIT_SYMBOLS[unit]}`;
}
