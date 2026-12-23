import {
  beginProposalStaging,
  type StageConfigurationDraft,
} from "@kiji-kinetics/agent/actors/session/proposal-staging";
import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { readKeptAttachment } from "@kiji-kinetics/agent/messages/attachment-inspection";
import {
  withToolContext,
  type SessionToolContext,
} from "@kiji-kinetics/agent/agent-tools/context";
import type { StaffPageToolReceipt } from "@kiji-kinetics/agent-tools/catalog/types";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { digestCanonical } from "@kiji-kinetics/authority/policy/index";
import {
  roleMayConfigure,
  roleMayOperate,
} from "@kiji-kinetics/tenancy/data/control-plane";
import {
  readMemberRecord,
  requireLiveMember,
} from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";
import type { ToolEffect } from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import {
  LEDGER_DOCUMENT_BYTE_LIMIT,
  ledgerEntryStatus,
  type LedgerEntry,
  type LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";
import {
  BOOKS_BILL_PAY_LIMIT,
  BOOKS_RECEIPT_CONTENT_TYPES,
  BOOKS_SMALL_AMOUNT_LIMIT,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import type {
  BooksMonthCloseCheck,
  BooksMonthCloseResult,
} from "@kiji-kinetics/area-books-contract/ui/month-close";

import {
  listLedgerEntries,
  readAccountLedger,
  readBooksView,
  readLedgerEntry,
  readTrialBalance,
} from "../../books";
import { readOpenItems } from "../../bills";
import { listFixedEntries } from "../../fixed-entries";
import { parseScheduleCsv } from "@kiji-kinetics/area-books-contract/ui/fixed-entries";
import { readBooksMonthPackSummary } from "../../month-pack";
import { readMonthStock } from "../../month-stock";
import { CLOSE_UNCONFIRMED, closeMonth } from "../../month-close";
import {
  readOpenStatementLines,
  readStatement,
  stageLineExpense,
} from "../../statements";
import {
  listWaitingDrafts,
  searchBooksDocuments,
  stageMessageDraft,
  type BooksReceiptFile,
} from "../../receipts";
import {
  BooksRequestError,
  type BooksToolServices,
  type LedgerDraftProposeRequest,
  type LedgerEntryReverseRequest,
  type LedgerBillPayRequest,
  type LedgerFixedEntryRequest,
  type LedgerMonthCloseRequest,
  type LedgerReadRequest,
  type LedgerOfficeRuleRequest,
  type LedgerPayoutsPostRequest,
  type LedgerReceiptLimitRequest,
} from "./services";
import { parseBooksOfficeRuleRequest } from "@kiji-kinetics/area-books-contract/ui/office-rule";
import { readLinesAskedOf, readReceiptAsks } from "../../data/receipt-asks";
import { cardHolderCandidates } from "../../receipt-ask";
import type { BooksScope } from "../../ledger-scope";
import {
  adminOnly,
  readBooksAsAdmin,
  scopeOf,
  settingsView,
  valueOf,
  yen,
} from "./turn-support";
import { booksYearToolServices } from "./year-end-turn-services";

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
    proposeReceiptLimit: withToolContext(turn)(
      (context: SessionToolContext, request: LedgerReceiptLimitRequest) =>
        proposeReceiptLimitForEmbeddedHarness(
          context,
          stageConfigurationDraft,
          request,
        ),
    ),
    proposeOfficeRule: withToolContext(turn)(
      (context: SessionToolContext, request: LedgerOfficeRuleRequest) =>
        proposeOfficeRuleForEmbeddedHarness(
          context,
          stageConfigurationDraft,
          request,
        ),
    ),
    proposePayoutsPost: withToolContext(turn)(
      (context: SessionToolContext, request: LedgerPayoutsPostRequest) =>
        proposePayoutsPostForEmbeddedHarness(
          context,
          stageConfigurationDraft,
          request,
        ),
    ),
    proposeBillPay: withToolContext(turn)(
      (context: SessionToolContext, request: LedgerBillPayRequest) =>
        proposeBillPayForEmbeddedHarness(
          context,
          stageConfigurationDraft,
          request,
        ),
    ),
    proposeFixedEntry: withToolContext(turn)(
      (context: SessionToolContext, request: LedgerFixedEntryRequest) =>
        proposeFixedEntryForEmbeddedHarness(
          context,
          stageConfigurationDraft,
          request,
        ),
    ),
    proposeDraft: withToolContext(turn)(proposeDraftForEmbeddedHarness),
    closeMonth: withToolContext(turn)(closeMonthForEmbeddedHarness),
    ...booksYearToolServices(turn, stageConfigurationDraft),
  };
}

