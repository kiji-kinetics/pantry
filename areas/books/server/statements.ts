// The bank and card statements of the books (Plan 110 phase 7, part 2). An
// admin names the shop's bank accounts (sub-accounts of 普通預金) and cards
// (sub-accounts of 未払金, each with its closing day); the engine keeps them
// as accounts with statements, with the column map of their file. An upload
// of one CSV file for an account and a month keeps the file as a document
// (`bank_file`), reads its lines, keeps each line one time in the engine,
// posts the payouts of the month, and matches each new line
// (statement-match.ts). A line that no entry proves waits as a row whose
// source is the line: Add a receipt, No receipt, a confirm in the journal
// or the fee of a KOMOJU or GMO payout posts it, and the post matches the
// line; the post of a KOMOJU or GMO payout also clears the days that it
// pays (paid-days.ts).
//
// Nothing here runs by itself: an admin uploads each file, and the month
// close matches the lines of its fixed entries after it posts them.
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import {
  LEDGER_STATEMENT_LINE_SOURCE,
  ledgerStatementMonthOf,
  type AddLedgerSubAccount,
  type LedgerActor,
  type LedgerDraft,
  type ReviseLedgerDraft,
  type LedgerStatementAccount,
  type LedgerStatementLineView,
  type LedgerStatementList,
} from "@kiji-kinetics/ledger-contracts";
import { readBooksReason } from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  BOOKS_PAYOUT_PROVIDERS,
  BOOKS_STATEMENT_ACCOUNT,
  booksStatementSubAccountCode,
  type BooksCardHolderRequest,
  type BooksPayoutBankRequest,
  type BooksPayoutProvider,
  type BooksProviderFeeRequest,
  type BooksStatementAccount,
  type BooksStatementAccountRequest,
  type BooksStatementAccounts,
  type BooksStatementColumns,
  type BooksStatementLine,
  type BooksStatementUploadResult,
  type BooksStatementView,
} from "@kiji-kinetics/area-books-contract/ui/statements";

import {
  bankLine,
  boundLedger,
  ensureSubAccount,
  failure,
  fromLedger,
  personActor,
  type BooksFailure,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { PAYOUT_SOURCE, clearPostedPayout } from "./paid-days";
import { postMonthPayouts } from "./payouts";
import { BANK_LINE_RECEIVABLES } from "./providers";
import {
  bindSetUpBooks,
  keepReceiptFile,
  type BooksReceiptFile,
  type SetUpBooks,
  type SetUpState,
} from "./receipts";
import { readPayoutBanks, writePayoutBank } from "./data/payout-banks";
import { readCardHolders, writeCardHolder } from "./data/receipt-asks";
import {
  askForMissingReceipts,
  cardHolderCandidates,
  receiptAsksOf,
} from "./receipt-ask";
import { decodeCsvFile, readStatementFile } from "./statement-files";
import {
  linkLineToEntry,
  matchStatementLines,
  type MatchContext,
} from "./statement-match";

type Bound = SetUpBooks;

const ACCOUNT_UNKNOWN: BooksFailure = {
  code: "statement_account_unknown",
  status: 404,
};

/** The accounts with statements in the order that they were named. */
export async function readStatementAccounts(
  ledger: LedgerClient,
  booksId: string,
): Promise<BooksResult<readonly LedgerStatementAccount[]>> {
  const listed = await ledger.listStatementAccounts(booksId);
  return listed.ok
    ? { ok: true, value: listed.value.statementAccounts }
    : { ok: false, error: failure(listed) };
}

/** The shop's bank accounts and cards, with their names and holders. */
export async function listStatementAccounts(
  scope: BooksScope,
): Promise<BooksResult<BooksStatementAccounts>> {
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  const accounts = await readStatementAccounts(
    bound.value.ledger,
    bound.value.booksId,
  );
  if (!accounts.ok) return accounts;
  const [holders, payoutBanks] = await Promise.all([
    holdersOf(scope),
    readPayoutBanks(scope.db, scope.organisationId),
  ]);
  return {
    ok: true,
    value: {
      accounts: accounts.value.map((each) =>
        accountView(bound.value.state, holders, each),
      ),
      members: holders.members.map((member) => ({
        userId: member.userId,
        name: member.displayName,
      })),
      payoutBanks: BOOKS_PAYOUT_PROVIDERS.map((provider) => ({
        provider,
        subAccountCode: payoutBanks.get(provider) ?? null,
      })),
    },
  };
}

/**
 * Sets the bank account that a provider pays into, or clears it with null:
 * a bank account of the shop. The same account again writes nothing.
 */
export async function setPayoutBank(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    provider: BooksPayoutProvider;
    request: BooksPayoutBankRequest;
    now: number;
  }>,
): Promise<BooksResult<BooksStatementAccounts>> {
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  const { subAccountCode } = input.request;
  if (
    subAccountCode !== null &&
    bankLine(bound.value.state.accounts, subAccountCode) === null
  )
    return { ok: false, error: { code: "books_request_invalid", status: 422 } };
  const changed = await writePayoutBank(scope.db, {
    organisationId: scope.organisationId,
    provider: input.provider,
    subAccountCode,
    setBy: input.userId,
    now: input.now,
  });
  if (changed) await scope.changed?.(null);
  return listStatementAccounts(scope);
}

