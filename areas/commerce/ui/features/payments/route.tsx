import React from "react";
import type {
  PaymentStep as Payment,
  WaitingPayment,
} from "@kiji-kinetics/control-api";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { paymentMethodName } from "../payment-accounts/method-names";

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
import { PAYMENT_MESSAGES, type PaymentText } from "./payment-messages";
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
  const messages = useMessages(PAYMENT_MESSAGES);
  const control = usePeriod();
  const reader = React.useCallback(
    (window: PeriodWindow, signal: AbortSignal) =>
      readPayments(organisationId, window, signal),
    [organisationId],
  );
  const read = usePeriodRead(control, reader, {
    record: `payments:${organisationId}`,
    loading: messages.loading,
    failed: messages.failed,
    empty: (day) => day.steps.length === 0,
  });
  const taken = takenWords(read.value?.steps ?? []);
  const waiting = read.value?.waiting ?? [];
  return (
    <section className="payments-page" aria-label={messages.page}>
      {waiting.length === 0 ? null : (
        <WorkList title={messages.waiting.title} empty="">
          <WorkRows
            kind={messages.waiting.kind}
            name={messages.waiting.name}
            content={{
              kind: "ready",
              rows: waiting.map((payment) => waitingRow(payment, messages)),
            }}
          />
        </WorkList>
      )}
      <PaymentLanes
        control={control}
        now={nowIn(control.period, Date.now())}
        steps={(read.value?.steps ?? []).map((step) =>
          paymentStep(step, messages),
        )}
        {...(taken === undefined ? {} : { taken })}
        status={read.status}
        notes={
          read.value?.truncated === true ? (
            <TimeLanesNote>
              {messages.truncated(periodWords(control.period))}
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
function waitingRow(
  payment: WaitingPayment,
  messages: PaymentText,
): WorkListRow {
  return {
    id: payment.paymentAttemptId,
    kind: paymentMethodName(payment.method),
    title: boughtLabel(payment, messages),
    note:
      payment.payBy === null
        ? messages.waiting.noDeadline
        : messages.waiting.payBy(
            new Date(payment.payBy).toLocaleString(portalLocale(), {
              dateStyle: "medium",
              timeStyle: "short",
            }),
          ),
    amount: formatMoneyMinor(
      payment.amount.amountMinor,
      payment.amount.currency,
    ),
    quiet: false,
    action: null,
    problem: null,
  };
}

function paymentStep(step: Payment, messages: PaymentText): PaymentStep {
  return {
    stepId: step.paymentAttemptId,
    bought:
      step.method === undefined
        ? boughtLabel(step, messages)
        : `${boughtLabel(step, messages)} · ${paymentMethodName(step.method)}`,
    channel: step.channel,
    amount: formatMoneyMinor(step.amount.amountMinor, step.amount.currency),
    at: Date.parse(step.at),
    state: step.state,
    reason:
      step.reasonCode === null ? null : reasonWords(step.reasonCode, messages),
    orderCode: step.orderCode,
    follows: step.follows,
  };
}

function boughtLabel(
  step: Pick<Payment, "lines">,
  messages: PaymentText,
): string {
  const words = messages.bought;
  const first = step.lines[0];
  if (first === undefined) return words.payment;
  const title = first.title ?? words.item;
  const more = step.lines.length - 1;
  return more === 0
    ? words.one(title, first.quantity)
    : words.more(title, more);
}

/** The reason codes that the payment providers give, in words. */
function reasonWords(code: string, messages: PaymentText): string {
  return Object.hasOwn(messages.reasons, code)
    ? messages.reasons[code as keyof PaymentText["reasons"]]
    : messages.otherReason;
}
