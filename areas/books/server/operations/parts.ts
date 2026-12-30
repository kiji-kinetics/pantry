import type { BooksView } from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  BOOKS_REFUSAL_WORDS,
  type BooksRefusalCode,
} from "@kiji-kinetics/area-books-contract/ui/refusals";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  LEDGER_ERROR_STATUS,
  isLedgerErrorCode,
  ledgerCodeSchema,
  ledgerDateSchema,
  ledgerMonthSchema,
  type LedgerAccount,
  type LedgerEntry,
  type LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";
import { moneyText } from "@kiji-kinetics/operations/card-text";
import {
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationFact,
  type OperationRefusal,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { sha256Hex } from "@kiji-kinetics/std";
import { Type, type Static } from "typebox";
import { booksChanged } from "../actors/books-collaboration-rooms";
import { readBooksView } from "../books";
import type { BooksFailure, BooksScope } from "../ledger-scope";

/**
 * What the operations of the books share (FND-12, BKS-01): the books of the
 * person who asks, the refusals in the words of the Books page, the lines of
 * an entry as a caller gives them, and the facts of a posted entry.
 */

export type BooksStep = OperationCardContext<Env>;

/** The books of the Organisation of a step. Each accepted change tells the open Books pages. */
export function booksScope({ env, scope }: BooksStep): BooksScope {
  return {
    env,
    db: scope.database,
    organisationId: scope.organisationId,
    changed: (month) => booksChanged(env, scope, month),
  };
}

/** The person whose authority runs the step, as the books record them. */
export function booksUser({ actor }: Pick<BooksStep, "actor">): string {
  return actor.kind === "person" ? actor.member.userId : actor.workflowId;
}

const OWN_STATUS: Readonly<Partial<Record<BooksRefusalCode, 404 | 422>>> = {
  books_request_invalid: 422,
  books_receipt_invalid: 422,
  books_clearing_line_missing: 422,
  books_supplier_not_found: 404,
  books_card_unknown: 422,
  books_schedule_invalid: 422,
  books_bank_needed: 422,
  books_asset_rule_invalid: 422,
  books_asset_class_unknown: 422,
  books_holder_unknown: 422,
  statement_account_unknown: 404,
  fixed_entry_not_found: 404,
  books_read_too_large: 422,
  statement_amount_differs: 422,
};

/** What the agent does after a refusal, when the words do not say it. */
const READ_BOOKS =
  "Call ledger_read for what the books hold now, and tell the person.";
const NEXT_STEP: Readonly<Partial<Record<BooksRefusalCode, string>>> = {
  books_not_set_up:
    "Tell the person to set up the books on the Books page. Do not call the tool again in this turn.",
  entry_not_found: READ_BOOKS,
  entry_already_reversed: READ_BOOKS,
  entry_already_replaced: READ_BOOKS,
  books_bill_not_open: READ_BOOKS,
  statement_line_not_waiting: READ_BOOKS,
  account_unknown:
    "Call ledger_read view overview for the chart, and give its codes.",
  sub_account_unknown:
    "Call ledger_read view overview for the chart, and give its codes.",
  books_limit_unchanged: "Tell the person. Do not call the tool again.",
  fixed_entry_not_found:
    "Call ledger_read view fixed_entries for the fixed entries, and give an id of that list.",
  books_bank_needed:
    "The shop has two or more bank accounts. Ask the person which one pays, and give its code as ledger_read view overview lists it.",
  month_close_checks_fail:
    "Tell the person each check of detail.checks and what to fix; the Close sheet of the Books page shows the amounts. Do not call the tool again before the person fixed them.",
  year_checks_open:
    "Call books_year_read view year. detail.blocking names the items that the person must clear first, and detail.open the items that the person did not accept: show each with its rule, its source and its amounts. The person decides; accept no item for the person.",
  books_asset_rule_invalid:
    "detail.allowed lists each rule that the law allows for this asset, with the write-off of the first year, the largest first. Show them to the person; the person chooses.",
  books_asset_class_unknown:
    "detail.classes lists the asset classes of this shop; books_year_read view assets gives the name and the useful life of each.",
  books_holder_unknown:
    "The holder of a card is an operator, an admin or the owner of the shop. Ask the person who holds the card.",
  statement_account_unknown:
    "Call ledger_read view overview for the bank accounts and the cards, and give a code of that list.",
  books_refused: READ_BOOKS,
};

function statusOf(code: BooksRefusalCode): OperationRefusal["status"] {
  const own = OWN_STATUS[code];
  if (own !== undefined) return own;
  if (!isLedgerErrorCode(code)) return 409;
  const status = LEDGER_ERROR_STATUS[code];
  return status === 404 || status === 409 ? status : 422;
}

/** Each refusal of the books, with the words of the Books page. */
export const BOOKS_REFUSALS = Object.fromEntries(
  (Object.keys(BOOKS_REFUSAL_WORDS) as BooksRefusalCode[]).map((code) => {
    const agent = NEXT_STEP[code];
    return [
      code,
      {
        status: statusOf(code),
        words: BOOKS_REFUSAL_WORDS[code],
        ...(agent === undefined ? {} : { agent }),
      },
    ];
  }),
) as Readonly<Record<BooksRefusalCode, OperationRefusal>>;

export type BooksRefused = OperationRefused<BooksRefusalCode>;

/** The refusal of the books or of the engine, as an operation states it. */
function booksRefused(failure: BooksFailure): BooksRefused {
  return Object.hasOwn(BOOKS_REFUSAL_WORDS, failure.code)
    ? refused(failure.code as BooksRefusalCode)
    : refused("books_refused", { code: failure.code });
}

/**
 * A failure before a change was sent: a refusal, or `unavailable` when the
 * books gave no answer, so nothing changed.
 */
export function beforeChange(
  failure: BooksFailure,
): BooksRefused | Readonly<{ kind: "unavailable" }> {
  return failure.status >= 500
    ? { kind: "unavailable" }
    : booksRefused(failure);
}

/**
 * A failure of the change itself. With no answer of the books, nobody knows
 * if the change happened: the same call again finishes it, because the
 * engine answers a repeat of a key with the first result.
 */
export function afterChange(failure: BooksFailure): BooksRefused {
  if (failure.status >= 500)
    throw new Error("The books did not confirm the change");
  return booksRefused(failure);
}

export type SetUpBooks = Extract<BooksView, { state: "set_up" }>;

/**
 * The books that are set up, or the refusal of today. Null: the books gave
 * no answer.
 */
export async function setUpBooksOf(
  step: BooksStep,
): Promise<SetUpBooks | BooksRefused | null> {
  const view = await readBooksView(booksScope(step));
  if (!view.ok)
    return view.error.status >= 500 ? null : booksRefused(view.error);
  return view.value.state === "set_up"
    ? view.value
    : refused("books_not_set_up");
}

/** The books for a card. An error: a card with no read shows nothing. */
export async function cardBooks(
  step: BooksStep,
): Promise<SetUpBooks | BooksRefused> {
  const books = await setUpBooksOf(step);
  if (books === null) throw new Error("The books gave no answer");
  return books;
}

/**
 * The key of one engine command for one call of an operation. The engine
 * answers a repeat of the key with the first result.
 */
export async function ledgerKey(key: string): Promise<string> {
  return `op_${(await sha256Hex(key)).slice(0, 40)}`;
}

export const ENTRY_ID = Type.String({ pattern: "^ent_[0-9a-f]{32}$" });
export const LINE_ID = Type.String({ pattern: "^stl_[0-9a-f]{32}$" });
export const BOOK_DATE = ledgerDateSchema;
export const BOOK_MONTH = ledgerMonthSchema;
export const BOOK_CODE = ledgerCodeSchema;
/** Yen with tax. */
export const AMOUNT = Type.Integer({ minimum: 1, maximum: 100_000_000_000 });

export function memoText(minLength: 0 | 1 = 1) {
  return textLimit(Type.String({ minLength, maxLength: 200 }));
}

/**
 * One line of an entry as a caller gives it. A field that the books fill by
 * themselves is null: the tax category of the account, the tax in the amount
 * and the invoice state.
 */
const lineInput = Type.Object(
  {
    accountCode: BOOK_CODE,
    subAccountCode: orNull(BOOK_CODE),
    side: oneOf(["debit", "credit"]),
    amount: AMOUNT,
    taxCategory: orNull(BOOK_CODE),
    taxAmount: orNull(Type.Integer({ minimum: 0, maximum: 100_000_000_000 })),
    invoiceState: orNull(BOOK_CODE),
    memo: orNull(memoText(0)),
  },
  { additionalProperties: false },
);

export const linesInput = Type.Array(lineInput, { minItems: 2, maxItems: 40 });

export const LINES_HELP =
  "lines: 2 to 40 lines, each with accountCode and subAccountCode (codes of ledger_read view overview; subAccountCode null for none), side debit or credit, and amount in yen with tax. The debits equal the credits. Give taxCategory, taxAmount, invoiceState and memo null: the books then take the tax category of the account and calculate the tax.";

/** The lines for the engine: a null field is absent there. */
export function ledgerLines(
  lines: Static<typeof linesInput>,
): LedgerLineInput[] {
  return lines.map((line) => ({
    accountCode: line.accountCode,
    side: line.side,
    amount: line.amount,
    ...(line.subAccountCode === null
      ? {}
      : { subAccountCode: line.subAccountCode }),
    ...(line.taxCategory === null ? {} : { taxCategory: line.taxCategory }),
    ...(line.taxAmount === null ? {} : { taxAmount: line.taxAmount }),
    ...(line.invoiceState === null ? {} : { invoiceState: line.invoiceState }),
    ...(line.memo === null ? {} : { memo: line.memo }),
  }));
}

/** Whether the debits of the lines equal their credits. */
export function balanced(
  lines: readonly Pick<LedgerLineInput, "side" | "amount">[],
): boolean {
  const total = (side: "debit" | "credit") =>
    lines
      .filter((line) => line.side === side)
      .reduce((sum, line) => sum + line.amount, 0);
  return total("debit") === total("credit");
}

/** The facts of a posted entry: its id, its month and its date. */
const entryOutcome = Type.Object(
  { entryId: ENTRY_ID, period: BOOK_MONTH, bookDate: BOOK_DATE },
  { additionalProperties: false },
);

export type EntryOutcome = Static<typeof entryOutcome>;

export function entryDone(
  entry: LedgerEntry,
): OperationRun<EntryOutcome, never> {
  return {
    kind: "done",
    outcome: {
      entryId: entry.entryId,
      period: entry.period,
      bookDate: entry.bookDate,
    },
  };
}

/** The admins and the owner keep the books; the agent asks for one of them. */
export const BOOKS_ROLES = { role: "admin", readRole: "admin" } as const;

/**
 * What each step that posts one entry shares. An entry stays in the journal:
 * a reversal corrects it, and both stay, so no step takes a posting back.
 * The engine knows the key of the call.
 */
export const ENTRY_STEP = {
  outcome: entryOutcome,
  refusals: BOOKS_REFUSALS,
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "ledger_read",
} as const;

/**
 * What each step shares that posts the entries of a month or of a year which
 * the books do not have yet: each entry stays in the journal, and a second
 * post writes nothing.
 */
export const ENTRIES_POST_STEP = {
  refusals: BOOKS_REFUSALS,
  // A month or a year: the input holds no text.
  content: {
    scope: "books:journal",
    reaches: "organisation",
    readers: "asker",
  },
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
} as const;

/** The subject of a step that posts a new entry: the entry, once it is there. */
export function postedSubject(_input: unknown, outcome: EntryOutcome | null) {
  return { type: "ledger_entry", id: outcome?.entryId ?? null };
}

/** An id, a date, codes and amounts: the input holds no text of a person. */
export const JOURNAL_FACTS = {
  scope: "books:journal",
  reaches: "organisation",
  readers: "asker",
} as const;

/** A memo, a reason or a payee is text of a person in the journal, which each admin reads. */
export const JOURNAL_TEXT = {
  ...JOURNAL_FACTS,
  readers: "every_member",
} as const;

export const LABELS = {
  date: { en: "Date", ja: "日付" },
  memo: { en: "Memo", ja: "摘要" },
  reason: { en: "Reason", ja: "理由" },
  debit: { en: "Debit", ja: "借方" },
  credit: { en: "Credit", ja: "貸方" },
  total: { en: "Total", ja: "合計" },
  amount: { en: "Amount", ja: "金額" },
  account: { en: "Account", ja: "勘定科目" },
  month: { en: "Month", ja: "月" },
  entry: { en: "Entry", ja: "仕訳" },
  supplier: { en: "Supplier", ja: "仕入先" },
  fee: { en: "Fee", ja: "手数料" },
} as const satisfies Readonly<Record<string, Words>>;

/** One line of a card with one value. */
export function fact(
  label: Words,
  value: OperationFact["after"],
): OperationFact {
  return { label, before: null, after: value };
}

/** A line of a card whose value is text of a person. */
export function writtenFact(label: Words, text: string): OperationFact {
  return { label, before: null, after: text, written: true };
}

/** The card of a step of one month: the month, when the books are set up. */
export async function monthCard(
  step: BooksStep,
  month: string,
): Promise<OperationCard<BooksRefusalCode>> {
  const books = await cardBooks(step);
  if ("kind" in books) return books;
  return { kind: "card", facts: [fact(LABELS.month, month)] };
}

/** A line of a card with the text of a person before and after a change. */
export function writtenChange(
  label: Words,
  before: OperationFact["before"],
  after: OperationFact["after"],
): OperationFact {
  return { label, before, after, written: true };
}

export function yen(books: SetUpBooks, amount: number): string {
  return moneyText(amount, books.books.currency);
}

/** The name of an account of the chart, which the pack of the books gives. */
export function accountWords(
  accounts: readonly LedgerAccount[],
  code: string,
): Words | null {
  const account = accounts.find((each) => each.code === code);
  return account === undefined
    ? null
    : { en: account.nameEn, ja: account.nameJa };
}

/**
 * One fact for each line of an entry: the side as the label, and the account
 * with the amount as the value. A sub-account has a name that a person gave
 * (a bank, a supplier, a member), so its line is text of a person. Null: a
 * line names an account or a sub-account that the chart does not have.
 */
export function lineFacts(
  books: SetUpBooks,
  lines: readonly Pick<
    LedgerLineInput,
    "accountCode" | "subAccountCode" | "side" | "amount"
  >[],
): OperationFact[] | "account_unknown" | "sub_account_unknown" {
  const facts: OperationFact[] = [];
  for (const line of lines) {
    const account = books.accounts.find(
      (each) => each.code === line.accountCode,
    );
    if (account === undefined) return "account_unknown";
    const label = LABELS[line.side];
    const amount = yen(books, line.amount);
    if (line.subAccountCode === undefined || line.subAccountCode === null) {
      facts.push(
        fact(label, {
          en: `${account.nameEn} · ${amount}`,
          ja: `${account.nameJa} · ${amount}`,
        }),
      );
      continue;
    }
    const sub = account.subAccounts.find(
      (each) => each.code === line.subAccountCode,
    );
    if (sub === undefined) return "sub_account_unknown";
    facts.push(
      writtenFact(label, `${account.nameJa} (${sub.nameJa}) · ${amount}`),
    );
  }
  return facts;
}

/**
 * The books for the card of a posting on a date: the refusal of today when
 * the books are not set up or do not take the date.
 */
export async function cardBooksAt(
  step: BooksStep,
  bookDate: string,
): Promise<SetUpBooks | BooksRefused> {
  const books = await cardBooks(step);
  if ("kind" in books) return books;
  return dateRefusal(books, bookDate) ?? books;
}

/**
 * The refusal of a date that the books do not take today: a month that is
 * closed or closing, or a date before the first month. Null: the books take it.
 */
function dateRefusal(books: SetUpBooks, bookDate: string): BooksRefused | null {
  const month = bookDate.slice(0, 7);
  if (month < books.books.firstMonth) return refused("period_before_books");
  const period = books.periods.find((each) => each.month === month);
  if (period?.state === "closed") return refused("period_closed");
  if (period?.state === "closing") return refused("period_closing");
  return null;
}
