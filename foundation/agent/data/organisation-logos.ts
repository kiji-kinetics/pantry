import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationId, WorkspaceId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationQuerySource } from "@kiji-kinetics/tenancy/data/query-source";
import {
  prepareOrganisationLogoDigest,
  readOrganisationLogoDigest,
} from "@kiji-kinetics/tenancy/data/organisation-logo-row";

export const LOGO_CONTENT_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;
type LogoContentType = (typeof LOGO_CONTENT_TYPES)[number];

export const LOGO_MAX_BYTES = 1024 * 1024;

export type LogoSubject =
  | Readonly<{ kind: "organisation" }>
  | Readonly<{ kind: "workspace"; workspaceId: WorkspaceId }>;

export type LogoImage = Readonly<{
  contentType: LogoContentType;
  bytes: Uint8Array;
  sha256: string;
}>;

export type LogoError =
  | Readonly<{ code: "logo_subject_not_found" }>
  | Readonly<{ code: "logo_not_found" }>
  | Readonly<{ code: "logo_changed" }>;

type LogoStore = Readonly<{
  db: OrganisationQuerySource;
  archive: R2Bucket;
  organisationId: OrganisationId;
  subject: LogoSubject;
}>;

export type StoredLogo = Readonly<{
  sha256: string;
  contentType: string;
  body: ReadableStream;
}>;

export async function readLogo(
  input: LogoStore,
): Promise<Result<StoredLogo, LogoError>> {
  const current = await readLogoDigest(input);
  if (!current.ok) return current;
  if (current.value === null)
    return { ok: false, error: { code: "logo_not_found" } };
  const object = await input.archive.get(logoObjectKey(input, current.value));
  if (object === null) return { ok: false, error: { code: "logo_not_found" } };
  return {
    ok: true,
    value: {
      sha256: current.value,
      contentType:
        object.httpMetadata?.contentType ?? "application/octet-stream",
      body: object.body,
    },
  };
}

export async function setLogo(
  input: LogoStore & Readonly<{ image: LogoImage }>,
): Promise<Result<Readonly<{ sha256: string }>, LogoError>> {
  const current = await readLogoDigest(input);
  if (!current.ok) return current;
  if (current.value === input.image.sha256)
    return { ok: true, value: { sha256: input.image.sha256 } };
  await input.archive.put(
    logoObjectKey(input, input.image.sha256),
    input.image.bytes,
    { httpMetadata: { contentType: input.image.contentType } },
  );
  const changed = await writeLogoDigest(
    input,
    current.value,
    input.image.sha256,
  );
  if (!changed) return { ok: false, error: { code: "logo_changed" } };
  if (current.value !== null)
    await input.archive.delete(logoObjectKey(input, current.value));
  return { ok: true, value: { sha256: input.image.sha256 } };
}

export async function removeLogo(
  input: LogoStore,
): Promise<Result<Readonly<{ removed: boolean }>, LogoError>> {
  const current = await readLogoDigest(input);
  if (!current.ok) return current;
  if (current.value === null) return { ok: true, value: { removed: false } };
  const changed = await writeLogoDigest(input, current.value, null);
  if (!changed) return { ok: false, error: { code: "logo_changed" } };
  await input.archive.delete(logoObjectKey(input, current.value));
  return { ok: true, value: { removed: true } };
}

function logoObjectKey(
  input: Pick<LogoStore, "organisationId" | "subject">,
  sha256: string,
): string {
  const base = `organisation-logos/${input.organisationId}`;
  return input.subject.kind === "organisation"
    ? `${base}/organisation/${sha256}`
    : `${base}/workspace/${input.subject.workspaceId}/${sha256}`;
}

export async function readLogoDigest(
  input: Omit<LogoStore, "archive">,
): Promise<Result<string | null, LogoError>> {
  if (input.subject.kind === "organisation") {
    const digest = await readOrganisationLogoDigest(
      input.db,
      input.organisationId,
    );
    return digest === undefined
      ? { ok: false, error: { code: "logo_subject_not_found" } }
      : { ok: true, value: digest };
  }
  const row = await input.db
    .prepare(
      `SELECT logo_sha256 AS sha256 FROM organisation_workspace
       WHERE organisation_id = ? AND workspace_id = ? AND status = 'active'`,
    )
    .bind(input.organisationId, input.subject.workspaceId)
    .first<{ sha256: unknown }>();
  if (row === null)
    return { ok: false, error: { code: "logo_subject_not_found" } };
  return {
    ok: true,
    value: typeof row.sha256 === "string" ? row.sha256 : null,
  };
}

async function writeLogoDigest(
  input: LogoStore,
  from: string | null,
  to: string | null,
): Promise<boolean> {
  const statement =
    input.subject.kind === "organisation"
      ? prepareOrganisationLogoDigest(input.db, {
          organisationId: input.organisationId,
          from,
          to,
          now: Date.now(),
        })
      : input.db
          .prepare(
            `UPDATE organisation_workspace SET logo_sha256 = ?
             WHERE organisation_id = ? AND workspace_id = ? AND status = 'active'
               AND logo_sha256 IS ?`,
          )
          .bind(to, input.organisationId, input.subject.workspaceId, from);
  const result = await statement.run();
  return result.meta.changes === 1;
}
