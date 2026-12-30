import {
  BOOKS_T_NUMBER_PATTERN,
  type BooksCorrectionRequest,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  ledgerEntryStatus,
  type LedgerEntry,
  type LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRun,
} from "@kiji-kinetics/operations/operation";
import { orNull } from "@kiji-kinetics/operations/read";
import { Type, type Static } from "typebox";
import {
  correctLedgerEntry,
  postManualEntry,
  readLedgerEntry,
  reverseLedgerEntry,
} from "../books";
import {
  AMOUNT,
  BOOKS_ROLES,
  BOOK_DATE,
  ENTRY_ID,
  LABELS,
  LINES_HELP,
  afterChange,
  balanced,
  beforeChange,
  booksScope,
  booksUser,
  cardBooks,
  cardBooksAt,
  ENTRY_STEP,
  entryDone,
  fact,
  JOURNAL_TEXT,
  ledgerKey,
  ledgerLines,
  lineFacts,
  linesInput,
  memoText,
  postedSubject,
  setUpBooksOf,
  writtenFact,
  yen,
  type BooksRefused,
  type EntryOutcome,
  type SetUpBooks,
} from "./parts";
import type { BooksRefusalCode } from "@kiji-kinetics/area-books-contract/ui/refusals";

const T_NUMBER = Type.String({ pattern: BOOKS_T_NUMBER_PATTERN });

type Step = OperationCardContext<Env>;
type EntryRun = OperationRun<EntryOutcome, BooksRefusalCode>;

const postInput = Type.Object(
  {
    bookDate: BOOK_DATE,
    memo: memoText(),
    registrationNumber: orNull(T_NUMBER),
    lines: linesInput,
    clears: orNull(
      Type.Array(
        Type.Object(
          {
            entryId: ENTRY_ID,
            lineNo: Type.Integer({ minimum: 1, maximum: 1_000 }),
            amount: AMOUNT,
          },
          { additionalProperties: false },
        ),
        { minItems: 1, maxItems: 20 },
      ),
    ),
  },
  { additionalProperties: false },
);

function linesOnCard(
  books: SetUpBooks,
  lines: readonly LedgerLineInput[],
): OperationCard<BooksRefusalCode> {
  const facts = lineFacts(books, lines);
  if (typeof facts === "string") return refused(facts);
  const debits = lines
    .filter((line) => line.side === "debit")
    .reduce((sum, line) => sum + line.amount, 0);
  return {
    kind: "card",
    facts: [...facts, fact(LABELS.total, yen(books, debits))],
  };
}

export const ledgerEntryPost = defineOperation({
  id: "ledger_entry.post",
  title: { en: "Post an entry to the books", ja: "仕訳を記帳" },
  description:
    "Post one manual entry (振替伝票) to the books of the shop, as an admin does in the journal of the Books page. Use it only when the person gives the accounts and the amounts, or names a posting that has no tool of its own. For an expense with a receipt use ledger_draft_propose, for an expense with no receipt no_receipt_expense_post, for a supplier's bill books_bill_post, and for the payment of bills books_bill_pay. " +
    "Give bookDate (YYYY-MM-DD) in an open month, memo in the person's words, and registrationNumber (T and 13 digits) only for a purchase whose paper prints it, else null. " +
    LINES_HELP +
    " Give clears null. A posted entry never changes: ledger_entry_reverse corrects a wrong one.",
  input: postInput,
  ...ENTRY_STEP,
  check: ({ lines }) => (balanced(lines) ? null : "entry_unbalanced"),
  subject: postedSubject,
  authority: { capability: CAPABILITY_KEYS.booksEntryPost, ...BOOKS_ROLES },
  content: JOURNAL_TEXT,
  card: async (
    context: Step,
    { bookDate, memo, lines },
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooksAt(context, bookDate);
    if ("kind" in books) return books;
    const card = linesOnCard(books, ledgerLines(lines));
    if (card.kind !== "card") return card;
    return {
      kind: "card",
      facts: [
        fact(LABELS.date, bookDate),
        writtenFact(LABELS.memo, memo),
        ...card.facts,
      ],
    };
  },
  say: {
    en: ({ bookDate }) => `The entry of ${bookDate} is in the books.`,
    ja: ({ bookDate }) => `${bookDate}の仕訳を記帳しました。`,
  },
  run: async (context: OperationContext<Env>, input): Promise<EntryRun> => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    const posted = await postManualEntry(booksScope(context), {
      userId: context.actor.member.userId,
      requestKey: await ledgerKey(context.key),
      request: {
        bookDate: input.bookDate,
        memo: input.memo,
        lines: ledgerLines(input.lines),
        ...(input.registrationNumber === null
          ? {}
          : { registrationNumber: input.registrationNumber }),
        ...(input.clears === null ? {} : { clears: input.clears }),
      },
    });
    return posted.ok ? entryDone(posted.value) : afterChange(posted.error);
  },
});

