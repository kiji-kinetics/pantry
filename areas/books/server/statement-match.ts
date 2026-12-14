// The match of statement lines to the books (Plan 110 phase 7, part 2). Each
// new line of a bank or card statement looks for the entries that it proves,
// by fixed rules and in this order:
//   1. entries in the books: a line of the account on the line's side, with
//      the line's amount (or two or three entries that add up to it), within
//      7 days, that no other line matches: a payout (its 普通預金 net), a fixed
//      entry, a receipt paid by card, the net pay of a pay run;
//   2. a fixed entry of the month that is not posted yet: the line waits for
//      the month close, which posts the fixed entry and matches the line;
//   3. a bank line out whose text names a fee (手数料), of at most ¥1,000:
//      Books posts the fee;
//   4. cash between the safe and the bank (ATM, 現金, 預入, 引出, with no
//      transfer word): Books posts the move against 現金 (金庫);
//   5. a bank line out that pays open bills of one supplier (買掛金, the open
//      items), with a transfer fee (振込手数料) of at most ¥1,000 in it, when
//      its text is a transfer or names the supplier: Books posts the payment,
//      which clears the bills;
//   6. a bank line out that pays a card's statement (未払金 of the card at the
//      closing day of the month before the line, the common 締め日 and
//      支払日 of a Japanese card), when its text is a transfer or a debit or
//      names the card: Books posts the payment;
//   7. a payout of KOMOJU or GMO (before the cash rule, so `KOMOJU ご入金` is
//      no cash): a row waits for the fee of the provider's statement;
//   8. else a row waits for a person: Add a receipt or No receipt.
// A rule reads the text in one form: full-width letters and half-width kana
// as NFKC gives them, upper case, with no spaces.
// An entry that Books posts here has the line as its source, so a second
// match of the line posts nothing; a match is a link of the engine
// (`ledger_statement_match`), keyed by the line and its entries. When a
// person reversed the entry of a rule, the line is open again, and the next
// match posts as the replacement of that entry; the clearing of a payment is
// keyed by the line and its entry, so the replacement clears again.
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import { sha256Hex } from "@kiji-kinetics/std";
import {
  LEDGER_STATEMENT_LINE_SOURCE,
  ledgerCardClosingDate,
  ledgerDateBefore,
  ledgerEntryStatus,
  ledgerFixedEntryPlan,
  ledgerFixedEntrySource,
  ledgerNextMonth,
  ledgerPreviousMonth,
  type LedgerAccount,
  type LedgerActor,
  type LedgerDraftLine,
  type LedgerEntry,
  type LedgerLineInput,
  type LedgerOpenItem,
  type LedgerStatementAccount,
  type LedgerStatementLineView,
} from "@kiji-kinetics/ledger-contracts";
import {
  BOOKS_TRANSFER_FEE_LIMIT,
  booksReason,
} from "@kiji-kinetics/area-books-contract/ui/books-view";

import { billPaymentLines } from "./bills";

import {
  allEntries,
  allOpenItems,
  ensureSubAccount,
  failure,
  sourceIdsOfMonth,
  type BooksResult,
} from "./ledger-scope";
import {
  BANK_LINE_PROVIDERS,
  providerFeeSubAccount,
  providerSubAccount,
} from "./providers";
import type { SetUpState } from "./receipts";

/** A transfer fee or a bank fee is at most this much. */
const FEE_LIMIT = BOOKS_TRANSFER_FEE_LIMIT;
/** A book line matches a statement line within this many days. */
const MATCH_DAYS = 7;
/** A sum of entries matches with at most this many entries. */
const SUM_SIZE = 3;
/** The subset search of bills looks at most at this many bills. */
const SUBSET_LIMIT = 12;
/** The clearing links of one engine call. */
const CLEARING_BATCH = 50;

const PAYABLES = "accounts_payable";
const SAFE = { accountCode: "cash", subAccountCode: "safe" } as const;

