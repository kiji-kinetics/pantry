import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { CredentialVaultBindings } from "@kiji-kinetics/authority/credential-vault/keyring";
import { newRequestId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { backoffDelay, errorMessage } from "@kiji-kinetics/std";
import type { TypeSafeAuthority } from "@kiji-kinetics/authority/policy/information-flow/types";
import type { ClassifierBackend, TypeSafeCredential } from "./credential";
import {
  readTypeSafeConnection,
  resolveTypeSafeConnectionKey,
} from "./connection";
import { validJevApiKey } from "./system-one-client";

export type { TypeSafeAuthority };

const PANTRY_TYPESAFE_AUTHORITY: TypeSafeAuthority = Object.freeze({
  kind: "pantry_platform",
});

type TypeSafePlatformBindings = Readonly<{
  TYPESAFE_API_KEY?: string;
  VERTEX_API_KEY?: string;
  GEMINI_API_KEY?: string;
  PANTRY_CLASSIFIER_BACKEND?: string;
}>;

function selectedPantryClassifierBackend(
  keys: TypeSafePlatformBindings,
): ClassifierBackend {
  if (keys.PANTRY_CLASSIFIER_BACKEND?.trim() !== "gemini-decision-2") {
    return "typesafe";
  }
  if (keys.VERTEX_API_KEY !== undefined && validJevApiKey(keys.VERTEX_API_KEY)) {
    return "google_vertex";
  }
  return "google_gemini";
}

export function currentTypeSafeAuthority(
  sql: SqlStorage,
  organisationId: OrganisationId,
): TypeSafeAuthority {
  const connection = readTypeSafeConnection(sql, organisationId);
  return connection.kind === "connected"
    ? { kind: "organisation_byo", connectionRevision: connection.revision }
    : PANTRY_TYPESAFE_AUTHORITY;
}

export function typeSafeAuthorityIsCurrent(
  sql: SqlStorage,
  organisationId: OrganisationId,
  authority: TypeSafeAuthority,
): boolean {
  return sameTypeSafeAuthority(
    currentTypeSafeAuthority(sql, organisationId),
    authority,
  );
}

export function sameTypeSafeAuthority(
  left: TypeSafeAuthority,
  right: TypeSafeAuthority,
): boolean {
  if (left.kind === "pantry_platform") return right.kind === "pantry_platform";
  return (
    right.kind === "organisation_byo" &&
    right.connectionRevision === left.connectionRevision
  );
}

export function typeSafeAuthorityRevision(
  authority: TypeSafeAuthority,
): number {
  return authority.kind === "pantry_platform" ? 0 : authority.connectionRevision;
}

export function typeSafeAuthorityFromStored(
  funding: unknown,
  revision: unknown,
): TypeSafeAuthority | null {
  if (funding === "pantry_platform")
    return revision === 0 || revision === null || revision === undefined
      ? PANTRY_TYPESAFE_AUTHORITY
      : null;
  if (
    funding === "organisation_byo" &&
    typeof revision === "number" &&
    Number.isSafeInteger(revision) &&
    revision >= 1
  )
    return { kind: "organisation_byo", connectionRevision: revision };
  return null;
}

export async function resolveTypeSafeCredential(
  input: Readonly<{
    sql: SqlStorage;
    db: OrganisationDatabase;
    keys: CredentialVaultBindings & TypeSafePlatformBindings;
    organisationId: OrganisationId;
  }>,
): Promise<TypeSafeCredential | null> {
  const authority = currentTypeSafeAuthority(input.sql, input.organisationId);
  if (authority.kind === "organisation_byo") {
    const key = await resolveTypeSafeConnectionKey(input);
    if (key === null || key.revision !== authority.connectionRevision)
      return null;
    return {
      provider: "typesafe",
      backend: "typesafe",
      apiKey: key.apiKey,
      authority,
    };
  }
  const backend = selectedPantryClassifierBackend(input.keys);
  const apiKey = resolvePantryTypeSafeKey(input.keys);
  if (apiKey === null) return null;
  return { provider: "typesafe", backend, apiKey, authority };
}

export function resolvePantryTypeSafeKey(
  keys: TypeSafePlatformBindings,
): string | null {
  const backend = selectedPantryClassifierBackend(keys);
  const apiKey =
    backend === "google_vertex"
      ? keys.VERTEX_API_KEY
      : backend === "google_gemini"
        ? keys.GEMINI_API_KEY
        : keys.TYPESAFE_API_KEY;
  return apiKey !== undefined && validJevApiKey(apiKey) ? apiKey : null;
}

const REPIN_RETRY_BASE_MS = 60_000;
const REPIN_RETRY_CEILING_MS = 3_600_000;
const REPIN_MAX_ATTEMPTS = 24;

export type MailRepin = (
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    from: TypeSafeAuthority;
    to: TypeSafeAuthority;
    now: number;
  }>,
) => Promise<unknown>;

