// The Books adapter (Plan 110): the books of an Organisation in the ledger
// engine. One Organisation has one set of books with the Japan pack. An admin
// sets them up with the business year and the opening entry, posts a manual
// entry and reverses or corrects an entry. Each entry names the member as its
// actor. The receipts and the rows that wait are in `receipts.ts`.
import type {
  LedgerAccountLedger,
  LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import {
  PANTRY_LEDGER_APP_ID,
  ledgerOperator,
} from "@kiji-kinetics/area-books-contract/server/ledger-access";
import type {
  BooksCorrectionRequest,
  BooksManualEntryRequest,
  BooksMonthView,
  BooksSetupRequest,
  BooksView,
} from "@kiji-kinetics/area-books-contract/ui/books-view";

import {
  bindBooks,
  readBooksBinding,
  writeReceiptPostLimit,
} from "./data/books-binding";
import { entryHasPaper, purchaseLines } from "./invoice-state";
import {
  NOT_SET_UP,
  UNAVAILABLE,
  allEntries,
  boundLedger,
  failure,
  fromLedger,
  personActor,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { clearPaidDays } from "./paid-days";
import { setUpState } from "./receipts";

export type { BooksFailure } from "./ledger-scope";

/** The state of the books, the chart and the months. */
export async function readBooksView(
  scope: BooksScope,
): Promise<BooksResult<BooksView>> {
  const binding = await readBooksBinding(scope.db, scope.organisationId);
  if (binding === null) return { ok: true, value: { state: "not_set_up" } };
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const state = await ledger.readBooks(booksId);
  if (!state.ok && (await neverMade(scope, booksId)))
    return { ok: true, value: { state: "not_set_up" } };
  if (!state.ok) return { ok: false, error: failure(state) };
  if (state.value.state === "not_set_up")
    return { ok: true, value: { state: "not_set_up" } };
  const periods = await ledger.listPeriods(booksId);
  if (!periods.ok) return { ok: false, error: failure(periods) };
  return {
    ok: true,
    value: {
      ...state.value,
      periods: periods.value.periods,
      receiptPostLimit: binding.receiptPostLimit,
    },
  };
}

/**
 * Sets the limit of D4: a receipt that a member adds posts by itself under
 * it. The same limit again writes nothing and tells no open page.
 */
export async function setReceiptPostLimit(
  scope: BooksScope,
  limit: number,
): Promise<BooksResult<Readonly<{ receiptPostLimit: number }>>> {
  const written = await writeReceiptPostLimit(
    scope.db,
    scope.organisationId,
    limit,
  );
  if (written === null) return { ok: false, error: NOT_SET_UP };
  // The other open pages read the books again: their band shows the limit.
  if (written.changed) await scope.changed?.(null);
  return {
    ok: true,
    value: { receiptPostLimit: written.binding.receiptPostLimit },
  };
}

/**
 * Whether the engine never made the books of a binding: a setup that stopped
 * after the binding and before the engine. The app token of such books opens
 * nothing, so the operator asks. The setup form then comes back, and the
 * next setup goes on with the same id.
 */
async function neverMade(scope: BooksScope, booksId: string): Promise<boolean> {
  const operator = ledgerOperator(scope.env);
  if (operator === null) return false;
  const books = await operator.readBooks(booksId);
  return !books.ok && books.code === "books_not_found";
}

/**
 * Sets up the books one time: the binding, the books in the engine, and the
 * chart and the opening entry in one engine call. A second setup is refused,
 * and a setup that stopped half way goes on from where it stopped.
 */
export async function setUpBooks(
  scope: BooksScope,
  input: Readonly<{ userId: string; request: BooksSetupRequest; now: number }>,
): Promise<BooksResult<BooksView>> {
  const operator = ledgerOperator(scope.env);
  if (operator === null) return { ok: false, error: UNAVAILABLE };
  const binding = await bindBooks(scope.db, {
    organisationId: scope.organisationId,
    booksId: `books_${crypto.randomUUID().replaceAll("-", "")}`,
    userId: input.userId,
    now: input.now,
  });
  const provisioned = await operator.provision(binding.booksId, {
    appId: PANTRY_LEDGER_APP_ID,
    externalReference: scope.organisationId,
  });
  if (!provisioned.ok) return { ok: false, error: failure(provisioned) };
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { request } = input;
  const setUp = await bound.value.ledger.setUp(binding.booksId, {
    form: request.form,
    businessYearStartMonth: request.businessYearStartMonth,
    firstMonth: request.firstMonth,
    ...(request.businessStartMonth === undefined
      ? {}
      : { businessStartMonth: request.businessStartMonth }),
    currency: "JPY",
    taxMethod: request.taxMethod,
    pack: "jp",
    opening: { memo: request.openingMemo, lines: request.openingLines },
    actor: personActor(input.userId),
  });
  if (!setUp.ok) return { ok: false, error: failure(setUp) };
  return readBooksView(scope);
}

/** The trial balance and the entries of one month. */
export async function readBooksMonth(
  scope: BooksScope,
  month: string,
): Promise<BooksResult<BooksMonthView>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const [trialBalance, entries, drafts] = await Promise.all([
    ledger.trialBalance(booksId, month),
    allEntries(ledger, booksId, { month }, MONTH_PAGE_LIMIT),
    ledger.listDrafts(booksId, { month }),
  ]);
  if (!trialBalance.ok) return { ok: false, error: failure(trialBalance) };
  if (!entries.ok) return entries;
  if (!drafts.ok) return { ok: false, error: failure(drafts) };
  return {
    ok: true,
    value: {
      month,
      trialBalance: trialBalance.value,
      entries: entries.value.entries,
      entriesTruncated: entries.value.truncated,
      drafts: drafts.value.drafts,
    },
  };
}

/** The most pages of a month that the Books page reads: 5,000 entries. */
const MONTH_PAGE_LIMIT = 10;

export async function readAccountLedger(
  scope: BooksScope,
  accountCode: string,
  month: string,
): Promise<BooksResult<LedgerAccountLedger>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  return fromLedger(
    await bound.value.ledger.accountLedger(
      bound.value.booksId,
      accountCode,
      month,
    ),
  );
}

