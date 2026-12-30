import {
  isGiftCardCode,
  normalizeGiftCardCode as normalizeGiftCardCodeText,
  parseCommerceStoredValueAccountsV1,
} from "@kiji-kinetics/commerce-contracts/records/api-stored-value";

import type { CommerceEngineTimestamp } from "./commerce-resources.ts";
import { requireString } from "./wire-readers.ts";
import {
  parseCreditCommerceStoreCreditV1 as parseCreditCommerceStoreCreditV1Record,
  parseDisableCommerceStoredValueAccountV1 as parseDisableCommerceStoredValueAccountV1Record,
  parseIssueCommerceGiftCardV1 as parseIssueCommerceGiftCardV1Record,
  parseCommerceGiftCardBalanceV1 as parseCommerceGiftCardBalanceV1Record,
  parseCommerceStoredValueLiabilityV1 as parseCommerceStoredValueLiabilityV1Record,
} from "@kiji-kinetics/commerce-contracts/records/api-stored-value";
import { decodeRecord } from "./entity-plane/record-decoding.ts";

type Money = Readonly<{ amountMinor: number; currency: string }>;

export type CommerceStoredValueKindV1 = "gift_card" | "store_credit";

export type CommerceStoredValueAccountV1 = Readonly<{
  id: string;
  revision: number;
  kind: CommerceStoredValueKindV1;
  lastCharacters: string | null;
  customerId: string | null;
  balance: Money;
  credited: Money;
  status: "active" | "disabled";
  expiresAt: CommerceEngineTimestamp | null;
  note: string | null;
  createdAt: CommerceEngineTimestamp;
  occurredAt: CommerceEngineTimestamp;
}>;

type StoredValueCommandBase = Readonly<{
  merchantId: string;
  idempotencyKey: string;
  requestedAt: CommerceEngineTimestamp;
}>;

export type IssueCommerceGiftCardV1 = StoredValueCommandBase &
  Readonly<{
    schemaVersion: "commerce.issue-gift-card.v1";
    accountId: string;
    code: string;
    amount: Money;
    expiresAt: CommerceEngineTimestamp | null;
    note: string | null;
  }>;

export type CreditCommerceStoreCreditV1 = StoredValueCommandBase &
  Readonly<{
    schemaVersion: "commerce.credit-store-credit.v1";
    customerId: string;
    amount: Money;
    note: string | null;
  }>;

export type DisableCommerceStoredValueAccountV1 = StoredValueCommandBase &
  Readonly<{
    schemaVersion: "commerce.disable-stored-value-account.v1";
    accountId: string;
    expectedRevision: number;
  }>;

export type CommerceStoredValueCommandV1 =
  | IssueCommerceGiftCardV1
  | CreditCommerceStoreCreditV1
  | DisableCommerceStoredValueAccountV1;

export type CommerceGiftCardBalanceV1 = Readonly<{
  schemaVersion: "commerce.gift-card-balance.v1";
  lastCharacters: string;
  balance: Money;
  status: "active" | "disabled" | "expired";
  expiresAt: CommerceEngineTimestamp | null;
}>;

export type CommerceStoredValueLiabilityV1 = Readonly<{
  schemaVersion: "commerce.stored-value-liability.v1";
  at: CommerceEngineTimestamp;
  currencies: readonly Readonly<{
    currency: string;
    giftCards: Money;
    storeCredit: Money;
    accounts: number;
  }>[];
}>;

const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function generateGiftCardCode(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const characters = [...bytes].map(
    (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length],
  );
  return [0, 4, 8, 12]
    .map((start) => characters.slice(start, start + 4).join(""))
    .join("-");
}

export function normalizeGiftCardCode(value: unknown, field: string): string {
  const code = requireString(value, field);
  if (!isGiftCardCode(code))
    throw new Error(`${field} must be 8 to 32 letters or digits`);
  return normalizeGiftCardCodeText(code);
}

export function parseIssueGiftCardCommand(
  value: unknown,
): IssueCommerceGiftCardV1 {
  return decodeRecord(parseIssueCommerceGiftCardV1Record, value);
}

export function parseCreditStoreCreditCommand(
  value: unknown,
): CreditCommerceStoreCreditV1 {
  return decodeRecord(parseCreditCommerceStoreCreditV1Record, value);
}

export function parseDisableStoredValueAccountCommand(
  value: unknown,
): DisableCommerceStoredValueAccountV1 {
  return decodeRecord(parseDisableCommerceStoredValueAccountV1Record, value);
}

export function parseStoredValueAccounts(
  value: unknown,
): readonly CommerceStoredValueAccountV1[] {
  return decodeRecord(parseCommerceStoredValueAccountsV1, value);
}

export function parseGiftCardBalance(
  value: unknown,
): CommerceGiftCardBalanceV1 {
  return decodeRecord(parseCommerceGiftCardBalanceV1Record, value);
}

export function parseStoredValueLiability(
  value: unknown,
): CommerceStoredValueLiabilityV1 {
  return decodeRecord(parseCommerceStoredValueLiabilityV1Record, value);
}