/** The holder of each card, and the members who may hold one. */
type Holders = Readonly<{
  holders: ReadonlyMap<string, string>;
  members: Awaited<ReturnType<typeof cardHolderCandidates>>;
}>;

async function holdersOf(scope: BooksScope): Promise<Holders> {
  const [holders, members] = await Promise.all([
    readCardHolders(scope.db, scope.organisationId),
    cardHolderCandidates(scope),
  ]);
  return { holders, members };
}

function accountView(
  state: SetUpState,
  holders: Holders,
  account: LedgerStatementAccount,
): BooksStatementAccount {
  const sub = state.accounts
    .find((each) => each.code === account.accountCode)
    ?.subAccounts.find((each) => each.code === account.subAccountCode);
  const holderId = holders.holders.get(account.subAccountCode);
  const holder =
    account.kind === "card"
      ? holders.members.find((member) => member.userId === holderId)
      : undefined;
  return {
    accountCode: account.accountCode,
    subAccountCode: account.subAccountCode,
    kind: account.kind,
    nameJa: sub?.nameJa ?? account.subAccountCode,
    nameEn: sub?.nameEn ?? account.subAccountCode,
    closingDay: account.closingDay,
    hasColumns: account.columns !== null,
    holder:
      holder === undefined
        ? null
        : { userId: holder.userId, name: holder.displayName },
  };
}

/**
 * Sets the holder of a card, or clears it with null. The holder must be an
 * operator, an admin or the owner now. The same holder again writes nothing.
 */
export async function setCardHolder(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    subAccountCode: string;
    request: BooksCardHolderRequest;
    now: number;
  }>,
): Promise<BooksResult<BooksStatementAccounts>> {
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  const account = await statementAccountOf(bound.value, input.subAccountCode);
  if (!account.ok) return account;
  if (account.value.kind !== "card")
    return { ok: false, error: { code: "books_request_invalid", status: 422 } };
  const holder = input.request.userId;
  if (holder !== null) {
    const members = await cardHolderCandidates(scope);
    if (!members.some((member) => member.userId === holder))
      return {
        ok: false,
        error: { code: "books_holder_unknown", status: 422 },
      };
  }
  const changed = await writeCardHolder(scope.db, {
    organisationId: scope.organisationId,
    subAccountCode: input.subAccountCode,
    userId: holder,
    setBy: input.userId,
    now: input.now,
  });
  if (changed) await scope.changed?.(null);
  return listStatementAccounts(scope);
}

/** The role of the sub-account of a bank account and of a card. */
const STATEMENT_ROLE = { bank: "bank_account", card: "card" } as const;

/**
 * The sub-accounts of the banks that the setup names, `bank-1`, `bank-2`, …
 * in their order, so that the opening entry can name them. Null when two
 * banks have one name.
 */
export function setupBanks(
  names: readonly string[],
): AddLedgerSubAccount[] | null {
  const trimmed = names.map((name) => name.trim());
  if (new Set(trimmed).size !== trimmed.length || trimmed.includes(""))
    return null;
  return trimmed.map((name, index) => ({
    accountCode: BOOKS_STATEMENT_ACCOUNT.bank,
    code: booksStatementSubAccountCode("bank", index + 1),
    nameJa: name,
    nameEn: name,
    role: STATEMENT_ROLE.bank,
  }));
}

/**
 * Makes each bank of the setup a bank account with statements, as a bank
 * that an admin names later. A repeat writes nothing.
 */
