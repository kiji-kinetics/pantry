import type { BooksRefusalCode } from "@kiji-kinetics/area-books-contract/ui/refusals";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import { ledgerLocalDate } from "@kiji-kinetics/ledger-contracts";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRun,
} from "@kiji-kinetics/operations/operation";
import { Type, type Static } from "typebox";
import { personActor } from "../ledger-scope";
import { postMonthStock } from "../month-stock";
import { postMonthPayouts } from "../payouts";
import {
  BOOKS_REFUSALS,
  BOOK_MONTH,
  ENTRY_ID,
  LABELS,
  afterChange,
  booksScope,
  cardBooks,
  fact,
  setUpBooksOf,
} from "./parts";

/**
 * Two steps of a month that an admin starts on the Books page (Plan 110
 * phase 3, BKS-01), as operations (FND-12): the post of the payouts that
 * arrived in a month, and the post of the stock of a month that has ended.
 * Each one posts what the books do not have yet, so a second run adds nothing.
 */

type Step = OperationCardContext<Env>;

const monthInput = Type.Object(
  { month: BOOK_MONTH },
  { additionalProperties: false },
);

const COUNT = Type.Integer({ minimum: 0 });

/** Only a month: the input holds no text. */
const MONTH_CONTENT = {
  scope: "books:journal",
  reaches: "organisation",
  readers: "asker",
} as const;

/** The card of a step of one month: the month, when the books are set up. */
async function monthCard(
  context: Step,
  month: string,
): Promise<OperationCard<BooksRefusalCode>> {
  const books = await cardBooks(context);
  if ("kind" in books) return books;
  return { kind: "card", facts: [fact(LABELS.month, month)] };
}

const payoutsOutcome = Type.Object(
  {
    month: BOOK_MONTH,
    /** Each payout that arrived in the month is in one of these counts. */
    posted: COUNT,
    waiting: COUNT,
    inBooks: COUNT,
    unread: COUNT,
  },
  { additionalProperties: false },
);

export const booksPayoutsPost = defineOperation({
  id: "books_payouts.post",
  title: { en: "Post the payouts of a month", ja: "月の入金を記帳" },
  description:
    "Post the payouts of one month to the books, as Post the payouts on the Books page does. A payout is the money that Square sent to the shop's bank; Pantry reads each of its entries. Each payout that arrived in month becomes one entry: the money at the bank (普通預金), Square's fees (支払手数料, with no consumption tax) and the card sales that it pays out (売掛金 of Square), with a chargeback or a hold in 未収入金. " +
    "Give month as YYYY-MM. A payout in the books already does not post again, and a payout with an entry type that the books do not know waits on the Books page for a person to choose its account. KOMOJU and GMO payouts are not read: provider_fee_post posts each of them from its bank line.",
  input: monthInput,
  outcome: payoutsOutcome,
  refusals: BOOKS_REFUSALS,
  subject: ({ month }) => ({ type: "books_month", id: month }),
  authority: {
    capability: CAPABILITY_KEYS.booksPayoutsPost,
    role: "admin",
    readRole: "admin",
  },
  content: MONTH_CONTENT,
  // Each payout becomes an entry, which stays in the journal.
  level: 2,
  // A payout is its own key in the books: a second post writes nothing.
  repeat: "value",
  undo: { kind: "final" },
  readBack: "ledger_read",
  card: (context: Step, { month }) => monthCard(context, month),
  say: {
    en: ({ posted, waiting, inBooks, unread }) =>
      `${String(posted)} payouts posted, ${String(waiting)} wait on the Books page, ${String(inBooks)} were in the books already${unread === 0 ? "" : `, and ${String(unread)} are not read yet: post again for them`}.`,
    ja: ({ posted, waiting, inBooks, unread }) =>
      `入金を${String(posted)}件記帳しました。${String(waiting)}件は「帳簿」で確認待ち、${String(inBooks)}件はすでに帳簿にあります。${unread === 0 ? "" : `${String(unread)}件はまだ読み込んでいません。もう一度記帳してください。`}`,
  },
  run: async (
    context: OperationContext<Env>,
    { month },
  ): Promise<OperationRun<Static<typeof payoutsOutcome>, BooksRefusalCode>> => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    const posted = await postMonthPayouts(
      { ...booksScope(context), env: context.env },
      { userId: context.actor.member.userId, month },
    );
    if (posted.ok) return { kind: "done", outcome: posted.value };
    // The payouts are read before the first post: with no answer of the
    // shop, nothing was posted.
    return posted.error.code === "commerce_unavailable"
      ? { kind: "unavailable" }
      : afterChange(posted.error);
  },
});

const stockOutcome = Type.Object(
  {
    month: BOOK_MONTH,
    /** The value of the closing stock in yen. */
    closingValue: COUNT,
    /** The stock list of the month end, a document of the books. */
    documentId: Type.String({ pattern: "^doc_[0-9a-f]{32}$" }),
    /** The stock entries of the month in the books. */
    entryIds: Type.Array(ENTRY_ID, { maxItems: 20 }),
  },
  { additionalProperties: false },
);

export const monthStockPost = defineOperation({
  id: "month_stock.post",
  title: { en: "Post the stock of a month end", ja: "月末の棚卸を記帳" },
  description:
    "Post the stock of a month that has ended to the books, as Post the stock on the Books page does: the books keep the stock list of the month end (each item, its quantity and its value at the last purchase cost) and post the entries of the closing stock. " +
    "Give month as YYYY-MM, a month that has ended. The values come from the stock of the shop: count the stock first when it is not right. A second post of the month writes nothing. The month close posts the stock too. ledger_read view stock shows the list.",
  input: monthInput,
  outcome: stockOutcome,
  refusals: BOOKS_REFUSALS,
  subject: ({ month }) => ({ type: "books_month", id: month }),
  authority: {
    capability: CAPABILITY_KEYS.booksEntryPost,
    role: "admin",
    readRole: "admin",
  },
  content: MONTH_CONTENT,
  // The stock entries stay in the journal, and a later month builds on them.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "ledger_read",
  card: async (
    context: Step,
    { month },
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooks(context);
    if ("kind" in books) return books;
    const today = ledgerLocalDate(
      new Date(context.now).toISOString(),
      books.timeZone,
    );
    if (month >= today.slice(0, 7)) return refused("stock_month_not_ended");
    if (month < books.books.firstMonth) return refused("period_before_books");
    return { kind: "card", facts: [fact(LABELS.month, month)] };
  },
  say: {
    en: ({ month, closingValue }) =>
      `The stock of ${month} is in the books: ${String(closingValue)} yen.`,
    ja: ({ month, closingValue }) =>
      `${month}の棚卸を記帳しました。期末の在庫は${String(closingValue)}円です。`,
  },
  run: async (
    context: OperationContext<Env>,
    { month },
  ): Promise<OperationRun<Static<typeof stockOutcome>, BooksRefusalCode>> => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    const posted = await postMonthStock(booksScope(context), {
      month,
      env: context.env,
      actor: personActor(context.actor.member.userId),
      now: context.now,
    });
    if (!posted.ok) return afterChange(posted.error);
    return {
      kind: "done",
      outcome: {
        month: posted.value.month,
        closingValue: posted.value.closingValue,
        documentId: posted.value.documentId,
        entryIds: posted.value.entries.map((entry) => entry.entryId),
      },
    };
  },
});
