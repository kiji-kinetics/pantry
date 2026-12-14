// The reach of Books into the ledger engine (Plan 110): the client of an
// Organisation's books, the actor of a member, and the refusals of the
// engine as Books answers them.
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { LedgerClient, LedgerResult } from "@kiji-kinetics/ledger-client";
import {
  jpChartTemplate,
  type AddLedgerSubAccount,
  type LedgerAccount,
  type LedgerActor,
  type LedgerBooksForm,
  type LedgerEntry,
  type LedgerEntryQuery,
  type LedgerLineInput,
  type LedgerOpenItem,
  type LedgerOpenItemQuery,
} from "@kiji-kinetics/ledger-contracts";
import { isRecord } from "@kiji-kinetics/std";
import {
  organisationLedger,
  type LedgerEnv,
} from "@kiji-kinetics/area-books-contract/server/ledger-access";
import { BOOKS_STATEMENT_ACCOUNT } from "@kiji-kinetics/area-books-contract/ui/statements";

import { readBooksBinding } from "./data/books-binding";

/** A refusal of Books, with the HTTP status of the control route. */
export type BooksFailure = Readonly<{ code: string; status: number }>;

export type BooksResult<T> = Result<T, BooksFailure>;

export type BooksScope = Readonly<{
  env: LedgerEnv;
  db: OrganisationDatabase;
  organisationId: OrganisationId;
  /**
   * Tells the open Books pages that a month changed (Plan 111), after each
   * change that the engine accepts. Null for any month.
   */
  changed?: (month: string | null) => Promise<void>;
}>;

export const UNAVAILABLE: BooksFailure = {
  code: "books_unavailable",
  status: 503,
};
export const NOT_SET_UP: BooksFailure = {
  code: "books_not_set_up",
  status: 409,
};

export function personActor(userId: string): LedgerActor {
  return { kind: "person", id: userId };
}

/**
 * The client of the Organisation's books with the limit of D4, or a refusal
 * when it has none.
 */
export async function boundLedger(scope: BooksScope): Promise<
  BooksResult<
    Readonly<{
      ledger: LedgerClient;
      booksId: string;
      receiptPostLimit: number;
    }>
  >
> {
  const binding = await readBooksBinding(scope.db, scope.organisationId);
  if (binding === null) return { ok: false, error: NOT_SET_UP };
  const ledger = await organisationLedger(
    scope.env,
    scope.organisationId,
    binding.booksId,
  );
  if (ledger === null) return { ok: false, error: UNAVAILABLE };
  const changed = scope.changed;
  return {
    ok: true,
    value: {
      ledger: changed === undefined ? ledger : signalling(ledger, changed),
      booksId: binding.booksId,
      receiptPostLimit: binding.receiptPostLimit,
    },
  };
}

/**
 * The changes of the books, and the month that each accepted change names:
 * the month of its entry or of its row that waits; null for the setup;
 * undefined for a call that changed nothing, such as a repeat of a post.
 */
const CHANGES: Readonly<
  Record<string, (value: unknown) => string | null | undefined>
> = {
  post: entryMonth,
  // A correction and a reversal change the entry in its own month too, and
  // a revised or confirmed row may have moved its date out of its month:
  // the answer names only one month, so each open page reads.
  correct: () => null,
  reverse: () => null,
  confirmDraft: () => null,
  reviseDraft: () => null,
  createDraft: draftMonth,
  dismissDraft: draftMonth,
  setUp: () => null,
  // A clearing link changes no balance of a month; each open page reads.
  linkClearing: () => null,
  // A new account and a fixed asset change no month; each open page reads.
  addAccount: () => null,
  addFixedAsset: () => null,
  retireFixedAsset: () => null,
  closeYear: () => null,
  // The write-off of a year posts on its last day.
  postDepreciation: (value) =>
    isRecord(value) && typeof value.posted === "number" && value.posted > 0
      ? null
      : undefined,
  // A statement changes no balance; its lines show on the Close sheet of
  // the month of the file, and an account on each month.
  setStatementAccount: () => null,
  addStatementLines: (value) =>
    isRecord(value) &&
    isRecord(value.import) &&
    typeof value.import.month === "string" &&
    typeof value.added === "number" &&
    value.added > 0
      ? value.import.month
      : undefined,
  linkStatementMatch: () => null,
  // A fixed entry changes no month until it posts; the page lists them.
  addFixedEntry: () => null,
  endFixedEntry: () => null,
  // The state of a month changes with its close; each open page reads it.
  beginClose: periodOf,
  finishClose: periodOf,
  stopClose: periodOf,
  emptyTemporaryAccounts: periodOf,
  postFixedEntries: (value) =>
    isRecord(value) &&
    typeof value.month === "string" &&
    typeof value.posted === "number" &&
    value.posted > 0
      ? value.month
      : undefined,
};

