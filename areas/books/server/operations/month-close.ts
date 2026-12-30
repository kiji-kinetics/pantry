import type {
  BooksMonthCloseCheck,
  BooksMonthCloseView,
} from "@kiji-kinetics/area-books-contract/ui/month-close";
import type { BooksRefusalCode } from "@kiji-kinetics/area-books-contract/ui/refusals";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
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
import { Type, type Static } from "typebox";
import { CLOSE_UNCONFIRMED, closeMonth, readMonthClose } from "../month-close";
import {
  BOOKS_REFUSALS,
  BOOKS_ROLES,
  BOOK_MONTH,
  JOURNAL_FACTS,
  LABELS,
  afterChange,
  beforeChange,
  booksScope,
  cardBooks,
  fact,
  setUpBooksOf,
  yen,
  type BooksRefused,
} from "./parts";

/**
 * The close of a month (Plan 110 phase 7, BKS-01), as an operation (FND-12).
 * The Close sheet of the Books page and the agent run the same close: its
 * checks, the entries of the close and the lock of the month.
 */

type Step = OperationCardContext<Env>;

const TEXT = {
  counted: { en: "Cash counted in the safe", ja: "金庫の実査額" },
  safe: { en: "Safe in the books", ja: "帳簿上の金庫残高" },
  difference: {
    en: "Difference to 現金過不足",
    ja: "現金過不足に記帳する差額",
  },
  posts: { en: "Entries that the close posts", ja: "締めで記帳する仕訳" },
  lock: { en: "After the close", ja: "締めの後" },
  locked: {
    en: "The month takes no new entry, and it never opens again",
    ja: "この月には記帳できなくなり、再び開くことはありません",
  },
} as const satisfies Readonly<Record<string, Words>>;

const closeInput = Type.Object(
  {
    month: BOOK_MONTH,
    safeCount: Type.Integer({ minimum: 0, maximum: 100_000_000_000 }),
    postSafeDifference: Type.Boolean(),
  },
  { additionalProperties: false },
);

const closeOutcome = Type.Object(
  {
    month: BOOK_MONTH,
    /** False: the close posted its entries, a check then failed, and the month is open. */
    closed: Type.Boolean(),
    /** False: the month was closed already, and this call posted nothing. */
    postingStarted: Type.Boolean(),
    /** The checks that fail when the month is not closed. */
    failed: Type.Array(Type.String({ pattern: "^[a-z_]{1,32}$" }), {
      maxItems: 40,
    }),
  },
  { additionalProperties: false },
);

/** One failed check of the month close in words, with no name of an account. */
function checkWords(check: BooksMonthCloseCheck): string {
  const dates = check.dates.join(", ");
  const account = check.account?.subAccountCode ?? "An account";
  switch (check.code) {
    case "earlier":
      return `Close ${check.month ?? "the month before"} first.`;
    case "opening":
      return "The books have no opening entry.";
    case "days":
      return `Days with sales have no close: ${dates}. The shop closes them on the Close the day sheet.`;
    case "day_entries":
      return `Closed days cannot post by themselves and wait for a person: ${dates}.`;
    case "nothing_waits":
      return `${String(check.count ?? 0)} row(s) wait on the Books page; a person confirms each one or sets it aside.`;
    case "sub_accounts":
      return `${check.accountCode ?? "An account"} holds ${String(check.books ?? 0)} in lines that name none of its places (the drawer, the safe); a person corrects those entries so that each line names one.`;
    case "drawer":
      return "現金 (レジ) in the books is not the next float of the last close of the month.";
    case "safe":
      return "現金 (金庫) in the books is not the count of the safe. The person counts again, or posts the difference to 現金過不足 (postSafeDifference true).";
    case "bank":
    case "cards":
      return check.expected === null
        ? `${account} has no statement for the month: an admin uploads it on the Close sheet.`
        : `${account} in the books is not the balance of its statement on ${dates}.`;
  }
}

function failedChecks(view: BooksMonthCloseView): BooksMonthCloseCheck[] {
  return view.checks.filter((check) => check.state === "fail");
}

/** The refusal of a month that cannot close today. Null: the close can run. */
function closeRefusal(view: BooksMonthCloseView): BooksRefused | null {
  if (view.state === "not_ended") return refused("period_not_ended");
  if (view.state === "closed") return refused("month_already_closed");
  if (view.state === "closing") return refused("close_running");
  const failed = failedChecks(view);
  return failed.length === 0
    ? null
    : refused("month_close_checks_fail", {
        checks: failed.map(checkWords).slice(0, 40),
      });
}

