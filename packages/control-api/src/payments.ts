import { isRecord } from "@kiji-kinetics/std";

import {
  isFailedPaymentStep,
  type FailedPaymentStep,
} from "./failed-payments.ts";

/**
 * The payments of a window: each card payment that the provider answered, paid
 * or declined. A step has the shape of a failed-payment step, so a decline
 * still shows the later try that followed it. A step shows what the buyer
 * bought and not who they are.
 */

export type PaymentStep = FailedPaymentStep;

/**
 * A konbini voucher or a bank transfer that waits for the buyer's money
 * (Plan 98). It has no order yet: the order is placed when the money comes.
 */
export type WaitingPayment = Readonly<{
  paymentAttemptId: string;
  method: string;
  amount: Readonly<{ amountMinor: number; currency: string }>;
  /** The provider's deadline; null before the first read of the payment. */
  payBy: string | null;
  lines: readonly Readonly<{ title: string | null; quantity: number }>[];
}>;

export type PaymentsDay = Readonly<{
  /** True when the window held more payments than this list shows. */
  truncated: boolean;
  steps: readonly PaymentStep[];
  /** The payments that wait for the buyer now, the oldest deadline first. */
  waiting: readonly WaitingPayment[];
}>;

function isWaitingPayment(value: unknown): value is WaitingPayment {
  return (
    isRecord(value) &&
    typeof value.paymentAttemptId === "string" &&
    typeof value.method === "string" &&
    isRecord(value.amount) &&
    typeof value.amount.amountMinor === "number" &&
    typeof value.amount.currency === "string" &&
    (value.payBy === null || typeof value.payBy === "string") &&
    Array.isArray(value.lines)
  );
}

export function parsePaymentsDay(value: unknown): PaymentsDay {
  if (
    !isRecord(value) ||
    typeof value.truncated !== "boolean" ||
    !Array.isArray(value.steps) ||
    !value.steps.every(isFailedPaymentStep) ||
    !Array.isArray(value.waiting) ||
    !value.waiting.every(isWaitingPayment)
  )
    throw new Error("The payments response is not valid.");
  return {
    truncated: value.truncated,
    steps: value.steps,
    waiting: value.waiting,
  };
}
