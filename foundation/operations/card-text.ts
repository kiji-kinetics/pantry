export function moneyText(amountMinor: number, currency: string): string {
  try {
    const format = new Intl.NumberFormat("en", { style: "currency", currency });
    const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
    return format.format(amountMinor / 10 ** digits);
  } catch {
    return `${String(amountMinor)} ${currency}`;
  }
}

const CARD_TEXT_MAX = 400;

export function cardText(text: string): string {
  const characters = [...text];
  return characters.length <= CARD_TEXT_MAX
    ? text
    : `${characters.slice(0, CARD_TEXT_MAX).join("")}…`;
}
