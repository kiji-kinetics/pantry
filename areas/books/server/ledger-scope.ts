// The reach of Books into the ledger engine (Plan 110): the client of an
// Organisation's books, the actor of a member, and the refusals of the
// engine as Books answers them.
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { LedgerClient, LedgerResult } from "@kiji-kinetics/ledger-client";
import type { LedgerActor } from "@kiji-kinetics/ledger-contracts";
import {
  organisationLedger,
  type LedgerEnv,
} from "@kiji-kinetics/area-books-contract/server/ledger-access";

import { readBooksBinding } from "./data/books-binding";

/** A refusal of Books, with the HTTP status of the control route. */
export type BooksFailure = Readonly<{ code: string; status: number }>;

export type BooksResult<T> = Result<T, BooksFailure>;

export type BooksScope = Readonly<{
  env: LedgerEnv;
  db: OrganisationDatabase;
  organisationId: OrganisationId;
}>;

export const UNAVAILABLE: BooksFailure = {
  code: "books_unavailable",
  status: 503,
};
export const NOT_SET_UP: BooksFailure = {
  code: "books_not_set_up",
  status: 409,
};

export function personActor(userId: string): LedgerActor {
  return { kind: "person", id: userId };
}

/** The client of the Organisation's books, or a refusal when it has none. */
export async function boundLedger(
  scope: BooksScope,
): Promise<BooksResult<Readonly<{ ledger: LedgerClient; booksId: string }>>> {
  const binding = await readBooksBinding(scope.db, scope.organisationId);
  if (binding === null) return { ok: false, error: NOT_SET_UP };
  const ledger = await organisationLedger(
    scope.env,
    scope.organisationId,
    binding.booksId,
  );
  return ledger === null
    ? { ok: false, error: UNAVAILABLE }
    : { ok: true, value: { ledger, booksId: binding.booksId } };
}

export function failure(
  result: LedgerResult<unknown> & { ok: false },
): BooksFailure {
  if (
    result.code === "engine_unavailable" ||
    result.code === "response_invalid"
  )
    return UNAVAILABLE;
  return {
    code: result.code,
    status: result.status === 400 ? 422 : result.status,
  };
}

export function fromLedger<T>(result: LedgerResult<T>): BooksResult<T> {
  return result.ok
    ? { ok: true, value: result.value }
    : { ok: false, error: failure(result) };
}
