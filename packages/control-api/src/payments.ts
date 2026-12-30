import { isRecord } from "@kiji-kinetics/std";

import {
  isFailedPaymentStep,
  type FailedPaymentStep,
} from "./failed-payments.ts";

export type PaymentStep = FailedPaymentStep;

export type WaitingPayment = Readonly<{
  paymentAttemptId: string;
  method: string;
  amount: Readonly<{ amountMinor: number; currency: string }>;
  payBy: string | null;
  lines: readonly Readonly<{ title: string | null; quantity: number }>[];
}>;

export type PaymentsDay = Readonly<{
  truncated: boolean;
  steps: readonly PaymentStep[];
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
