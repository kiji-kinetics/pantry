import type { CheckoutPaymentAttempt } from "@kiji-kinetics/commerce-contracts";

import { AWAITING_BUYER_PAYMENT } from "./payment-methods.ts";
import { providerRetryAt } from "./provider.ts";

type PaymentAttemptLifecycle = CheckoutPaymentAttempt["lifecycle"];

export const END_ABANDONED_MS = 24 * 3_600_000;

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

function keptTimes(
  lifecycle: PaymentAttemptLifecycle,
): Readonly<{ dueSince?: string; endAskedAt?: string }> {
  return lifecycle.state === "processing" || lifecycle.state === "indeterminate"
    ? lifecycle
    : {};
}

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

export function isDuePayment(lifecycle: PaymentAttemptLifecycle): boolean {
  return keptTimes(lifecycle).dueSince !== undefined;
}

export const END_UNANSWERED = "payment_end_unanswered";

export function endWasAsked(lifecycle: PaymentAttemptLifecycle): boolean {
  return keptTimes(lifecycle).endAskedAt !== undefined;
}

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

const SQUARE_WAIT_MS = 5 * 60_000;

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
