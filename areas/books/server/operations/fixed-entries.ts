import {
  BOOKS_FIXED_ENTRY_KINDS,
  parseBooksFixedEntryRequest,
  parseScheduleCsv,
  type BooksFixedEntryKind,
  type BooksFixedEntryRequest,
} from "@kiji-kinetics/area-books-contract/ui/fixed-entries";
import type { BooksRefusalCode } from "@kiji-kinetics/area-books-contract/ui/refusals";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { Type, type Static } from "typebox";
import {
  addFixedEntry,
  endFixedEntry,
  listFixedEntries,
  postMonthFixedEntries,
} from "../fixed-entries";
import { bankLine } from "../ledger-scope";
import {
  AMOUNT,
  BOOKS_REFUSALS,
  BOOKS_ROLES,
  BOOK_CODE,
  BOOK_MONTH,
  ENTRIES_POST_STEP,
  JOURNAL_FACTS,
  JOURNAL_TEXT,
  afterChange,
  beforeChange,
  booksScope,
  cardBooks,
  fact,
  ledgerKey,
  memoText,
  monthCard,
  setUpBooksOf,
  writtenFact,
  yen,
  type SetUpBooks,
} from "./parts";

/**
 * The fixed entries of the books (Plan 110 phase 6, BKS-01), as operations
 * (FND-12): a new contract that the books post each month, its end, and the
 * post of the fixed entries of a month that has ended. A contract file goes
 * through the form of the Books page, which keeps its own route.
 */

type Step = OperationCardContext<Env>;

const FIXED_ENTRY_ID = Type.String({ pattern: "^fix_[0-9a-f]{32}$" });

const KIND_WORDS: Readonly<Record<BooksFixedEntryKind, Words>> = {
  rent: { en: "Rent", ja: "地代家賃" },
  insurance: { en: "Insurance", ja: "保険料" },
  subscription: { en: "Subscription", ja: "通信費" },
  loan: { en: "Loan", ja: "借入金" },
};

const TEXT = {
  kind: { en: "Kind", ja: "種類" },
  name: { en: "Contract", ja: "契約" },
  counterparty: { en: "Paid to", ja: "支払先" },
  each: { en: "Each month", ja: "毎月" },
  payments: { en: "Payments of the schedule", ja: "返済予定の回数" },
  first: { en: "First month", ja: "最初の月" },
  last: { en: "Last month", ja: "最後の月" },
  noEnd: { en: "No end", ja: "終了なし" },
  bank: { en: "Paid from", ja: "支払口座" },
  posts: { en: "Posts nothing from", ja: "記帳を止める月" },
} as const satisfies Readonly<Record<string, Words>>;

const addInput = Type.Object(
  {
    kind: oneOf(BOOKS_FIXED_ENTRY_KINDS),
    memo: memoText(),
    counterparty: orNull(textLimit(Type.String({ maxLength: 120 }))),
    registrationNumber: orNull(Type.String({ pattern: "^T[0-9]{13}$" })),
    amount: orNull(AMOUNT),
    dayOfMonth: orNull(Type.Integer({ minimum: 1, maximum: 31 })),
    firstMonth: BOOK_MONTH,
    endMonth: orNull(BOOK_MONTH),
    scheduleCsv: orNull(
      textLimit(Type.String({ minLength: 1, maxLength: 60_000 })),
    ),
    bankSubAccountCode: orNull(BOOK_CODE),
  },
  { additionalProperties: false },
);

type AddInput = Static<typeof addInput>;

/** The request of the Books page from the input: a null field is absent there. */
function requestOf(input: AddInput): BooksFixedEntryRequest {
  return {
    kind: input.kind,
    memo: input.memo,
    firstMonth: input.firstMonth,
    ...(input.counterparty === null
      ? {}
      : { counterparty: input.counterparty }),
    ...(input.registrationNumber === null
      ? {}
      : { registrationNumber: input.registrationNumber }),
    ...(input.amount === null ? {} : { amount: input.amount }),
    ...(input.dayOfMonth === null ? {} : { dayOfMonth: input.dayOfMonth }),
    ...(input.endMonth === null ? {} : { endMonth: input.endMonth }),
    ...(input.scheduleCsv === null ? {} : { scheduleCsv: input.scheduleCsv }),
    ...(input.bankSubAccountCode === null
      ? {}
      : { bankSubAccountCode: input.bankSubAccountCode }),
  };
}

/** The checks of a new fixed entry that need no read of the books. */
function addFault(input: AddInput): BooksRefusalCode | null {
  if (!parseBooksFixedEntryRequest(requestOf(input)).ok)
    return "books_request_invalid";
  if (input.endMonth !== null && input.endMonth < input.firstMonth)
    return "books_request_invalid";
  if (input.kind !== "loan")
    return input.amount === null ||
      input.dayOfMonth === null ||
      input.scheduleCsv !== null
      ? "books_request_invalid"
      : null;
  if (input.scheduleCsv === null || input.amount !== null)
    return "books_request_invalid";
  return parseScheduleCsv(input.scheduleCsv).ok
    ? null
    : "books_schedule_invalid";
}

