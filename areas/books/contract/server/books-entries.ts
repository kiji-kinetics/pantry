import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationPlacementBindings } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { Type, type Static } from "typebox";
import {
  StrictObject,
  literalUnion,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  ledgerDateSchema,
  ledgerLineInputSchema,
  ledgerMonthSchema,
} from "@kiji-kinetics/ledger-contracts";

import {
  BOOKS_ASSET_RULES,
  parseBooksAssetRequest,
  type BooksAssetRequest,
} from "../ui/assets";
import {
  BOOKS_SMALL_AMOUNT_LIMIT,
  parseBooksBillPayRequest,
  type BooksBillPayRequest,
} from "../ui/books-view";
import {
  parseBooksOfficeRuleRequest,
  type BooksOfficeRuleRequest,
} from "../ui/office-rule";
import {
  parseBooksFixedEntryRequest,
  type BooksFixedEntryRequest,
} from "../ui/fixed-entries";
import {
  parseBooksYearCloseRequest,
  type BooksYearCloseRequest,
} from "../ui/year-end";
import type { LedgerEnv } from "./ledger-access";

const ledgerEntryCorrectionSchema = StrictObject({
  bookDate: ledgerDateSchema,
  memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  lines: Type.Array(ledgerLineInputSchema, { minItems: 2, maxItems: 40 }),
  linesText: textLimit(Type.String({ minLength: 1, maxLength: 2000 })),
});
type LedgerEntryCorrection = Static<typeof ledgerEntryCorrectionSchema>;
const parseLedgerEntryCorrection = recordParser(
  ledgerEntryCorrectionSchema,
  "books.entry_correction",
);

export type LedgerEntryReverseDraft = Readonly<{
  entryId: string;
  entryBookDate: string;
  entryMemo: string;
  entryTotalText: string;
  reason: string;
  correction?: LedgerEntryCorrection;
}>;

const ENTRY_ID = /^ent_[0-9a-f]{32}$/u;
const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u;

export function parseLedgerEntryReverseDraft(
  value: unknown,
): LedgerEntryReverseDraft | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const text = (name: string, limit: number) => {
    const field = record[name];
    return typeof field === "string" && field.length <= limit ? field : null;
  };
  const entryId = text("entryId", 64);
  const entryBookDate = text("entryBookDate", 10);
  const entryMemo = text("entryMemo", 200);
  const entryTotalText = text("entryTotalText", 40);
  const reason = text("reason", 200);
  const correction =
    record.correction === undefined
      ? undefined
      : parseLedgerEntryCorrection(record.correction);
  if (correction !== undefined && !correction.ok) return null;
  if (
    entryId === null ||
    !ENTRY_ID.test(entryId) ||
    entryBookDate === null ||
    !DATE.test(entryBookDate) ||
    entryMemo === null ||
    entryTotalText === null ||
    reason === null ||
    Object.keys(record).length !== (correction === undefined ? 5 : 6)
  )
    return null;
  return {
    entryId,
    entryBookDate,
    entryMemo,
    entryTotalText,
    reason,
    ...(correction === undefined ? {} : { correction: correction.value }),
  };
}

export type BooksRoomEnv = OrganisationPlacementBindings &
  Pick<Env, "ORGANISATION">;

export type BooksReceiptLimitDraft = Readonly<{
  receiptPostLimit: number;
  previousLimit: number;
}>;

export function parseBooksReceiptLimitDraft(
  value: unknown,
): BooksReceiptLimitDraft | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const limit = (name: string) => {
    const field = record[name];
    return Number.isInteger(field) &&
      (field as number) >= 0 &&
      (field as number) <= BOOKS_SMALL_AMOUNT_LIMIT
      ? (field as number)
      : null;
  };
  const receiptPostLimit = limit("receiptPostLimit");
  const previousLimit = limit("previousLimit");
  return receiptPostLimit === null ||
    previousLimit === null ||
    Object.keys(record).length !== 2
    ? null
    : { receiptPostLimit, previousLimit };
}

export type BooksOfficeRuleDraft = BooksOfficeRuleRequest &
  Readonly<{ revision: boolean }>;

export function parseBooksOfficeRuleDraft(
  value: unknown,
): BooksOfficeRuleDraft | null {
  if (typeof value !== "object" || value === null) return null;
  const { revision, ...names } = value as Record<string, unknown>;
  const parsed = parseBooksOfficeRuleRequest(names);
  return typeof revision === "boolean" && parsed.ok
    ? { ...parsed.value, revision }
    : null;
}

export type BooksPayoutsDraft = Readonly<{ month: string }>;

const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/u;

export function parseBooksPayoutsDraft(
  value: unknown,
): BooksPayoutsDraft | null {
  if (typeof value !== "object" || value === null) return null;
  const { month, ...rest } = value as Record<string, unknown>;
  return typeof month === "string" &&
    MONTH.test(month) &&
    Object.keys(rest).length === 0
    ? { month }
    : null;
}

