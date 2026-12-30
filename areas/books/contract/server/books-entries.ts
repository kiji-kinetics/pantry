// The changes of the books that the chat agent proposes and a person confirms
// on a card (Plan 110): the reversal or the correction of a ledger entry, and
// a setting of the books. The draft carries what the card shows; the Worker
// wires the port to Books, and the confirmation of the draft calls it.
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

/**
 * The corrected entry of a correction: after the reversal of the entry, it
 * replaces the entry, as "Save changes" on the Books page does.
 */
const ledgerEntryCorrectionSchema = StrictObject({
  bookDate: ledgerDateSchema,
  memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  lines: Type.Array(ledgerLineInputSchema, { minItems: 2, maxItems: 40 }),
  /** The lines in words, for the card. */
  linesText: textLimit(Type.String({ minLength: 1, maxLength: 2000 })),
});
type LedgerEntryCorrection = Static<typeof ledgerEntryCorrectionSchema>;
const parseLedgerEntryCorrection = recordParser(
  ledgerEntryCorrectionSchema,
  "books.entry_correction",
);

/**
 * A reversal that the agent staged for an admin or the owner to confirm. With
 * a correction, the confirmation also posts the corrected entry.
 */
export type LedgerEntryReverseDraft = Readonly<{
  entryId: string;
  /** The book date, the memo and the total of the entry, for the card. */
  entryBookDate: string;
  entryMemo: string;
  entryTotalText: string;
  /** Why the entry is reversed, from the person's message. */
  reason: string;
  correction?: LedgerEntryCorrection;
}>;

const ENTRY_ID = /^ent_[0-9a-f]{32}$/u;
const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u;

/** The draft of a stored or a sent body, or null. */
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

/**
 * The bindings that tell the open Books pages of a change (Plan 111): the
 * placement of the Organisation and its actor.
 */
export type BooksRoomEnv = OrganisationPlacementBindings &
  Pick<Env, "ORGANISATION">;

/**
 * A new limit of D4 that the agent staged for an admin or the owner: a
 * receipt that a member adds posts by itself under it, in yen with tax.
 */
export type BooksReceiptLimitDraft = Readonly<{
  receiptPostLimit: number;
  /** The limit before the change, for the card. */
  previousLimit: number;
}>;

/** The draft of a stored or a sent body, or null. */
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

/**
 * The office rule that the agent staged for an admin or the owner: the names
 * in the rule, and whether the books have a rule already, so that the card
 * says "a new version".
 */
export type BooksOfficeRuleDraft = BooksOfficeRuleRequest &
  Readonly<{ revision: boolean }>;

/** The draft of a stored or a sent body, or null. */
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

/**
 * The post of the payouts of a month that the agent staged for an admin or
 * the owner (phase 3).
 */
export type BooksPayoutsDraft = Readonly<{ month: string }>;

const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/u;

/** The draft of a stored or a sent body, or null. */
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

/**
 * A new fixed entry that the agent staged for an admin or the owner (phase
 * 6): the request of the Books page, with the CSV of a loan's schedule.
 */
export type BooksFixedEntryDraft = BooksFixedEntryRequest;

/** The draft of a stored or a sent body, or null. */
export function parseBooksFixedEntryDraft(
  value: unknown,
): BooksFixedEntryDraft | null {
  const parsed = parseBooksFixedEntryRequest(value);
  return parsed.ok ? parsed.value : null;
}

/** One write-off rule of an asset with the write-off of its first year, in yen. */
const booksAssetChoiceSchema = StrictObject({
  rule: literalUnion(BOOKS_ASSET_RULES),
  firstYear: Type.Integer({ minimum: 0 }),
});

/** What the card of a new asset shows beside the request (Plan 113). */
const booksAssetCardSchema = StrictObject({
  /** The class in words, such as "Personal computers". */
  className: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  /** The business year of the first use. */
  year: ledgerMonthSchema,
  /** The write-off of that year under the rule of the request. */
  firstYear: Type.Integer({ minimum: 0 }),
  /** Each rule that the law allows for the asset, the largest write-off first. */
  choices: Type.Array(booksAssetChoiceSchema, { minItems: 1, maxItems: 6 }),
});
const parseBooksAssetCard = recordParser(
  booksAssetCardSchema,
  "books.asset_card",
);

/**
 * A new fixed asset that the agent staged for an admin or the owner (Plan
 * 113): the request of the Assets sheet, and what the card says of it.
 */
export type BooksAssetDraft = Static<typeof booksAssetCardSchema> &
  Readonly<{ request: BooksAssetRequest }>;