async function liveEntry(
  context: Step,
  entryId: string,
): Promise<LedgerEntry | BooksRefused | null> {
  const entry = await readLedgerEntry(booksScope(context), entryId);
  if (!entry.ok) {
    const before = beforeChange(entry.error);
    return before.kind === "unavailable" ? null : before;
  }
  const status = ledgerEntryStatus(entry.value);
  if (status === "reversal") return refused("entry_is_reversal");
  if (entry.value.replacedByEntryId !== null)
    return refused("entry_already_replaced");
  if (status !== "live") return refused("entry_already_reversed");
  return entry.value;
}

function totalOf(entry: Pick<LedgerEntry, "lines">): number {
  return entry.lines
    .filter((line) => line.side === "debit")
    .reduce((sum, line) => sum + line.amount, 0);
}

const reverseInput = Type.Object(
  { entryId: ENTRY_ID, reason: memoText() },
  { additionalProperties: false },
);

export const ledgerEntryReverse = defineOperation({
  id: "ledger_entry.reverse",
  title: { en: "Reverse an entry of the books", ja: "仕訳を取り消す" },
  description:
    "Reverse one entry of the books, as an admin does in the journal of the Books page. The books get a new entry with each line on the other side, and the first entry stays. " +
    "Give entryId (ent_…) from ledger_read and reason, the person's words for why. A reversal cannot be reversed, and an entry has one reversal. To change the entry and keep it, use ledger_entry_correct.",
  input: reverseInput,
  ...ENTRY_STEP,
  subject: ({ entryId }) => ({ type: "ledger_entry", id: entryId }),
  authority: {
    capability: CAPABILITY_KEYS.booksEntryReverse,
    ...BOOKS_ROLES,
  },
  content: JOURNAL_TEXT,
  card: async (
    context: Step,
    { entryId, reason },
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooks(context);
    if ("kind" in books) return books;
    const entry = await liveEntry(context, entryId);
    if (entry === null) throw new Error("The books gave no entry");
    if ("kind" in entry) return entry;
    return {
      kind: "card",
      facts: [
        fact(LABELS.date, entry.bookDate),
        writtenFact(LABELS.memo, entry.memo),
        fact(LABELS.total, yen(books, totalOf(entry))),
        writtenFact(LABELS.reason, reason),
      ],
    };
  },
  say: {
    en: () => "The entry is reversed. Both entries stay in the journal.",
    ja: () =>
      "仕訳を取り消しました。元の仕訳と取消の仕訳は、どちらも仕訳帳に残ります。",
  },
  run: async (context: OperationContext<Env>, input): Promise<EntryRun> => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    const reversed = await reverseLedgerEntry(booksScope(context), {
      userId: context.actor.member.userId,
      entryId: input.entryId,
      memo: input.reason,
      requestKey: await ledgerKey(context.key),
    });
    return reversed.ok
      ? entryDone(reversed.value)
      : afterChange(reversed.error);
  },
});

