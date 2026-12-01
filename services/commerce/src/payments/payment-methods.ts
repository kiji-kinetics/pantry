// The online payment methods that Commerce runs (Plan 98): which ones the
// buyer pays later at a store or a bank, which ones a checkout offers, and
// how many whole days an offline payment may wait. What the provider needs
// to start each one is `COMMERCE_PAYER_FIELDS` of the contracts, which a
// storefront reads too.
import {
  paymentBindingMethods,
  paymentPolicyBindingId,
  paymentPolicyBindingIds,
  type CheckoutProfileConfiguration,
  type CommercePaymentMethodV1,
  type OnlinePaymentBinding,
} from "@kiji-kinetics/commerce-contracts";
import { COMMERCE_PAYMENT_METHODS } from "@kiji-kinetics/commerce-contracts/records/payment-bindings";

const DAY_MS = 86_400_000;
const JAPAN_OFFSET_MS = 9 * 3_600_000;

/**
 * How long after its deadline an unpaid voucher or bank transfer is read
 * again and declined: KOMOJU marks it expired at the deadline.
 */
export const OFFLINE_DEADLINE_GRACE_MS = 60 * 60_000;

/** The reason of an attempt that waits for the buyer's money. */
export const AWAITING_BUYER_PAYMENT = "awaiting_buyer_payment";

/** The reason of an attempt that the buyer ended to pay another way. */
export const PAYMENT_METHOD_CHANGED = "payment_method_changed";

/** The provider waits for a card: none was charged, or the card was refused. */
export const PAYMENT_METHOD_REQUIRED = "payment_method_required";

/** The provider has no payment, and nobody has the secret or the codes of one. */
export const PAYMENT_NOT_STARTED = "payment_not_started";

/** The provider shows that its payment was cancelled. */
export const PAYMENT_CANCELLED = "payment_cancelled";

/** The deadline of the provider's payment passed. */
export const PAYMENT_EXPIRED = "payment_expired";

/** The buyer's bank, or the buyer's app, asks the buyer. */
export const PAYMENT_AUTHENTICATION_REQUIRED =
  "payment_authentication_required";

/** The buyer left the bank's check of the card. */
export const PAYMENT_AUTHENTICATION_ABANDONED =
  "payment_authentication_abandoned";

/** The provider refused to make the payment, so it has nothing to pay. */
export const PAYMENT_START_REFUSED = "payment_start_refused";

/**
 * The reasons of a payment that no provider declined: the buyer reads that the
 * order expired.
 */
export const NOT_PAID_REASONS: ReadonlySet<string> = new Set([
  PAYMENT_METHOD_CHANGED,
  PAYMENT_CANCELLED,
  PAYMENT_START_REFUSED,
  PAYMENT_NOT_STARTED,
  PAYMENT_METHOD_REQUIRED,
  PAYMENT_EXPIRED,
  PAYMENT_AUTHENTICATION_ABANDONED,
]);

/**
 * The methods that the buyer pays days later. The checkout keeps its holds
 * until the provider's deadline, and the provider refunds them only by hand.
 */
export const OFFLINE_PAYMENT_METHODS: ReadonlySet<CommercePaymentMethodV1> =
  new Set(["konbini", "bank_transfer", "pay_easy"]);

/** The end, as a time, of the day in Japan that `atMs` falls in. */
function endOfJapanDayMs(atMs: number): number {
  return (
    (Math.floor((atMs + JAPAN_OFFSET_MS) / DAY_MS) + 1) * DAY_MS -
    JAPAN_OFFSET_MS
  );
}

/**
 * The whole days that an offline payment may wait: the account's own limit,
 * and never past `latestPayBy` (a pickup's ready time). KOMOJU can end a
 * voucher of n days at the end of the day in Japan n days later, so the days
 * count from the end of today in Japan. Below one, the method cannot be
 * offered.
 */
export function offlinePaymentDays(
  accountDays: number,
  latestPayBy: string | null,
  now: string,
): number {
  if (latestPayBy === null) return accountDays;
  return Math.min(
    accountDays,
    Math.floor(
      (Date.parse(latestPayBy) - endOfJapanDayMs(Date.parse(now))) / DAY_MS,
    ),
  );
}

/**
 * Whether an offline method can wait at least one day before the promise of
 * the order; the engine refuses it before any call to the provider.
 */
export function offlineMethodFitsPromise(
  method: CommercePaymentMethodV1,
  latestPayBy: string | null,
  now: string,
): boolean {
  return (
    !OFFLINE_PAYMENT_METHODS.has(method) ||
    offlinePaymentDays(Number.MAX_SAFE_INTEGER, latestPayBy, now) >= 1
  );
}

/**
 * The methods that a buyer can pay with now (Plan 98): each method that the
 * profile sends to a binding that can charge and takes the method, in the
 * order of the method list. An offline method that cannot be due before the
 * promise is left out, as the payment would refuse it.
 */
export async function offeredPaymentMethods(
  policy: CheckoutProfileConfiguration["paymentPolicy"],
  binding: (bindingId: string) => Promise<OnlinePaymentBinding | null>,
  latestPayBy: string | null,
  now: string,
): Promise<readonly CommercePaymentMethodV1[]> {
  const offered = new Set<CommercePaymentMethodV1>();
  for (const bindingId of paymentPolicyBindingIds(policy)) {
    const found = await binding(bindingId);
    if (found === null) continue;
    for (const method of paymentBindingMethods(found))
      if (
        paymentPolicyBindingId(policy, method) === bindingId &&
        offlineMethodFitsPromise(method, latestPayBy, now)
      )
        offered.add(method);
  }
  return COMMERCE_PAYMENT_METHODS.filter((method) => offered.has(method));
}