export async function nameSetupBanks(
  ledger: LedgerClient,
  booksId: string,
  banks: readonly AddLedgerSubAccount[],
  userId: string,
): Promise<BooksResult<null>> {
  for (const bank of banks) {
    const set = await ledger.setStatementAccount(booksId, {
      accountCode: bank.accountCode,
      subAccountCode: bank.code,
      kind: "bank",
      actor: personActor(userId),
    });
    if (!set.ok) return { ok: false, error: failure(set) };
  }
  return { ok: true, value: null };
}

/**
 * Names a bank account or a card of the shop: a sub-account of 普通預金 or
 * 未払金 (`bank-1`, `card-1`, …) and its account with statements. The same
 * name again answers the account that it named.
 */
export async function addStatementAccount(
  scope: BooksScope,
  input: Readonly<{ userId: string; request: BooksStatementAccountRequest }>,
): Promise<BooksResult<BooksStatementAccounts>> {
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId, state } = bound.value;
  const { kind, name, closingDay } = input.request;
  if ((kind === "card") !== (closingDay !== undefined))
    return { ok: false, error: { code: "books_request_invalid", status: 422 } };
  const accountCode = BOOKS_STATEMENT_ACCOUNT[kind];
  const parent = state.accounts.find((each) => each.code === accountCode);
  if (parent === undefined)
    return { ok: false, error: { code: "books_account_missing", status: 409 } };
  const role = STATEMENT_ROLE[kind];
  const named = parent.subAccounts.find(
    (sub) => sub.role === role && sub.nameJa === name.trim(),
  );
  const taken = new Set(parent.subAccounts.map((sub) => sub.code));
  let number = 1;
  while (taken.has(booksStatementSubAccountCode(kind, number))) number += 1;
  const code = named?.code ?? booksStatementSubAccountCode(kind, number);
  const added = await ensureSubAccount(ledger, booksId, parent, {
    code,
    nameJa: named?.nameJa ?? name.trim(),
    nameEn: named?.nameEn ?? name.trim(),
    role,
  });
  if (!added.ok) return added;
  const set = await ledger.setStatementAccount(booksId, {
    accountCode,
    subAccountCode: code,
    kind,
    ...(closingDay === undefined ? {} : { closingDay }),
    actor: personActor(input.userId),
  });
  if (!set.ok) return { ok: false, error: failure(set) };
  return listStatementAccounts(scope);
}

/** The statement of an account for a month, with the state of each line. */
export async function readStatement(
  scope: BooksScope,
  input: Readonly<{ subAccountCode: string; month: string }>,
): Promise<BooksResult<BooksStatementView>> {
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  const account = await statementAccountOf(bound.value, input.subAccountCode);
  if (!account.ok) return account;
  const view = await statementView(
    bound.value,
    await holdersOf(scope),
    account.value,
    input.month,
  );
  return view.ok ? withAsks(scope, view.value) : view;
}

/** The statement with Sous Chef's question of each line that waits. */
async function withAsks(
  scope: BooksScope,
  view: BooksStatementView,
): Promise<BooksResult<BooksStatementView>> {
  const asks = await receiptAsksOf(scope, view.account, view.lines);
  return {
    ok: true,
    value: {
      ...view,
      lines: view.lines.map((line) => ({
        ...line,
        ask: asks.get(line.lineId) ?? null,
      })),
    },
  };
}

async function statementAccountOf(
  bound: Bound,
  subAccountCode: string,
): Promise<BooksResult<LedgerStatementAccount>> {
  const accounts = await readStatementAccounts(bound.ledger, bound.booksId);
  if (!accounts.ok) return accounts;
  const account = accounts.value.find(
    (each) => each.subAccountCode === subAccountCode,
  );
  return account === undefined
    ? { ok: false, error: ACCOUNT_UNKNOWN }
    : { ok: true, value: account };
}