const correctInput = Type.Object(
  {
    entryId: ENTRY_ID,
    reason: memoText(),
    bookDate: BOOK_DATE,
    memo: memoText(),
    registrationNumber: Type.Union([
      Type.Literal("keep"),
      Type.Literal("clear"),
      T_NUMBER,
    ]),
    lines: linesInput,
    keepEntryTax: Type.Boolean(),
  },
  { additionalProperties: false },
);

type CorrectInput = Static<typeof correctInput>;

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

function correctionOf(
  entry: LedgerEntry,
  input: CorrectInput,
): BooksCorrectionRequest {
  const lines = ledgerLines(input.lines);
  return {
    reason: input.reason,
    bookDate: input.bookDate,
    memo: input.memo,
    lines: input.keepEntryTax ? withEntryTax(entry, lines) : lines,
    ...(input.registrationNumber === "keep"
      ? {}
      : {
          registrationNumber:
            input.registrationNumber === "clear"
              ? null
              : input.registrationNumber,
        }),
  };
}

export const ledgerEntryCorrect = defineOperation({
  id: "ledger_entry.correct",
  title: { en: "Correct an entry of the books", ja: "仕訳を訂正" },
  description:
    "Correct one entry of the books, as an edit in the journal of the Books page does: the books get the reversal of the entry and the corrected entry that replaces it, in one step. The first entry stays in the journal. " +
    "Give entryId (ent_…) from ledger_read, reason (the person's words for why), and the whole corrected entry: bookDate (YYYY-MM-DD), memo, registrationNumber keep, and " +
    LINES_HELP +
    " Give keepEntryTax true: each line then keeps the tax category and the invoice state of the entry's line on the same account and side. An entry has one correction, and a reversal has none.",
  input: correctInput,
  ...ENTRY_STEP,
  check: ({ lines }) => (balanced(lines) ? null : "entry_unbalanced"),
  subject: ({ entryId }) => ({ type: "ledger_entry", id: entryId }),
  authority: {
    capability: CAPABILITY_KEYS.booksEntryReverse,
    ...BOOKS_ROLES,
  },
  content: JOURNAL_TEXT,
  card: async (
    context: Step,
    input,
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooksAt(context, input.bookDate);
    if ("kind" in books) return books;
    const entry = await liveEntry(context, input.entryId);
    if (entry === null) throw new Error("The books gave no entry");
    if ("kind" in entry) return entry;
    const card = linesOnCard(books, ledgerLines(input.lines));
    if (card.kind !== "card") return card;
    return {
      kind: "card",
      facts: [
        { label: LABELS.date, before: entry.bookDate, after: input.bookDate },
        {
          label: LABELS.memo,
          before: entry.memo,
          after: input.memo,
          written: true,
        },
        {
          label: { en: "Total of the entry before", ja: "訂正前の合計" },
          before: null,
          after: yen(books, totalOf(entry)),
        },
        writtenFact(LABELS.reason, input.reason),
        ...card.facts,
      ],
    };
  },
  say: {
    en: ({ bookDate }) =>
      `The corrected entry of ${bookDate} is in the books. It replaces the first entry.`,
    ja: ({ bookDate }) =>
      `${bookDate}の訂正後の仕訳を記帳しました。元の仕訳と置き換わります。`,
  },
  run: async (context: OperationContext<Env>, input): Promise<EntryRun> => {
    const scope = booksScope(context);
    const key = await ledgerKey(context.key);
    const entry = await readLedgerEntry(scope, input.entryId);
    if (!entry.ok) return beforeChange(entry.error);
    const corrected = await correctLedgerEntry(scope, {
      userId: booksUser(context),
      entryId: input.entryId,
      requestKey: key,
      request: correctionOf(entry.value, input),
    });
    return corrected.ok
      ? entryDone(corrected.value)
      : afterChange(corrected.error);
  },
});
