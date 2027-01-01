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

export type BooksStep = OperationCardContext<Env>;

export function booksScope({ env, scope }: BooksStep): BooksScope {
  return {
    env,
    db: scope.database,
    organisationId: scope.organisationId,
    changed: (month) => booksChanged(env, scope, month),
  };
}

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

function booksRefused(failure: BooksFailure): BooksRefused {
  return Object.hasOwn(BOOKS_REFUSAL_WORDS, failure.code)
    ? refused(failure.code as BooksRefusalCode)
    : refused("books_refused", { code: failure.code });
}

export function beforeChange(
  failure: BooksFailure,
): BooksRefused | Readonly<{ kind: "unavailable" }> {
  return failure.status >= 500
    ? { kind: "unavailable" }
    : booksRefused(failure);
}

export function afterChange(failure: BooksFailure): BooksRefused {
  if (failure.status >= 500)
    throw new Error("The books did not confirm the change");
  return booksRefused(failure);
}

export type SetUpBooks = Extract<BooksView, { state: "set_up" }>;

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

export async function cardBooks(
  step: BooksStep,
): Promise<SetUpBooks | BooksRefused> {
  const books = await setUpBooksOf(step);
  if (books === null) throw new Error("The books gave no answer");
  return books;
}

export async function ledgerKey(key: string): Promise<string> {
  return `op_${(await sha256Hex(key)).slice(0, 40)}`;
}

export const ENTRY_ID = Type.String({ pattern: "^ent_[0-9a-f]{32}$" });
export const LINE_ID = Type.String({ pattern: "^stl_[0-9a-f]{32}$" });
export const BOOK_DATE = ledgerDateSchema;
export const BOOK_MONTH = ledgerMonthSchema;
export const BOOK_CODE = ledgerCodeSchema;
export const AMOUNT = Type.Integer({ minimum: 1, maximum: 100_000_000_000 });

export function memoText(minLength: 0 | 1 = 1) {
  return textLimit(Type.String({ minLength, maxLength: 200 }));
}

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

type GivenLine = Readonly<
  Pick<Static<typeof lineInput>, "accountCode" | "side" | "amount"> &
    Partial<Omit<Static<typeof lineInput>, "accountCode" | "side" | "amount">>
>;

export function ledgerLines(lines: readonly GivenLine[]): LedgerLineInput[] {
  return lines.map(
    ({
      accountCode,
      side,
      amount,
      subAccountCode = null,
      taxCategory = null,
      taxAmount = null,
      invoiceState = null,
      memo = null,
    }) => ({
      accountCode,
      side,
      amount,
      ...(subAccountCode === null ? {} : { subAccountCode }),
      ...(taxCategory === null ? {} : { taxCategory }),
      ...(taxAmount === null ? {} : { taxAmount }),
      ...(invoiceState === null ? {} : { invoiceState }),
      ...(memo === null ? {} : { memo }),
    }),
  );
}

export function balanced(
  lines: readonly Pick<LedgerLineInput, "side" | "amount">[],
): boolean {
  const total = (side: "debit" | "credit") =>
    lines
      .filter((line) => line.side === side)
      .reduce((sum, line) => sum + line.amount, 0);
  return total("debit") === total("credit");
}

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

export const BOOKS_ROLES = { role: "admin", readRole: "admin" } as const;

export const ENTRY_STEP = {
  outcome: entryOutcome,
  refusals: BOOKS_REFUSALS,
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "ledger_read",
} as const;

export const ENTRIES_POST_STEP = {
  refusals: BOOKS_REFUSALS,
  content: {
    scope: "books:journal",
    reaches: "organisation",
    readers: "asker",
  },
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
} as const;

export function postedSubject(_input: unknown, outcome: EntryOutcome | null) {
  return { type: "ledger_entry", id: outcome?.entryId ?? null };
}

export const JOURNAL_FACTS = {
  scope: "books:journal",
  reaches: "organisation",
  readers: "asker",
} as const;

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

export function fact(
  label: Words,
  value: OperationFact["after"],
): OperationFact {
  return { label, before: null, after: value };
}

export function writtenFact(label: Words, text: string): OperationFact {
  return { label, before: null, after: text, written: true };
}

export async function monthCard(
  step: BooksStep,
  month: string,
): Promise<OperationCard<BooksRefusalCode>> {
  const books = await cardBooks(step);
  if ("kind" in books) return books;
  return { kind: "card", facts: [fact(LABELS.month, month)] };
}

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

export function accountWords(
  accounts: readonly LedgerAccount[],
  code: string,
): Words | null {
  const account = accounts.find((each) => each.code === code);
  return account === undefined
    ? null
    : { en: account.nameEn, ja: account.nameJa };
}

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

export async function cardBooksAt(
  step: BooksStep,
  bookDate: string,
): Promise<SetUpBooks | BooksRefused> {
  const books = await cardBooks(step);
  if ("kind" in books) return books;
  return dateRefusal(books, bookDate) ?? books;
}

function dateRefusal(books: SetUpBooks, bookDate: string): BooksRefused | null {
  const month = bookDate.slice(0, 7);
  if (month < books.books.firstMonth) return refused("period_before_books");
  const period = books.periods.find((each) => each.month === month);
  if (period?.state === "closed") return refused("period_closed");
  if (period?.state === "closing") return refused("period_closing");
  return null;
}