/** The statement of a month, with no question of a line yet. */
async function statementView(
  bound: Bound,
  holders: Holders,
  account: LedgerStatementAccount,
  month: string,
): Promise<BooksResult<BooksStatementView>> {
  const { ledger, booksId, state } = bound;
  const listed = await ledger.listStatementLines(booksId, {
    accountCode: account.accountCode,
    subAccountCode: account.subAccountCode,
    month,
  });
  if (!listed.ok) return { ok: false, error: failure(listed) };
  const drafts = await lineDrafts(ledger, booksId, listed.value);
  if (!drafts.ok) return drafts;
  const memos = await entryMemos(ledger, booksId, listed.value);
  if (!memos.ok) return memos;
  const atClose = await plannedLines(bound, account, listed.value);
  if (!atClose.ok) return atClose;
  const value = listed.value;
  return {
    ok: true,
    value: {
      account: accountView(state, holders, account),
      month,
      from: value.from!,
      to: value.to!,
      files: value.imports.map((each) => ({
        documentId: each.documentId,
        lineCount: each.lineCount,
        addedCount: each.addedCount,
        importedAt: each.importedAt,
      })),
      openingBalance: value.openingBalance,
      closingBalance: value.imports.length === 0 ? null : value.closingBalance,
      lines: value.lines.map((line): BooksStatementLine => ({
        lineId: line.lineId,
        date: line.date,
        text: line.text,
        amount: line.amount,
        balance: line.balance,
        state: lineState(
          line,
          drafts.value.get(line.draftId ?? ""),
          atClose.value,
        ),
        entries: line.matches.map((match) => ({
          entryId: match.entryId,
          memo: memos.value.get(match.entryId) ?? "",
        })),
        draftId: line.draftId,
        draftVersion: drafts.value.get(line.draftId ?? "")?.version ?? null,
        ask: null,
      })),
    },
  };
}

function lineState(
  line: LedgerStatementLineView,
  draft: LedgerDraft | undefined,
  atClose: ReadonlySet<string>,
): BooksStatementLine["state"] {
  if (line.matchedAmount >= Math.abs(line.amount)) return "matched";
  if (draft !== undefined)
    return readBooksReason(draft.reason)?.checks.includes(
      "provider_fee" as never,
    )
      ? "fee"
      : "waiting";
  return atClose.has(line.lineId) ? "at_close" : "open";
}

/**
 * The row of each line that waits, by its id: the list of the rows that
 * wait (at most 500), and a read of each row past it.
 */
async function lineDrafts(
  ledger: LedgerClient,
  booksId: string,
  statement: LedgerStatementList,
): Promise<BooksResult<ReadonlyMap<string, LedgerDraft>>> {
  const ids = statement.lines.flatMap((line) =>
    line.draftId === null ? [] : [line.draftId],
  );
  if (ids.length === 0) return { ok: true, value: new Map() };
  const listed = await ledger.listDrafts(booksId);
  if (!listed.ok) return { ok: false, error: failure(listed) };
  const drafts = new Map(
    listed.value.drafts.map((draft) => [draft.draftId, draft]),
  );
  for (const draftId of ids) {
    if (drafts.has(draftId)) continue;
    const read = await ledger.readDraft(booksId, draftId);
    if (!read.ok) return { ok: false, error: failure(read) };
    drafts.set(draftId, read.value);
  }
  return { ok: true, value: drafts };
}

/** The memo of each entry that a line of the statement matches. */
async function entryMemos(
  ledger: LedgerClient,
  booksId: string,
  statement: LedgerStatementList,
): Promise<BooksResult<ReadonlyMap<string, string>>> {
  const memos = new Map<string, string>();
  const ids = [
    ...new Set(
      statement.lines.flatMap((line) => line.matches.map((m) => m.entryId)),
    ),
  ];
  for (const entryId of ids) {
    const entry = await ledger.readEntry(booksId, entryId);
    if (!entry.ok) return { ok: false, error: failure(entry) };
    memos.set(entryId, entry.value.memo);
  }
  return { ok: true, value: memos };
}

/** The open lines of a statement that a fixed entry of the month will prove. */
async function plannedLines(
  bound: Bound,
  account: LedgerStatementAccount,
  statement: LedgerStatementList,
): Promise<BooksResult<ReadonlySet<string>>> {
  const open = statement.lines.filter(
    (line) => line.matchedAmount === 0 && line.draftId === null,
  );
  if (open.length === 0) return { ok: true, value: new Set() };
  const accounts = await readStatementAccounts(bound.ledger, bound.booksId);
  if (!accounts.ok) return accounts;
  // A read posts nothing: the match without posts names the lines that the
  // close will match, and links only lines that an entry proves already.
  const dry = await matchStatementLines(
    { ...matchContext(bound, "pantry"), statementAccounts: accounts.value },
    account,
    open,
    "plan",
  );
  if (!dry.ok) return dry;
  return {
    ok: true,
    value: new Set(
      [...dry.value]
        .filter(([, state]) => state === "at_close")
        .map(([id]) => id),
    ),
  };
}

function matchContext(
  bound: Bound,
  userId: string,
): Omit<MatchContext, "statementAccounts"> {
  return {
    ledger: bound.ledger,
    booksId: bound.booksId,
    state: bound.state,
    actor: personActor(userId),
  };
}

