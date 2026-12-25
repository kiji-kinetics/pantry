/** An amount as a card shows it: "¥1,200". */
export function moneyText(amountMinor: number, currency = "JPY"): string {
  const format = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  });
  const digits = format.resolvedOptions().maximumFractionDigits ?? 0;
  return format.format(amountMinor / 10 ** digits);
}