export const booksMonthClose = defineOperation({
  id: "books_month.close",
  title: { en: "Close a month of the books", ja: "帳簿の月を締める" },
  description:
    "Close a month of the books that has ended, as the Close sheet of the Books page does. Give month as YYYY-MM, and safeCount: the cash in the safe in yen that the person counted. Ask the person for the count; do not guess it. Give postSafeDifference true only when the person said to post a difference of the safe to 現金過不足. " +
    "The close runs its checks: the months before are closed, the opening entry, a close of each day with sales, no row that waits, the drawer holds the next float of the last close, the safe holds the count, and each bank account and card agrees with its statement. When each passes, it posts the entries of the close (the days with no entry, the payouts, the fixed entries, the month-end stock, a difference of the safe) and closes the month; a closed month never opens again. When a check fails, nothing changes, and the refusal names each check that fails. An admin or the owner answers the card before the close runs.",
  input: closeInput,
  outcome: closeOutcome,
  refusals: BOOKS_REFUSALS,
  subject: ({ month }) => ({ type: "books_month", id: month }),
  authority: {
    capability: CAPABILITY_KEYS.booksMonthClose,
    ...BOOKS_ROLES,
  },
  // A month, a count and a choice: the input holds no text.
  content: JOURNAL_FACTS,
  // A closed month never opens again, and a phrase does not decide that: an
  // admin or the owner answers the card.
  level: 3,
  // A closed month answers its close, and each attempt posts only what the
  // books lack then.
  repeat: "value",
  undo: { kind: "final" },
  readBack: "ledger_read",
  card: async (
    context: Step,
    { month, safeCount, postSafeDifference },
  ): Promise<OperationCard<BooksRefusalCode>> => {
    const books = await cardBooks(context);
    if ("kind" in books) return books;
    const read = await readMonthClose(
      { ...booksScope(context), env: context.env },
      {
        month,
        now: context.now,
        request: { safeCount, postSafeDifference },
      },
    );
    if (!read.ok) {
      const failed = beforeChange(read.error);
      if (failed.kind === "unavailable")
        throw new Error("The books gave no close of the month");
      return failed;
    }
    const view = read.value;
    const stop = closeRefusal(view);
    if (stop !== null) return stop;
    const difference = safeCount - view.safeBalance;
    return {
      kind: "card",
      facts: [
        fact(LABELS.month, month),
        fact(TEXT.counted, yen(books, safeCount)),
        fact(TEXT.safe, yen(books, view.safeBalance)),
        ...(postSafeDifference && difference !== 0
          ? [
              fact(
                TEXT.difference,
                `${difference < 0 ? "−" : "+"}${yen(books, Math.abs(difference))}`,
              ),
            ]
          : []),
        fact(TEXT.posts, String(view.posts.length)),
        fact(TEXT.lock, TEXT.locked),
      ],
    };
  },
  say: {
    en: ({ month, closed, failed }) =>
      closed
        ? `${month} is closed. The month takes no new entry, and a later change goes into the first open month. The proof of the close and the month pack are on the Close sheet of the Books page.`
        : `${month} is not closed. The close posted its entries before it stopped, and those entries stay in the books. The month is open. These checks fail: ${failed.join(", ")}. Read the month again before you say what changed.`,
    ja: ({ month, closed, failed }) =>
      closed
        ? `${month}を締めました。この月には記帳できません。後からの変更は、開いている最初の月に入ります。締めの記録と月次パックは「帳簿」の「締め」シートにあります。`
        : `${month}は締められていません。締めの仕訳を記帳した後で止まったため、その仕訳は帳簿に残っています。月は開いています。合わない確認項目: ${failed.join("、")}。`,
  },
  run: async (
    context: OperationContext<Env>,
    { month, safeCount, postSafeDifference },
  ): Promise<OperationRun<Static<typeof closeOutcome>, BooksRefusalCode>> => {
    const books = await setUpBooksOf(context);
    if (books === null) return { kind: "unavailable" };
    if ("kind" in books) return books;
    const result = await closeMonth(
      { ...booksScope(context), env: context.env },
      {
        month,
        userId: context.actor.member.userId,
        now: context.now,
        request: { safeCount, postSafeDifference },
      },
    );
    if (!result.ok) {
      // The close stopped after it started to post, or its end is not read:
      // nobody knows what the books hold, and a second close is safe.
      if (result.error.code === CLOSE_UNCONFIRMED.code)
        throw new Error("The end of the month close is not confirmed");
      return result.error.status >= 500
        ? { kind: "unavailable" }
        : afterChange(result.error);
    }
    const { outcome, postingStarted, close } = result.value;
    if (outcome === "closed")
      return {
        kind: "done",
        outcome: { month, closed: true, postingStarted, failed: [] },
      };
    // A refused close that posted nothing changed nothing.
    if (!postingStarted)
      return (
        closeRefusal(close) ??
        refused("month_close_checks_fail", { checks: [] })
      );
    return {
      kind: "done",
      outcome: {
        month,
        closed: false,
        postingStarted: true,
        failed: [
          ...new Set(failedChecks(close).map((check) => check.code)),
        ].slice(0, 40),
      },
    };
  },
});