/** The books for the agent, under the admin-only label of the books. */
function readLedgerForEmbeddedHarness(
  context: SessionToolContext,
  request: LedgerReadRequest,
): Promise<unknown> {
  if (request.view === "open_lines")
    return readOpenLines(context, scopeOf(context));
  return readBooksAsAdmin(
    context,
    "read the books",
    (scope) => readLedgerView(scope, request),
    "Nothing was read",
  );
}

/** One view of the books with the fields that the agent needs. */
async function readLedgerView(
  scope: BooksScope,
  request: LedgerReadRequest,
): Promise<unknown> {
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
        receiptPostLimit: view.receiptPostLimit,
        officeRule: view.officeRule,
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
    case "open_items":
      return valueOf(
        await readOpenItems(scope, {
          ...(request.accountCode === null
            ? {}
            : { accountCode: request.accountCode }),
          ...(request.subAccountCode === null
            ? {}
            : { subAccountCode: request.subAccountCode }),
        }),
      );
    case "pack":
      return {
        ...valueOf(await readBooksMonthPackSummary(scope, request.month)),
        download:
          "An admin or the owner downloads the pack on the Books page: open the month and choose Download the month. The file opens in the Portal only, not in a chat.",
      };
    case "stock": {
      const stock = valueOf(await readMonthStock(scope, request.month));
      return { ...stock, entries: stock.entries.map(entryText) };
    }
    case "fixed_entries":
      return {
        fixedEntries: valueOf(await listFixedEntries(scope)).fixedEntries.map(
          (fixed) => ({
            fixedEntryId: fixed.fixedEntryId,
            memo: fixed.memo,
            counterparty: fixed.counterparty,
            registrationNumber: fixed.registrationNumber,
            account: fixed.debit.accountCode,
            paidFrom: fixed.credit.accountCode,
            amount: fixed.amount,
            schedule: fixed.schedule,
            dayOfMonth: fixed.dayOfMonth,
            firstMonth: fixed.firstMonth,
            endMonth: fixed.endMonth,
            state: fixed.state,
            hasContract: fixed.documentIds.length > 0,
          }),
        ),
      };
    case "statement":
      return valueOf(
        await readStatement(scope, {
          subAccountCode: request.subAccountCode,
          month: request.month,
        }),
      );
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
}

/**
 * The bank and card lines with no entry. An admin and the owner read each
 * one, under the label of the books, with whom Sous Chef asked for its
 * receipt. An operator reads only the lines that Sous Chef asked them
 * about, under a label with that person as its one reader: Sous Chef told
 * them these lines already, but nobody else in a shared channel.
 */
