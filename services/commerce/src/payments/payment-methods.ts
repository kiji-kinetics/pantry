// The online payment methods that Commerce runs (Plan 98): which ones the
// buyer pays later at a store or a bank, what the provider needs to start
// each one, and how many whole days an offline payment may wait.
import type { CommerceBuyerPayerV1 } from "@purin-labs/commerce-client";
import type { CommercePaymentMethodV1 } from "@purin-labs/commerce-contracts";

const DAY_MS = 86_400_000;
const JAPAN_OFFSET_MS = 9 * 3_600_000;

/**
 * The methods that the buyer pays days later. The checkout keeps its holds
 * until the provider's deadline, and the provider refunds them only by hand.
 */
export const OFFLINE_PAYMENT_METHODS: ReadonlySet<CommercePaymentMethodV1> =
  new Set(["konbini", "bank_transfer", "pay_easy"]);

type PayerField = keyof CommerceBuyerPayerV1;

const FULL_NAME: readonly PayerField[] = [
  "familyName",
  "givenName",
  "familyNameKana",
  "givenNameKana",
  "email",
  "phone",
];

/** What the provider needs before it starts each method. */
const PAYER_FIELDS: Readonly<
  Record<CommercePaymentMethodV1, readonly PayerField[]>
> = {
  card: [],
  konbini: ["konbiniStore", "email"],
  bank_transfer: FULL_NAME,
  pay_easy: FULL_NAME,
  paypay: [],
  rakuten_pay: [],
  merpay: [],
  au_pay: [],
  d_barai: [],
  paidy: ["familyName", "givenName", "email"],
};

/** The first payer field that a method needs and the buyer did not give. */
export function missingPayerField(
  method: CommercePaymentMethodV1,
  payer: CommerceBuyerPayerV1 | undefined,
): PayerField | undefined {
  return PAYER_FIELDS[method].find(
    (field) => payer?.[field] === undefined || payer[field].trim() === "",
  );
}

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
