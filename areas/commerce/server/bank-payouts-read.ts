import type { BankPayout, BankPayoutsWindow } from "@kiji-kinetics/control-api";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The longest local month, in calendar days and with one day to spare. */
const MAX_WINDOW_DAYS = 32;

function dayStart(day: string | null): number | null {
  if (day === null || !/^\d{4}-\d{2}-\d{2}$/u.test(day)) return null;
  const at = Date.parse(`${day}T00:00:00.000Z`);
  return Number.isNaN(at) ? null : at;
}

/**
 * The window of a bank payouts read: two calendar days as `YYYY-MM-DD`, the
 * start first, and 32 days at most. Null when the days are not such a window.
 */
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

type Money = Readonly<{ currency: string; amountMinor: number }>;

export type BankPayoutsToolRead = BankPayoutsWindow &
  Readonly<{
    summary: Readonly<{
      /** The money that the providers sent and that has not arrived. */
      onItsWay: readonly Money[];
      /** The money that arrived at the bank. */
      arrived: readonly Money[];
    }>;
  }>;

function totals(
  payouts: readonly BankPayout[],
  status: BankPayout["status"],
): readonly Money[] {
  const byCurrency = new Map<string, number>();
  for (const payout of payouts) {
    if (payout.status !== status) continue;
    byCurrency.set(
      payout.amount.currency,
      (byCurrency.get(payout.amount.currency) ?? 0) + payout.amount.amountMinor,
    );
  }
  return [...byCurrency].map(([currency, amountMinor]) => ({
    currency,
    amountMinor,
  }));
}

/** The payouts of a window as the Payouts page shows them, with the totals. */
export function presentBankPayouts(
  window: BankPayoutsWindow,
): BankPayoutsToolRead {
  return {
    ...window,
    summary: {
      onItsWay: totals(window.payouts, "on_its_way"),
      arrived: totals(window.payouts, "arrived"),
    },
  };
}
