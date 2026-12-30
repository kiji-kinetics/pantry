import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { PreparedEffect } from "@kiji-kinetics/agent-tools/tool-effect";
import type { BooksMessageDraft } from "../../receipts";
import type { LedgerDocumentQuery } from "@kiji-kinetics/ledger-contracts";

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
  | Readonly<{ view: "statement_accounts" }>
  | Readonly<{ view: "open_lines" }>;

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

/** A request of the books that was refused, in words that the agent can act on. */
export class BooksRequestError extends ToolRequestError {}

/** What a turn gives to the Books tools. */
export type BooksToolServices = {
  readonly readLedger: (request: LedgerReadRequest) => Promise<unknown>;
  readonly proposeDraft: (
    request: LedgerDraftProposeRequest,
    operationId: string,
  ) => Promise<PreparedEffect>;
  readonly readYear: (request: BooksYearReadRequest) => Promise<unknown>;
};

export const defineBooksTool = defineToolFamily<BooksToolServices>()("books");
