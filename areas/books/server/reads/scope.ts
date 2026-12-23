import type { Env } from "@kiji-kinetics/kernel/env";
import type { ReadContext } from "@kiji-kinetics/operations/read";
import type { BooksScope } from "../ledger-scope";

/** The books of the Organisation for one read. A read signals no change. */
export function booksScopeOf({ env, scope }: ReadContext<Env>): BooksScope {
  return { env, db: scope.database, organisationId: scope.organisationId };
}
