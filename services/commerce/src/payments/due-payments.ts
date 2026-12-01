// When an online payment that Commerce runs is read again by the merchant's
// alarm (Refactor 15 and Plan 98).
import type { CheckoutPaymentAttempt } from "@purin-labs/commerce-contracts";

import { providerRetryAt } from "./provider.ts";

type PaymentAttemptLifecycle = CheckoutPaymentAttempt["lifecycle"];

/**
 * A provider that gives no answer to the end of a due payment, or that refuses
 * it, holds the stock no longer than this. Money that comes later is a staff
 * item.
 */
export const END_ABANDONED_MS = 24 * 3_600_000;

// A captured attempt is due at once: only its placement is left. An open
// attempt is due when its quote expires, and a slow or lost answer not
// before its `reconcileAfter`.
export function paymentAttemptDueAt(
  lifecycle: PaymentAttemptLifecycle,
  quoteExpiresAt: string,
): string {
  switch (lifecycle.state) {
    case "captured":
      return new Date(0).toISOString();
    case "processing":
    case "indeterminate":
      return new Date(
        Math.max(
          Date.parse(quoteExpiresAt),
          Date.parse(lifecycle.reconcileAfter),
        ),
      ).toISOString();
    case "pending":
    case "declined":
      return new Date(Date.parse(quoteExpiresAt)).toISOString();
  }
}

/**
 * Since when the payment is due, or null when it is not due now. A lost answer
 * moves its next read, and not this time: a voucher is due days after its
 * quote.
 */
export function paymentDueSince(
  lifecycle: PaymentAttemptLifecycle,
  quoteExpiresAt: string,
  now: string,
): string | null {
  const dueAt = paymentAttemptDueAt(lifecycle, quoteExpiresAt);
  if (Date.parse(dueAt) > Date.parse(now)) return null;
  return (
    (lifecycle.state === "indeterminate" ? lifecycle.dueSince : undefined) ??
    dueAt
  );
}

/** The reason of a due payment whose end got no answer. */
export const END_UNANSWERED = "payment_end_unanswered";

/** Whether the provider was asked before to end the payment, with no answer. */
export function endWasAsked(lifecycle: PaymentAttemptLifecycle): boolean {
  return (
    lifecycle.state === "indeterminate" && lifecycle.endAskedAt !== undefined
  );
}

/**
 * What the record keeps of a payment while answers are lost: since when it is
 * due, and when its end first got no answer. A lost read changes neither.
 */
export function lostAnswerTimes(
  lifecycle: PaymentAttemptLifecycle,
  quoteExpiresAt: string,
  reasonCode: string,
  now: string,
): Readonly<{ dueSince?: string; endAskedAt?: string }> {
  const dueSince = paymentDueSince(lifecycle, quoteExpiresAt, now);
  const endAskedAt =
    (lifecycle.state === "indeterminate" ? lifecycle.endAskedAt : undefined) ??
    (reasonCode === END_UNANSWERED ? now : undefined);
  return {
    ...(dueSince === null ? {} : { dueSince }),
    ...(endAskedAt === undefined ? {} : { endAskedAt }),
  };
}

/**
 * When a due payment without an answer is asked again: after a minute, and
 * then each wait is as long as all the time since it was due, up to a day. A
 * provider that is away for long costs a few calls, and not one each minute.
 */
export function dueRetryAt(dueSince: string, now: string): string {
  const waited = Date.parse(now) - Date.parse(dueSince);
  const left = END_ABANDONED_MS - waited;
  const next =
    Date.parse(now) + (left > 0 ? Math.min(waited, left) : END_ABANDONED_MS);
  return new Date(
    Math.max(next, Date.parse(providerRetryAt(now))),
  ).toISOString();
}
