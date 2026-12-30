import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type } from "typebox";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";

import {
  defineBooksTool,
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
