// The bank account that each payment provider pays into (Plan 110, Gemini
// fix): a sub-account of 普通預金, for a shop with two or more bank
// accounts. Books owns `books_payout_bank`.
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

/** The bank account of each provider that has one, by the provider. */
export async function readPayoutBanks(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<ReadonlyMap<string, string>> {
  const rows = await db
    .prepare(
      "SELECT provider, sub_account_code AS subAccountCode FROM books_payout_bank WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .all<{ provider: string; subAccountCode: string }>();
  return new Map(rows.results.map((row) => [row.provider, row.subAccountCode]));
}

/**
 * Sets or clears the bank account of a provider. The same account again
 * writes nothing; the answer says whether it changed.
 */
export async function writePayoutBank(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    provider: string;
    subAccountCode: string | null;
    setBy: string;
    now: number;
  }>,
): Promise<boolean> {
  const written =
    input.subAccountCode === null
      ? await db
          .prepare(
            "DELETE FROM books_payout_bank WHERE organisation_id = ? AND provider = ?",
          )
          .bind(input.organisationId, input.provider)
          .run()
      : await db
          .prepare(
            `INSERT INTO books_payout_bank (organisation_id, provider, sub_account_code, set_at, set_by_user_id)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (organisation_id, provider) DO UPDATE SET
               sub_account_code = excluded.sub_account_code, set_at = excluded.set_at, set_by_user_id = excluded.set_by_user_id
             WHERE books_payout_bank.sub_account_code != excluded.sub_account_code`,
          )
          .bind(
            input.organisationId,
            input.provider,
            input.subAccountCode,
            input.now,
            input.setBy,
          )
          .run();
  return (written.meta.changes ?? 0) > 0;
}
