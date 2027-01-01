import type {
  NewPasskey,
  PasskeyAlgorithm,
  PasskeyAssertion,
} from "@kiji-kinetics/control-api";
import { requirePublicOrigin } from "@kiji-kinetics/kernel/public-origin";
import { decodeBase64Url, encodeBase64Url, isRecord } from "@kiji-kinetics/std";

export type RelyingParty = Readonly<{ id: string; origin: string }>;

export function relyingParty(publicOrigin: string): RelyingParty {
  const origin = requirePublicOrigin(publicOrigin);
  return { id: new URL(origin).hostname, origin };
}

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const HOLDS_CREDENTIAL = 0x40;
const COUNTER_OFFSET = 33;
const HEADER_BYTES = 37;
const CREDENTIAL_LENGTH_OFFSET = 53;
const CREDENTIAL_OFFSET = 55;

type AuthenticatorData = Readonly<{
  bytes: Uint8Array;
  flags: number;
  signCount: number;
}>;

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return (
    left.length === right.length &&
    left.every((byte, index) => byte === right[index])
  );
}

function readClientData(encoded: string): Record<string, unknown> | null {
  const bytes = decodeBase64Url(encoded);
  if (bytes === null) return null;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function answersChallenge(
  encoded: string,
  type: "webauthn.create" | "webauthn.get",
  challenge: string,
  party: RelyingParty,
): boolean {
  const data = readClientData(encoded);
  return (
    data !== null &&
    data.type === type &&
    data.challenge === challenge &&
    data.origin === party.origin &&
    data.crossOrigin !== true
  );
}

async function readAuthenticatorData(
  encoded: string,
  party: RelyingParty,
): Promise<AuthenticatorData | null> {
  const bytes = decodeBase64Url(encoded);
  if (bytes === null || bytes.length < HEADER_BYTES) return null;
  const flags = bytes[32] ?? 0;
  const verified = USER_PRESENT | USER_VERIFIED;
  if (
    (flags & verified) !== verified ||
    !sameBytes(
      bytes.slice(0, 32),
      await sha256(new TextEncoder().encode(party.id)),
    )
  )
    return null;
  return {
    bytes,
    flags,
    signCount: new DataView(bytes.buffer, bytes.byteOffset).getUint32(
      COUNTER_OFFSET,
    ),
  };
}

function importKey(
  publicKey: string,
  algorithm: PasskeyAlgorithm,
): Promise<CryptoKey> | null {
  const spki = decodeBase64Url(publicKey);
  if (spki === null) return null;
  return crypto.subtle.importKey(
    "spki",
    spki,
    algorithm === -7
      ? { name: "ECDSA", namedCurve: "P-256" }
      : { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
}

const P256_BYTES = 32;

function rawSignature(der: Uint8Array): Uint8Array | null {
  if (der[0] !== 0x30 || der[1] !== der.length - 2) return null;
  const raw = new Uint8Array(P256_BYTES * 2);
  let at = 2;
  for (const end of [P256_BYTES, P256_BYTES * 2]) {
    const length = der[at + 1];
    if (der[at] !== 0x02 || length === undefined || length === 0) return null;
    const number = der.slice(at + 2, at + 2 + length);
    if (number.length !== length) return null;
    const digits = number.slice(number.findIndex((byte) => byte !== 0));
    if (digits.length > P256_BYTES) return null;
    raw.set(digits, end - digits.length);
    at += 2 + length;
  }
  return at === der.length ? raw : null;
}

export async function checkNewPasskey(
  passkey: NewPasskey,
  challenge: string,
  party: RelyingParty,
): Promise<Readonly<{ signCount: number }> | null> {
  if (
    !answersChallenge(passkey.clientData, "webauthn.create", challenge, party)
  )
    return null;
  const data = await readAuthenticatorData(passkey.authenticatorData, party);
  if (data === null || (data.flags & HOLDS_CREDENTIAL) === 0) return null;
  const { bytes } = data;
  const length =
    ((bytes[CREDENTIAL_LENGTH_OFFSET] ?? 0) << 8) |
    (bytes[CREDENTIAL_LENGTH_OFFSET + 1] ?? 0);
  const held = bytes.slice(CREDENTIAL_OFFSET, CREDENTIAL_OFFSET + length);
  if (held.length !== length || encodeBase64Url(held) !== passkey.credentialId)
    return null;
  try {
    const key = await importKey(passkey.publicKey, passkey.algorithm);
    return key === null ? null : { signCount: data.signCount };
  } catch {
    return null;
  }
}

export async function checkPasskeyAssertion(
  assertion: PasskeyAssertion,
  stored: Readonly<{
    publicKey: string;
    algorithm: PasskeyAlgorithm;
    signCount: number;
  }>,
  challenge: string,
  party: RelyingParty,
): Promise<Readonly<{ signCount: number }> | null> {
  if (!answersChallenge(assertion.clientData, "webauthn.get", challenge, party))
    return null;
  const data = await readAuthenticatorData(assertion.authenticatorData, party);
  const clientData = decodeBase64Url(assertion.clientData);
  const sent = decodeBase64Url(assertion.signature);
  const key = await importKey(stored.publicKey, stored.algorithm);
  if (data === null || clientData === null || sent === null || key === null)
    return null;
  const counts = data.signCount > 0 || stored.signCount > 0;
  if (counts && data.signCount <= stored.signCount) return null;
  const signature = stored.algorithm === -7 ? rawSignature(sent) : sent;
  if (signature === null) return null;
  const clientHash = await sha256(clientData);
  const signed = new Uint8Array(data.bytes.length + clientHash.length);
  signed.set(data.bytes);
  signed.set(clientHash, data.bytes.length);
  const valid = await crypto.subtle.verify(
    stored.algorithm === -7
      ? { name: "ECDSA", hash: "SHA-256" }
      : { name: "RSASSA-PKCS1-v1_5" },
    key,
    signature,
    signed,
  );
  return valid ? { signCount: data.signCount } : null;
}
