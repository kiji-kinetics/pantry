import {
  APPROVAL_STEP_UP_MAX_AGE_MS,
  approvalActionBindingMatches,
  parseApprovalProofDigest,
  type ApprovalActionBinding,
  type StrongSignIn,
} from "@kiji-kinetics/authority/approval-authentication";
import {
  parsePasskeyAssertion,
  type PasskeyAssertion,
  type PasskeyRequest,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { canonicalJson, encodeBase64Url, sha256Hex } from "@kiji-kinetics/std";
import type { ActiveControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  APPROVAL_GRANT_COOKIE,
  parseCookies,
  type AuthorizedOrganisationRequest,
} from "./authorization";
import { googleConfig } from "./google-oidc-config";
import {
  consumeGoogleApprovalCeremony,
  verifyGoogleApprovalGrant,
} from "./oidc";
import { checkPasskeyAssertion, relyingParty } from "./passkey/proof";
import {
  beginPasskeyCeremony,
  endPasskeyCeremony,
  listPasskeys,
  notePasskeyUse,
  readPasskeyCeremony,
} from "./passkey/store";

export type StrongSignInEnv = Pick<
  Env,
  | "DB"
  | "PANTRY_PUBLIC_ORIGIN"
  | "GOOGLE_OIDC_CLIENT_ID"
  | "GOOGLE_OIDC_CLIENT_SECRET"
>;

export type SignInSubject = Readonly<{
  id: string;
  digest: string;
  expiresAt: number;
}>;

export type ReadSignInSubject = (
  authorized: AuthorizedOrganisationRequest,
  id: string,
  now: number,
) => Promise<SignInSubject | null>;

type Session = Pick<
  ActiveControlSession,
  "userId" | "controlSessionId" | "createdAt"
>;

export function bindSignIn(
  organisationId: OrganisationId,
  subject: SignInSubject,
  now: number,
): ApprovalActionBinding | null {
  const actionDigest = parseApprovalProofDigest(subject.digest);
  const expiresAt = Math.min(
    subject.expiresAt,
    now + APPROVAL_STEP_UP_MAX_AGE_MS,
  );
  return actionDigest === null || expiresAt <= now
    ? null
    : {
        stepUpId: crypto.randomUUID(),
        organisationId,
        actionNonce: subject.id,
        actionDigest,
        policy: { kind: "unversioned_default" },
        issuedAt: now,
        expiresAt,
      };
}

async function challengeOf(binding: ApprovalActionBinding): Promise<string> {
  return encodeBase64Url(
    new TextEncoder().encode(await sha256Hex(canonicalJson(binding))),
  );
}

export async function askForPasskey(
  env: StrongSignInEnv,
  session: Session,
  binding: ApprovalActionBinding,
): Promise<PasskeyRequest | null> {
  const passkeys = await listPasskeys(env.DB, session.userId);
  if (passkeys.length === 0) return null;
  const challenge = await challengeOf(binding);
  const { expiresAt } = binding;
  await beginPasskeyCeremony(env.DB, session, {
    purpose: "approve",
    challenge,
    expiresAt,
    binding,
  });
  return {
    challenge,
    relyingPartyId: relyingParty(env.PANTRY_PUBLIC_ORIGIN).id,
    credentials: passkeys.map(({ credentialId, transports }) => ({
      credentialId,
      transports,
    })),
  };
}

export function allowPasskeySetUp(
  db: StrongSignInEnv["DB"],
  session: Session,
  now: number,
): Promise<void> {
  return beginPasskeyCeremony(db, session, {
    purpose: "set_up",
    challenge: encodeBase64Url(crypto.getRandomValues(new Uint8Array(32))),
    expiresAt: now + APPROVAL_STEP_UP_MAX_AGE_MS,
  });
}

type Proof = Readonly<{
  request: Request;
  env: StrongSignInEnv;
  session: Session;
  organisationId: OrganisationId;
  subject: Pick<SignInSubject, "id" | "digest">;
  passkey: unknown;
  now: number;
}>;

export async function proveStrongSignIn(
  proof: Proof,
): Promise<StrongSignIn | null> {
  if (proof.passkey === undefined) return proveWithGoogle(proof);
  const assertion = parsePasskeyAssertion(proof.passkey);
  return assertion === null ? null : proveWithPasskey(proof, assertion);
}

function isFor(
  challenge: ApprovalActionBinding,
  { organisationId, subject, now }: Proof,
): boolean {
  return (
    approvalActionBindingMatches(challenge, { organisationId, ...subject }) &&
    challenge.issuedAt <= now &&
    challenge.expiresAt > now
  );
}

async function proveWithPasskey(
  proof: Proof,
  assertion: PasskeyAssertion,
): Promise<StrongSignIn | null> {
  const { env, session, now } = proof;
  const [ceremony, passkeys] = await Promise.all([
    readPasskeyCeremony(env.DB, session, "approve", now),
    listPasskeys(env.DB, session.userId),
  ]);
  const passkey = passkeys.find(
    ({ credentialId }) => credentialId === assertion.credentialId,
  );
  if (
    ceremony === null ||
    passkey === undefined ||
    !isFor(ceremony.binding, proof)
  )
    return null;
  const checked = await checkPasskeyAssertion(
    assertion,
    passkey,
    ceremony.challenge,
    relyingParty(env.PANTRY_PUBLIC_ORIGIN),
  );
  if (
    checked === null ||
    !(await endPasskeyCeremony(env.DB, session.userId, ceremony)) ||
    !(await notePasskeyUse(env.DB, passkey, checked.signCount, now))
  )
    return null;
  const assertionDigest = parseApprovalProofDigest(
    await sha256Hex(canonicalJson(assertion)),
  );
  if (assertionDigest === null) throw new Error("Passkey digest is invalid");
  return {
    kind: "webauthn_step_up",
    credentialId: passkey.credentialId,
    assertionDigest,
    authenticatedAt: now,
    challenge: ceremony.binding,
  };
}

async function proveWithGoogle(proof: Proof): Promise<StrongSignIn | null> {
  const { request, env, session, now } = proof;
  const config = googleConfig(env);
  const raw = parseCookies(request.headers.get("cookie")).get(
    APPROVAL_GRANT_COOKIE,
  );
  if (
    config === null ||
    raw === undefined ||
    now - session.createdAt > APPROVAL_STEP_UP_MAX_AGE_MS
  )
    return null;
  const grant = await verifyGoogleApprovalGrant({
    raw,
    clientSecret: config.clientSecret,
    now,
  });
  if (!grant.ok) return null;
  const { challenge, stateHash, userId } = grant.value;
  if (userId !== session.userId || !isFor(challenge, proof)) return null;
  const consumed = await consumeGoogleApprovalCeremony({
    db: env.DB,
    stateHash,
    challenge,
  });
  return consumed
    ? {
        kind: "google_oidc_step_up",
        controlSessionId: session.controlSessionId,
        authenticatedAt: session.createdAt,
        challenge,
      }
    : null;
}
