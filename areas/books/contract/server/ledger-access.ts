import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import {
  LedgerClient,
  ledgerAppInstallationToken,
} from "@kiji-kinetics/ledger-client";

export const PANTRY_LEDGER_APP_ID = "pantry";
const LEDGER_BASE_URL = "https://pantry-ledger";

export type LedgerEnv = Readonly<{
  LEDGER: Readonly<{ fetch(request: Request): Promise<Response> }>;
  LEDGER_SERVICE_TOKEN?: string;
}>;

export function ledgerOperator(env: LedgerEnv): LedgerClient | null {
  const token = env.LEDGER_SERVICE_TOKEN;
  if (token === undefined || token === "") return null;
  return new LedgerClient({
    fetcher: env.LEDGER,
    baseUrl: LEDGER_BASE_URL,
    token,
  });
}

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
