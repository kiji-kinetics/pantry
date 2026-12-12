// How Pantry reaches the ledger engine (Plan 110). The transport is always the
// service binding `LEDGER`; the base URL names only the paths. Pantry is the
// app `pantry` on each set of books, and its token is derived from the
// operator token and the Organisation, so Pantry stores no token.
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import {
  LedgerClient,
  ledgerAppInstallationToken,
} from "@kiji-kinetics/ledger-client";

export const PANTRY_LEDGER_APP_ID = "pantry";
const LEDGER_BASE_URL = "https://pantry-ledger";

/** The bindings that a call of the ledger engine reads. */
export type LedgerEnv = Readonly<{
  LEDGER: Readonly<{ fetch(request: Request): Promise<Response> }>;
  LEDGER_SERVICE_TOKEN?: string;
}>;

/** The operator client, for the provision and the erase of books. */
export function ledgerOperator(env: LedgerEnv): LedgerClient | null {
  const token = env.LEDGER_SERVICE_TOKEN;
  if (token === undefined || token === "") return null;
  return new LedgerClient({
    fetcher: env.LEDGER,
    baseUrl: LEDGER_BASE_URL,
    token,
  });
}

/** Pantry's client on the books of one Organisation. */
export async function organisationLedger(
  env: LedgerEnv,
  organisationId: OrganisationId,
  booksId: string,
): Promise<LedgerClient | null> {
  const operatorToken = env.LEDGER_SERVICE_TOKEN;
  if (operatorToken === undefined || operatorToken === "") return null;
  return new LedgerClient({
    fetcher: env.LEDGER,
    baseUrl: LEDGER_BASE_URL,
    token: await ledgerAppInstallationToken(operatorToken, {
      appId: PANTRY_LEDGER_APP_ID,
      booksId,
      externalReference: organisationId,
    }),
  });
}

/**
 * Whether the purge of an Organisation waits for its books (Plan 110 phase
 * 4). Books that are set up are legal records for up to 10 years. So the
 * purge, and the delete of an archived Organisation, wait until the owner
 * answers after the archive: the archive is downloaded, or the shop keeps
 * its records elsewhere (`books_binding.archive_release`). An answer counts
 * only for the archive in which it was given: a restore and a later archive
 * ask again. Books that the engine never set up hold nothing. When the engine
 * does not answer, the purge waits too.
 */
export async function organisationBooksHoldPurge(
  env: LedgerEnv,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<boolean> {
  const binding = await db
    .prepare(
      `SELECT b.books_id AS booksId,
         CASE WHEN b.archive_released_at >= o.archived_at THEN 1 ELSE 0 END AS released
       FROM books_binding b
       LEFT JOIN organisation_onboarding o ON o.organisation_id = b.organisation_id
       WHERE b.organisation_id = ?`,
    )
    .bind(organisationId)
    .first<{ booksId: string; released: number }>();
  if (binding === null) return false;
  if (binding.released === 1) return false;
  const operator = ledgerOperator(env);
  if (operator === null) return true;
  const state = await operator.readBooks(binding.booksId);
  if (!state.ok)
    return state.code !== "books_not_found" && state.code !== "books_erased";
  return state.value.state === "set_up";
}

/**
 * The end of the books of an Organisation that the purge erases (ORG-01):
 * the books in the engine go first, then the D1 erase removes the binding.
 * Returns how many books it erased.
 */
export async function eraseOrganisationBooks(
  env: LedgerEnv,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<number> {
  const binding = await db
    .prepare(
      "SELECT books_id AS booksId FROM books_binding WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first<{ booksId: string }>();
  if (binding === null) return 0;
  const operator = ledgerOperator(env);
  if (operator === null) throw new Error("ledger_unavailable_for_purge");
  const erased = await operator.erase(binding.booksId);
  if (erased.ok) return 1;
  if (erased.code === "books_not_found") return 0;
  throw new Error("ledger_books_not_erased");
}