function periodOf(value: unknown): string | null {
  return isRecord(value) && typeof value.month === "string"
    ? value.month
    : null;
}

function entryMonth(value: unknown): string | null {
  return isRecord(value) && typeof value.period === "string"
    ? value.period
    : null;
}

function draftMonth(value: unknown): string | null {
  return isRecord(value) && typeof value.bookDate === "string"
    ? value.bookDate.slice(0, 7)
    : null;
}

/** The client of the books, which tells the pages of each accepted change. */
function signalling(
  ledger: LedgerClient,
  changed: (month: string | null) => Promise<void>,
): LedgerClient {
  return new Proxy(ledger, {
    get(target, key, receiver) {
      const value: unknown = Reflect.get(target, key, receiver);
      if (typeof value !== "function") return value;
      // The client keeps its state in private fields: each method runs on
      // the client itself, not on this proxy.
      const month = typeof key === "string" ? CHANGES[key] : undefined;
      if (month === undefined) return value.bind(target);
      return async (...args: unknown[]) => {
        const result = (await Reflect.apply(value, target, args)) as {
          ok: boolean;
          value?: unknown;
        };
        const changedMonth = result.ok ? month(result.value) : undefined;
        if (changedMonth !== undefined) await changed(changedMonth);
        return result;
      };
    },
  });
}

