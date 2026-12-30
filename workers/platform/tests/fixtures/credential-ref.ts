import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

export async function writeSquareReadCredentialRef(input: {
  db: OrganisationDatabase;
  organisationId: OrganisationId;
  vaultHandle: string;
  now: number;
}): Promise<void> {
  await input.db
    .prepare(
      `INSERT INTO credential_ref (
         organisation_id, provider, name, vault_handle, host_pattern,
         inject_as, created_at, revoked_at
       )
       VALUES (?, 'square', 'read', ?, 'connect.squareup.com', ?, ?, NULL)
       ON CONFLICT (organisation_id, provider, name) DO UPDATE SET
         vault_handle = excluded.vault_handle,
         host_pattern = excluded.host_pattern,
         inject_as = excluded.inject_as,
         revoked_at = NULL`,
    )
    .bind(
      input.organisationId,
      input.vaultHandle,
      JSON.stringify({
        kind: "header",
        header: "authorization",
        scheme: "Bearer",
      }),
      input.now,
    )
    .run();
}
