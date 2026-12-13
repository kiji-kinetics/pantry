import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type } from "typebox";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import {
  BOOKS_ASSET_RULES,
  parseBooksAssetRequest,
} from "@kiji-kinetics/area-books-contract/ui/assets";

import {
  defineBooksTool,
  type BooksAssetProposeRequest,
  type BooksYearCloseProposeRequest,
  BOOKS_RETURN_READ_VIEWS,
  type BooksYearReadRequest,
} from "./services";

/**
 * The year end of the books for the Portal chat agent (Plan 113, design 6).
 * The shop files its own return: the agent shows a rule, its source and the
 * numbers of the books, and the person decides. No tool files a return.
 */

const YEAR = /^[0-9]{4}-(0[1-9]|1[0-2])$/u;

const yearInput = textLimit(Type.String({ minLength: 7, maxLength: 7 }));

export const booksYearRead = defineBooksTool({
  name: "books_year_read",
  description:
    "Read the year end of the books, as the Year and the Assets sheets of the Books page show it. Only an admin or the owner may read it. A business year is named by its first month on the calendar of the business year, such as 2026-04. " +
    "view years: each business year with its state (open or closed), whether it has ended, its open months and the count of the rows that wait. " +
    "view year: the state of year, its net income and total assets, each line of the balance sheet and of the profit and loss statement that is not zero, and the items of the year-end checks. An item has check, key, blocking, account, amount, limit, incomeEffect (the yen effect on the income of the year when the item stays), ruleKey and entryIds (its entries, when it names them); rules gives the value and the source of each rule. A blocking item is a step that the close needs, or books that are wrong; each other item is for the person to decide. " +
    "view assets: each fixed asset with its class, its write-off rule, its cost, its first use, the limit and the posted write-off of year and the book value at the end of year; the purchases on an asset account that no asset names; the room of the small-company rule (少額減価償却資産) in year; and classes, each asset class with its useful life. " +
    "view dates: the next dates of the choices that change tax and of the returns, each with its code, its date and its rule. Give year null for years and dates. " +
    "view return_consumption, return_corporate or return_local (a company), return_income (a sole proprietor: the blue return statements and the business values of the income return) and return_assets (both: the depreciable assets of the first 1 January after the start of year): the return of year as the Returns sheet shows it, with its state, totals (positive to pay, negative back), due date and the boxes of each form that are not 0. " +
    "The shop files its own return: Pantry and you file none. Show the person the rule, its source and the numbers of the books; the person decides. Where the law gives a choice, show each choice with its yen effect, the lowest lawful tax first. Amounts are yen.",
  input: Type.Object(
    {
      view: Type.Union([
        Type.Literal("years"),
        Type.Literal("year"),
        Type.Literal("assets"),
        Type.Literal("dates"),
        ...BOOKS_RETURN_READ_VIEWS.map((view) => Type.Literal(view)),
      ]),
      year: Type.Union([yearInput, Type.Null()]),
    },
    { additionalProperties: false },
  ),
  decode: (input): BooksYearReadRequest => {
    if (input.view === "years" || input.view === "dates")
      return { view: input.view };
    if (input.year === null || !YEAR.test(input.year))
      throw new ProposalArgumentError(
        `books_year_read view ${input.view} needs year as YYYY-MM, the first month of the business year, such as 2026-04. View years lists the years.`,
      );
    return { view: input.view, year: input.year };
  },
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.booksLedgerRead,
  },
  unavailable: "the read of the year end is unavailable",
  handler: ({ readYear }) =>
    readYear === undefined ? undefined : (request) => readYear(request),
});

/** The id of an entry or the code of an account, or null. */
const nullableCode = Type.Union([
  textLimit(Type.String({ minLength: 1, maxLength: 64 })),
  Type.Null(),
]);

