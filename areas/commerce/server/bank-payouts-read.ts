import type { BankPayout } from "@kiji-kinetics/control-api";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_WINDOW_DAYS = 32;

function dayStart(day: string | null): number | null {
  if (day === null || !/^\d{4}-\d{2}-\d{2}$/u.test(day)) return null;
  const at = Date.parse(`${day}T00:00:00.000Z`);
  return Number.isNaN(at) ? null : at;
}

export function bankPayoutWindow(
  start: string | null,
  end: string | null,
): Readonly<{ start: string; end: string }> | null {
  const from = dayStart(start);
  const to = dayStart(end);
  return start === null ||
    end === null ||
    from === null ||
    to === null ||
    from >= to ||
    to - from > MAX_WINDOW_DAYS * DAY_MS
    ? null
    : { start, end };
}

export function bankPayoutTotals(
  payouts: readonly BankPayout[],
  status: BankPayout["status"],
) {
  const byCurrency = new Map<string, number>();
  for (const { status: its, amount } of payouts)
    if (its === status)
      byCurrency.set(
        amount.currency,
        (byCurrency.get(amount.currency) ?? 0) + amount.amountMinor,
      );
  return [...byCurrency].map(([currency, amountMinor]) => ({
    currency,
    amountMinor,
  }));
}
