import type { Env } from "@kiji-kinetics/kernel/env";
import type { ReadContext } from "@kiji-kinetics/operations/read";
import { Type } from "typebox";

import type { BooksFailure, BooksScope } from "../ledger-scope";

/** The books of the Organisation for one read. A read signals no change. */
export function booksScopeOf({
  env,
  scope,
}: ReadContext<Env>): BooksScope & Readonly<{ env: Env }> {
  return { env, db: scope.database, organisationId: scope.organisationId };
}

/** A month of the books, YYYY-MM. */
export const BOOKS_MONTH = Type.String({
  pattern: "^[0-9]{4}-(0[1-9]|1[0-2])$",
});

/** The input of a read of one business year. */
export const BOOKS_YEAR_INPUT = Type.Object(
  {
    year: Type.String({
      pattern: "^[0-9]{4}-(0[1-9]|1[0-2])$",
      description:
        "The first month of the business year, YYYY-MM, from books_year_read view years.",
    }),
  },
  { additionalProperties: false },
);

/** A code of an account or a sub-account. */
export const BOOKS_CODE = Type.String({
  pattern: "^[a-z0-9][a-z0-9_.-]{0,63}$",
});

/** Yen. The books have no smaller unit. */
export const YEN = Type.Integer();

/** What a refusal of Books means for a read. */
export function booksRefusal(
  error: BooksFailure,
):
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "unavailable" }>
  | Readonly<{ kind: "invalid"; detail: string }> {
  if (error.status === 503) return { kind: "unavailable" };
  if (error.status === 404) return { kind: "missing" };
  switch (error.code) {
    case "books_not_set_up":
      return {
        kind: "invalid",
        detail:
          "The shop has no books yet. An administrator sets them up on the Books page.",
      };
    case "books_read_too_large":
      return {
        kind: "invalid",
        detail:
          "The books have more entries than one read adds up. A person opens the Books page for this.",
      };
    default:
      return { kind: "invalid", detail: `The books refused: ${error.code}.` };
  }
}