const CASH_IN = /ATM|現金|預入|ご入金/u;
const CASH_OUT = /ATM|現金|引出|引き出/u;
const FEE_TEXT = /手数料/u;
const TRANSFER = /振込|振替|フリコミ|フリカエ/u;
/** The words of a payment from a bank account: a transfer or a debit. */
const PAYMENT = /振込|振替|引落|フリコミ|フリカエ|ヒキオトシ|ジドウハライコミ/u;
/** The words of a card's debit. */
const CARD = /カード|CARD/u;

export type MatchContext = Readonly<{
  ledger: LedgerClient;
  booksId: string;
  state: SetUpState;
  actor: LedgerActor;
  /** Every account of the shop with statements. */
  statementAccounts: readonly LedgerStatementAccount[];
}>;

/** What became of one line. */
type LineOutcome = "matched" | "at_close" | "waiting" | "fee";

/** A line of the books that a statement line can match. */
type BookLine = Readonly<{
  entryId: string;
  bookDate: string;
  amount: number;
  seq: number;
}>;

/**
 * How a match runs: `post` (an upload) links the lines that entries prove,
 * leaves a line of a fixed entry for the close and lets the rules post or
 * leave a row; `link` (the month close after its posts) only links lines to
 * entries in the books; `plan` (a read) writes nothing and names what each
 * line would be.
 */
type MatchMode = "post" | "link" | "plan";

/**
 * Matches each line that no entry proves yet and that has no row, in the
 * order of the statement, and answers what became of each.
 */
export async function matchStatementLines(
  context: MatchContext,
  account: LedgerStatementAccount,
  lines: readonly LedgerStatementLineView[],
  mode: MatchMode,
): Promise<BooksResult<ReadonlyMap<string, LineOutcome>>> {
  const outcomes = new Map<string, LineOutcome>();
  const open = lines.filter(
    (line) => line.matchedAmount === 0 && line.draftId === null,
  );
  if (open.length === 0) return { ok: true, value: outcomes };
  const dates = open.map((line) => line.date).sort();
  const books = await bookLines(context, account, {
    from: ledgerDateBefore(dates[0]!, MATCH_DAYS),
    to: dateAfter(dates.at(-1)!, MATCH_DAYS),
  });
  if (!books.ok) return books;
  const planned =
    mode === "link"
      ? { ok: true as const, value: [] as BookLine[] }
      : await plannedFixedEntries(context, account, dates);
  if (!planned.ok) return planned;
  const used = new Set<string>(books.value.used);
  for (const line of open) {
    const near = (each: BookLine) =>
      !used.has(each.entryId) &&
      Math.abs(daysBetween(each.bookDate, line.date)) <= MATCH_DAYS;
    const found = sumOf(books.value.lines.filter(near), line.amount, line.date);
    if (found !== null) {
      if (mode !== "plan") {
        const linked = await linkLine(context, line, found);
        if (!linked.ok) return linked;
      }
      for (const each of found) used.add(each.entryId);
      outcomes.set(line.lineId, "matched");
      continue;
    }
    if (mode === "link") continue;
    const due = sumOf(planned.value.filter(near), line.amount, line.date);
    if (due !== null && due.length === 1) {
      used.add(due[0]!.entryId);
      outcomes.set(line.lineId, "at_close");
      continue;
    }
    if (mode === "plan") continue;
    const ruled = await postByRule(context, account, line);
    if (!ruled.ok) return ruled;
    if (ruled.value !== null) outcomes.set(line.lineId, ruled.value);
  }
  return { ok: true, value: outcomes };
}

/**
 * The live lines of the account in the books between two dates, on the
 * side that a statement line moves, and the entries that a line of the
 * account matches already. A line with no sub-account counts for the
 * shop's one bank account or card.
 */
async function bookLines(
  context: MatchContext,
  account: LedgerStatementAccount,
  window: Readonly<{ from: string; to: string }>,
): Promise<
  BooksResult<Readonly<{ lines: BookLine[]; used: ReadonlySet<string> }>>