async function readOpenLines(
  context: SessionToolContext,
  scope: BooksScope,
): Promise<unknown> {
  const refused = () =>
    new BooksRequestError(adminOnly("read the books", "Nothing was read"));
  const asker = await requireLiveMember(
    context,
    (each) => roleMayOperate(each.role),
    refused,
  );
  const admin = roleMayConfigure(asker.role);
  return readMemberRecord(context, {
    source: admin ? "books_ledger" : "asker_private",
    recordId: "books",
    mayRead: (member) =>
      admin ? roleMayConfigure(member.role) : roleMayOperate(member.role),
    refusal: refused,
    read: async (member) => {
      const open = valueOf(await readOpenStatementLines(scope));
      const [asks, members] = await Promise.all([
        readReceiptAsks(
          scope.db,
          scope.organisationId,
          open.map((line) => line.lineId),
        ),
        cardHolderCandidates(scope),
      ]);
      const lines = admin
        ? open
        : open.filter(
            (line) => asks.get(line.lineId)?.askedUserId === member.userId,
          );
      return {
        lines: lines.map((line) => {
          const ask = asks.get(line.lineId);
          return {
            lineId: line.lineId,
            account: `${line.accountCode}/${line.subAccountCode}`,
            date: line.date,
            text: line.text,
            amount: line.amount,
            matchedAmount: line.matchedAmount,
            draftId: line.draftId,
            askedOf:
              ask === undefined
                ? null
                : ask.askedUserId === null
                  ? "the admins and the owner"
                  : (members.find((each) => each.userId === ask.askedUserId)
                      ?.displayName ?? "a member"),
          };
        }),
      };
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
  const entry = await readBooksAsAdmin(
    context,
    "reverse an entry of the books",
    async (books) => valueOf(await readLedgerEntry(books, request.entryId)),
  );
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
  const lines =
    request.correction === null
      ? []
      : withEntryTax(entry, request.correction.lines);
  const correction =
    request.correction === null
      ? undefined
      : {
          ...request.correction,
          lines,
          linesText: await linesInWords(scope, lines),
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

/** A new limit of D4 on a card, for an admin or the owner who asked. */
async function proposeReceiptLimitForEmbeddedHarness(
  context: SessionToolContext,
  stageConfigurationDraft: StageConfigurationDraft,
  request: LedgerReceiptLimitRequest,
): Promise<unknown> {
  const view = await settingsView(context);
  if (view.receiptPostLimit === request.receiptPostLimit)
    throw new BooksRequestError(
      `The limit is already ${request.receiptPostLimit} yen. Nothing changed. Tell the person.`,
    );
  const staging = await beginProposalStaging(
    context,
    "Books receipt limit change",
    { portalChat: true },
  );
  return stageConfigurationDraft(
    staging,
    {
      family: "books_receipt_limit",
      change: {
        receiptPostLimit: request.receiptPostLimit,
        previousLimit: view.receiptPostLimit,
      },
    },
    {},
  );
}

/** The office rule with its names on a card, for an admin or the owner who asked. */
async function proposeOfficeRuleForEmbeddedHarness(
  context: SessionToolContext,
  stageConfigurationDraft: StageConfigurationDraft,
  request: LedgerOfficeRuleRequest,
): Promise<unknown> {
  const names = parseBooksOfficeRuleRequest(request);
  if (!names.ok)
    throw new BooksRequestError(
      "Each name of the rule is one line of words. Nothing changed. Ask the person for the names.",
    );
  const view = await settingsView(context);
  const staging = await beginProposalStaging(context, "Books office rule", {
    portalChat: true,
  });
  return stageConfigurationDraft(
    staging,
    {
      family: "books_office_rule",
      change: { ...names.value, revision: view.officeRule !== null },
    },
    {},
  );
}

/** The post of a month's payouts on a card, for an admin or the owner who asked. */
async function proposePayoutsPostForEmbeddedHarness(
  context: SessionToolContext,
  stageConfigurationDraft: StageConfigurationDraft,
  request: LedgerPayoutsPostRequest,
): Promise<unknown> {
  await settingsView(context, "post the payouts to the books");
  const staging = await beginProposalStaging(context, "Books payouts post", {
    portalChat: true,
  });
  return stageConfigurationDraft(
    staging,
    { family: "books_payouts_post", payouts: { month: request.month } },
    {},
  );
}

/**
 * The payment of open bills of one supplier on a card, for an admin or the
 * owner who asked: the bills must be open now, and the card shows the
 * supplier and the total.
 */
async function proposeBillPayForEmbeddedHarness(
  context: SessionToolContext,
  stageConfigurationDraft: StageConfigurationDraft,
  request: LedgerBillPayRequest,
): Promise<unknown> {
  await settingsView(context, "pay bills of a supplier");
  const open = valueOf(
    await readOpenItems(scopeOf(context), {
      subAccountCode: request.subAccountCode,
      date: request.bookDate,
    }),
  );
  const bills = open.items.filter(
    (item) =>
      item.side === "credit" &&
      item.subAccountCode === request.subAccountCode &&
      (request.bills === null ||
        request.bills.some(
          (bill) =>
            bill.entryId === item.entryId && bill.lineNo === item.lineNo,
        )),
  );
  if (
    bills.length === 0 ||
    (request.bills !== null && bills.length !== request.bills.length)
  )
    throw new BooksRequestError(
      "The supplier has no such open bill on that date: a bill is paid already, or the books do not have it. Nothing changed. Read ledger_read view open_items for the open bills.",
    );
  if (bills.length > BOOKS_BILL_PAY_LIMIT)
    throw new BooksRequestError(
      `One payment pays at most ${BOOKS_BILL_PAY_LIMIT} bills. Nothing changed. Name the bills of this payment.`,
    );
  const staging = await beginProposalStaging(context, "Books bill payment", {
    portalChat: true,
  });
  return stageConfigurationDraft(
    staging,
    {
      family: "books_bill_pay",
      payment: {
        ...request,
        bills: bills.map((bill) => ({
          entryId: bill.entryId,
          lineNo: bill.lineNo,
        })),
        supplierName:
          bills[0]!.counterparty.slice(0, 120) || request.subAccountCode,
        total: bills.reduce((sum, bill) => sum + bill.openAmount, 0),
      },
    },
    {},
  );
}

/** A new fixed entry on a card, for an admin or the owner who asked. */
async function proposeFixedEntryForEmbeddedHarness(
  context: SessionToolContext,
  stageConfigurationDraft: StageConfigurationDraft,
  request: LedgerFixedEntryRequest,
): Promise<unknown> {
  if (request.scheduleCsv !== undefined) {
    const schedule = parseScheduleCsv(request.scheduleCsv);
    if (!schedule.ok)
      throw new BooksRequestError(
        `The repayment schedule does not add up: ${schedule.fault}. Nothing changed. Ask the person for the schedule of the bank.`,
      );
  }
  await settingsView(context, "add a fixed entry to the books");
  const staging = await beginProposalStaging(context, "Books fixed entry", {
    portalChat: true,
  });
  return stageConfigurationDraft(
    staging,
    { family: "books_fixed_entry", entry: request },
    {},
  );
}

/**
 * The lines of a corrected entry in words for the card, such as "Utilities
 * debit ¥8,250". A code that the chart of the books lacks is refused.
 */
/**
 * The lines of a correction with the tax of the entry that it replaces. The
 * agent names the accounts and the amounts only: the n-th line on an
 * account, sub-account and side takes the tax category and the invoice
 * state of the entry's n-th line there, and its tax amount when the amount
 * is the same. Else the defaults of the account would turn 8% into 10% and
 * drop 適格 or 経過措置. The counterparty and the T-number stay by the engine.
 */
function withEntryTax(
  entry: LedgerEntry,
  lines: readonly LedgerLineInput[],
): LedgerLineInput[] {
  const place = (
    line: Readonly<{
      accountCode: string;
      subAccountCode?: string | null;
      side: string;
    }>,
  ) => `${line.accountCode}/${line.subAccountCode ?? ""}/${line.side}`;
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const key = place(line);
    const index = seen.get(key) ?? 0;
    seen.set(key, index + 1);
    const first = entry.lines.filter((each) => place(each) === key)[index];
    if (
      first === undefined ||
      (line.taxCategory !== undefined && line.taxCategory !== first.taxCategory)
    )
      return line;
    return {
      ...line,
      taxCategory: first.taxCategory,
      ...(line.invoiceState !== undefined || first.invoiceState === null
        ? {}
        : { invoiceState: first.invoiceState }),
      ...(line.taxAmount !== undefined || first.amount !== line.amount
        ? {}
        : { taxAmount: first.taxAmount }),
    };
  });
}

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

/**
 * Stages an expense from the person's words as a row that waits on the Books
 * page, with the photo or the PDF of the receipt when the person's message
 * carries it (the Portal chat or Slack). The person who asked must be an
 * operator, an admin or the owner now. The exit check reads the label of the
 * turn: content that is private to one person stays out of the books, which
 * every admin reads. The file, else the key of the call, is the source of the
 * row, so a call again adds nothing.
 */
async function proposeDraftForEmbeddedHarness(
  context: ToolTurnContext,
  request: LedgerDraftProposeRequest,
  operationId: string,
): Promise<ToolEffect<StaffPageToolReceipt>> {
  const { lease } = context;
  const member = await requireLiveMember(
    context,
    (each) => roleMayOperate(each.role),
    () =>
      new BooksRequestError(
        "Only an operator, an admin or the owner puts an expense in the books, and the person who asked does not have that role now. Nothing changed. Tell the person; do not ask for a permission or retry.",
      ),
  );
  const file =
    request.receiptFile === null
      ? null
      : await receiptFileOf(context, request.receiptFile);
  const total = request.lines.reduce((sum, line) => sum + line.amount, 0);
  const digest = await digestCanonical({
    sessionId: lease.session.sessionId,
    turnId: lease.turn.turnId,
    operationId,
  });
  const sourceId = `msg_${digest.replace(/[^0-9a-f]/gu, "").slice(-40)}`;
  return {
    kind: "effect",
    label: {
      source: "turn",
      unavailable: "books expense information-flow authority unavailable",
    },
    sink: {
      kind: "tool_effect" as const,
      destinationAuthority: lease.requestAuthority,
      capabilityId: CAPABILITY_KEYS.booksEntryPropose,
      integrationAccountId: "platform",
      resourceScope: "books:ledger",
      approvalSatisfied: false,
    },
    action: {
      operation: "books.expense_stage",
      arguments: {
        bookDate: request.bookDate,
        memo: request.memo,
        amount: total,
        paidBy: request.payer?.paidBy ?? "unknown",
        receiptSha256: file?.sha256 ?? null,
      },
    },
    refusal: (decision) =>
      `The expense may not go into the books: ${decision}. Nothing changed. Tell the person.`,
    run: async () => {
      if (request.statementLineId !== null) {
        const scope = scopeOf(context);
        // An operator stages only a line that Sous Chef asked them about.
        if (
          !roleMayConfigure(member.role) &&
          !(
            await readLinesAskedOf(
              scope.db,
              scope.organisationId,
              member.userId,
            )
          ).has(request.statementLineId)
        )
          throw new BooksRequestError(
            "Sous Chef did not ask the person who asked about this bank or card line, so the expense cannot go on it. Nothing changed. Read ledger_read view open_lines for the lines that the person was asked about.",
          );
        const onLine = await stageLineExpense(scope, {
          agentFor: member.userId,
          lineId: request.statementLineId,
          memo: request.memo,
          counterparty: request.counterparty,
          lines: request.lines,
          file,
        });
        if (!onLine.ok)
          throw new BooksRequestError(
            onLine.error.code === "statement_amount_differs"
              ? "The lines of the expense do not add up to the amount of the bank or card line. Nothing changed. Give lines whose amounts add up to the line's amount."
              : onLine.error.code === "statement_line_not_waiting"
                ? "The bank or card line has no row that waits: an entry proves it already, or a person decided its row. Nothing changed. Tell the person."
                : `The books refused the expense: ${onLine.error.code}. Nothing changed. Tell the person.`,
          );
        return {
          receiptId: `books_${request.statementLineId}`,
          result: `The expense of ${yen(total)} waits on the Books page on the row of the bank or card line (row ${onLine.value.draftId})${file === null ? ` with no receipt: when an admin confirms it, its input tax is not deducted (控除不可), except 少額特例 under ${yen(BOOKS_SMALL_AMOUNT_LIMIT)}` : ", with its receipt"}. An admin or the owner checks it and confirms it; then the line matches its entry. Tell the person.`,
        };
      }
      const staged = await stageMessageDraft(scopeOf(context), {
        member: {
          userId: member.userId,
          isOwner: member.role === "owner",
          name: member.displayName,
        },
        sourceId,
        draft: request,
        file,
        env: context.env,
      });
      if (!staged.ok)
        throw new BooksRequestError(
          staged.error.code === "books_not_set_up"
            ? "The books are not set up. An admin sets them up on the Books page. Nothing changed. Tell the person."
            : staged.error.code === "books_unavailable"
              ? "The books do not answer now. Nothing changed. Tell the person to try again later."
              : `The books refused the expense: ${staged.error.code}. Nothing changed. Read ledger_read view overview for the account codes, or give null.`,
        );
      const { draftId } = staged.value;
      return {
        receiptId: `books_${sourceId}`,
        result:
          draftId === null
            ? "This expense is already in the books, and a person already confirmed or set aside its row. Nothing changed. Tell the person."
            : `The expense of ${yen(total)} on ${request.bookDate} waits on the Books page as row ${draftId}${file === null ? "" : ", with its receipt"}. An admin or the owner checks it and confirms it; until then it is not in the books. Tell the person.`,
      };
    },
  };
}

/**
 * Closes a month of the books for the person who asked, as the Close sheet
 * does, when the person is an admin or the owner now. The answer names the
 * checks and the dates, and no amount: the Close sheet shows the amounts.
 */
async function closeMonthForEmbeddedHarness(
  context: ToolTurnContext,
  request: LedgerMonthCloseRequest,
): Promise<ToolEffect<StaffPageToolReceipt>> {
  const { lease } = context;
  const member = await requireLiveMember(
    context,
    (each) => roleMayConfigure(each.role),
    () =>
      new BooksRequestError(
        "Only an admin or the owner closes a month of the books, and the person who asked does not have that role now. Nothing changed. Tell the person; do not ask for a permission or retry.",
      ),
  );
  return {
    kind: "effect",
    label: {
      source: "turn",
      unavailable: "books month close information-flow authority unavailable",
    },
    sink: {
      kind: "tool_effect" as const,
      destinationAuthority: lease.requestAuthority,
      capabilityId: CAPABILITY_KEYS.booksMonthClose,
      integrationAccountId: "platform",
      resourceScope: "books:ledger",
      approvalSatisfied: false,
    },
    action: {
      operation: "books.month_close",
      arguments: { ...request },
    },
    refusal: (decision) =>
      `The month may not close: ${decision}. Nothing changed. Tell the person.`,
    run: async () => {
      const result = await closeMonth(
        { ...scopeOf(context), env: context.env },
        {
          month: request.month,
          userId: member.userId,
          now: Date.now(),
          request: {
            safeCount: request.safeCount,
            postSafeDifference: request.postSafeDifference,
          },
        },
      );
      // The close stopped after it started to post, or its end is not read.
      if (!result.ok && result.error.code === CLOSE_UNCONFIRMED.code)
        throw new BooksRequestError(
          `Kiji Pantry cannot confirm the end of the close of ${request.month}. The close started to post its entries, so entries of the close are possibly in the books, and the month is possibly closed. Do not tell the person that nothing changed. ${READ_AFTER_CLOSE} A second close is safe: it posts only what the books lack then. Call books_month_close again only if the person wants it.`,
        );
      const closed = valueOf(result);
      return {
        receiptId: `books_month_close_${request.month}`,
        result: monthCloseAnswer(closed),
      };
    },
  };
}

/** How the agent sees what a close left in the books. */
const READ_AFTER_CLOSE =
  "Call ledger_read with view entries for the month to see the entries, and with view overview to see if the month is closed.";

/** The answer of a month close in words, with no amount. */
function monthCloseAnswer(closed: BooksMonthCloseResult): string {
  const { close } = closed;
  if (close.state === "not_ended")
    return `${close.month} has not ended: it can close from ${close.closesFrom}. Nothing changed. Tell the person.`;
  if (closed.outcome === "closed")
    return `${close.month} is closed. The month takes no new entry, and a later change goes into the first open month. The proof of the close and the month pack are on the Close sheet of the Books page. Tell the person.`;
  const failed = close.checks.filter((check) => check.state === "fail");
  // The books moved between the checks and the finish, after the close
  // posted its entries: those entries stay, and the month is open.
  const books = closed.postingStarted
    ? `The close posted its entries before it stopped, and those entries stay in the books. The month is open. Do not tell the person that nothing changed. ${READ_AFTER_CLOSE}`
    : "Nothing changed in the books.";
  return `${close.month} is not closed: ${failed.length} check(s) fail. ${books} ${failed.map(checkWords).join(" ")} Tell the person what to fix; the Close sheet of the Books page shows the amounts.`;
}

/** One failed check of the month close in words. */
function checkWords(check: BooksMonthCloseCheck): string {
  const dates = check.dates.join(", ");
  switch (check.code) {
    case "earlier":
      return `Close ${check.month ?? "the month before"} first.`;
    case "opening":
      return "The books have no opening entry.";
    case "days":
      return `Days with sales have no close: ${dates}. The shop closes them on the Close the day sheet.`;
    case "day_entries":
      return `Closed days cannot post by themselves and wait for a person: ${dates}.`;
    case "nothing_waits":
      return `${check.count ?? 0} row(s) wait on the Books page; a person confirms each one or sets it aside.`;
    case "sub_accounts":
      return `${check.accountCode ?? "An account"} holds ${check.books ?? 0} in lines that name none of its places (the drawer, the safe); a person corrects those entries so that each line names one.`;
    case "drawer":
      return "現金 (レジ) in the books is not the next float of the last close of the month.";
    case "safe":
      return "現金 (金庫) in the books is not the count of the safe. The person counts again, or posts the difference to 現金過不足 (postSafeDifference true).";
    case "bank":
    case "cards":
      return check.expected === null
        ? `${check.account?.nameEn ?? "A bank account or a card"} has no statement for the month: an admin uploads it on the Close sheet.`
        : `${check.account?.nameEn ?? "An account"} in the books is not the balance of its statement on ${dates}.`;
  }
}

/**
 * The receipt file at `place` among the files of the turn's own message: a
 * photo or a PDF of at most 10 MB, after its digest check.
 */
async function receiptFileOf(
  context: ToolTurnContext,
  place: number,
): Promise<BooksReceiptFile & Readonly<{ sha256: string }>> {
  const attachment = context.attachments[place - 1];
  if (attachment === undefined)
    throw new BooksRequestError(
      context.attachments.length === 0
        ? "The person's current message has no file. Give receiptFile null, or ask the person to send the photo of the receipt. Nothing changed."
        : `The person's current message has ${context.attachments.length} file(s), so receiptFile is 1 to ${context.attachments.length}. Nothing changed.`,
    );
  const kept = await readKeptAttachment(context.env.ARCHIVE, attachment, {
    contentTypes: BOOKS_RECEIPT_CONTENT_TYPES,
    maxBytes: LEDGER_DOCUMENT_BYTE_LIMIT,
  });
  if (!kept.ok)
    throw new BooksRequestError(
      kept.error === "not_taken"
        ? "The books keep a receipt as a JPEG, PNG or WebP photo or a PDF of at most 10 MB, and this file is not one. Nothing changed. Call again with receiptFile null to put the expense in the books without the file, and tell the person that the books did not keep the file."
        : "The file cannot be read now. Nothing changed. Ask the person to send the receipt again.",
    );
  return {
    bytes: kept.value.bytes,
    contentType: kept.value.contentType,
    fileName: String(attachment.displayName),
    sha256: String(attachment.sha256),
  };
}
