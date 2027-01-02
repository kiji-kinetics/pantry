import type { Quantity } from "@kiji-kinetics/commerce-contracts";

const EXACT_SCALE = 6;

export function exactAmount({
  amount,
  scale,
}: Pick<Quantity, "amount" | "scale">): bigint {
  return BigInt(amount) * 10n ** BigInt(EXACT_SCALE - scale);
}

export function exactText(amount: bigint): string {
  return quantityText({ amount, scale: EXACT_SCALE });
}

export function quantityText(
  quantity: Readonly<{ amount: number | bigint; scale: number }>,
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

export function isQuantityUnit(unit: string): unit is Quantity["unit"] {
  return Object.hasOwn(UNIT_SYMBOLS, unit);
}

export function textWithUnit(text: string, unit: Quantity["unit"]): string {
  return `${text}${UNIT_SYMBOLS[unit]}`;
}

export function quantityWithUnit(quantity: Quantity): string {
  return textWithUnit(quantityText(quantity), quantity.unit);
}

export function amountWithUnit(amount: number, unit: Quantity["unit"]): string {
  const number = amount.toLocaleString("en", { maximumFractionDigits: 6 });
  return `${number}${UNIT_SYMBOLS[unit]}`;
}
