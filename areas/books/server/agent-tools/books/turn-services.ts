import {
  beginProposalStaging,
  type StageConfigurationDraft,
} from "@kiji-kinetics/agent/actors/session/proposal-staging";
import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import {
  withToolContext,
  type SessionToolContext,
} from "@kiji-kinetics/agent/agent-tools/context";
import { roleMayConfigure } from "@kiji-kinetics/tenancy/data/control-plane";
import { readMemberRecord } from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  ledgerEntryStatus,
  type LedgerEntry,
  type LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";

import {
  listLedgerEntries,
  readAccountLedger,
  readBooksView,
  readLedgerEntry,
  readTrialBalance,
  type BooksFailure,
} from "../../books";
import { listWaitingDrafts, searchBooksDocuments } from "../../receipts";
import {
  BooksRequestError,
  type BooksToolServices,
  type LedgerEntryReverseRequest,
  type LedgerReadRequest,
} from "./services";

/** What a turn gets for the Books tools (Plan 110). */
export function booksToolServices(
  turn: ToolTurnContext,
  stageConfigurationDraft: StageConfigurationDraft,
): BooksToolServices {
  return {
    readLedger: withToolContext(turn)(readLedgerForEmbeddedHarness),
    proposeEntryReverse: withToolContext(turn)(
      (context: SessionToolContext, request: LedgerEntryReverseRequest) =>
        proposeEntryReverseForEmbeddedHarness(
          context,
          stageConfigurationDraft,
          request,
        ),
    ),
  };
}

const ADMIN_ONLY =
  "Only an admin or the owner can read the books, and the person who asked cannot. Nothing was read. Tell the person; do not ask for a permission or retry.";

function scopeOf(context: SessionToolContext) {
  return {
    env: context.env,
    db: context.execution.scope.database,
    organisationId: context.execution.scope.organisationId,
  };
}

function valueOf<T>(result: Result<T, BooksFailure>): T {
  if (result.ok) return result.value;
  throw new BooksRequestError(
    result.error.code === "books_not_set_up"
      ? "The books are not set up. An admin sets them up on the Books page. Tell the person."
      : result.error.code === "books_unavailable"
        ? "The books do not answer now. Nothing changed. Tell the person to try again later."
        : `The books refused the read: ${result.error.code}. Tell the person.`,
  );
}

/** The books for the agent, under the admin-only label of the books. */
function readLedgerForEmbeddedHarness(
  context: SessionToolContext,
  request: LedgerReadRequest,
): Promise<unknown> {
  const scope = scopeOf(context);
  return readMemberRecord(context, {
    source: "books_ledger",
    recordId: "books",
    mayRead: (member) => roleMayConfigure(member.role),
    refusal: () => new BooksRequestError(ADMIN_ONLY),
    read: async () => {
      switch (request.view) {
        case "overview": {
          const view = valueOf(await readBooksView(scope));
          if (view.state === "not_set_up") return { setUp: false };
          return {
            setUp: true,
            books: view.books,
            accounts: view.accounts.map((account) => ({
              code: account.code,
              name: `${account.nameJa} (${account.nameEn})`,
              kind: account.kind,
              subAccounts: account.subAccounts.map((sub) => sub.code),
            })),
            months: view.periods,
          };
        }
        case "trial_balance":
          return valueOf(await readTrialBalance(scope, request.month));
        case "account_ledger":
          return valueOf(
            await readAccountLedger(scope, request.accountCode, request.month),
          );
        case "entries":
          return {
            entries: valueOf(
              await listLedgerEntries(scope, { month: request.month }),
            ).map(entryText),
          };
        case "source":
          return {
            entries: valueOf(
              await listLedgerEntries(scope, {
                sourceKind: request.sourceKind,
                sourceId: request.sourceId,
              }),
            ).map(entryText),
          };
        case "documents":
          return valueOf(await searchBooksDocuments(scope, request.query));
        case "drafts":
          return {
            drafts: valueOf(await listWaitingDrafts(scope)).map((draft) => ({
              draftId: draft.draftId,
              bookDate: draft.bookDate,
              source: draft.source,
              memo: draft.memo,
              counterparty: draft.counterparty,
              reason: draft.reason,
              lines: draft.lines,
              documentCount: draft.documentIds.length,
              addedBy: draft.actor.kind,
            })),
          };
      }
    },
  });
}