> {
  const { ledger, booksId } = context;
  const single =
    context.statementAccounts.filter(
      (each) => each.accountCode === account.accountCode,
    ).length === 1;
  const lines: BookLine[] = [];
  const used = new Set<string>();
  for (const month of monthsOf(window.from, window.to)) {
    const entries = await allEntries(ledger, booksId, {
      month,
      accountCode: account.accountCode,
    });
    if (!entries.ok) return entries;
    for (const entry of entries.value.entries) {
      if (ledgerEntryStatus(entry) !== "live") continue;
      if (entry.bookDate < window.from || entry.bookDate > window.to) continue;
      const amount = accountAmount(entry, account, single);
      if (amount !== 0)
        lines.push({
          entryId: entry.entryId,
          bookDate: entry.bookDate,
          amount,
          seq: lines.length,
        });
    }
    const statement = await ledger.listStatementLines(booksId, {
      accountCode: account.accountCode,
      subAccountCode: account.subAccountCode,
      month,
    });
    if (!statement.ok) return { ok: false, error: failure(statement) };
    for (const line of statement.value.lines)
      for (const match of line.matches) used.add(match.entryId);
  }
  return { ok: true, value: { lines, used } };
}

/**
 * The signed amount that an entry moves the statement's balance: debit of a
 * bank account and credit of a card grow it. Zero for an entry with no line
 * of the account.
 */
function accountAmount(
  entry: LedgerEntry,
  account: LedgerStatementAccount,
  single: boolean,
): number {
  const grows = account.kind === "bank" ? "debit" : "credit";
  return entry.lines
    .filter(
      (line) =>
        line.accountCode === account.accountCode &&
        (line.subAccountCode === account.subAccountCode ||
          (single && line.subAccountCode === null)),
    )
    .reduce(
      (sum, line) => sum + (line.side === grows ? line.amount : -line.amount),
      0,
    );
}

/**
 * The fixed entries of the months of the lines that are not posted yet, as
 * the lines that they will post to a bank account.
 */
async function plannedFixedEntries(
  context: MatchContext,
  account: LedgerStatementAccount,
  dates: readonly string[],
): Promise<BooksResult<BookLine[]>> {
  if (account.kind !== "bank") return { ok: true, value: [] };
  const { ledger, booksId } = context;
  const fixed = await ledger.listFixedEntries(booksId);
  if (!fixed.ok) return { ok: false, error: failure(fixed) };
  const single =
    context.statementAccounts.filter((each) => each.kind === "bank").length ===
    1;
  const planned: BookLine[] = [];
  for (const month of new Set(dates.map((date) => date.slice(0, 7)))) {
    const posted = await sourceIdsOfMonth(ledger, booksId, {
      month,
      sourceKind: "fixed_entry",
    });
    if (!(posted instanceof Set)) return posted;
    for (const each of fixed.value.fixedEntries) {
      const due = ledgerFixedEntryPlan(each, month);
      const source = ledgerFixedEntrySource(each.fixedEntryId, month);
      if (due === undefined || posted.has(source.id)) continue;
      const paid = due.lines
        .filter(
          (line) =>
            line.accountCode === account.accountCode &&
            ((line.subAccountCode ?? null) === account.subAccountCode ||
              (single && line.subAccountCode === undefined)),
        )
        .reduce(
          (sum, line) =>
            sum + (line.side === "debit" ? line.amount : -line.amount),
          0,
        );
      if (paid !== 0)
        planned.push({
          entryId: source.id,
          bookDate: due.bookDate,
          amount: paid,
          seq: planned.length,
        });
    }
  }
  return { ok: true, value: planned };
}

/**
 * The book lines that a statement line of `amount` (signed, as the line
 * moves the balance) proves: one with the same amount, the nearest date
 * first; else two or three within 3 days that add up to it, when one set
 * only does.
 */
function sumOf(
  lines: readonly BookLine[],
  amount: number,
  date: string,
): readonly BookLine[] | null {
  const distance = (line: BookLine) =>
    Math.abs(daysBetween(line.bookDate, date));
  const same = lines
    .filter((line) => line.amount === amount)
    .toSorted(
      (first, second) =>
        distance(first) - distance(second) || first.seq - second.seq,
    );
  if (same.length > 0) return [same[0]!];
  const near = lines
    .filter(
      (line) =>
        Math.sign(line.amount) === Math.sign(amount) && distance(line) <= 3,
    )
    .slice(0, SUBSET_LIMIT);
  let found: BookLine[] | null = null;
  for (const set of subsets(near, SUM_SIZE)) {
    if (set.length < 2) continue;
    if (set.reduce((sum, line) => sum + line.amount, 0) !== amount) continue;
    if (found !== null) return null;
    found = set;
  }
  return found;
}