/** The line of the bank that pays, as text of a person, or the refusal. */
function bankFact(
  books: SetUpBooks,
  code: string | null,
): OperationFact | BooksRefusalCode {
  const line = bankLine(books.accounts, code ?? undefined);
  if (line === null)
    return code === null ? "books_bank_needed" : "books_request_invalid";
  const sub = books.accounts
    .find((each) => each.code === line.accountCode)
    ?.subAccounts.find((each) => each.code === line.subAccountCode);
  return sub === undefined
    ? fact(TEXT.bank, { en: "The bank account", ja: "普通預金" })
    : writtenFact(TEXT.bank, sub.nameJa);
}

const fixedEntryOutcome = Type.Object(
  {
    fixedEntryId: FIXED_ENTRY_ID,
    firstMonth: BOOK_MONTH,
    endMonth: orNull(BOOK_MONTH),
  },
  { additionalProperties: false },
);

export const booksFixedEntryAdd = defineOperation({
  id: "books_fixed_entry.add",
  title: { en: "Add a fixed entry", ja: "固定仕訳を追加" },
  description:
    "Add a fixed entry of the books: a contract that the books post each month, paid from the bank (普通預金), as Add a fixed entry on the Books page. kind rent posts 地代家賃, insurance 保険料, subscription 通信費 (a phone line, a software plan), each with amount (yen with tax) on dayOfMonth (the last day of a shorter month); give scheduleCsv null. kind loan posts each payment of the bank's repayment schedule (返済予定表) split into 借入金 (the principal) and 支払利息 (the interest): give scheduleCsv, one row for each payment with date (YYYY-MM-DD), principal, interest and the balance after it, and amount and dayOfMonth null. Ask the person for the schedule of the bank; do not write one. " +
    "Give memo (the name of the contract), counterparty (the landlord, the insurer, the bank; null for none) and registrationNumber (T and 13 digits) when the contract prints it, else null; firstMonth and endMonth (the last month that posts; null for no end) as YYYY-MM; and bankSubAccountCode: the bank account that pays (a sub-account of ordinary_deposits, such as bank-2; ledger_read view overview lists them), needed when the shop has two or more, else null. " +
    "Nothing posts with this step: month_fixed_entries_post and the month close post a month that has ended. ledger_read view fixed_entries lists the fixed entries. A contract file is added on the Books page only.",
  input: addInput,
  outcome: fixedEntryOutcome,
  check: addFault,
  refusals: BOOKS_REFUSALS,
  subject: (_input, outcome) => ({
    type: "books_fixed_entry",
    id: outcome?.fixedEntryId ?? null,
  }),
  authority: {
    capability: CAPABILITY_KEYS.booksSettingsChange,
    ...BOOKS_ROLES,
  },
  // The name of the contract and the payee are text of a person.
  content: { ...JOURNAL_TEXT, scope: "books:settings" },
  // Each later month posts from it, and the end of a fixed entry does not
  // take an entry back that posted.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "ledger_read",
  card: async (
    context: Step,
    input,
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooks(context);
    if ("kind" in books) return books;
    const bank = bankFact(books, input.bankSubAccountCode);
    if (typeof bank === "string") return refused(bank);
    const schedule =
      input.scheduleCsv === null ? null : parseScheduleCsv(input.scheduleCsv);
    return {
      kind: "card",
      facts: [
        fact(TEXT.kind, KIND_WORDS[input.kind]),
        writtenFact(TEXT.name, input.memo),
        ...(input.counterparty === null || input.counterparty === ""
          ? []
          : [writtenFact(TEXT.counterparty, input.counterparty)]),
        ...(input.amount === null || input.dayOfMonth === null
          ? []
          : [
              fact(TEXT.each, {
                en: `${yen(books, input.amount)} on day ${String(input.dayOfMonth)}`,
                ja: `毎月${String(input.dayOfMonth)}日に${yen(books, input.amount)}`,
              }),
            ]),
        ...(schedule?.ok === true
          ? [fact(TEXT.payments, String(schedule.rows.length))]
          : []),
        fact(TEXT.first, input.firstMonth),
        fact(TEXT.last, input.endMonth ?? TEXT.noEnd),
        bank,
      ],
    };
  },
  say: {
    en: ({ firstMonth }) =>
      `The fixed entry is in the books. It posts from ${firstMonth}, when a month that has ended is posted or closed.`,
    ja: ({ firstMonth }) =>
      `固定仕訳を登録しました。${firstMonth}から、終わった月の記帳または月次締めで記帳されます。`,
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<Static<typeof fixedEntryOutcome>, BooksRefusalCode>
  > => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    const added = await addFixedEntry(booksScope(context), {
      userId: context.actor.member.userId,
      requestKey: await ledgerKey(context.key),
      request: requestOf(input),
      contract: null,
    });
    if (!added.ok) return afterChange(added.error);
    return {
      kind: "done",
      outcome: {
        fixedEntryId: added.value.fixedEntryId,
        firstMonth: added.value.firstMonth,
        endMonth: added.value.endMonth,
      },
    };
  },
});

