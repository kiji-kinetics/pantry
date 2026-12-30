import type { BooksRefusalCode } from "@kiji-kinetics/area-books-contract/ui/refusals";
import {
  booksYearCheckKey,
  type BooksYearView,
} from "@kiji-kinetics/area-books-contract/ui/year-end";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { orNull } from "@kiji-kinetics/operations/read";
import { Type, type Static } from "typebox";
import { postYearTaxEntries } from "../company-returns";
import { closeBooksYear, readBooksYear } from "../year-end";
import {
  BOOKS_REFUSALS,
  BOOKS_ROLES,
  BOOK_MONTH,
  ENTRIES_POST_STEP,
  JOURNAL_FACTS,
  afterChange,
  beforeChange,
  booksScope,
  cardBooks,
  fact,
  setUpBooksOf,
  yen,
  type BooksRefused,
  type BooksStep,
} from "./parts";

/**
 * The year end of the books (Plan 113, BKS-01), as operations (FND-12): the
 * tax entries of a year end, and the close of a business year. The shop
 * files its own return: no step files one.
 */

type Step = OperationCardContext<Env>;

const TEXT = {
  year: { en: "Business year", ja: "事業年度" },
  lastMonth: { en: "Last month", ja: "最後の月" },
  netIncome: { en: "Net income", ja: "当期純利益" },
  totalAssets: { en: "Total assets", ja: "資産合計" },
  accepted: { en: "Items that you accept", ja: "承認する項目" },
  lock: { en: "After the close", ja: "締めの後" },
  locked: {
    en: "The year takes no new entry, and it never opens again",
    ja: "この年度には記帳できなくなり、再び開くことはありません",
  },
} as const satisfies Readonly<Record<string, Words>>;

const COUNT = Type.Integer({ minimum: 0 });

const taxOutcome = Type.Object(
  { year: BOOK_MONTH, posted: COUNT },
  { additionalProperties: false },
);

export const yearTaxEntriesPost = defineOperation({
  id: "year_tax_entries.post",
  title: {
    en: "Post the tax entries of a year end",
    ja: "期末の税金の仕訳を記帳",
  },
  description:
    "Post the tax entries of a year end to the books on the last day of the business year, as Post the tax entries on the Returns sheet of the Books page: the consumption tax of the year first (租税公課 against 未払消費税等, or a refund as 未収入金), then for a company the corporate and local taxes (法人税、住民税及び事業税 against 未払法人税等). The books calculate each amount from the returns: read them first with books_year_read (views return_consumption, return_corporate, return_local) and show the person the figures. Give year as its first month, YYYY-MM. An entry with the same amount stays, and an amount that changed replaces its entry. Pantry files no return.",
  input: Type.Object({ year: BOOK_MONTH }, { additionalProperties: false }),
  outcome: taxOutcome,
  ...ENTRIES_POST_STEP,
  subject: ({ year }) => ({ type: "books_year", id: year }),
  authority: {
    capability: CAPABILITY_KEYS.booksEntryPost,
    ...BOOKS_ROLES,
  },
  readBack: "books_year_read",
  card: async (
    context: Step,
    { year },
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const view = await yearView(context, year);
    if (view === null) throw new Error("The books gave no year");
    if ("kind" in view) return view;
    return {
      kind: "card",
      facts: [fact(TEXT.year, year), fact(TEXT.lastMonth, view.year.lastMonth)],
    };
  },
  say: {
    en: ({ year, posted }) =>
      posted === 0
        ? `The tax entries of the business year ${year} are in the books already. Nothing changed.`
        : `${String(posted)} tax entries of the business year ${year} posted or changed.`,
    ja: ({ year, posted }) =>
      posted === 0
        ? `${year}からの事業年度の税金の仕訳は、すでに帳簿にあります。何も変わっていません。`
        : `${year}からの事業年度の税金の仕訳を${String(posted)}件記帳または変更しました。`,
  },
  run: async (
    context: OperationContext<Env>,
    { year },
  ): Promise<OperationRun<Static<typeof taxOutcome>, BooksRefusalCode>> => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    const posted = await postYearTaxEntries(booksScope(context), {
      userId: context.actor.member.userId,
      year,
    });
    return posted.ok
      ? { kind: "done", outcome: posted.value }
      : afterChange(posted.error);
  },
});

/**
 * The Year sheet of a business year, or the refusal of today. Null: the
 * books gave no answer.
 */
async function yearView(
  step: BooksStep,
  year: string,
): Promise<BooksYearView | BooksRefused | null> {
  const view = await readBooksYear(booksScope(step), year);
  if (view.ok) return view.value;
  const failed = beforeChange(view.error);
  return failed.kind === "unavailable" ? null : failed;
}

const closeInput = Type.Object(
  {
    year: BOOK_MONTH,
    accepted: Type.Array(
      textLimit(Type.String({ minLength: 1, maxLength: 160 })),
      { maxItems: 200 },
    ),
    // The two figures that the page showed. Null: the figures of the card.
    netIncome: orNull(Type.Integer()),
    totalAssets: orNull(Type.Integer()),
  },
  { additionalProperties: false },
);