/** Each set of at most `size` items, in order. */
function* subsets<T>(items: readonly T[], size: number): Generator<T[]> {
  function* from(start: number, chosen: T[]): Generator<T[]> {
    if (chosen.length > 0) yield chosen;
    if (chosen.length === size) return;
    for (let index = start; index < items.length; index += 1)
      yield* from(index + 1, [...chosen, items[index]!]);
  }
  yield* from(0, []);
}

/**
 * Links a line to the entries that it proves. The key is the line and its
 * entries: a repeat links nothing again, and a line whose entry was
 * corrected since (the reversal ends its match) links to the new entry
 * under a key of its own.
 */
async function linkLine(
  context: MatchContext,
  line: LedgerStatementLineView,
  entries: readonly Readonly<{ entryId: string; amount: number }>[],
): Promise<BooksResult<true>> {
  const ids = entries.map((each) => each.entryId).sort();
  const digest = await sha256Hex(JSON.stringify(ids));
  const linked = await context.ledger.linkStatementMatch(context.booksId, {
    requestKey: `statement:${line.lineId}:${digest.slice(0, 40)}`,
    actor: context.actor,
    links: entries.map((each) => ({
      lineId: line.lineId,
      entryId: each.entryId,
      amount: Math.abs(each.amount),
    })),
  });
  return linked.ok
    ? { ok: true, value: true }
    : { ok: false, error: failure(linked) };
}

/**
 * Links a line to the one entry that its row or a rule posted, for the
 * whole of the line. A repeat links nothing again.
 */
export async function linkLineToEntry(
  context: Pick<MatchContext, "ledger" | "booksId" | "actor">,
  line: Pick<LedgerStatementLineView, "lineId" | "amount">,
  entryId: string,
): Promise<BooksResult<true>> {
  return linkLine(context as MatchContext, line as LedgerStatementLineView, [
    { entryId, amount: line.amount },
  ]);
}

/**
 * The rules 3 to 8 for one line that no entry proves. Null for a line whose
 * row a person decided already (a dismissed row): it stays as it is.
 */
async function postByRule(
  context: MatchContext,
  account: LedgerStatementAccount,
  line: LedgerStatementLineView,
): Promise<BooksResult<LineOutcome | null>> {
  const amount = Math.abs(line.amount);
  const text = plainText(line.text);
  if (account.kind === "bank" && line.amount < 0) {
    if (FEE_TEXT.test(text) && amount <= FEE_LIMIT)
      return matched(
        await postLine(context, account, line, {
          memo: line.text,
          other: [
            { accountCode: "fees", side: "debit", amount, memo: "振込手数料" },
          ],
        }),
      );
    if (CASH_OUT.test(text) && !TRANSFER.test(text))
      return matched(
        await postLine(context, account, line, {
          memo: "預金から金庫へ",
          other: [{ ...SAFE, side: "debit", amount, memo: line.text }],
        }),
      );
    for (const rule of [supplierPayment, cardPayment]) {
      const paid = await rule(context, account, line);
      if (!paid.ok || paid.value !== null) return matched(paid);
    }
  }
  if (account.kind === "bank" && line.amount > 0) {
    const provider = BANK_LINE_PROVIDERS.find(([words]) =>
      words.test(line.text),
    )?.[1];
    if (provider !== undefined)
      return providerRow(context, account, line, provider);
    if (CASH_IN.test(text) && !TRANSFER.test(text))
      return matched(
        await postLine(context, account, line, {
          memo: "金庫から預入",
          other: [{ ...SAFE, side: "credit", amount, memo: line.text }],
        }),
      );
  }
  return waitingRow(context, account, line, []);
}