/**
 * Reads one statement file of an account for a month. With no column map
 * that Pantry knows, the answer is the header for the person to map, and
 * nothing is kept. Else the file is kept, its new lines are kept one time,
 * the payouts of the month post, and each new line is matched.
 */
export async function uploadStatement(
  scope: BooksScope &
    Readonly<{ env: Env; execution: OrganisationExecutionScope }>,
  input: Readonly<{
    userId: string;
    subAccountCode: string;
    month: string;
    file: BooksReceiptFile;
    columns: BooksStatementColumns | null;
    now: number;
  }>,
): Promise<BooksResult<BooksStatementUploadResult>> {
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const accounts = await readStatementAccounts(ledger, booksId);
  if (!accounts.ok) return accounts;
  const account = accounts.value.find(
    (each) => each.subAccountCode === input.subAccountCode,
  );
  if (account === undefined) return { ok: false, error: ACCOUNT_UNKNOWN };
  const text = decodeCsvFile(input.file.bytes);
  if (text === null)
    return {
      ok: false,
      error: { code: "statement_encoding_unknown", status: 422 },
    };
  const read = readStatementFile(
    text,
    account.kind,
    input.columns ?? account.columns,
  );
  if (read.kind === "fault")
    return { ok: false, error: { code: read.code, status: 422 } };
  if (read.kind === "columns_needed")
    return {
      ok: true,
      value: {
        outcome: "columns_needed",
        fileName: input.file.fileName,
        headers: [...read.headers],
        sample: read.sample.map((row) => [...row]),
      },
    };
  const actor = personActor(input.userId);
  // The person's map is the account's map from now on.
  if (input.columns !== null) {
    const kept = await ledger.setStatementAccount(booksId, {
      accountCode: account.accountCode,
      subAccountCode: account.subAccountCode,
      kind: account.kind,
      ...(account.closingDay === null
        ? {}
        : { closingDay: account.closingDay }),
      columns: input.columns,
      actor,
    });
    if (!kept.ok) return { ok: false, error: failure(kept) };
  }
  const document = await ledger.addDocument(booksId, {
    ...input.file,
    kind: "bank_file",
    actor,
  });
  if (!document.ok) return { ok: false, error: failure(document) };
  // A card's balance is the sum of the lines of its cycle.
  const cycles = new Map<string, number>();
  const lines = read.lines.map((line) => {
    if (line.balance !== null) return { ...line, balance: line.balance };
    const cycle = ledgerStatementMonthOf(account, line.date);
    const balance = (cycles.get(cycle) ?? 0) + line.amount;
    cycles.set(cycle, balance);
    return { ...line, balance };
  });
  const added = await ledger.addStatementLines(booksId, {
    accountCode: account.accountCode,
    subAccountCode: account.subAccountCode,
    month: input.month,
    documentId: document.value.documentId,
    actor,
    lines,
  });
  if (!added.ok) return { ok: false, error: failure(added) };
  // A payout posts when the bank file arrives (section 2), so its line
  // finds it. A Commerce that does not answer leaves the line to wait.
  if (account.kind === "bank")
    await postMonthPayouts(scope, { userId: input.userId, month: input.month });
  // Each line of the file that has no entry and no row: the new lines, and
  // the lines of an earlier upload whose match stopped before their row.
  const outcomes = await matchStatementLines(
    {
      ...matchContext(bound.value, input.userId),
      statementAccounts: accounts.value,
    },
    account,
    added.value.lines,
    "post",
  );
  if (!outcomes.ok) return outcomes;
  const states = [...outcomes.value.values()];
  const holders = await holdersOf(scope);
  const view = await statementView(bound.value, holders, account, input.month);
  if (!view.ok) return view;
  // Sous Chef asks for the receipt of each line of this file that waits.
  const inFile = new Set(added.value.lines.map((line) => line.lineId));
  await askForMissingReceipts(scope, {
    account: view.value.account,
    month: input.month,
    lines: view.value.lines.filter((line) => inFile.has(line.lineId)),
    invoiceStates: bound.value.state.invoiceStates,
    now: input.now,
  });
  const statement = await withAsks(scope, view.value);
  if (!statement.ok) return statement;
  return {
    ok: true,
    value: {
      outcome: "read",
      added: added.value.added,
      known: added.value.known,
      matched: states.filter((state) => state === "matched").length,
      waiting: states.filter((state) => state === "waiting" || state === "fee")
        .length,
      statement: statement.value,
    },
  };
}

/**
 * Matches the open lines of each account's statement of a month to the
 * entries in the books, with no post: the month close runs it after it
 * posts the fixed entries of the month.
 */
