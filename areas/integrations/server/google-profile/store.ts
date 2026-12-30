// The one row of `google_profile_link` for an Organisation (Plan 105): the
// sign-in that is in progress, the Vault handle of the tokens, the chosen
// location and the profile as Pantry last read it. Each function is one
// statement, and a read of the page writes at most one row.
import {
  parseGoogleProfileSaved,
  type GoogleProfileSaved,
  type GoogleProfileSnapshot,
} from "@kiji-kinetics/control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import {
  parseVaultHandle,
  type OrganisationId,
  type VaultHandle,
} from "@kiji-kinetics/kernel/ids";
import { assertNever } from "@kiji-kinetics/std";

export type GoogleProfileAnswer =
  | Readonly<{
      state: "waiting_for_google" | "reconnect";
      accountName: string | null;
      locationName: string | null;
    }>
  | Readonly<{
      state: "choose_location";
      accountName: string | null;
      locationName: string | null;
      locations: GoogleProfileSaved["locations"];
    }>
  | Readonly<{
      state: "connected";
      accountName: string | null;
      locationName: string;
      profile: GoogleProfileSnapshot;
    }>;

export type GoogleProfileLink = Readonly<{
  credentialRef: VaultHandle;
  readAt: number | null;
  answer: GoogleProfileAnswer;
}>;

type LinkRow = Readonly<{
  organisationName: unknown;
  credentialRef: unknown;
  linkState: unknown;
  accountName: unknown;
  locationName: unknown;
  profileJson: unknown;
  profileReadAt: unknown;
}>;

function parseSaved(raw: unknown): GoogleProfileSaved | null {
  if (typeof raw !== "string") return null;
  try {
    return parseGoogleProfileSaved(JSON.parse(raw));
  } catch {
    return null;
  }
}

function parseLink(row: LinkRow): GoogleProfileLink | null {
  const handle =
    typeof row.credentialRef === "string"
      ? parseVaultHandle(row.credentialRef)
      : null;
  if (handle === null || !handle.ok) return null;
  const accountName =
    typeof row.accountName === "string" ? row.accountName : null;
  const locationName =
    typeof row.locationName === "string" ? row.locationName : null;
  const readAt =
    typeof row.profileReadAt === "number" ? row.profileReadAt : null;
  const credentialRef = handle.value;
  const saved = parseSaved(row.profileJson);
  switch (row.linkState) {
    case "waiting_for_google":
    case "reconnect":
      return {
        credentialRef,
        readAt,
        answer: { state: row.linkState, accountName, locationName },
      };
    case "choose_location":
      return {
        credentialRef,
        readAt,
        answer: {
          state: "choose_location",
          accountName,
          locationName,
          locations: saved?.locations ?? [],
        },
      };
    case "connected":
      return locationName === null || saved === null || saved.profile === null
        ? {
            credentialRef,
            readAt: null,
            answer: {
              state: "choose_location",
              accountName,
              locationName,
              locations: [],
            },
          }
        : {
            credentialRef,
            readAt,
            answer: {
              state: "connected",
              accountName,
              locationName,
              profile: saved.profile,
            },
          };
    default:
      return null;
  }
}

function savedOf(answer: GoogleProfileAnswer): GoogleProfileSaved | null {
  switch (answer.state) {
    case "waiting_for_google":
    case "reconnect":
      return null;
    case "choose_location":
      return { locations: answer.locations, profile: null };
    case "connected":
      return { locations: [], profile: answer.profile };
    default:
      return assertNever(answer);
  }
}

/**
 * The Organisation's name and its connection, in one read. The link is null
 * while nobody signed in. Null when the Organisation does not exist.
 */