export async function readLedgerEntry(
  scope: BooksScope,
  entryId: string,
): Promise<BooksResult<LedgerEntry>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  return fromLedger(
    await bound.value.ledger.readEntry(bound.value.booksId, entryId),
  );
}

export async function listLedgerEntries(
  scope: BooksScope,
  query: Parameters<LedgerClient["listEntries"]>[1],
): Promise<BooksResult<readonly LedgerEntry[]>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const listed = await bound.value.ledger.listEntries(
    bound.value.booksId,
    query,
  );
  return listed.ok
    ? { ok: true, value: listed.value.entries }
    : { ok: false, error: failure(listed) };
}

export async function readTrialBalance(scope: BooksScope, month: string) {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  return fromLedger(
    await bound.value.ledger.trialBalance(bound.value.booksId, month),
  );
}

/**
 * Posts a manual entry (振替伝票). The key of the request is the source id: the
 * engine answers a repeat of the same request with the first entry, and
 * refuses a different request under the key (`source_conflict`).
 */
export async function postManualEntry(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    requestKey: string;
    request: BooksManualEntryRequest;
  }>,
): Promise<BooksResult<LedgerEntry>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const actor = personActor(input.userId);
  const { clears, ...request } = input.request;
  const posted = fromLedger(
    await ledger.post(booksId, {
      bookDate: request.bookDate,
      source: { kind: "manual", id: input.requestKey },
      memo: request.memo,
      ...(request.registrationNumber === undefined
        ? {}
        : { registrationNumber: request.registrationNumber }),
      actor,
      lines: request.lines,
    }),
  );
  if (!posted.ok || clears === undefined) return posted;
  // Each cleared line pairs with the line of the payment on its account and
  // sub-account, on the other side. A repeat posts and links nothing new.
  const links = [];
  for (const clear of clears) {
    const target = await ledger.readEntry(booksId, clear.entryId);
    if (!target.ok) return fromLedger(target);
    const cleared = target.value.lines.find(
      (line) => line.lineNo === clear.lineNo,
    );
    const clearing = posted.value.lines.find(
      (line) =>
        cleared !== undefined &&
        line.accountCode === cleared.accountCode &&
        line.subAccountCode === cleared.subAccountCode &&
        line.side !== cleared.side,
    );
    if (cleared === undefined || clearing === undefined)
      return {
        ok: false,
        error: { code: "books_clearing_line_missing", status: 422 },
      };
    links.push({
      clearing: { entryId: posted.value.entryId, lineNo: clearing.lineNo },
      cleared: { entryId: clear.entryId, lineNo: clear.lineNo },
      amount: clear.amount,
    });
  }
  const linked = await ledger.linkClearing(booksId, {
    requestKey: `entry:${input.requestKey}`,
    actor,
    links,
  });
  return linked.ok ? posted : fromLedger(linked);
}