export async function matchMonthStatements(
  scope: BooksScope,
  input: Readonly<{ userId: string; month: string }>,
): Promise<BooksResult<true>> {
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  const accounts = await readStatementAccounts(
    bound.value.ledger,
    bound.value.booksId,
  );
  if (!accounts.ok) return accounts;
  for (const account of accounts.value) {
    const listed = await bound.value.ledger.listStatementLines(
      bound.value.booksId,
      {
        accountCode: account.accountCode,
        subAccountCode: account.subAccountCode,
        month: input.month,
      },
    );
    if (!listed.ok) return { ok: false, error: failure(listed) };
    const matched = await matchStatementLines(
      {
        ...matchContext(bound.value, input.userId),
        statementAccounts: accounts.value,
      },
      account,
      listed.value.lines,
      "link",
    );
    if (!matched.ok) return matched;
  }
  return { ok: true, value: true };
}

/**
 * A statement line that no entry covers yet and whose row waits, with its
 * account and its row: any open line, also past the first 500.
 */
async function openLine(
  bound: Bound,
  lineId: string,
): Promise<
  BooksResult<
    Readonly<{
      line: LedgerStatementLineView;
      account: LedgerStatementAccount;
      draft: LedgerDraft;
    }>
  >
> {
  const open = await bound.ledger.listStatementLines(bound.booksId, {
    unmatched: true,
    lineId,
  });
  if (!open.ok) return { ok: false, error: failure(open) };
  const line = open.value.lines.find((each) => each.lineId === lineId);
  if (line === undefined || line.draftId === null)
    return {
      ok: false,
      error: { code: "statement_line_not_waiting", status: 409 },
    };
  const account = await statementAccountOf(bound, line.subAccountCode);
  if (!account.ok) return account;
  const draft = await bound.ledger.readDraft(bound.booksId, line.draftId);
  if (!draft.ok) return { ok: false, error: failure(draft) };
  return {
    ok: true,
    value: { line, account: account.value, draft: draft.value },
  };
}

/**
 * The row of a KOMOJU or GMO payout line that waits for its fee: 支払手数料
 * and 売掛金 of the provider after the bank line. Each other line answers
 * `statement_line_not_waiting`.
 */
async function feeRow(bound: Bound, lineId: string) {
  const open = await openLine(bound, lineId);
  if (!open.ok) return open;
  const { line, draft } = open.value;
  const [own, feeLine, receivable] = draft.lines;
  const reason = readBooksReason(draft.reason);
  if (
    reason?.kind !== "statement" ||
    !reason.checks.includes("provider_fee") ||
    draft.lines.length !== 3 ||
    feeLine?.accountCode !== "fees" ||
    receivable?.accountCode !== "accounts_receivable" ||
    receivable.subAccountCode === null ||
    !BANK_LINE_RECEIVABLES.has(receivable.subAccountCode) ||
    own === undefined ||
    feeLine === undefined ||
    receivable === undefined ||
    own.accountCode === null ||
    feeLine.accountCode === null ||
    receivable.accountCode === null
  )
    return {
      ok: false as const,
      error: { code: "statement_line_not_waiting", status: 409 },
    };
  return {
    ok: true as const,
    value: { line, draft, own, feeLine, receivable },
  };
}

/**
 * What a card shows of a payout line that waits for its fee: its date, the
 * net that reached the bank and the version of its row.
 */
export async function readProviderFeeLine(
  scope: BooksScope,
  lineId: string,
): Promise<
  BooksResult<Readonly<{ bookDate: string; net: number; version: number }>>
> {
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  const row = await feeRow(bound.value, lineId);
  if (!row.ok) return row;
  return {
    ok: true,
    value: {
      bookDate: row.value.draft.bookDate,
      net: Math.abs(row.value.line.amount),
      version: row.value.draft.version,
    },
  };
}

/**
 * The fee of a KOMOJU or GMO payout from the provider's statement: the row
 * of the bank line posts the net, the fee and the gross (the net and the
 * fee), so 売掛金 of the provider returns to zero, and the line matches.
 * The gross then clears the 売掛金 of the provider's closed days up to the
 * line's date, as a Square payout does (`afterLinePost`).
 */