/** A text as the rules read it: NFKC, upper case, no spaces. */
function plainText(text: string): string {
  return text.normalize("NFKC").toUpperCase().replace(/\s/gu, "");
}

/**
 * Whether the text of a bank line can be a payment to a payee: it has one
 * of the words, or it names the payee (the Japanese or the English name of
 * its sub-account).
 */
function paysTo(
  text: string,
  words: readonly RegExp[],
  names: readonly string[],
): boolean {
  const plain = plainText(text);
  return (
    words.some((each) => each.test(plain)) ||
    names.some((name) => {
      const each = plainText(name);
      return each.length >= 2 && plain.includes(each);
    })
  );
}

/** The line of the statement's own account in an entry or a row. */
function ownLine(
  account: LedgerStatementAccount,
  line: Pick<LedgerStatementLineView, "amount" | "text">,
): LedgerLineInput {
  const grows = account.kind === "bank" ? "debit" : "credit";
  const shrinks = grows === "debit" ? "credit" : "debit";
  return {
    accountCode: account.accountCode,
    subAccountCode: account.subAccountCode,
    side: line.amount > 0 ? grows : shrinks,
    amount: Math.abs(line.amount),
    memo: line.text,
  };
}

/** A clearing link of the first line of a payment that a rule posts. */
type PaidLine = Readonly<{
  entryId: string;
  lineNo: number;
  amount: number;
}>;

/**
 * Posts the entry of a rule with the line as its source, clears what its
 * first line pays, and matches the line, in this order: a clearing call
 * that fails leaves the line open, so the next match of the line posts
 * nothing new (the engine answers the post) and clears again. The keys of
 * the clearing are the line and the entry. The source's entry that a person
 * reversed answers a repeat of its post, so the post replaces it
 * (`replacesEntryId`).
 */
async function postLine(
  context: MatchContext,
  account: LedgerStatementAccount,
  line: LedgerStatementLineView,
  entry: Readonly<{
    memo: string;
    counterparty?: string;
    other: readonly LedgerLineInput[];
    clears?: readonly PaidLine[];
  }>,
): Promise<BooksResult<LedgerEntry>> {
  const { ledger, booksId } = context;
  const source = { kind: LEDGER_STATEMENT_LINE_SOURCE, id: line.lineId };
  const request = {
    bookDate: line.date,
    source,
    memo: entry.memo.slice(0, 200),
    ...(entry.counterparty === undefined
      ? {}
      : { counterparty: entry.counterparty.slice(0, 120) }),
    actor: context.actor,
    lines: [...entry.other, ownLine(account, line)],
  };
  let posted = await ledger.post(booksId, request);
  if (
    (posted.ok && ledgerEntryStatus(posted.value) !== "live") ||
    (!posted.ok && posted.code === "source_conflict")
  ) {
    const earlier = await allEntries(ledger, booksId, {
      sourceKind: source.kind,
      sourceId: source.id,
    });
    if (!earlier.ok) return earlier;
    const reversed = earlier.value.entries.find(
      (each) => ledgerEntryStatus(each) === "reversed",
    );
    if (reversed !== undefined)
      posted = await ledger.post(booksId, {
        ...request,
        replacesEntryId: reversed.entryId,
      });
  }
  if (!posted.ok) return { ok: false, error: failure(posted) };
  const payment = posted.value;
  const links = (entry.clears ?? []).map((each) => ({
    clearing: { entryId: payment.entryId, lineNo: payment.lines[0]!.lineNo },
    cleared: { entryId: each.entryId, lineNo: each.lineNo },
    amount: each.amount,
  }));
  for (let start = 0; start < links.length; start += CLEARING_BATCH) {
    const batch = start / CLEARING_BATCH;
    const cleared = await ledger.linkClearing(booksId, {
      requestKey: `statement:${line.lineId}:${payment.entryId}${batch === 0 ? "" : `:${batch}`}`,
      actor: context.actor,
      links: links.slice(start, start + CLEARING_BATCH),
    });
    if (!cleared.ok) return { ok: false, error: failure(cleared) };
  }
  const linked = await linkLineToEntry(context, line, payment.entryId);
  return linked.ok ? { ok: true, value: payment } : linked;
}

