import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { PreparedEffect } from "@kiji-kinetics/agent-tools/tool-effect";
import type { BooksMessageDraft } from "../../receipts";
import type { LedgerDocumentQuery } from "@kiji-kinetics/ledger-contracts";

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

export type LedgerDraftProposeRequest = BooksMessageDraft &
  Readonly<{
    receiptFile: number | null;
    statementLineId: string | null;
  }>;

export type BooksYearReadRequest =
  | Readonly<{ view: "years" }>
  | Readonly<{ view: "year"; year: string }>
  | Readonly<{ view: "assets"; year: string }>
  | Readonly<{ view: "dates" }>
  | Readonly<{ view: BooksReturnReadView; year: string }>;

export const BOOKS_RETURN_READ_VIEWS = [
  "return_consumption",
  "return_corporate",
  "return_local",
  "return_income",
  "return_assets",
] as const;
export type BooksReturnReadView = (typeof BOOKS_RETURN_READ_VIEWS)[number];

export class BooksRequestError extends ToolRequestError {}

export type BooksToolServices = {
  readonly readLedger: (request: LedgerReadRequest) => Promise<unknown>;
  readonly proposeDraft: (
    request: LedgerDraftProposeRequest,
    operationId: string,
  ) => Promise<PreparedEffect>;
  readonly readYear: (request: BooksYearReadRequest) => Promise<unknown>;
};

export const defineBooksTool = defineToolFamily<BooksToolServices>()("books");
