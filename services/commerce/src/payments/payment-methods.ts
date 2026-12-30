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

export const OFFLINE_DEADLINE_GRACE_MS = 60 * 60_000;

export const AWAITING_BUYER_PAYMENT = "awaiting_buyer_payment";

export const PAYMENT_METHOD_CHANGED = "payment_method_changed";

export const PAYMENT_METHOD_REQUIRED = "payment_method_required";

export const PAYMENT_NOT_STARTED = "payment_not_started";

export const PAYMENT_CANCELLED = "payment_cancelled";

export const PAYMENT_EXPIRED = "payment_expired";

export const PAYMENT_AUTHENTICATION_REQUIRED =
  "payment_authentication_required";

export const PAYMENT_AUTHENTICATION_ABANDONED =
  "payment_authentication_abandoned";

export const PAYMENT_START_REFUSED = "payment_start_refused";

export const NOT_PAID_REASONS: ReadonlySet<string> = new Set([
  PAYMENT_METHOD_CHANGED,
  PAYMENT_CANCELLED,
  PAYMENT_START_REFUSED,
  PAYMENT_NOT_STARTED,
  PAYMENT_METHOD_REQUIRED,
  PAYMENT_EXPIRED,
  PAYMENT_AUTHENTICATION_ABANDONED,
]);

export const OFFLINE_PAYMENT_METHODS: ReadonlySet<CommercePaymentMethodV1> =
  new Set(["konbini", "bank_transfer", "pay_easy"]);

function endOfJapanDayMs(atMs: number): number {
  return (
    (Math.floor((atMs + JAPAN_OFFSET_MS) / DAY_MS) + 1) * DAY_MS -
    JAPAN_OFFSET_MS
  );
}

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