export type BooksFixedEntryDraft = BooksFixedEntryRequest;

export function parseBooksFixedEntryDraft(
  value: unknown,
): BooksFixedEntryDraft | null {
  const parsed = parseBooksFixedEntryRequest(value);
  return parsed.ok ? parsed.value : null;
}

const booksAssetChoiceSchema = StrictObject({
  rule: literalUnion(BOOKS_ASSET_RULES),
  firstYear: Type.Integer({ minimum: 0 }),
});

const booksAssetCardSchema = StrictObject({
  className: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  year: ledgerMonthSchema,
  firstYear: Type.Integer({ minimum: 0 }),
  choices: Type.Array(booksAssetChoiceSchema, { minItems: 1, maxItems: 6 }),
});
const parseBooksAssetCard = recordParser(
  booksAssetCardSchema,
  "books.asset_card",
);

export type BooksAssetDraft = Static<typeof booksAssetCardSchema> &
  Readonly<{ request: BooksAssetRequest }>;

export function parseBooksAssetDraft(value: unknown): BooksAssetDraft | null {
  if (typeof value !== "object" || value === null) return null;
  const { request, ...card } = value as Record<string, unknown>;
  const parsedRequest = parseBooksAssetRequest(request);
  const parsedCard = parseBooksAssetCard(card);
  return parsedRequest.ok && parsedCard.ok
    ? { ...parsedCard.value, request: parsedRequest.value }
    : null;
}

export type BooksYearCloseDraft = BooksYearCloseRequest &
  Readonly<{ year: string; lastMonth: string }>;

export function parseBooksYearCloseDraft(
  value: unknown,
): BooksYearCloseDraft | null {
  if (typeof value !== "object" || value === null) return null;
  const { year, lastMonth, ...request } = value as Record<string, unknown>;
  const parsed = parseBooksYearCloseRequest(request);
  return typeof year === "string" &&
    MONTH.test(year) &&
    typeof lastMonth === "string" &&
    MONTH.test(lastMonth) &&
    parsed.ok
    ? { ...parsed.value, year, lastMonth }
    : null;
}

export type BooksBillPayDraft = BooksBillPayRequest &
  Readonly<{ supplierName: string; total: number }>;

export function parseBooksBillPayDraft(
  value: unknown,
): BooksBillPayDraft | null {
  if (typeof value !== "object" || value === null) return null;
  const { supplierName, total, ...request } = value as Record<string, unknown>;
  const parsed = parseBooksBillPayRequest(request);
  return parsed.ok &&
    typeof supplierName === "string" &&
    supplierName.length > 0 &&
    supplierName.length <= 120 &&
    Number.isSafeInteger(total) &&
    (total as number) > 0
    ? { ...parsed.value, supplierName, total: total as number }
    : null;
}

export type BooksPortScope = Readonly<{
  env: LedgerEnv & BooksRoomEnv;
  db: OrganisationDatabase;
  organisationId: OrganisationId;
}>;

export type BooksEntriesPort = Readonly<{
  reverseEntry: (
    input: BooksPortScope &
      Readonly<{
        userId: string;
        entryId: string;
        memo: string;
        requestKey: string;
        correction?: LedgerEntryCorrection;
      }>,
  ) => Promise<Result<true, string>>;
  setReceiptPostLimit: (
    input: BooksPortScope & Readonly<{ receiptPostLimit: number }>,
  ) => Promise<Result<true, string>>;
  adoptOfficeRule: (
    input: BooksPortScope &
      Readonly<{
        userId: string;
        request: BooksOfficeRuleRequest;
        confirmedAt: number;
      }>,
  ) => Promise<Result<true, string>>;
  postPayouts: (
    input: Omit<BooksPortScope, "env"> &
      Readonly<{ env: Env; userId: string; month: string }>,
  ) => Promise<Result<true, string>>;
  addFixedEntry: (
    input: BooksPortScope &
      Readonly<{
        userId: string;
        requestKey: string;
        request: BooksFixedEntryRequest;
      }>,
  ) => Promise<Result<true, string>>;
  addAsset: (
    input: BooksPortScope &
      Readonly<{
        userId: string;
        requestKey: string;
        request: BooksAssetRequest;
      }>,
  ) => Promise<Result<true, string>>;
  closeYear: (
    input: BooksPortScope &
      Readonly<{
        userId: string;
        year: string;
        request: BooksYearCloseRequest;
      }>,
  ) => Promise<Result<true, string>>;
  payBills: (
    input: BooksPortScope &
      Readonly<{
        userId: string;
        requestKey: string;
        request: BooksBillPayRequest;
      }>,
  ) => Promise<Result<true, string>>;
}>;

export const booksEntries = definePort<BooksEntriesPort>("books_entries");