export async function postProviderFee(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    lineId: string;
    request: BooksProviderFeeRequest;
  }>,
): Promise<BooksResult<LedgerDraft>> {
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  const row = await feeRow(bound.value, input.lineId);
  if (!row.ok) return row;
  const { line, draft, own, feeLine, receivable } = row.value;
  const net = Math.abs(line.amount);
  const { fee } = input.request;
  const place = (each: typeof own) => ({
    accountCode: each.accountCode!,
    ...(each.subAccountCode === null
      ? {}
      : { subAccountCode: each.subAccountCode }),
    memo: each.memo,
  });
  const confirmed = await bound.value.ledger.confirmDraft(
    bound.value.booksId,
    draft.draftId,
    {
      version: input.request.version,
      bookDate: draft.bookDate,
      memo: draft.memo,
      actor: personActor(input.userId),
      lines: [
        { ...place(own), side: own.side, amount: net },
        ...(fee === 0
          ? []
          : [{ ...place(feeLine), side: "debit" as const, amount: fee }]),
        { ...place(receivable), side: "credit" as const, amount: net + fee },
      ],
    },
  );
  if (!confirmed.ok) return { ok: false, error: failure(confirmed) };
  return afterLinePost(bound.value, input.userId, confirmed.value, line);
}

/**
 * After a row posts: the row of a statement line (a confirm on the page,
 * "No receipt" or the fee of a payout) matches the line with its entry, and
 * the row of a payout (a KOMOJU or GMO bank line, a Square payout) clears
 * the days that it pays.
 */
export async function afterRowPost(
  scope: BooksScope,
  input: Readonly<{ userId: string; draft: LedgerDraft }>,
): Promise<BooksResult<LedgerDraft>> {
  const { draft } = input;
  if (draft.entryId === null) return { ok: true, value: draft };
  if (draft.source.kind === LEDGER_STATEMENT_LINE_SOURCE) {
    const own = draft.lines[0];
    if (own?.amount === null || own === undefined)
      return { ok: true, value: draft };
    const bound = await bindSetUpBooks(scope);
    if (!bound.ok) return bound;
    return afterLinePost(bound.value, input.userId, draft, {
      lineId: draft.source.id,
      amount: own.amount,
    });
  }
  if (draft.source.kind !== PAYOUT_SOURCE) return { ok: true, value: draft };
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  return clearAfterPost(bound.value, draft);
}

/**
 * The one step after each post of a statement line's row: the line matches
 * the entry, and a KOMOJU or GMO payout clears the days that it pays.
 */
async function afterLinePost(
  bound: Bound,
  userId: string,
  draft: LedgerDraft,
  line: Pick<LedgerStatementLineView, "lineId" | "amount">,
): Promise<BooksResult<LedgerDraft>> {
  if (draft.entryId === null) return { ok: true, value: draft };
  const linked = await linkLineToEntry(
    matchContext(bound, userId),
    line,
    draft.entryId,
  );
  if (!linked.ok) return linked;
  return clearAfterPost(bound, draft);
}

/**
 * The posted row of a payout clears its days. A failed link call answers
 * its refusal; the entry stays, and the next post of the month's payouts or
 * the month close adds the missing links.
 */
async function clearAfterPost(
  bound: Bound,
  draft: LedgerDraft,
): Promise<BooksResult<LedgerDraft>> {
  const cleared = await clearPostedPayout(
    { ledger: bound.ledger, booksId: bound.booksId },
    draft,
  );
  return cleared.ok ? { ok: true, value: draft } : cleared;
}

/**
 * Add a receipt on a statement line: the file is a document of the books,
 * and the line's row keeps it. A person then names the expense and
 * confirms the row, which matches the line.
 */
export async function addLineReceipt(
  scope: BooksScope,
  input: Readonly<{ userId: string; lineId: string; file: BooksReceiptFile }>,
): Promise<BooksResult<LedgerDraft>> {
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  const open = await openLine(bound.value, input.lineId);
  if (!open.ok) return open;
  const actor = personActor(input.userId);
  const document = await keepReceiptFile(
    bound.value.ledger,
    bound.value.booksId,
    input.file,
    actor,
  );
  if (!document.ok) return document;
  return reviseLineRow(bound.value, open.value.draft, {
    documentIds: [document.value],
    actor,
  });
}

/**
 * A new version of the row of a line: the fields that `change` names, the
 * rest as the row has them. `documentIds` adds documents to the row's own.
 */
