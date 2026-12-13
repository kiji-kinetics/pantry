import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { PreparedEffect } from "@kiji-kinetics/agent-tools/tool-effect";
import type { BooksMessageDraft } from "../../receipts";
import type { BooksOfficeRuleRequest } from "@kiji-kinetics/area-books-contract/ui/office-rule";
import type { BooksFixedEntryRequest } from "@kiji-kinetics/area-books-contract/ui/fixed-entries";
import type { BooksAssetRequest } from "@kiji-kinetics/area-books-contract/ui/assets";
import type { BooksBillPayRequest } from "@kiji-kinetics/area-books-contract/ui/books-view";
import type {
  LedgerDocumentQuery,
  LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";

/** What the agent asks of the books (Plan 110). */
export type LedgerReadRequest =
  | Readonly<{ view: "overview" }>
  | Readonly<{ view: "trial_balance"; month: string }>
  | Readonly<{ view: "account_ledger"; month: string; accountCode: string }>
  | Readonly<{ view: "entries"; month: string }>
  | Readonly<{ view: "source"; sourceKind: string; sourceId: string }>
  | Readonly<{ view: "drafts" }>
  | Readonly<{ view: "documents"; query: LedgerDocumentQuery }>
  | Readonly<{
      view: "open_items";
      accountCode: string | null;
      subAccountCode: string | null;
    }>
  | Readonly<{ view: "pack"; month: string }>
  | Readonly<{ view: "stock"; month: string }>
  | Readonly<{ view: "fixed_entries" }>
  | Readonly<{ view: "statement"; subAccountCode: string; month: string }>
  | Readonly<{ view: "open_lines" }>;

export type LedgerEntryReverseRequest = Readonly<{
  entryId: string;
  reason: string;
  /** The corrected entry that replaces the entry; null for a reversal only. */
  correction: Readonly<{
    bookDate: string;
    memo: string;
    lines: readonly LedgerLineInput[];
  }> | null;
}>;

/** An expense that the agent stages as a row that waits (Plan 110, phase 5). */
export type LedgerDraftProposeRequest = BooksMessageDraft &
  Readonly<{
    /**
     * The place of the receipt among the files of the person's message, 1
     * for the first; null when no file of the message is the receipt.
     */
    receiptFile: number | null;
    /**
     * The bank or card line that the expense pays (ledger_read view
     * open_lines): its row gets the expense; null for a new row.
     */
    statementLineId: string | null;
  }>;

/** A new limit of D4 that the agent proposes. */
export type LedgerReceiptLimitRequest = Readonly<{ receiptPostLimit: number }>;

/** The close of a month that the agent runs, with the person's count of the safe (phase 7). */
export type LedgerMonthCloseRequest = Readonly<{
  month: string;
  safeCount: number;
  postSafeDifference: boolean;
}>;

/** The month whose payouts the agent proposes to post (phase 3). */
export type LedgerPayoutsPostRequest = Readonly<{ month: string }>;

/**
 * The payment of open bills of one supplier that the agent proposes (phase
 * 3): its bills, or each open bill of the supplier when null.
 */
export type LedgerBillPayRequest = Omit<BooksBillPayRequest, "bills"> &
  Readonly<{ bills: BooksBillPayRequest["bills"] | null }>;

/** A new fixed entry that the agent proposes (phase 6). */
export type LedgerFixedEntryRequest = BooksFixedEntryRequest;

/** The names of the office rule that the agent proposes. */
export type LedgerOfficeRuleRequest = BooksOfficeRuleRequest;

/**
 * What the agent asks of the year end of the books (Plan 113). A business
 * year is its first month on the calendar of the business year (`2026-04`).
 */
export type BooksYearReadRequest =
  | Readonly<{ view: "years" }>
  | Readonly<{ view: "year"; year: string }>
  | Readonly<{ view: "assets"; year: string }>
  | Readonly<{ view: "dates" }>
  | Readonly<{ view: BooksReturnReadView; year: string }>;

/** The returns that the agent reads, as the Returns sheet shows them. */
export const BOOKS_RETURN_READ_VIEWS = [
  "return_consumption",
  "return_corporate",
  "return_local",
  "return_income",
  "return_assets",
] as const;
export type BooksReturnReadView = (typeof BOOKS_RETURN_READ_VIEWS)[number];

/** A new fixed asset that the agent proposes, as the Assets sheet sends it. */
export type BooksAssetProposeRequest = BooksAssetRequest;

/**
 * The close of a business year that the agent proposes: the items of the
 * checks that the person accepts, each `<check>:<key>`.
 */
export type BooksYearCloseProposeRequest = Readonly<{
  year: string;
  accepted: readonly string[];
}>;

/** A request of the books that was refused, in words that the agent can act on. */
export class BooksRequestError extends ToolRequestError {}

/** What a turn gives to the Books tools. */
export type BooksToolServices = {
  readonly readLedger: (request: LedgerReadRequest) => Promise<unknown>;
  readonly proposeEntryReverse: (
    request: LedgerEntryReverseRequest,
  ) => Promise<unknown>;
  readonly proposeReceiptLimit: (
    request: LedgerReceiptLimitRequest,
  ) => Promise<unknown>;
  readonly proposeOfficeRule: (
    request: LedgerOfficeRuleRequest,
  ) => Promise<unknown>;
  readonly proposePayoutsPost: (
    request: LedgerPayoutsPostRequest,
  ) => Promise<unknown>;
  readonly proposeFixedEntry: (
    request: LedgerFixedEntryRequest,
  ) => Promise<unknown>;
  readonly proposeBillPay: (request: LedgerBillPayRequest) => Promise<unknown>;
  readonly proposeDraft: (
    request: LedgerDraftProposeRequest,
    operationId: string,
  ) => Promise<PreparedEffect>;
  readonly closeMonth: (
    request: LedgerMonthCloseRequest,
  ) => Promise<PreparedEffect>;
  readonly readYear: (request: BooksYearReadRequest) => Promise<unknown>;
  readonly proposeAsset: (
    request: BooksAssetProposeRequest,
  ) => Promise<unknown>;
  readonly proposeYearClose: (
    request: BooksYearCloseProposeRequest,
  ) => Promise<unknown>;
};

export const defineBooksTool = defineToolFamily<BooksToolServices>()("books");