export async function moveMailSwitch(
  input: Readonly<{
    sql: SqlStorage;
    transaction: <T>(run: () => T) => T;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    previous: TypeSafeAuthority | null;
    repin: MailRepin;
    now: number;
  }>,
): Promise<void> {
  const waiting = readWaitingMove(input.sql, input.organisationId);
  const from = waiting?.from ?? input.previous;
  if (from === null) return;
  const to = currentTypeSafeAuthority(input.sql, input.organisationId);
  if (!sameTypeSafeAuthority(from, to)) {
    try {
      await input.repin({
        db: input.db,
        organisationId: input.organisationId,
        from,
        to,
        now: input.now,
      });
    } catch (error) {
      traceWarn("organisation.jev_mail_repin_failed", {
        requestId: newRequestId(),
        organisationId: input.organisationId,
        attempt: (waiting?.attempts ?? 0) + 1,
        detail: errorMessage(error),
      });
      input.transaction(
        recordFailedMove.bind(null, input.sql, input.organisationId, {
          from,
          attempts: (waiting?.attempts ?? 0) + 1,
          now: input.now,
        }),
      );
      return;
    }
  }
  if (waiting !== null)
    input.sql.exec(
      "DELETE FROM jev_mail_repin WHERE organisation_id = ?",
      input.organisationId,
    );
}

export function mailSwitchMoveDue(sql: SqlStorage, now: number): boolean {
  const due = nextMailSwitchMoveAt(sql);
  return due !== null && due <= now;
}

export function nextMailSwitchMoveAt(sql: SqlStorage): number | null {
  const at = sql
    .exec<{ at: number | null }>(
      "SELECT MIN(next_attempt_at) AS at FROM jev_mail_repin",
    )
    .toArray()[0]?.at;
  return at === null || at === undefined ? null : at;
}

function readWaitingMove(
  sql: SqlStorage,
  organisationId: OrganisationId,
): Readonly<{ from: TypeSafeAuthority; attempts: number }> | null {
  const row = sql
    .exec<{ from_funding: string; from_revision: number; attempts: number }>(
      "SELECT from_funding, from_revision, attempts FROM jev_mail_repin WHERE organisation_id = ?",
      organisationId,
    )
    .toArray()[0];
  if (row === undefined) return null;
  const from = typeSafeAuthorityFromStored(row.from_funding, row.from_revision);
  if (from === null) throw new Error("jev_mail_repin_corrupt");
  return { from, attempts: row.attempts };
}

function recordFailedMove(
  sql: SqlStorage,
  organisationId: OrganisationId,
  move: Readonly<{ from: TypeSafeAuthority; attempts: number; now: number }>,
): void {
  const nextAttemptAt =
    move.attempts >= REPIN_MAX_ATTEMPTS
      ? null
      : move.now +
        backoffDelay(
          move.attempts - 1,
          REPIN_RETRY_BASE_MS,
          REPIN_RETRY_CEILING_MS,
        );
  sql.exec(
    `INSERT INTO jev_mail_repin (organisation_id, from_funding, from_revision, attempts, next_attempt_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (organisation_id) DO UPDATE SET
      attempts = excluded.attempts, next_attempt_at = excluded.next_attempt_at`,
    organisationId,
    move.from.kind,
    typeSafeAuthorityRevision(move.from),
    move.attempts,
    nextAttemptAt,
  );
}