export const booksAssetPropose = defineBooksTool({
  name: "books_asset_propose",
  description:
    "Propose a new fixed asset of the books from a purchase, such as an oven, the shop fit-out or a founding cost, as Add an asset on the Assets sheet of the Books page. It changes nothing: an admin or the owner who asked confirms on a card that names the asset, the rule and the write-off of the first year. " +
    "Give name, classCode (a class of books_year_read view assets, such as tool_computer; deferred_founding or deferred_opening for founding and opening costs), cost (yen, as the books hold the purchase), acquiredOn and inUseOn (YYYY-MM-DD: the day that the shop got the asset, and the first day of its use), sourceEntryId (the entry that bought it: from the purchases of view assets, or from an asset_limits item of view year; else null) and fromAccountCode (the account that the entry debited when it is not an asset account, such as supplies; the confirmation then moves the cost with one entry; else null). " +
    "Give rule: small_company (the whole cost in the year of first use), three_year (three equal years), declining_balance, straight_line, or deferred for a founding or an opening cost. The law allows only some rules for one asset: a rule outside them is refused with the allowed rules and the write-off of the first year of each. Show the person each allowed rule with its yen effect, the largest write-off first; the person chooses, and a slower rule that the person chose stays. A cost under the expense limit needs no asset: it stays an expense of the year.",
  input: Type.Object(
    {
      name: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
      classCode: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
      rule: Type.Union(
        BOOKS_ASSET_RULES.filter((rule) => rule !== "expense").map((rule) =>
          Type.Literal(rule),
        ),
      ),
      cost: Type.Integer({ minimum: 1, maximum: 100_000_000_000 }),
      acquiredOn: textLimit(Type.String({ minLength: 10, maxLength: 10 })),
      inUseOn: textLimit(Type.String({ minLength: 10, maxLength: 10 })),
      sourceEntryId: nullableCode,
      fromAccountCode: nullableCode,
    },
    { additionalProperties: false },
  ),
  decode: (input): BooksAssetProposeRequest => {
    const parsed = parseBooksAssetRequest({
      name: input.name.trim(),
      classCode: input.classCode,
      rule: input.rule,
      cost: input.cost,
      acquiredOn: input.acquiredOn,
      inUseOn: input.inUseOn,
      ...(input.sourceEntryId === null
        ? {}
        : { sourceEntryId: input.sourceEntryId }),
      ...(input.fromAccountCode === null
        ? {}
        : { fromAccountCode: input.fromAccountCode }),
    });
    if (!parsed.ok)
      throw new ProposalArgumentError(
        "books_asset_propose needs acquiredOn and inUseOn as YYYY-MM-DD, such as 2026-12-10, and classCode and fromAccountCode as codes of the books, such as tool_computer and supplies. Nothing changed.",
      );
    return parsed.value;
  },
  effect: "proposal",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.booksSettingsChange,
  },
  directOnly: true,
  unavailable: "a new fixed asset is unavailable",
  handler: ({ proposeAsset }) =>
    proposeAsset === undefined ? undefined : (request) => proposeAsset(request),
});

export const booksYearClose = defineBooksTool({
  name: "books_year_close",
  description:
    "Propose the close of a business year of the books that has ended, as Close the year on the Year sheet of the Books page. It changes nothing: an admin or the owner who asked confirms on a card with the net income and the total assets of the year as the books hold them now. " +
    "Give year (its first month, YYYY-MM) and accepted: the items of the checks that the person accepts, each as check:key from books_year_read view year; an empty list when no item waits. Read view year first, and show the person each item with its rule, its source and its amounts: the person decides, and you accept no item for the person. " +
    "A year that is closed, a blocking item (an open month, a row that waits, a write-off that is not posted, books that are wrong) and an item that accepted does not name are refused with the items, and nothing changes. When the books change after the card, the confirmation closes nothing. The close files no return: the shop files its own.",
  input: Type.Object(
    {
      year: yearInput,
      accepted: Type.Array(
        textLimit(Type.String({ minLength: 1, maxLength: 160 })),
        { maxItems: 200 },
      ),
    },
    { additionalProperties: false },
  ),
  decode: (input): BooksYearCloseProposeRequest => {
    if (!YEAR.test(input.year))
      throw new ProposalArgumentError(
        "books_year_close needs year as YYYY-MM, the first month of the business year, such as 2026-04.",
      );
    return { year: input.year, accepted: input.accepted };
  },
  effect: "proposal",
  rerun: { kind: "none" },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.booksYearClose,
  },
  directOnly: true,
  unavailable: "the close of a business year is unavailable",
  handler: ({ proposeYearClose }) =>
    proposeYearClose === undefined
      ? undefined
      : (request) => proposeYearClose(request),
});