export function failure(
  result: LedgerResult<unknown> & { ok: false },
): BooksFailure {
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

export function fromLedger<T>(result: LedgerResult<T>): BooksResult<T> {
  return result.ok
    ? { ok: true, value: result.value }
    : { ok: false, error: failure(result) };
}

/**
 * Adds a sub-account that the account lacks, such as the sub-account of a
 * member or of a payment provider. A sub-account that is there, or that a
 * call at the same time added, counts as added.
 */
export async function ensureSubAccount(
  ledger: LedgerClient,
  booksId: string,
  account: LedgerAccount,
  sub: Omit<AddLedgerSubAccount, "accountCode">,
): Promise<BooksResult<true>> {
  if (account.subAccounts.some((each) => each.code === sub.code))
    return { ok: true, value: true };
  const added = await ledger.addSubAccount(booksId, {
    ...sub,
    accountCode: account.code,
  });
  return added.ok || added.code === "sub_account_exists"
    ? { ok: true, value: true }
    : { ok: false, error: failure(added) };
}

/**
 * Adds each account of `codes` that the books lack, from the chart template
 * of Japan: books that were set up before an account came into the template
 * get it on its first use (Plan 113). An account that a call at the same
 * time added counts as added. A code that neither the books nor the
 * template has answers `books_account_missing`.
 */
export async function ensureAccounts(
  ledger: LedgerClient,
  booksId: string,
  books: Readonly<{
    form: LedgerBooksForm;
    accounts: readonly LedgerAccount[];
  }>,
  codes: readonly string[],
): Promise<BooksResult<true>> {
  const template = jpChartTemplate(books.form).accounts;
  for (const code of new Set(codes)) {
    if (books.accounts.some((each) => each.code === code)) continue;
    const account = template.find((each) => each.code === code);
    if (account === undefined)
      return {
        ok: false,
        error: { code: "books_account_missing", status: 409 },
      };
    const added = await ledger.addAccount(booksId, account);
    if (!added.ok && added.code !== "account_exists")
      return { ok: false, error: failure(added) };
  }
  return { ok: true, value: true };
}

/**
 * The code of a sub-account of one person or one supplier, such as
 * `member-<user id>` or `supplier-<supplier id>`: one for each, for good.
 */
export function subAccountCodeOf(prefix: string, id: string): string {
  return `${prefix}-${id.toLowerCase().replace(/[^a-z0-9_.-]/gu, "-")}`.slice(
    0,
    64,
  );
}

/**
 * A line that Books builds from a source, such as a closed day or a
 * payout; an account of null is for the person to choose.
 */
type SourceLine = Omit<LedgerLineInput, "accountCode" | "subAccountCode"> &
  Readonly<{ accountCode: string | null; subAccountCode?: string }>;

/** The lines as the engine posts them, or null when one has no account. */
export function postableLines(
  lines: readonly SourceLine[],
): LedgerLineInput[] | null {
  const posted: LedgerLineInput[] = [];
  for (const { accountCode, subAccountCode, ...line } of lines) {
    if (accountCode === null) return null;
    posted.push({
      ...line,
      accountCode,
      ...(subAccountCode === undefined ? {} : { subAccountCode }),
    });
  }
  return posted;
}

/**
 * The source ids of the entries of one source kind in a month: posted,
 * reversed or replaced. A person decided each of them, so none posts again.
 */
export async function sourceIdsOfMonth(
  ledger: LedgerClient,
  booksId: string,
  query: MonthSourceQuery,
): Promise<Set<string> | Extract<BooksResult<never>, { ok: false }>> {
  const entries = await allEntries(ledger, booksId, query);
  if (!entries.ok) return entries;
  return new Set(entries.value.map((entry) => entry.source.id));
}

type MonthSourceQuery = Readonly<{ month: string; sourceKind: string }>;

/** Each entry of a query, page by page. */
export async function allEntries(
  ledger: LedgerClient,
  booksId: string,
  query: Omit<LedgerEntryQuery, "cursor">,
): Promise<BooksResult<LedgerEntry[]>> {
  const listed = await allEntries(ledger, booksId, query);
  return listed.ok ? { ok: true, value: listed.value.entries } : listed;
}

/**
 * Each entry of a query, page after page to the last page, or to
 * `pageLimit` pages: the engine gives at most 500 entries a page, oldest
 * first. `truncated` says that more entries follow the last page read.
 */
export async function allEntries(
  ledger: LedgerClient,
  booksId: string,
  query: Omit<LedgerEntryQuery, "cursor">,
  pageLimit = Number.POSITIVE_INFINITY,
): Promise<
  BooksResult<Readonly<{ entries: LedgerEntry[]; truncated: boolean }>>
> {
  const entries: LedgerEntry[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < pageLimit; page += 1) {
    const listed = await ledger.listEntries(booksId, {
      ...query,
      ...(cursor === null ? {} : { cursor }),
    });
    if (!listed.ok) return { ok: false, error: failure(listed) };
    entries.push(...listed.value.entries);
    cursor = listed.value.nextCursor;
    if (cursor === null) break;
  }
  return { ok: true, value: { entries, truncated: cursor !== null } };
}

/** The most pages of open items that one read follows: 20,000 lines. */
const OPEN_ITEM_PAGES = 40;

/**
 * Each open line of an account (and a sub-account) at a date, the default
 * today, page by page: the oldest first. A page that does not move on (an
 * engine before the paging) ends the read.
 */
export async function allOpenItems(
  ledger: LedgerClient,
  booksId: string,
  query: Omit<LedgerOpenItemQuery, "after">,
): Promise<BooksResult<LedgerOpenItem[]>> {
  const items: LedgerOpenItem[] = [];
  const seen = new Set<string>();
  let after: string | undefined;
  for (let page = 0; page < OPEN_ITEM_PAGES; page += 1) {
    const listed = await ledger.listOpenItems(booksId, {
      ...query,
      ...(after === undefined ? {} : { after }),
    });
    if (!listed.ok) return { ok: false, error: failure(listed) };
    const first = listed.value.items[0];
    if (first !== undefined && seen.has(itemKey(first))) break;
    for (const item of listed.value.items) seen.add(itemKey(item));
    items.push(...listed.value.items);
    const last = listed.value.items.at(-1);
    if (!listed.value.truncated || last === undefined) break;
    after = itemKey(last);
  }
  return { ok: true, value: items };
}

function itemKey(item: Pick<LedgerOpenItem, "entryId" | "lineNo">): string {
  return `${item.entryId}:${item.lineNo}`;
}

/**
 * The 普通預金 line of a bank account: the named sub-account, else the
 * shop's one bank account, else the account with no sub-account when the
 * shop names none. Null for a name that is not a bank account, and for no
 * name when the shop has two or more: then a person chooses.
 */
export function bankLine(
  accounts: readonly LedgerAccount[],
  subAccountCode: string | null | undefined,
): Readonly<{ accountCode: string; subAccountCode?: string }> | null {
  const deposits = accounts.find((each) => each.code === BANK_ACCOUNT);
  if (deposits === undefined) return null;
  const banks = deposits.subAccounts.filter(
    (sub) => sub.role === "bank_account",
  );
  if (subAccountCode !== null && subAccountCode !== undefined) {
    const named = banks.find((sub) => sub.code === subAccountCode);
    return named === undefined
      ? null
      : { accountCode: deposits.code, subAccountCode: named.code };
  }
  if (banks.length > 1) return null;
  return banks[0] === undefined
    ? { accountCode: deposits.code }
    : { accountCode: deposits.code, subAccountCode: banks[0].code };
}

/** The account of the shop's bank accounts: 普通預金. */
export const BANK_ACCOUNT = BOOKS_STATEMENT_ACCOUNT.bank;