/**
 * The outcome `matched` of a post, or its refusal. A refusal `draft_exists`
 * is a row of the line that a person decided: null, the line stays.
 */
function matched(result: BooksResult<unknown>): BooksResult<"matched" | null> {
  if (result.ok) return { ok: true, value: "matched" };
  return result.error.code === "draft_exists"
    ? { ok: true, value: null }
    : result;
}

/**
 * Rule 5: a bank line out that pays open bills of one supplier, the oldest
 * first or any set of at most 12, with a transfer fee of at most ¥1,000 in
 * it, when the line's text is a transfer or names the supplier. A bill is
 * open today (a later payment counts) and booked on or before the line. One
 * supplier and one set only; else no match.
 */
async function supplierPayment(
  context: MatchContext,
  account: LedgerStatementAccount,
  line: LedgerStatementLineView,
): Promise<BooksResult<true | null>> {
  const { ledger, booksId } = context;
  const open = await allOpenItems(ledger, booksId, { accountCode: PAYABLES });
  if (!open.ok) return open;
  const amount = Math.abs(line.amount);
  const named = (sub: string) =>
    paysTo(
      line.text,
      [PAYMENT],
      subNames(context.state.accounts, PAYABLES, sub),
    );
  const bySupplier = new Map<string, LedgerOpenItem[]>();
  for (const item of open.value)
    if (
      item.side === "credit" &&
      item.subAccountCode !== null &&
      item.bookDate <= line.date &&
      named(item.subAccountCode)
    )
      bySupplier.set(item.subAccountCode, [
        ...(bySupplier.get(item.subAccountCode) ?? []),
        item,
      ]);
  type Found = Readonly<{
    sub: string;
    bills: readonly LedgerOpenItem[];
    fee: number;
  }>;
  const found: Found[] = [];
  for (const [sub, bills] of bySupplier) {
    const fits = (set: readonly LedgerOpenItem[]) => {
      const paid = set.reduce((sum, bill) => sum + bill.openAmount, 0);
      const fee = amount - paid;
      return set.length > 0 && fee >= 0 && fee <= FEE_LIMIT ? fee : null;
    };
    const sets: LedgerOpenItem[][] = [];
    for (let size = 1; size <= bills.length; size += 1)
      if (fits(bills.slice(0, size)) !== null) sets.push(bills.slice(0, size));
    if (sets.length === 0)
      for (const set of subsets(bills.slice(0, SUBSET_LIMIT), SUBSET_LIMIT))
        if (fits(set) !== null) sets.push(set);
    // The set with no fee wins over a set with a fee; two sets are no match.
    const exact = sets.filter((set) => fits(set) === 0);
    const chosen = exact.length > 0 ? exact : sets;
    if (chosen.length === 1)
      found.push({ sub, bills: chosen[0]!, fee: fits(chosen[0]!)! });
    else if (chosen.length > 1) return { ok: true, value: null };
  }
  if (found.length !== 1) return { ok: true, value: null };
  const { sub, bills, fee } = found[0]!;
  const paid = amount - fee;
  const name = subName(context.state.accounts, PAYABLES, sub);
  // The payment line clears each bill that it pays.
  const entry = await postLine(context, account, line, {
    memo: `振込 ${name}`,
    counterparty: name,
    other: billPaymentLines(sub, { paid, bills: bills.length, fee }),
    clears: bills.map((bill) => ({
      entryId: bill.entryId,
      lineNo: bill.lineNo,
      amount: bill.openAmount,
    })),
  });
  return entry.ok ? { ok: true, value: true } : entry;
}

/**
 * Rule 6: a bank line out that pays a card, when its text is a transfer, a
 * debit or the card: the card's statement balance of a closing day, else
 * its lines still open today up to that day, equals the line. The closing
 * day of the month before the line comes first (締め日, then 支払日 in the
 * next month: a card that closes on the 15th and pays on the 27th pays on
 * Nov 27 the cycle of Oct 15), then the one of the line's own month on or
 * before it, then the one two months before. Books posts the payment, which
 * clears the lines.
 */
