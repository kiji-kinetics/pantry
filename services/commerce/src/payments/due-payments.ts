// When an online payment that Commerce runs is read again by the merchant's
// alarm (Refactor 15 and Plan 98).
import type { CheckoutPaymentAttempt } from "@kiji-kinetics/commerce-contracts";

import { AWAITING_BUYER_PAYMENT } from "./payment-methods.ts";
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

/** The times that an open attempt keeps while it is due. */
function keptTimes(
  lifecycle: PaymentAttemptLifecycle,
): Readonly<{ dueSince?: string; endAskedAt?: string }> {
  return lifecycle.state === "processing" || lifecycle.state === "indeterminate"
    ? lifecycle
    : {};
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
  return Date.parse(dueAt) > Date.parse(now)
    ? null
    : (keptTimes(lifecycle).dueSince ?? dueAt);
}

/** Whether the payment is due, and its provider keeps it open. */
export function isDuePayment(lifecycle: PaymentAttemptLifecycle): boolean {
  return keptTimes(lifecycle).dueSince !== undefined;
}

/** The reason of a due payment that the provider did not end. */
export const END_UNANSWERED = "payment_end_unanswered";

/** Whether the provider was asked before to end the payment, and did not. */
export function endWasAsked(lifecycle: PaymentAttemptLifecycle): boolean {
  return keptTimes(lifecycle).endAskedAt !== undefined;
}

/**
 * What the record keeps of a payment that stays open: since when it is due,
 * and when the provider first did not end it. Neither a lost read nor a slow
 * answer changes them. A voucher that waits for the buyer is not due, and its
 * deadline starts both again.
 */
export function dueTimes(
  lifecycle: PaymentAttemptLifecycle,
  quoteExpiresAt: string,
  reasonCode: string,
  now: string,
): Readonly<{ dueSince?: string; endAskedAt?: string }> {
  if (reasonCode === AWAITING_BUYER_PAYMENT) return {};
  const dueSince = paymentDueSince(lifecycle, quoteExpiresAt, now);
  const endAskedAt =
    keptTimes(lifecycle).endAskedAt ??
    (reasonCode === END_UNANSWERED ? now : undefined);
  return {
    ...(dueSince === null ? {} : { dueSince }),
    ...(endAskedAt === undefined ? {} : { endAskedAt }),
  };
}

/**
 * Square tells Commerce nothing when a payment changes, so on the first day a
 * wait for it is not longer than this.
 */
const SQUARE_WAIT_MS = 5 * 60_000;

/**
 * When a due payment without a final answer is asked again: after a minute, and
 * then each wait is as long as all the time since it was due, up to a day. A
 * provider that is away for long costs a few calls, and not one each minute.
 */
export function dueRetryAt(
  dueSince: string,
  now: string,
  provider: CheckoutPaymentAttempt["binding"]["paymentBinding"]["provider"],
): string {
  const waited = Date.parse(now) - Date.parse(dueSince);
  const left = END_ABANDONED_MS - waited;
  const longest =
    provider === "square_online" ? SQUARE_WAIT_MS : END_ABANDONED_MS;
  const wait = left > 0 ? Math.min(waited, left, longest) : END_ABANDONED_MS;
  return new Date(
    Math.max(Date.parse(now) + wait, Date.parse(providerRetryAt(now))),
  ).toISOString();
}
