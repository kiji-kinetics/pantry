import {
  parseApprovalActionBinding,
  type ApprovalActionBinding,
} from "@kiji-kinetics/authority/approval-authentication";
import {
  MAX_PASSKEYS,
  PASSKEY_ALGORITHMS,
  type NewPasskey,
  type Passkey,
  type PasskeyAlgorithm,
} from "@kiji-kinetics/control-api";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { GlobalDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { ControlSessionId } from "@kiji-kinetics/kernel/ids";

export type StoredPasskey = Passkey &
  Readonly<{
    publicKey: string;
    algorithm: PasskeyAlgorithm;
    signCount: number;
  }>;

type Holder = Readonly<{
  userId: UserId;
  controlSessionId: ControlSessionId;
}>;

const COLUMNS = `credential_id AS credentialId, public_key AS publicKey, algorithm,
  sign_count AS signCount, name, transports_json AS transportsJson,
  created_at AS createdAt, last_used_at AS lastUsedAt`;

export async function listPasskeys(
  db: GlobalDatabase,
  userId: UserId,
): Promise<readonly StoredPasskey[]> {
  const rows = await db
    .prepare(
      `SELECT ${COLUMNS} FROM user_passkey WHERE user_id = ?
        ORDER BY created_at, credential_id`,
    )
    .bind(userId)
    .all<Record<string, unknown>>();
  return rows.results.map(parsePasskey);
}

function parsePasskey(row: Record<string, unknown>): StoredPasskey {
  const algorithm = PASSKEY_ALGORITHMS.find((each) => each === row.algorithm);
  if (
    algorithm === undefined ||
    typeof row.signCount !== "number" ||
    typeof row.createdAt !== "number" ||
    (row.lastUsedAt !== null && typeof row.lastUsedAt !== "number")
  )
    throw new Error("Passkey row is invalid");
  const transports: unknown = JSON.parse(String(row.transportsJson));
  return {
    credentialId: String(row.credentialId),
    publicKey: String(row.publicKey),
    algorithm,
    signCount: row.signCount,
    name: String(row.name),
    transports: Array.isArray(transports) ? transports.map(String) : [],
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
  };
}

export async function savePasskey(
  db: GlobalDatabase,
  userId: UserId,
  passkey: NewPasskey,
  signCount: number,
  now: number,
): Promise<boolean> {
  const written = await db
    .prepare(
      `INSERT INTO user_passkey (
         credential_id, user_id, public_key, algorithm, sign_count, name,
         transports_json, created_at, last_used_at
       ) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL
         WHERE (SELECT COUNT(*) FROM user_passkey WHERE user_id = ?2) < ?9
       ON CONFLICT (credential_id) DO NOTHING`,
    )
    .bind(
      passkey.credentialId,
      userId,
      passkey.publicKey,
      passkey.algorithm,
      signCount,
      passkey.name,
      JSON.stringify(passkey.transports),
      now,
      MAX_PASSKEYS,
    )
    .run();
  return written.meta.changes === 1;
}

export async function removePasskey(
  db: GlobalDatabase,
  userId: UserId,
  credentialId: string,
): Promise<boolean> {
  const removed = await db
    .prepare("DELETE FROM user_passkey WHERE user_id = ? AND credential_id = ?")
    .bind(userId, credentialId)
    .run();
  return removed.meta.changes === 1;
}

export async function notePasskeyUse(
  db: GlobalDatabase,
  passkey: Pick<StoredPasskey, "credentialId" | "signCount">,
  signCount: number,
  now: number,
): Promise<boolean> {
  const noted = await db
    .prepare(
      `UPDATE user_passkey SET sign_count = ?1, last_used_at = ?2
        WHERE credential_id = ?3 AND sign_count = ?4`,
    )
    .bind(signCount, now, passkey.credentialId, passkey.signCount)
    .run();
  return noted.meta.changes === 1;
}

type Ceremony = Readonly<
  | { purpose: "set_up"; challenge: string; expiresAt: number }
  | {
      purpose: "approve";
      challenge: string;
      expiresAt: number;
      binding: ApprovalActionBinding;
    }
>;

export async function beginPasskeyCeremony(
  db: GlobalDatabase,
  { userId, controlSessionId }: Holder,
  ceremony: Ceremony,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO passkey_ceremony (
         user_id, purpose, control_session_id, challenge, binding_json,
         expires_at
       ) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, purpose) DO UPDATE SET
         control_session_id = excluded.control_session_id,
         challenge = excluded.challenge,
         binding_json = excluded.binding_json,
         expires_at = excluded.expires_at`,
    )
    .bind(
      userId,
      ceremony.purpose,
      controlSessionId,
      ceremony.challenge,
      ceremony.purpose === "approve" ? JSON.stringify(ceremony.binding) : null,
      ceremony.expiresAt,
    )
    .run();
}

export async function readPasskeyCeremony<Purpose extends Ceremony["purpose"]>(
  db: GlobalDatabase,
  { userId, controlSessionId }: Holder,
  purpose: Purpose,
  now: number,
): Promise<Extract<Ceremony, { purpose: Purpose }> | null> {
  const row = await db
    .prepare(
      `SELECT challenge, binding_json AS bindingJson, expires_at AS expiresAt
         FROM passkey_ceremony
        WHERE user_id = ? AND purpose = ? AND control_session_id = ?
          AND expires_at > ?`,
    )
    .bind(userId, purpose, controlSessionId, now)
    .first<Record<string, unknown>>();
  if (row === null) return null;
  const open = {
    purpose,
    challenge: String(row.challenge),
    expiresAt: Number(row.expiresAt),
  };
  if (purpose === "set_up")
    return open as Extract<Ceremony, { purpose: Purpose }>;
  const binding = parseApprovalActionBinding(
    JSON.parse(String(row.bindingJson)),
  );
  if (binding === null) throw new Error("Passkey ceremony row is invalid");
  return { ...open, binding } as Extract<Ceremony, { purpose: Purpose }>;
}

export async function endPasskeyCeremony(
  db: GlobalDatabase,
  userId: UserId,
  { purpose, challenge }: Pick<Ceremony, "purpose" | "challenge">,
): Promise<boolean> {
  const ended = await db
    .prepare(
      `DELETE FROM passkey_ceremony
        WHERE user_id = ? AND purpose = ? AND challenge = ?`,
    )
    .bind(userId, purpose, challenge)
    .run();
  return ended.meta.changes === 1;
}