async function cardPayment(
  context: MatchContext,
  account: LedgerStatementAccount,
  line: LedgerStatementLineView,
): Promise<BooksResult<true | null>> {
  const { ledger, booksId } = context;
  const amount = Math.abs(line.amount);
  const cards = context.statementAccounts.filter(
    (each) =>
      each.kind === "card" &&
      each.closingDay !== null &&
      paysTo(
        line.text,
        [PAYMENT, CARD],
        subNames(context.state.accounts, each.accountCode, each.subAccountCode),
      ),
  );
  for (const card of cards) {
    const open = await allOpenItems(ledger, booksId, {
      accountCode: card.accountCode,
      subAccountCode: card.subAccountCode,
    });
    if (!open.ok) return open;
    const cycle = await paidCycle(context, card, line, open.value);
    if (!cycle.ok) return cycle;
    if (cycle.value === null) continue;
    const { closing, owed } = cycle.value;
    const name = subName(
      context.state.accounts,
      card.accountCode,
      card.subAccountCode,
    );
    // The payment clears the card's open lines up to the closing day, the
    // oldest first, up to its amount.
    let left = amount;
    const clears: PaidLine[] = [];
    for (const item of owed) {
      if (left === 0) break;
      const part = Math.min(left, item.openAmount);
      clears.push({ entryId: item.entryId, lineNo: item.lineNo, amount: part });
      left -= part;
    }
    const entry = await postLine(context, account, line, {
      memo: `${name} 引落 ${closing}`,
      counterparty: name,
      other: [
        {
          accountCode: card.accountCode,
          subAccountCode: card.subAccountCode,
          side: "debit",
          amount,
          memo: `${name} ${closing}締め`,
        },
      ],
      clears,
    });
    return entry.ok ? { ok: true, value: true } : entry;
  }
  return { ok: true, value: null };
}

/**
 * Rule 7: a payout of KOMOJU or GMO waits as a row with the net on the bank
 * line, and the fee and the gross for the admin to fill from the
 * provider's statement (statements.ts posts it).
 */
async function providerRow(
  context: MatchContext,
  account: LedgerStatementAccount,
  line: LedgerStatementLineView,
  provider: string,
): Promise<BooksResult<"fee" | null>> {
  const { ledger, booksId, state } = context;
  const receivable = providerSubAccount(provider);
  const fees = providerFeeSubAccount(provider);
  for (const [code, sub] of [
    ["accounts_receivable", receivable],
    ["fees", fees],
  ] as const) {
    const parent = state.accounts.find((each) => each.code === code);
    if (parent === undefined) continue;
    const added = await ensureSubAccount(ledger, booksId, parent, sub);
    if (!added.ok) return added;
  }
  const waiting = await waitingRow(
    context,
    account,
    line,
    ["provider_fee"],
    [
      {
        accountCode: "fees",
        subAccountCode: fees.code,
        side: "debit",
        amount: null,
        memo: `${receivable.nameJa} 手数料`,
      },
      {
        accountCode: "accounts_receivable",
        subAccountCode: receivable.code,
        side: "credit",
        amount: null,
        memo: `${receivable.nameJa} 売上の入金`,
      },
    ],
    `${receivable.nameJa} 入金 ${line.date}`,
  );
  if (!waiting.ok) return waiting;
  return { ok: true, value: waiting.value === null ? null : "fee" };
}

type RowLine = Pick<LedgerDraftLine, "side" | "memo"> &
  Readonly<{
    accountCode: string | null;
    subAccountCode?: string;
    amount: number | null;
  }>;

/**
 * Rule 8: the line waits as a row for a person. Null when the line has a
 * row that a person decided already (dismissed): no second row.
 */