/** The draft of a stored or a sent body, or null. */
export function parseBooksAssetDraft(value: unknown): BooksAssetDraft | null {
  if (typeof value !== "object" || value === null) return null;
  const { request, ...card } = value as Record<string, unknown>;
  const parsedRequest = parseBooksAssetRequest(request);
  const parsedCard = parseBooksAssetCard(card);
  return parsedRequest.ok && parsedCard.ok
    ? { ...parsedCard.value, request: parsedRequest.value }
    : null;
}

/**
 * The close of a business year that the agent staged for an admin or the
 * owner (Plan 113): the year, and the request of the Year sheet with the two
 * figures that the agent read and the items that the person accepted.
 */
export type BooksYearCloseDraft = BooksYearCloseRequest &
  Readonly<{ year: string; lastMonth: string }>;

/** The draft of a stored or a sent body, or null. */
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

/**
 * The payment of open bills of one supplier that the agent staged for an
 * admin or the owner (phase 3): the request of **Pay** on the Accounts
 * sheet, with the supplier's name and the total for the card.
 */
export type BooksBillPayDraft = BooksBillPayRequest &
  Readonly<{ supplierName: string; total: number }>;

/** The draft of a stored or a sent body, or null. */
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

/** The books of an Organisation as a confirmed card changes them. */
export type BooksPortScope = Readonly<{
  env: LedgerEnv & BooksRoomEnv;
  db: OrganisationDatabase;
  organisationId: OrganisationId;
}>;

export type BooksEntriesPort = Readonly<{
  /**
   * Reverses one entry for a person and, with a correction, posts the
   * corrected entry that replaces it. The key is the card: a repeat of the
   * confirmation answers the same entries, and a reversal under another key
   * in the meantime gives `entry_already_reversed`. The error is the code of
   * the refusal.
   */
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
  /** Sets the limit of D4. The error is the code of the refusal. */
  setReceiptPostLimit: (
    input: BooksPortScope & Readonly<{ receiptPostLimit: number }>,
  ) => Promise<Result<true, string>>;
  /**
   * Keeps the office rule with these names for the person who asked. The
   * same text again changes nothing. The error is the code of the refusal.
   */
  adoptOfficeRule: (
    input: BooksPortScope &
      Readonly<{
        userId: string;
        request: BooksOfficeRuleRequest;
        confirmedAt: number;
      }>,
  ) => Promise<Result<true, string>>;
  /**
   * Posts the payouts that arrived in the month for the person who asked,
   * as "Post the payouts" on the Books page does. A payout in the books
   * already writes nothing. The error is the code of the refusal.
   */
  postPayouts: (
    input: Omit<BooksPortScope, "env"> &
      Readonly<{ env: Env; userId: string; month: string }>,
  ) => Promise<Result<true, string>>;
  /**
   * Adds the fixed entry for the person who asked, as **Add a fixed entry**
   * on the Books page does, with no contract file. The key is the card: a
   * repeat of the confirmation answers the same fixed entry. The error is
   * the code of the refusal.
   */
  addFixedEntry: (
    input: BooksPortScope &
      Readonly<{
        userId: string;
        requestKey: string;
        request: BooksFixedEntryRequest;
      }>,
  ) => Promise<Result<true, string>>;
  /**
   * Adds the fixed asset for the person who asked, as **Add an asset** on
   * the Assets sheet does. The key is the card: a repeat of the confirmation
   * answers the same asset. A rule that the law does not allow now is
   * refused (`books_asset_rule_invalid`). The error is the code of the
   * refusal.
   */
  addAsset: (
    input: BooksPortScope &
      Readonly<{
        userId: string;
        requestKey: string;
        request: BooksAssetRequest;
      }>,
  ) => Promise<Result<true, string>>;
  /**
   * Closes the business year for the person who asked, as the Year sheet
   * does, with the figures and the accepted items of the card. Books that
   * changed since the card refuse the close (`close_proof_mismatch`), and a
   * year that is closed already answers its close. The error is the code of
   * the refusal.
   */
  closeYear: (
    input: BooksPortScope &
      Readonly<{
        userId: string;
        year: string;
        request: BooksYearCloseRequest;
      }>,
  ) => Promise<Result<true, string>>;
  /**
   * Pays open bills of one supplier for the person who asked, as **Pay** on
   * the Accounts sheet does. The key is the card: a repeat of the
   * confirmation answers the same entry. The error is the code of the
   * refusal.
   */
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
