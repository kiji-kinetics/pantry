import React from "react";
import type {
  PaymentStep as Payment,
  WaitingPayment,
} from "@kiji-kinetics/control-api";
import { paymentMethodLabel } from "@kiji-kinetics/control-api/portal/payment-accounts";

import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import {
  nowIn,
  periodWords,
  TimeLanesNote,
  usePeriod,
  usePeriodRead,
  WorkList,
  WorkRows,
  type PeriodWindow,
  type WorkListRow,
} from "@kiji-kinetics/ui/index";
import { PaymentLanes, type PaymentStep } from "./payment-lanes";
import { readPayments } from "./requests";
import "./styles.css";

/**
 * The Payments page: the shop's card payments of a day, a week or a month, paid
 * and declined, and whether a declined buyer paid on a later try. A day with no
 * payment opens the week, and an empty week opens the month.
 */
export function PaymentsRoute(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const control = usePeriod();
  const reader = React.useCallback(
    (window: PeriodWindow, signal: AbortSignal) =>
      readPayments(organisationId, window, signal),
    [organisationId],
  );
  const read = usePeriodRead(control, reader, {
    record: `payments:${organisationId}`,
    loading: "Loading the payments",
    failed: "The payments could not be read.",
    empty: (day) => day.steps.length === 0,
  });
  const taken = takenWords(read.value?.steps ?? []);
  const waiting = read.value?.waiting ?? [];
  return (
    <section className="payments-page" aria-label="Payments">
      {waiting.length === 0 ? null : (
        <WorkList title="Waiting for the buyer" empty="">
          <WorkRows
            kind="Voucher"
            name="The payments that wait"
            content={{ kind: "ready", rows: waiting.map(waitingRow) }}
          />
        </WorkList>
      )}
      <PaymentLanes
        control={control}
        now={nowIn(control.period, Date.now())}
        steps={(read.value?.steps ?? []).map(paymentStep)}
        {...(taken === undefined ? {} : { taken })}
        status={read.status}
        notes={
          read.value?.truncated === true ? (
            <TimeLanesNote>
              The view shows the most recent payments{" "}
              {periodWords(control.period)}. There are more.
            </TimeLanesNote>
          ) : null
        }
      />
    </section>
  );
}

/** What the paid steps took, one amount for each currency; undefined when none. */
function takenWords(steps: readonly Payment[]): string | undefined {
  const totals = new Map<string, number>();
  for (const step of steps)
    if (step.state === "paid")
      totals.set(
        step.amount.currency,
        (totals.get(step.amount.currency) ?? 0) + step.amount.amountMinor,
      );
  return totals.size === 0
    ? undefined
    : [...totals]
        .map(([currency, minor]) => formatMoneyMinor(minor, currency))
        .join(" + ");
}

/**
 * A voucher or a bank transfer that the buyer has not paid yet. Its order is
 * placed when the money comes; after the deadline the stock goes back.
 */
function waitingRow(payment: WaitingPayment): WorkListRow {
  return {
    id: payment.paymentAttemptId,
    kind: paymentMethodLabel(payment.method),
    title: boughtLabel(payment),
    note:
      payment.payBy === null
        ? "The deadline shows after the provider's first answer"
        : `Pay by ${new Date(payment.payBy).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`,
    amount: formatMoneyMinor(
      payment.amount.amountMinor,
      payment.amount.currency,
    ),
    quiet: false,
    action: null,
    problem: null,
  };
}

function paymentStep(step: Payment): PaymentStep {
  return {
    stepId: step.paymentAttemptId,
    bought:
      step.method === undefined
        ? boughtLabel(step)
        : `${boughtLabel(step)} · ${paymentMethodLabel(step.method)}`,
    channel: step.channel,
    amount: formatMoneyMinor(step.amount.amountMinor, step.amount.currency),
    at: Date.parse(step.at),
    state: step.state,
    reason: step.reasonCode === null ? null : reasonWords(step.reasonCode),
    orderCode: step.orderCode,
    follows: step.follows,
  };
}

function boughtLabel(step: Pick<Payment, "lines">): string {
  const first = step.lines[0];
  if (first === undefined) return "Payment";
  const title = first.title ?? "Item";
  const more = step.lines.length - 1;
  return more === 0
    ? `${title} × ${String(first.quantity)}`
    : `${title} + ${String(more)} more`;
}

/** The reason codes that the payment providers give, in words. */
function reasonWords(code: string): string {
  switch (code) {
    case "payment_method_required":
      return "the card was refused";
    case "payment_declined":
    case "card_declined":
      return "the bank declined the card";
    case "payment_cancelled":
      return "the payment was cancelled";
    case "payment_start_refused":
      return "the provider refused to start the payment";
    case "payment_method_changed":
      return "the buyer chose another way to pay";
    case "payment_expired":
      return "nobody paid in time";
    default:
      return "the provider gave no other reason";
  }
}
