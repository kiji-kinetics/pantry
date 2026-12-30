import type { PaymentStep, WaitingPayment } from "@kiji-kinetics/control-api";

const MAX_WINDOW_MS = 32 * 24 * 60 * 60 * 1000;

export function isPaymentWindow(from: number, to: number): boolean {
  return (
    Number.isSafeInteger(from) &&
    Number.isSafeInteger(to) &&
    from >= 0 &&
    from < to &&
    to - from <= MAX_WINDOW_MS
  );
}

type PaymentRunOutcome =
  "paid_first_try" | "recovered_after_decline" | "not_recovered";

type PaymentsSummary = Readonly<{
  runs: number;
  runsByOutcome: Readonly<Record<PaymentRunOutcome, number>>;
  paid: readonly Readonly<{ currency: string; amountMinor: number }>[];
}>;

export type PaymentsToolRead = Readonly<{
  truncated: boolean;
  summary: PaymentsSummary;
  steps: readonly PaymentStep[];
  waiting: readonly WaitingPayment[];
}>;

export function presentPayments(
  day: Readonly<{
    truncated: boolean;
    steps: readonly PaymentStep[];
    waiting?: readonly WaitingPayment[];
  }>,
): PaymentsToolRead {
  const follows = new Map(
    day.steps.map((step) => [step.paymentAttemptId, step]),
  );
  const rootOf = (step: PaymentStep): string => {
    const parent =
      step.follows === null ? undefined : follows.get(step.follows);
    return parent === undefined ? step.paymentAttemptId : rootOf(parent);
  };
  const outcomes = new Map<string, PaymentRunOutcome>();
  const totals = new Map<string, number>();
  for (const step of day.steps) {
    const root = rootOf(step);
    if (step.state === "paid") {
      outcomes.set(
        root,
        step.follows === null ? "paid_first_try" : "recovered_after_decline",
      );
      totals.set(
        step.amount.currency,
        (totals.get(step.amount.currency) ?? 0) + step.amount.amountMinor,
      );
    } else if (!outcomes.has(root)) outcomes.set(root, "not_recovered");
  }
  const runsByOutcome: Record<PaymentRunOutcome, number> = {
    paid_first_try: 0,
    recovered_after_decline: 0,
    not_recovered: 0,
  };
  for (const outcome of outcomes.values()) runsByOutcome[outcome] += 1;
  return {
    truncated: day.truncated,
    summary: {
      runs: outcomes.size,
      runsByOutcome,
      paid: [...totals].map(([currency, amountMinor]) => ({
        currency,
        amountMinor,
      })),
    },
    steps: day.steps,
    waiting: (day.waiting ?? []).map((waiting) => ({
      paymentAttemptId: waiting.paymentAttemptId,
      method: waiting.method,
      amount: waiting.amount,
      payBy: waiting.payBy,
      lines: waiting.lines,
    })),
  };
}