const endInput = Type.Object(
  { fixedEntryId: FIXED_ENTRY_ID, fromMonth: BOOK_MONTH },
  { additionalProperties: false },
);

const endOutcome = Type.Object(
  {
    fixedEntryId: FIXED_ENTRY_ID,
    /** The last month that posts; null when the fixed entry never posts. */
    endMonth: orNull(BOOK_MONTH),
  },
  { additionalProperties: false },
);

export const booksFixedEntryEnd = defineOperation({
  id: "books_fixed_entry.end",
  title: { en: "End a fixed entry", ja: "固定仕訳を終了" },
  description:
    "End a fixed entry of the books from a month on, as End on the Books page: it posts nothing from fromMonth (YYYY-MM) on, and the entries of the months before stay. Give fixedEntryId from ledger_read view fixed_entries. A fixed entry that ended does not start again: add a new one for a new contract.",
  input: endInput,
  outcome: endOutcome,
  refusals: BOOKS_REFUSALS,
  subject: ({ fixedEntryId }) => ({
    type: "books_fixed_entry",
    id: fixedEntryId,
  }),
  authority: {
    capability: CAPABILITY_KEYS.booksSettingsChange,
    ...BOOKS_ROLES,
  },
  // An id and a month: the input holds no text.
  content: { ...JOURNAL_FACTS, scope: "books:settings" },
  // No step starts an ended fixed entry again.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "ledger_read",
  card: async (
    context: Step,
    { fixedEntryId, fromMonth },
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooks(context);
    if ("kind" in books) return books;
    const listed = await listFixedEntries(booksScope(context));
    if (!listed.ok) {
      const failed = beforeChange(listed.error);
      if (failed.kind === "unavailable")
        throw new Error("The books gave no fixed entries");
      return failed;
    }
    const entry = listed.value.fixedEntries.find(
      (each) => each.fixedEntryId === fixedEntryId,
    );
    if (entry === undefined) return refused("fixed_entry_not_found");
    if (entry.state !== "active") return refused("fixed_entry_ended");
    return {
      kind: "card",
      facts: [writtenFact(TEXT.name, entry.memo), fact(TEXT.posts, fromMonth)],
    };
  },
  say: {
    en: ({ endMonth }) =>
      endMonth === null
        ? "The fixed entry is ended. It posts nothing."
        : `The fixed entry is ended. Its last month is ${endMonth}.`,
    ja: ({ endMonth }) =>
      endMonth === null
        ? "固定仕訳を終了しました。記帳はありません。"
        : `固定仕訳を終了しました。最後の月は${endMonth}です。`,
  },
  run: async (
    context: OperationContext<Env>,
    { fixedEntryId, fromMonth },
  ): Promise<OperationRun<Static<typeof endOutcome>, BooksRefusalCode>> => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    const ended = await endFixedEntry(booksScope(context), {
      userId: context.actor.member.userId,
      fixedEntryId,
      fromMonth,
    });
    if (!ended.ok) return afterChange(ended.error);
    return {
      kind: "done",
      outcome: {
        fixedEntryId: ended.value.fixedEntryId,
        endMonth: ended.value.endMonth,
      },
    };
  },
});

const COUNT = Type.Integer({ minimum: 0 });

const postOutcome = Type.Object(
  { month: BOOK_MONTH, posted: COUNT, inBooks: COUNT },
  { additionalProperties: false },
);

export const monthFixedEntriesPost = defineOperation({
  id: "month_fixed_entries.post",
  title: {
    en: "Post the fixed entries of a month",
    ja: "月の固定仕訳を記帳",
  },
  description:
    "Post the fixed entries of one month that has ended to the books, as Post the fixed entries on the Books page: one entry for each active contract of the month (rent, insurance, a subscription, a loan payment). Give month as YYYY-MM. A fixed entry in the books already does not post again. The month close posts them too.",
  input: Type.Object({ month: BOOK_MONTH }, { additionalProperties: false }),
  outcome: postOutcome,
  ...ENTRIES_POST_STEP,
  subject: ({ month }) => ({ type: "books_month", id: month }),
  authority: {
    capability: CAPABILITY_KEYS.booksEntryPost,
    ...BOOKS_ROLES,
  },
  readBack: "ledger_read",
  card: (context: Step, { month }) => monthCard(context, month),
  say: {
    en: ({ month, posted, inBooks }) =>
      `${String(posted)} fixed entries of ${month} posted, and ${String(inBooks)} were in the books already.`,
    ja: ({ month, posted, inBooks }) =>
      `${month}の固定仕訳を${String(posted)}件記帳しました。${String(inBooks)}件はすでに帳簿にあります。`,
  },
  run: async (
    context: OperationContext<Env>,
    { month },
  ): Promise<OperationRun<Static<typeof postOutcome>, BooksRefusalCode>> => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    const posted = await postMonthFixedEntries(booksScope(context), {
      userId: context.actor.member.userId,
      month,
    });
    return posted.ok
      ? { kind: "done", outcome: posted.value }
      : afterChange(posted.error);
  },
});
