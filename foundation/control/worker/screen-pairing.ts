import {
  SCREEN_CODE_ALPHABET,
  type ScreenPairing,
} from "@kiji-kinetics/control-api/portal/screen-pairing";
import type { GlobalDatabase } from "@kiji-kinetics/kernel/database-handles";
import { encodeBase64Url, sha256Hex } from "@kiji-kinetics/std";
import { bearerToken } from "./http";

const PAIRING_MS = 10 * 60_000;
const OPEN_PAIRING_LIMIT = 5_000;
const ADDRESS_PAIRING_LIMIT = 50;

export type ScreenPairingPurpose = "pairing" | "panel" | "kitchen";

type Database = Pick<GlobalDatabase, "prepare">;

export async function openScreenPairing(
  request: Request,
  db: Database,
  purpose: ScreenPairingPurpose,
): Promise<
  | Readonly<{ ok: true; pairing: ScreenPairing }>
  | Readonly<{ ok: false; code: "limit" | "busy" }>
> {
  const now = Date.now();
  const clientKey = await pairingClientKey(request);
  await deleteExpiredScreenPairings(db, now);
  const open = await countOpenScreenPairings(db, clientKey);
  if ((open?.mine ?? 0) >= ADDRESS_PAIRING_LIMIT)
    return { ok: false, code: "limit" };
  if ((open?.total ?? 0) >= OPEN_PAIRING_LIMIT)
    return { ok: false, code: "busy" };
  const secret = encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const secretHash = await sha256Hex(secret);
  const expiresAt = now + PAIRING_MS;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const pairingId = `${purpose}_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
    const code = pairingCode();
    const inserted = await insertScreenPairing(db, {
      pairingId,
      code,
      secretHash,
      clientKey,
      createdAt: now,
      expiresAt,
    });
    if (inserted)
      return { ok: true, pairing: { pairingId, code, secret, expiresAt } };
  }
  return { ok: false, code: "busy" };
}

export type ScreenPairingRead =
  | Readonly<{ state: "refused" }>
  | Readonly<{ state: "expired" }>
  | Readonly<{ state: "waiting"; expiresAt: number }>
  | Readonly<{
      state: "claimed";
      organisationId: string;
      screenToken: string;
    }>;

export async function readScreenPairing(
  request: Request,
  db: Database,
  pairingId: string,
): Promise<ScreenPairingRead> {
  const secret = bearerToken(request);
  if (secret === null) return { state: "refused" };
  const row = await readScreenPairingState(db, pairingId);
  if (row === null || row.expires_at <= Date.now()) return { state: "expired" };
  if (!timingSafeEqualText(await sha256Hex(secret), row.secret_hash))
    return { state: "refused" };
  if (row.screen_token === null || row.organisation_id === null)
    return { state: "waiting", expiresAt: row.expires_at };
  return (await deleteCollectedScreenPairing(db, pairingId))
    ? {
        state: "claimed",
        organisationId: row.organisation_id,
        screenToken: row.screen_token,
      }
    : { state: "expired" };
}

async function pairingClientKey(request: Request): Promise<string> {
  const address = (request.headers.get("CF-Connecting-IP") ?? "").trim();
  const client = address.includes(".")
    ? address.slice(address.lastIndexOf(":") + 1)
    : address.includes(":")
      ? ipv6Prefix(address)
      : address;
  return sha256Hex(`screen_pairing_client:${client.toLowerCase()}`);
}

function ipv6Prefix(address: string): string {
  const [head = "", tail] = address.split("::");
  const left = head === "" ? [] : head.split(":");
  const right = tail === undefined || tail === "" ? [] : tail.split(":");
  const groups =
    tail === undefined
      ? left
      : [
          ...left,
          ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill(
            "0",
          ),
          ...right,
        ];
  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/u, ""))
    .join(":");
}

function pairingCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let code = "";
  for (const byte of bytes)
    code += SCREEN_CODE_ALPHABET[byte % SCREEN_CODE_ALPHABET.length];
  return code;
}

function timingSafeEqualText(left: string, right: string): boolean {
  const leftBytes = new TextEncoder().encode(left);
  const rightBytes = new TextEncoder().encode(right);
  return (
    leftBytes.byteLength === rightBytes.byteLength &&
    crypto.subtle.timingSafeEqual(leftBytes, rightBytes)
  );
}

export function readOpenScreenPairing(
  db: Database,
  code: string,
  purpose: ScreenPairingPurpose,
  now: number,
): Promise<{ pairing_id: string; claimed_at: number | null } | null> {
  return db
    .prepare(
      `SELECT pairing_id, claimed_at FROM screen_pairing
     WHERE code = ? AND expires_at > ? AND pairing_id GLOB ?`,
    )
    .bind(code, now, purpose + "_*")
    .first<{ pairing_id: string; claimed_at: number | null }>();
}

export async function claimScreenPairing(
  db: Database,
  input: Readonly<{
    pairingId: string;
    organisationId: string;
    screenToken: string;
    now: number;
  }>,
): Promise<boolean> {
  const claimed = await db
    .prepare(
      `UPDATE screen_pairing
     SET organisation_id = ?, screen_token = ?, claimed_at = ?
     WHERE pairing_id = ? AND claimed_at IS NULL AND expires_at > ?`,
    )
    .bind(
      input.organisationId,
      input.screenToken,
      input.now,
      input.pairingId,
      input.now,
    )
    .run();
  return claimed.meta.changes !== 0;
}

async function deleteCollectedScreenPairing(
  db: Database,
  pairingId: string,
): Promise<boolean> {
  const deleted = await db
    .prepare(
      `DELETE FROM screen_pairing
     WHERE pairing_id = ? AND screen_token IS NOT NULL`,
    )
    .bind(pairingId)
    .run();
  return deleted.meta.changes === 1;
}

async function deleteExpiredScreenPairings(
  db: Database,
  now: number,
): Promise<void> {
  await db
    .prepare("DELETE FROM screen_pairing WHERE expires_at <= ?")
    .bind(now)
    .run();
}

function countOpenScreenPairings(
  db: Database,
  clientKey: string,
): Promise<{ total: number; mine: number } | null> {
  return db
    .prepare(
      `SELECT count(*) AS total, count(*) FILTER (WHERE client_key = ?) AS mine
     FROM screen_pairing`,
    )
    .bind(clientKey)
    .first<{ total: number; mine: number }>();
}

async function insertScreenPairing(
  db: Database,
  input: Readonly<{
    pairingId: string;
    code: string;
    secretHash: string;
    clientKey: string;
    createdAt: number;
    expiresAt: number;
  }>,
): Promise<boolean> {
  const inserted = await db
    .prepare(
      `INSERT INTO screen_pairing (pairing_id, code, secret_hash, client_key, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (code) DO NOTHING`,
    )
    .bind(
      input.pairingId,
      input.code,
      input.secretHash,
      input.clientKey,
      input.createdAt,
      input.expiresAt,
    )
    .run();
  return inserted.meta.changes === 1;
}

function readScreenPairingState(
  db: Database,
  pairingId: string,
): Promise<{
  secret_hash: string;
  expires_at: number;
  organisation_id: string | null;
  screen_token: string | null;
} | null> {
  return db
    .prepare(
      `SELECT secret_hash, expires_at, organisation_id, screen_token
       FROM screen_pairing
     WHERE pairing_id = ?`,
    )
    .bind(pairingId)
    .first<{
      secret_hash: string;
      expires_at: number;
      organisation_id: string | null;
      screen_token: string | null;
    }>();
}