/** An entry with the fields the agent needs. */
function entryText(entry: LedgerEntry) {
  return {
    entryId: entry.entryId,
    bookDate: entry.bookDate,
    memo: entry.memo,
    source: entry.source,
    status: ledgerEntryStatus(entry),
    reversesEntryId: entry.reversesEntryId,
    reversedByEntryId: entry.reversedByEntryId,
    replacesEntryId: entry.replacesEntryId,
    replacedByEntryId: entry.replacedByEntryId,
    lines: entry.lines.map((line) => ({
      account: line.accountCode,
      subAccount: line.subAccountCode,
      side: line.side,
      amount: line.amount,
      taxCategory: line.taxCategory,
    })),
  };
}

/**
 * Stages the reversal of one entry, or its correction, for an admin or the
 * owner who asked to confirm on a card. The entry is read first, so the card
 * names it.
 */
async function proposeEntryReverseForEmbeddedHarness(
  context: SessionToolContext,
  stageConfigurationDraft: StageConfigurationDraft,
  request: LedgerEntryReverseRequest,
): Promise<unknown> {
  const scope = scopeOf(context);
  const entry = await readMemberRecord(context, {
    source: "books_ledger",
    recordId: "books",
    mayRead: (member) => roleMayConfigure(member.role),
    refusal: () =>
      new BooksRequestError(
        "Only an admin or the owner can reverse an entry of the books, and the person who asked cannot. Nothing changed. Tell the person; do not ask for a permission or retry.",
      ),
    read: async () => valueOf(await readLedgerEntry(scope, request.entryId)),
  });
  const status = ledgerEntryStatus(entry);
  if (status === "reversal")
    throw new BooksRequestError(
      "This entry is a reversal; a reversal cannot be reversed. To change the amount, post a new entry. Nothing changed. Tell the person.",
    );
  if (status !== "live")
    throw new BooksRequestError(
      `This entry is already reversed by ${entry.reversedByEntryId}. Nothing changed. Tell the person.`,
    );
  const total = entry.lines
    .filter((line) => line.side === "debit")
    .reduce((sum, line) => sum + line.amount, 0);
  const correction =
    request.correction === null
      ? undefined
      : {
          ...request.correction,
          lines: [...request.correction.lines],
          linesText: await linesInWords(scope, request.correction.lines),
        };
  const staging = await beginProposalStaging(
    context,
    correction === undefined
      ? "Ledger entry reversal"
      : "Ledger entry correction",
    { portalChat: true },
  );
  return stageConfigurationDraft(
    staging,
    {
      family: "ledger_entry_reverse",
      reversal: {
        entryId: entry.entryId,
        entryBookDate: entry.bookDate,
        entryMemo: entry.memo,
        entryTotalText: yen(total),
        reason: request.reason,
        ...(correction === undefined ? {} : { correction }),
      },
    },
    {},
  );
}

function yen(amount: number): string {
  return `¥${amount.toLocaleString("en")}`;
}

/**
 * The lines of a corrected entry in words for the card, such as "Utilities
 * debit ¥8,250". A code that the chart of the books lacks is refused.
 */
async function linesInWords(
  scope: ReturnType<typeof scopeOf>,
  lines: readonly LedgerLineInput[],
): Promise<string> {
  const view = valueOf(await readBooksView(scope));
  const accounts = view.state === "set_up" ? view.accounts : [];
  return lines
    .map((line) => {
      const account = accounts.find((each) => each.code === line.accountCode);
      const sub =
        line.subAccountCode === undefined
          ? null
          : account?.subAccounts.find(
              (each) => each.code === line.subAccountCode,
            );
      if (account === undefined || sub === undefined)
        throw new BooksRequestError(
          `The chart of the books has no account ${line.accountCode}${line.subAccountCode === undefined ? "" : ` with the sub-account ${line.subAccountCode}`}. Read ledger_read view overview for the codes. Nothing changed.`,
        );
      const name =
        sub === null ? account.nameEn : `${account.nameEn} · ${sub.nameEn}`;
      return `${name} ${line.side} ${yen(line.amount)}`;
    })
    .join("; ");
}
