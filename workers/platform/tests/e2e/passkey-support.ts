import { env, exports } from "cloudflare:workers";
import { expect, vi } from "vitest";
import {
  parsePasskeyList,
  parseStrongSignInOffer,
  type NewPasskey,
  type PasskeyAssertion,
  type PasskeyRequest,
  type PasskeySetUp,
} from "@kiji-kinetics/control-api";
import { APPROVAL_GRANT_COOKIE } from "@kiji-kinetics/control/worker/authorization";
import { allowPasskeySetUp } from "@kiji-kinetics/control/worker/strong-sign-in";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { encodeBase64Url, isRecord } from "@kiji-kinetics/std";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { controlBase, send } from "./device-fleet-support";
import { googleAccount } from "./google-account-fixture";
import { PUBLIC_ORIGIN } from "./hibernatable-socket-support";
import { operate } from "./operation-support";

type Person = Readonly<{ session: IssuedControlSession }>;
type Answer = Readonly<{ status: number; body: unknown }>;

const USER_VERIFIED = 0x05;
const WITH_CREDENTIAL = 0x45;
const PASSKEYS = `${PUBLIC_ORIGIN}/v1/control/passkeys`;

export type Tampering = Readonly<{
  origin?: string;
  relyingPartyId?: string;
  flags?: number;
}>;

export class SoftwarePasskey {
  readonly credentialId = encodeBase64Url(
    crypto.getRandomValues(new Uint8Array(20)),
  );
  #uses = 0;

  private constructor(private readonly keys: CryptoKeyPair) {}

  static async make(): Promise<SoftwarePasskey> {
    const keys = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    if (!("publicKey" in keys)) throw new Error("Expected an EC key pair");
    return new SoftwarePasskey(keys);
  }

  async create(setUp: PasskeySetUp, name: string): Promise<NewPasskey> {
    const id = Uint8Array.from(atob(standard(this.credentialId)), (each) =>
      each.charCodeAt(0),
    );
    const publicKey = await crypto.subtle.exportKey(
      "spki",
      this.keys.publicKey,
    );
    if (!(publicKey instanceof ArrayBuffer))
      throw new Error("Expected SPKI bytes");
    return {
      credentialId: this.credentialId,
      publicKey: encodeBase64Url(new Uint8Array(publicKey)),
      algorithm: -7,
      authenticatorData: encodeBase64Url(
        joined(
          await this.#header(setUp.relyingPartyId, WITH_CREDENTIAL),
          new Uint8Array(16),
          new Uint8Array([0, id.length]),
          id,
        ),
      ),
      clientData: encodeBase64Url(
        clientData("webauthn.create", setUp.challenge, PUBLIC_ORIGIN),
      ),
      transports: ["internal"],
      name,
    };
  }

  async sign(
    request: PasskeyRequest,
    { origin, relyingPartyId, flags }: Tampering = {},
  ): Promise<PasskeyAssertion> {
    this.#uses += 1;
    const header = await this.#header(
      relyingPartyId ?? request.relyingPartyId,
      flags ?? USER_VERIFIED,
    );
    const client = clientData(
      "webauthn.get",
      request.challenge,
      origin ?? PUBLIC_ORIGIN,
    );
    const signature = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      this.keys.privateKey,
      joined(header, await sha256(client)),
    );
    return {
      credentialId: this.credentialId,
      authenticatorData: encodeBase64Url(header),
      clientData: encodeBase64Url(client),
      signature: encodeBase64Url(derSignature(new Uint8Array(signature))),
    };
  }

  async #header(relyingPartyId: string, flags: number): Promise<Uint8Array> {
    const count = new Uint8Array(4);
    new DataView(count.buffer).setUint32(0, this.#uses);
    return joined(
      await sha256(new TextEncoder().encode(relyingPartyId)),
      new Uint8Array([flags]),
      count,
    );
  }
}

function clientData(
  type: string,
  challenge: string,
  origin: string,
): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({ type, challenge, origin, crossOrigin: false }),
  );
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

