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