async function waitingRow(
  context: MatchContext,
  account: LedgerStatementAccount,
  line: LedgerStatementLineView,
  checks: readonly "provider_fee"[],
  other?: readonly RowLine[],
  memo?: string,
): Promise<BooksResult<"waiting" | null>> {
  const own = ownLine(account, line);
  const lines: readonly RowLine[] = other ?? [
    {
      accountCode: null,
      side: own.side === "debit" ? "credit" : "debit",
      amount: own.amount,
      memo: line.text,
    },
  ];
  const created = await context.ledger.createDraft(context.booksId, {
    bookDate: line.date,
    source: { kind: LEDGER_STATEMENT_LINE_SOURCE, id: line.lineId },
    memo: (memo ?? line.text).slice(0, 200),
    counterparty: line.text.slice(0, 120),
    reason: booksReason("statement", checks),
    actor: context.actor,
    lines: [
      own,
      ...lines.map(({ accountCode, subAccountCode, amount, ...rest }) => ({
        ...rest,
        ...(accountCode === null ? {} : { accountCode }),
        ...(subAccountCode === undefined ? {} : { subAccountCode }),
        ...(amount === null ? {} : { amount }),
      })),
    ],
  });
  if (created.ok)
    return {
      ok: true,
      value: created.value.state === "waiting" ? "waiting" : null,
    };
  if (created.code === "draft_exists") return { ok: true, value: null };
  return { ok: false, error: failure(created) };
}

/**
 * The cycle of a card that a payment of the line's amount pays: its closing
 * day and the card's lines still open up to it, in the order of the rule.
 * Null when no cycle has that amount.
 */
async function paidCycle(
  context: MatchContext,
  card: LedgerStatementAccount,
  line: LedgerStatementLineView,
  open: readonly LedgerOpenItem[],
): Promise<
  BooksResult<Readonly<{ closing: string; owed: LedgerOpenItem[] }> | null>
> {
  const amount = Math.abs(line.amount);
  const month = line.date.slice(0, 7);
  const before = ledgerPreviousMonth(month);
  const closings = [
    ledgerCardClosingDate(before, card.closingDay!),
    ledgerCardClosingDate(month, card.closingDay!),
    ledgerCardClosingDate(ledgerPreviousMonth(before), card.closingDay!),
  ].filter((closing) => closing <= line.date);
  for (const closing of closings) {
    const statement = await context.ledger.listStatementLines(context.booksId, {
      accountCode: card.accountCode,
      subAccountCode: card.subAccountCode,
      month: closing.slice(0, 7),
    });
    if (!statement.ok) return { ok: false, error: failure(statement) };
    const owed = open.filter(
      (item) => item.side === "credit" && item.bookDate <= closing,
    );
    const owedSum = owed.reduce((sum, item) => sum + item.openAmount, 0);
    const billed =
      statement.value.imports.length > 0
        ? statement.value.closingBalance
        : null;
    if (billed === amount || owedSum === amount)
      return { ok: true, value: { closing, owed } };
  }
  return { ok: true, value: null };
}

/** The Japanese and the English name of a sub-account. */
function subNames(
  accounts: readonly LedgerAccount[],
  accountCode: string,
  subAccountCode: string,
): string[] {
  const sub = accounts
    .find((each) => each.code === accountCode)
    ?.subAccounts.find((each) => each.code === subAccountCode);
  return sub === undefined ? [] : [sub.nameJa, sub.nameEn];
}

/** The name of a sub-account in the language of the books. */
function subName(
  accounts: readonly LedgerAccount[],
  accountCode: string,
  subAccountCode: string,
): string {
  return (
    accounts
      .find((each) => each.code === accountCode)
      ?.subAccounts.find((sub) => sub.code === subAccountCode)?.nameJa ??
    subAccountCode
  );
}

function daysBetween(first: string, second: string): number {
  return Math.round(
    (Date.parse(`${first}T00:00:00Z`) - Date.parse(`${second}T00:00:00Z`)) /
      86_400_000,
  );
}

function dateAfter(date: string, days: number): string {
  return ledgerDateBefore(date, -days);
}

function monthsOf(from: string, to: string): string[] {
  const months: string[] = [];
  for (
    let month = from.slice(0, 7);
    month <= to.slice(0, 7);
    month = ledgerNextMonth(month)
  )
    months.push(month);
  return months;
}
