import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationQuerySource } from "./query-source";

export async function readOrganisationLogoDigest(
  db: OrganisationQuerySource,
  organisationId: OrganisationId,
): Promise<string | null | undefined> {
  const row = await db
    .prepare(
      `SELECT organisation_logo.logo_sha256 AS sha256
       FROM organisation
       LEFT JOIN organisation_logo
         ON organisation_logo.organisation_id = organisation.organisation_id
       WHERE organisation.organisation_id = ?`,
    )
    .bind(organisationId)
    .first<{ sha256: unknown }>();
  if (row === null) return undefined;
  return typeof row.sha256 === "string" ? row.sha256 : null;
}

export function prepareOrganisationLogoDigest(
  db: OrganisationQuerySource,
  input: Readonly<{
    organisationId: OrganisationId;
    from: string | null;
    to: string | null;
    now: number;
  }>,
): D1PreparedStatement {
  if (input.from === null)
    return db
      .prepare(
        `INSERT INTO organisation_logo (organisation_id, logo_sha256, updated_at)
         VALUES (?, ?, ?) ON CONFLICT (organisation_id) DO NOTHING`,
      )
      .bind(input.organisationId, input.to, input.now);
  if (input.to === null)
    return db
      .prepare(
        "DELETE FROM organisation_logo WHERE organisation_id = ? AND logo_sha256 = ?",
      )
      .bind(input.organisationId, input.from);
  return db
    .prepare(
      `UPDATE organisation_logo SET logo_sha256 = ?, updated_at = ?
       WHERE organisation_id = ? AND logo_sha256 = ?`,
    )
    .bind(input.to, input.now, input.organisationId, input.from);
}
