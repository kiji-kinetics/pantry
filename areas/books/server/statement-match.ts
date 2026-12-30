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

const FEE_LIMIT = BOOKS_TRANSFER_FEE_LIMIT;
const MATCH_DAYS = 7;
const SUM_SIZE = 3;
const SUBSET_LIMIT = 12;
const CLEARING_BATCH = 50;

const PAYABLES = "accounts_payable";
const SAFE = { accountCode: "cash", subAccountCode: "safe" } as const;

const CASH_IN = /ATM|現金|預入|ご入金/u;
const CASH_OUT = /ATM|現金|引出|引き出/u;
const FEE_TEXT = /手数料/u;
const TRANSFER = /振込|振替|フリコミ|フリカエ/u;
const PAYMENT = /振込|振替|引落|フリコミ|フリカエ|ヒキオトシ|ジドウハライコミ/u;
const CARD = /カード|CARD/u;

export type MatchContext = Readonly<{
  ledger: LedgerClient;
  booksId: string;
  state: SetUpState;
  actor: LedgerActor;
  statementAccounts: readonly LedgerStatementAccount[];
}>;

type LineOutcome = "matched" | "at_close" | "waiting" | "fee";

type BookLine = Readonly<{
  entryId: string;
  bookDate: string;
  amount: number;
  seq: number;
}>;

type MatchMode = "post" | "link" | "plan";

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

function* subsets<T>(items: readonly T[], size: number): Generator<T[]> {
  function* from(start: number, chosen: T[]): Generator<T[]> {
    if (chosen.length > 0) yield chosen;
    if (chosen.length === size) return;
    for (let index = start; index < items.length; index += 1)
      yield* from(index + 1, [...chosen, items[index]!]);
  }
  yield* from(0, []);
}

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

export async function linkLineToEntry(
  context: Pick<MatchContext, "ledger" | "booksId" | "actor">,
  line: Pick<LedgerStatementLineView, "lineId" | "amount">,
  entryId: string,
): Promise<BooksResult<true>> {
  return linkLine(context as MatchContext, line as LedgerStatementLineView, [
    { entryId, amount: line.amount },
  ]);
}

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

function plainText(text: string): string {
  return text.normalize("NFKC").toUpperCase().replace(/\s/gu, "");
}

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

type PaidLine = Readonly<{
  entryId: string;
  lineNo: number;
  amount: number;
}>;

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

function matched(result: BooksResult<unknown>): BooksResult<"matched" | null> {
  if (result.ok) return { ok: true, value: "matched" };
  return result.error.code === "draft_exists"
    ? { ok: true, value: null }
    : result;
}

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