export async function readGoogleProfileLink(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<Readonly<{
  organisationName: string;
  link: GoogleProfileLink | null;
}> | null> {
  const row = await db
    .prepare(
      `SELECT organisation.name AS organisationName,
              link.credential_ref AS credentialRef,
              link.link_state AS linkState,
              link.account_name AS accountName,
              link.location_name AS locationName,
              link.profile_json AS profileJson,
              link.profile_read_at AS profileReadAt
       FROM organisation
       LEFT JOIN google_profile_link link
         ON link.organisation_id = organisation.organisation_id
       WHERE organisation.organisation_id = ?`,
    )
    .bind(organisationId)
    .first<LinkRow>();
  if (row === null || typeof row.organisationName !== "string") return null;
  return { organisationName: row.organisationName, link: parseLink(row) };
}

/** Starts a sign-in. A second start replaces the first; a connection stays. */
export async function saveGoogleProfileSignInStart(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    stateHash: string;
    pkceVerifier: string;
    expiresAt: number;
    userId: string;
    returnPath: string;
    now: number;
  }>,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO google_profile_link (
         organisation_id, state_hash, pkce_verifier, state_expires_at,
         started_by_user_id, return_path, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (organisation_id) DO UPDATE SET
         state_hash = excluded.state_hash,
         pkce_verifier = excluded.pkce_verifier,
         state_expires_at = excluded.state_expires_at,
         started_by_user_id = excluded.started_by_user_id,
         return_path = excluded.return_path,
         updated_at = excluded.updated_at`,
    )
    .bind(
      input.organisationId,
      input.stateHash,
      input.pkceVerifier,
      input.expiresAt,
      input.userId,
      input.returnPath,
      input.now,
    )
    .run();
}

type SignInRow = Readonly<{
  pkceVerifier: unknown;
  startedByUserId: unknown;
  returnPath: unknown;
  credentialRef: unknown;
}>;

export type GoogleProfileSignIn = Readonly<{
  pkceVerifier: string;
  userId: string;
  returnPath: string;
  /** The tokens of an earlier sign-in, which the new sign-in replaces. */
  earlierCredentialRef: VaultHandle | null;
}>;

/** The sign-in that this state started, while it has time left. */
export async function readGoogleProfileSignIn(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    stateHash: string;
    now: number;
  }>,
): Promise<GoogleProfileSignIn | null> {
  const row = await db
    .prepare(
      `SELECT pkce_verifier AS pkceVerifier,
              started_by_user_id AS startedByUserId,
              return_path AS returnPath,
              credential_ref AS credentialRef
       FROM google_profile_link
       WHERE organisation_id = ? AND state_hash = ? AND state_expires_at > ?`,
    )
    .bind(input.organisationId, input.stateHash, input.now)
    .first<SignInRow>();
  if (
    row === null ||
    typeof row.pkceVerifier !== "string" ||
    typeof row.startedByUserId !== "string" ||
    typeof row.returnPath !== "string"
  )
    return null;
  const earlier =
    typeof row.credentialRef === "string"
      ? parseVaultHandle(row.credentialRef)
      : null;
  return {
    pkceVerifier: row.pkceVerifier,
    userId: row.startedByUserId,
    returnPath: row.returnPath,
    earlierCredentialRef: earlier?.ok === true ? earlier.value : null,
  };
}

/**
 * Ends the sign-in of this state. With tokens it saves the new connection,
 * which has no location and no profile yet. With none it only ends the
 * sign-in. False when another callback used the state first.
 */
export async function finishGoogleProfileSignIn(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    stateHash: string;
    credentialRef: VaultHandle | null;
    userId: string;
    now: number;
  }>,
): Promise<boolean> {
  const cleared = `state_hash = NULL, pkce_verifier = NULL,
         state_expires_at = NULL, started_by_user_id = NULL,
         return_path = NULL, updated_at = ?`;
  const statement =
    input.credentialRef === null
      ? db
          .prepare(
            `UPDATE google_profile_link SET ${cleared}
             WHERE organisation_id = ? AND state_hash = ?`,
          )
          .bind(input.now, input.organisationId, input.stateHash)
      : db
          .prepare(
            `UPDATE google_profile_link SET ${cleared},
               credential_ref = ?, link_state = 'choose_location',
               account_name = NULL, location_name = NULL,
               profile_json = NULL, profile_read_at = NULL,
               connected_by_user_id = ?
             WHERE organisation_id = ? AND state_hash = ?`,
          )
          .bind(
            input.now,
            input.credentialRef,
            input.userId,
            input.organisationId,
            input.stateHash,
          );
  return (await statement.run()).meta.changes === 1;
}

export async function saveGoogleProfileRead(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    asked: GoogleProfileLink;
    answer: GoogleProfileAnswer;
    readAt: number;
  }>,
): Promise<boolean> {
  const { organisationId, asked, answer, readAt } = input;
  const before = JSON.stringify(savedOf(asked.answer));
  const saved = savedOf(answer);
  const changed =
    asked.answer.state !== answer.state ||
    asked.answer.accountName !== answer.accountName ||
    asked.answer.locationName !== answer.locationName ||
    before !== JSON.stringify(saved);
  const askedLink = `organisation_id = ? AND credential_ref = ?
         AND location_name IS ?
         AND (profile_read_at IS NULL OR profile_read_at < ?)`;
  const askedBindings = [
    organisationId,
    asked.credentialRef,
    asked.answer.locationName,
    readAt,
  ];
  const statement = changed
    ? db
        .prepare(
          `UPDATE google_profile_link
       SET link_state = ?, account_name = ?, location_name = ?,
           profile_json = ?, profile_read_at = ?, updated_at = ?
       WHERE ${askedLink}`,
        )
        .bind(
          answer.state,
          answer.accountName,
          answer.locationName,
          saved === null ? null : JSON.stringify(saved),
          readAt,
          readAt,
          ...askedBindings,
        )
    : db
        .prepare(
          `UPDATE google_profile_link SET profile_read_at = ?
       WHERE ${askedLink}`,
        )
        .bind(readAt, ...askedBindings);
  return (await statement.run()).meta.changes === 1;
}

/**
 * The location that an admin chose. The saved profile goes, so the next read
 * of the page asks Google for this location.
 */
export async function saveGoogleProfileLocation(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    credentialRef: VaultHandle;
    locationName: string;
    now: number;
  }>,
): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE google_profile_link
       SET location_name = ?, profile_read_at = NULL, updated_at = ?
       WHERE organisation_id = ? AND credential_ref = ?
         AND link_state = 'choose_location'`,
    )
    .bind(
      input.locationName,
      input.now,
      input.organisationId,
      input.credentialRef,
    )
    .run();
  return result.meta.changes === 1;
}

export async function deleteGoogleProfileLink(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<void> {
  await db
    .prepare("DELETE FROM google_profile_link WHERE organisation_id = ?")
    .bind(organisationId)
    .run();
}