function joined(...parts: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(
    parts.reduce((length, part) => length + part.length, 0),
  );
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

function derSignature(raw: Uint8Array): Uint8Array {
  const numbers = [raw.slice(0, 32), raw.slice(32)].map((half) => {
    const start = half.findIndex((byte) => byte !== 0);
    const digits = half.slice(start);
    const positive =
      (digits[0] ?? 0) >= 0x80 ? joined(new Uint8Array([0]), digits) : digits;
    return joined(new Uint8Array([0x02, positive.length]), positive);
  });
  const body = joined(...numbers);
  return joined(new Uint8Array([0x30, body.length]), body);
}

function standard(base64Url: string): string {
  return base64Url.replaceAll("-", "+").replaceAll("_", "/");
}

export async function readPasskeyList({ session }: Person) {
  const read = await send(PASSKEYS, session, "GET");
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  return parsePasskeyList(read.body);
}

export async function registerPasskey(
  person: Person,
  passkey: SoftwarePasskey,
  name = "iPhone",
): Promise<Answer> {
  const { setUp } = await readPasskeyList(person);
  if (setUp === null) throw new Error("This person can add no passkey now");
  return send(
    PASSKEYS,
    person.session,
    "POST",
    await passkey.create(setUp, name),
  );
}

const passkeys = new WeakMap<IssuedControlSession, SoftwarePasskey>();

export async function passkeyOf(person: Person): Promise<SoftwarePasskey> {
  const known = passkeys.get(person.session);
  if (known !== undefined) return known;
  const passkey = await SoftwarePasskey.make();
  await allowPasskeySetUp(env.DB, person.session.session, Date.now());
  const added = await registerPasskey(person, passkey);
  expect(added.status, JSON.stringify(added.body)).toBe(201);
  passkeys.set(person.session, passkey);
  return passkey;
}

export async function askToSignIn(
  organisationId: string,
  person: Person,
  subjectId: string,
): Promise<Answer & Readonly<{ passkey: PasskeyRequest | null }>> {
  const asked = await send(
    `${controlBase(organisationId)}/strong-sign-in`,
    person.session,
    "POST",
    { id: subjectId },
  );
  return {
    ...asked,
    passkey:
      asked.status === 200 ? parseStrongSignInOffer(asked.body).passkey : null,
  };
}

export async function allowWithPasskey(
  organisationId: string,
  person: Person,
  card: Readonly<{ id: string; digest: string }>,
): Promise<Answer> {
  const passkey = await passkeyOf(person);
  const asked = await askToSignIn(organisationId, person, card.id);
  if (asked.passkey === null)
    throw new Error(`No passkey request: ${JSON.stringify(asked.body)}`);
  return send(
    `${controlBase(organisationId)}/operation-decisions/${card.id}/allow`,
    person.session,
    "POST",
    { digest: card.digest, passkey: await passkey.sign(asked.passkey) },
  );
}

export async function operateSignedIn(
  organisationId: string,
  person: Person,
  operation: string,
  input: unknown,
): Promise<Answer> {
  const pressed = await operate({ organisationId }, person, operation, input);
  if (
    pressed.status !== 202 ||
    !isRecord(pressed.body) ||
    !isRecord(pressed.body.decision)
  )
    return pressed;
  const { decisionId, digest } = pressed.body.decision;
  return allowWithPasskey(organisationId, person, {
    id: String(decisionId),
    digest: String(digest),
  });
}

type MemberChange =
  Readonly<{ role: "owner" | "admin" | "operator" | "viewer" }> | "remove";

export async function changeMember(
  organisationId: OrganisationId,
  manager: Person,
  target: Person,
  change: MemberChange,
): Promise<Answer> {
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const personId = await scope.database
    .prepare(
      "SELECT person_id FROM service_role_grant WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(organisationId, target.session.session.userId)
    .first<string>("person_id");
  return change === "remove"
    ? operateSignedIn(organisationId, manager, "member.remove", { personId })
    : operateSignedIn(organisationId, manager, "member.role_set", {
        personId,
        role: change.role,
      });
}

export type GoogleReturn = Readonly<{
  session: IssuedControlSession;
  approvalGrant: string | null;
}>;

export async function signInAgainWithGoogle(
  person: Person,
  account: Readonly<{ subject: string; email: string }>,
  purpose: Readonly<Record<string, string>>,
): Promise<GoogleReturn> {
  const started = await exports.default.fetch(
    `${PUBLIC_ORIGIN}/v1/control/auth/google/start?${new URLSearchParams({
      returnTo: "/portal",
      ...purpose,
    })}`,
    {
      redirect: "manual",
      headers: { cookie: `pantry_session=${person.session.token}` },
    },
  );
  expect(started.status, await started.clone().text()).toBe(302);
  const authorizationUrl = started.headers.get("location") ?? "";
  const google = await googleAccount(
    { clientId: env.GOOGLE_OIDC_CLIENT_ID ?? "", ...account },
    authorizationUrl,
  );
  const state = new URL(authorizationUrl).searchParams.get("state") ?? "";
  const outbound = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation((input) => google(input as RequestInfo | URL));
  try {
    const returned = await exports.default.fetch(
      `${PUBLIC_ORIGIN}/v1/control/auth/google/callback?${new URLSearchParams({ state, code: "google-code" })}`,
      {
        redirect: "manual",
        headers: { cookie: `pantry_oidc_state=${state}` },
      },
    );
    expect(returned.status, await returned.clone().text()).toBe(302);
    const cookies = new Map(
      returned.headers.getSetCookie().map((cookie) => {
        const [pair = ""] = cookie.split(";");
        const at = pair.indexOf("=");
        return [pair.slice(0, at), pair.slice(at + 1)] as const;
      }),
    );
    const token = cookies.get("pantry_session") ?? "";
    const csrfToken = cookies.get("pantry_csrf") ?? "";
    return {
      session: { session: person.session.session, token, csrfToken },
      approvalGrant: cookies.get(APPROVAL_GRANT_COOKIE) ?? null,
    };
  } finally {
    outbound.mockRestore();
  }
}