type CloseInput = Static<typeof closeInput>;

const closeOutcome = Type.Object(
  {
    year: BOOK_MONTH,
    lastMonth: BOOK_MONTH,
    netIncome: Type.Integer(),
    totalAssets: Type.Integer(),
  },
  { additionalProperties: false },
);

/** The refusal of a year that cannot close today. Null: the close can run. */
function closeRefusal(
  view: BooksYearView,
  input: CloseInput,
): BooksRefused | null {
  const { year, statements, checks } = view;
  if (year.state === "closed") return refused("year_closed");
  if (!year.ended) return refused("period_not_ended");
  const accepted = new Set(input.accepted);
  const blocking = checks.filter((item) => item.blocking);
  const open = checks.filter(
    (item) => !item.blocking && !accepted.has(booksYearCheckKey(item)),
  );
  if (blocking.length > 0 || open.length > 0)
    return refused("year_checks_open", {
      blocking: blocking.map(booksYearCheckKey).slice(0, 100),
      open: open.map(booksYearCheckKey).slice(0, 100),
    });
  // The figures that the person saw are the proof of the close.
  if (
    (input.netIncome !== null && input.netIncome !== statements.netIncome) ||
    (input.totalAssets !== null && input.totalAssets !== statements.totalAssets)
  )
    return refused("close_proof_mismatch");
  return null;
}

export const booksYearClose = defineOperation({
  id: "books_year.close",
  title: { en: "Close a business year", ja: "事業年度を締める" },
  description:
    "Close a business year of the books that has ended, as Close the year on the Year sheet of the Books page. Give year (its first month, YYYY-MM) and accepted: the items of the checks that the person accepts, each as check:key from books_year_read view year; an empty list when no item waits. Give netIncome and totalAssets null: the card shows the two figures of the books, and the close runs only while they stand. " +
    "Read view year first, and show the person each item with its rule, its source and its amounts: the person decides, and you accept no item for the person. A year that is closed, a blocking item (an open month, a row that waits, a write-off that is not posted, books that are wrong) and an item that accepted does not name are refused with the items, and nothing changes. A closed year never opens again. The close files no return: the shop files its own.",
  input: closeInput,
  outcome: closeOutcome,
  refusals: BOOKS_REFUSALS,
  subject: ({ year }) => ({ type: "books_year", id: year }),
  authority: {
    capability: CAPABILITY_KEYS.booksYearClose,
    ...BOOKS_ROLES,
  },
  // A year, keys of the checks and two figures: the input holds no text of
  // its own.
  content: JOURNAL_FACTS,
  // A closed year never opens again, and a phrase does not decide that: an
  // admin or the owner answers the card.
  level: 3,
  // A closed year answers its close.
  repeat: "value",
  undo: { kind: "final" },
  readBack: "books_year_read",
  card: async (
    context: Step,
    input,
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooks(context);
    if ("kind" in books) return books;
    const view = await yearView(context, input.year);
    if (view === null) throw new Error("The books gave no year");
    if ("kind" in view) return view;
    const stop = closeRefusal(view, input);
    if (stop !== null) return stop;
    return {
      kind: "card",
      facts: [
        fact(TEXT.year, view.year.year),
        fact(TEXT.lastMonth, view.year.lastMonth),
        fact(TEXT.netIncome, yen(books, view.statements.netIncome)),
        fact(TEXT.totalAssets, yen(books, view.statements.totalAssets)),
        fact(TEXT.accepted, String(view.checks.length)),
        fact(TEXT.lock, TEXT.locked),
      ],
    };
  },
  say: {
    en: ({ year }) =>
      `The business year ${year} is closed. It takes no new entry. The shop files its own return: the Returns sheet of the Books page has the figures.`,
    ja: ({ year }) =>
      `${year}からの事業年度を締めました。この年度には記帳できません。申告はお店が行います。金額は「帳簿」の「申告」シートにあります。`,
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof closeOutcome>, BooksRefusalCode>> => {
    const view = await yearView(context, input.year);
    if (view === null) return { kind: "unavailable" };
    if ("kind" in view) return view;
    const done = (closed: BooksYearView) =>
      ({
        kind: "done",
        outcome: {
          year: closed.year.year,
          lastMonth: closed.year.lastMonth,
          netIncome: closed.statements.netIncome,
          totalAssets: closed.statements.totalAssets,
        },
      }) as const;
    // A closed year answers its close.
    if (view.year.state === "closed") return done(view);
    const stop = closeRefusal(view, input);
    if (stop !== null) return stop;
    const closed = await closeBooksYear(booksScope(context), {
      userId: context.actor.member.userId,
      year: input.year,
      request: {
        netIncome: input.netIncome ?? view.statements.netIncome,
        totalAssets: input.totalAssets ?? view.statements.totalAssets,
        accepted: input.accepted,
      },
    });
    return closed.ok ? done(closed.value) : afterChange(closed.error);
  },
});