/**
 * Corrects an entry for a member: the reversal of the entry and the corrected
 * entry that replaces it, in one engine transaction. The replacement keeps
 * the source, the counterparty and the documents of the first, and its
 * T-number unless the person corrects it or clears a misread one (null);
 * each purchase line gets its invoice state again by that T-number
 * (`purchaseLines`). A refused replacement leaves the entry as it was. The
 * form's key makes a repeat answer the same replacement. The replacement of
 * a payout clears the days that it pays again, as the links of the first
 * entry stop counting.
 */
export async function correctLedgerEntry(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    entryId: string;
    requestKey: string;
    request: BooksCorrectionRequest;
  }>,
): Promise<BooksResult<LedgerEntry>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const { request } = input;
  const [entry, state] = await Promise.all([
    ledger.readEntry(booksId, input.entryId),
    setUpState(ledger, booksId),
  ]);
  if (!entry.ok) return fromLedger(entry);
  if (!state.ok) return state;
  const lines = await purchaseLines(ledger, booksId, state.value, {
    bookDate: request.bookDate,
    counterparty: entry.value.counterparty || null,
    registrationNumber:
      request.registrationNumber === undefined
        ? entry.value.registrationNumber
        : request.registrationNumber,
    hasPaper: entryHasPaper(entry.value),
    source: entry.value.source,
    lines: request.lines,
  });
  if (!lines.ok) return lines;
  const corrected = fromLedger(
    await ledger.correct(booksId, input.entryId, {
      requestKey: input.requestKey,
      reason: request.reason,
      bookDate: request.bookDate,
      memo: request.memo,
      ...(request.registrationNumber === undefined
        ? {}
        : { registrationNumber: request.registrationNumber }),
      lines: lines.value,
      actor: personActor(input.userId),
    }),
  );
  if (!corrected.ok) return corrected;
  const cleared = await clearPaidDays(
    { ledger, booksId, actorId: input.userId },
    [corrected.value],
  );
  return cleared.ok ? corrected : cleared;
}

/**
 * Reverses one entry for a member. The key is the form's request or the
 * card: a repeat with it answers the reversal that it posted, and the engine
 * refuses a reversal under another key (`entry_already_reversed`).
 */
export async function reverseLedgerEntry(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    entryId: string;
    memo: string;
    requestKey: string;
  }>,
): Promise<BooksResult<LedgerEntry>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  return fromLedger(
    await bound.value.ledger.reverse(bound.value.booksId, input.entryId, {
      requestKey: input.requestKey,
      memo: input.memo,
      actor: personActor(input.userId),
    }),
  );
}
