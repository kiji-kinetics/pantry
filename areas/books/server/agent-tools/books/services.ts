import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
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
  | Readonly<{ view: "documents"; query: LedgerDocumentQuery }>;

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

/** A request of the books that was refused, in words that the agent can act on. */
export class BooksRequestError extends ToolRequestError {}

/** What a turn gives to the Books tools. */
export type BooksToolServices = {
  readonly readLedger: (request: LedgerReadRequest) => Promise<unknown>;
  readonly proposeEntryReverse: (
    request: LedgerEntryReverseRequest,
  ) => Promise<unknown>;
};

export const defineBooksTool = defineToolFamily<BooksToolServices>()("books");
