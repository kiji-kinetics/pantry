// The Books adapter (Plan 110): the books of an Organisation in the ledger
// engine. One Organisation has one set of books with the Japan pack. An admin
// sets them up with the business year and the opening entry, posts a manual
// entry and reverses an entry. Each entry names the member as its actor.
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { LedgerClient, LedgerResult } from "@kiji-kinetics/ledger-client";
import type {
  LedgerAccountLedger,
  LedgerActor,
  LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import {
  PANTRY_LEDGER_APP_ID,
  ledgerOperator,
  organisationLedger,
  type LedgerEnv,
} from "@kiji-kinetics/area-books-contract/server/ledger-access";
import type {
  BooksManualEntryRequest,
  BooksMonthView,
  BooksSetupRequest,
  BooksView,
} from "@kiji-kinetics/area-books-contract/ui/books-view";

import { bindBooks, readBooksBinding } from "./data/books-binding";

/** A refusal of Books, with the HTTP status of the control route. */
export type BooksFailure = Readonly<{ code: string; status: number }>;

type BooksResult<T> = Result<T, BooksFailure>;

type BooksScope = Readonly<{
  env: LedgerEnv;
  db: OrganisationDatabase;
  organisationId: OrganisationId;
}>;

const UNAVAILABLE: BooksFailure = { code: "books_unavailable", status: 503 };
const NOT_SET_UP: BooksFailure = { code: "books_not_set_up", status: 409 };

function personActor(userId: string): LedgerActor {
  return { kind: "person", id: userId };
}

/** The client of the Organisation's books, or a refusal when it has none. */
async function boundLedger(
  scope: BooksScope,
): Promise<BooksResult<Readonly<{ ledger: LedgerClient; booksId: string }>>> {
  const binding = await readBooksBinding(scope.db, scope.organisationId);
  if (binding === null) return { ok: false, error: NOT_SET_UP };
  const ledger = await organisationLedger(
    scope.env,
    scope.organisationId,
    binding.booksId,
  );
  return ledger === null
    ? { ok: false, error: UNAVAILABLE }
    : { ok: true, value: { ledger, booksId: binding.booksId } };
}

function failure(result: LedgerResult<unknown> & { ok: false }): BooksFailure {
  if (
    result.code === "engine_unavailable" ||
    result.code === "response_invalid"
  )
    return UNAVAILABLE;
  return {
    code: result.code,
    status: result.status === 400 ? 422 : result.status,
  };
}

function fromLedger<T>(result: LedgerResult<T>): BooksResult<T> {
  return result.ok
    ? { ok: true, value: result.value }
    : { ok: false, error: failure(result) };
}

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
  if (!state.ok) return { ok: false, error: failure(state) };
  if (state.value.state === "not_set_up")
    return { ok: true, value: { state: "not_set_up" } };
  const periods = await ledger.listPeriods(booksId);
  if (!periods.ok) return { ok: false, error: failure(periods) };
  return {
    ok: true,
    value: { ...state.value, periods: periods.value.periods },
  };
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
  const [trialBalance, entries] = await Promise.all([
    ledger.trialBalance(booksId, month),
    allEntries(ledger, booksId, { month }),
  ]);
  if (!trialBalance.ok) return { ok: false, error: failure(trialBalance) };
  if (!entries.ok) return entries;
  return {
    ok: true,
    value: { month, trialBalance: trialBalance.value, entries: entries.value },
  };
}

/** The most pages of a month that the Books page reads: 5,000 entries. */
const MONTH_PAGE_LIMIT = 10;

/** Each entry of a query, page after page. */
async function allEntries(
  ledger: LedgerClient,
  booksId: string,
  query: Readonly<{ month: string }>,
): Promise<BooksResult<LedgerEntry[]>> {
  const entries: LedgerEntry[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MONTH_PAGE_LIMIT; page += 1) {
    const listed = await ledger.listEntries(booksId, {
      ...query,
      ...(cursor === null ? {} : { cursor }),
    });
    if (!listed.ok) return { ok: false, error: failure(listed) };
    entries.push(...listed.value.entries);
    cursor = listed.value.nextCursor;
    if (cursor === null) break;
  }
  return { ok: true, value: entries };
}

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
 * Posts a manual entry (振替伝票). The key of the request is the source id, so
 * a second send of the same request answers the entry of the first.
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
  const source = { kind: "manual", id: input.requestKey };
  const posted = await ledger.post(booksId, {
    bookDate: input.request.bookDate,
    source,
    memo: input.request.memo,
    actor: personActor(input.userId),
    lines: input.request.lines,
  });
  if (posted.ok || posted.code !== "source_already_posted")
    return fromLedger(posted);
  const earlier = await ledger.listEntries(booksId, {
    sourceKind: source.kind,
    sourceId: source.id,
  });
  const first = earlier.ok
    ? earlier.value.entries.find(
        (entry) =>
          entry.reversesEntryId === null && entry.replacesEntryId === null,
      )
    : undefined;
  return first === undefined ? fromLedger(posted) : { ok: true, value: first };
}

/** Reverses one entry for a member. The engine refuses a second reversal. */
export async function reverseLedgerEntry(
  scope: BooksScope,
  input: Readonly<{ userId: string; entryId: string; memo: string }>,
): Promise<BooksResult<LedgerEntry>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  return fromLedger(
    await bound.value.ledger.reverse(bound.value.booksId, input.entryId, {
      memo: input.memo,
      actor: personActor(input.userId),
    }),
  );
}
