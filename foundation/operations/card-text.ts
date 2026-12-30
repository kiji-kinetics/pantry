/** An amount of money on a card, the same text in each language: "¥1,200". */
export function moneyText(amountMinor: number, currency: string): string {
  try {
    const format = new Intl.NumberFormat("en", { style: "currency", currency });
    const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
    return format.format(amountMinor / 10 ** digits);
  } catch {
    return `${String(amountMinor)} ${currency}`;
  }
}

/** The most characters of one text of a person on a card. */
const CARD_TEXT_MAX = 400;

/** A long text of a person, cut for a card. The record holds the whole text. */
export function cardText(text: string): string {
  const characters = [...text];
  return characters.length <= CARD_TEXT_MAX
    ? text
    : `${characters.slice(0, CARD_TEXT_MAX).join("")}…`;
}