async function reviseLineRow(
  bound: Bound,
  draft: LedgerDraft,
  change: Readonly<{
    bookDate?: string;
    memo?: string;
    counterparty?: string;
    lines?: ReviseLedgerDraft["lines"];
    documentIds?: readonly string[];
    actor: LedgerActor;
  }>,
): Promise<BooksResult<LedgerDraft>> {
  return fromLedger(
    await bound.ledger.reviseDraft(bound.booksId, draft.draftId, {
      version: draft.version,
      bookDate: change.bookDate ?? draft.bookDate,
      memo: change.memo ?? draft.memo,
      counterparty: change.counterparty ?? draft.counterparty,
      reason: draft.reason,
      lines:
        change.lines ??
        draft.lines.map(
          ({
            accountCode,
            subAccountCode,
            amount,
            taxCategory,
            taxAmount,
            ...rest
          }) => ({
            ...rest,
            ...(accountCode === null ? {} : { accountCode }),
            ...(subAccountCode === null ? {} : { subAccountCode }),
            ...(amount === null ? {} : { amount }),
            ...(taxCategory === null ? {} : { taxCategory }),
            ...(taxAmount === null ? {} : { taxAmount }),
          }),
        ),
      ...(change.documentIds === undefined
        ? {}
        : { documentIds: [...change.documentIds] }),
      actor: change.actor,
    }),
  );
}

/** The row of a statement line that waits, for "No receipt" and the agent. */
export async function waitingLineRow(
  scope: BooksScope,
  lineId: string,
): Promise<
  BooksResult<
    Readonly<{
      line: LedgerStatementLineView;
      account: LedgerStatementAccount;
      draft: LedgerDraft;
    }>
  >
> {
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  return openLine(bound.value, lineId);
}

/** Each statement line that no entry proves yet, for the agent. */
export async function readOpenStatementLines(
  scope: BooksScope,
): Promise<BooksResult<readonly LedgerStatementLineView[]>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const open = await bound.value.ledger.listStatementLines(
    bound.value.booksId,
    { unmatched: true },
  );
  return open.ok
    ? { ok: true, value: open.value.lines }
    : { ok: false, error: failure(open) };
}

/**
 * Stages the expense of a bank or card line from a person's words, as Sous
 * Chef heard them: the line's row gets the expense lines, the memo and the
 * counterparty, and keeps the line's date and amount. The photo or the PDF
 * of the receipt, when the person sent one, becomes the row's document; a
 * row with no document confirms as an expense with no receipt. It posts
 * nothing; an admin confirms the row, which matches the line.
 */
export async function stageLineExpense(
  scope: BooksScope,
  input: Readonly<{
    agentFor: string;
    lineId: string;
    memo: string;
    counterparty: string | null;
    lines: readonly Readonly<{
      accountCode: string | null;
      taxCategory: string | null;
      amount: number;
    }>[];
    file: BooksReceiptFile | null;
  }>,
): Promise<BooksResult<Readonly<{ draftId: string }>>> {
  const bound = await bindSetUpBooks(scope);
  if (!bound.ok) return bound;
  const open = await openLine(bound.value, input.lineId);
  if (!open.ok) return open;
  const { line, draft } = open.value;
  const own = draft.lines[0];
  const total = input.lines.reduce((sum, each) => sum + each.amount, 0);
  if (own === undefined || total !== Math.abs(line.amount))
    return {
      ok: false,
      error: { code: "statement_amount_differs", status: 422 },
    };
  const actor = { kind: "agent" as const, id: input.agentFor };
  const document =
    input.file === null
      ? null
      : await keepReceiptFile(
          bound.value.ledger,
          bound.value.booksId,
          input.file,
          actor,
        );
  if (document !== null && !document.ok) return document;
  const revised = await reviseLineRow(bound.value, draft, {
    bookDate: line.date,
    memo: input.memo,
    ...(input.counterparty === null
      ? {}
      : { counterparty: input.counterparty }),
    lines: [
      {
        side: own.side,
        amount: Math.abs(line.amount),
        memo: own.memo,
        ...(own.accountCode === null ? {} : { accountCode: own.accountCode }),
        ...(own.subAccountCode === null
          ? {}
          : { subAccountCode: own.subAccountCode }),
      },
      ...input.lines.map((each) => ({
        side: own.side === "debit" ? ("credit" as const) : ("debit" as const),
        amount: each.amount,
        memo: input.memo,
        ...(each.accountCode === null ? {} : { accountCode: each.accountCode }),
        ...(each.taxCategory === null ? {} : { taxCategory: each.taxCategory }),
      })),
    ],
    ...(document === null ? {} : { documentIds: [document.value] }),
    actor,
  });
  return revised.ok
    ? { ok: true, value: { draftId: revised.value.draftId } }
    : revised;
}
