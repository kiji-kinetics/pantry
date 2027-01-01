import { parseNewPasskey, type Passkey } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { assertNever, encodeBase64Url } from "@kiji-kinetics/std";
import { resolveUser } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  authenticateControlMutation,
  authenticateControlRequest,
  authorizeOrganisationRequest,
  controlSessionError,
} from "../authorization";
import { controlError, controlJson, readJsonRecord } from "../http";
import { checkNewPasskey, relyingParty } from "../passkey/proof";
import {
  endPasskeyCeremony,
  listPasskeys,
  readPasskeyCeremony,
  removePasskey,
  savePasskey,
  type StoredPasskey,
} from "../passkey/store";
import {
  askForPasskey,
  bindSignIn,
  type ReadSignInSubject,
  type StrongSignInEnv,
} from "../strong-sign-in";

type PasskeyRoute = Readonly<
  | { kind: "passkeys" }
  | { kind: "passkey"; credentialId: string }
  | { kind: "strongSignIn"; organisationIdRaw: string }
>;

const PASSKEY_PATH = /^\/v1\/control\/passkeys(?:\/([A-Za-z0-9_-]{1,1400}))?$/u;
const SIGN_IN_PATH = /^\/v1\/control\/organisations\/([^/]+)\/strong-sign-in$/u;

export function matchPasskeyRoute(pathname: string): PasskeyRoute | null {
  const passkey = PASSKEY_PATH.exec(pathname);
  if (passkey !== null)
    return passkey[1] === undefined
      ? { kind: "passkeys" }
      : { kind: "passkey", credentialId: passkey[1] };
  const organisationIdRaw = SIGN_IN_PATH.exec(pathname)?.[1];
  return organisationIdRaw === undefined
    ? null
    : {
        kind: "strongSignIn",
        organisationIdRaw: decodeURIComponent(organisationIdRaw),
      };
}

export function handlePasskeyRoute(
  request: Request,
  env: Env,
  route: PasskeyRoute,
  signInSubject: ReadSignInSubject,
): Promise<Response> {
  switch (route.kind) {
    case "passkeys":
      return request.method === "POST"
        ? addPasskey(request, env)
        : readPasskeys(request, env);
    case "passkey":
      return deletePasskey(request, env, route.credentialId);
    case "strongSignIn":
      return startStrongSignIn(
        request,
        env,
        route.organisationIdRaw,
        signInSubject,
      );
    default:
      return assertNever(route);
  }
}

async function readPasskeys(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const authenticated = await authenticateControlRequest(request, env);
  if (!authenticated.ok) return controlSessionError(authenticated.error);
  const { session } = authenticated.value;
  const [passkeys, setUp, user] = await Promise.all([
    listPasskeys(env.DB, session.userId),
    readPasskeyCeremony(env.DB, session, "set_up", Date.now()),
    resolveUser({ db: env.DB, userId: session.userId }),
  ]);
  if (user === null) return controlError("app_user_missing", 401);
  return controlJson({
    passkeys: passkeys.map(publicPasskey),
    setUp:
      setUp === null
        ? null
        : {
            challenge: setUp.challenge,
            relyingPartyId: relyingParty(env.PANTRY_PUBLIC_ORIGIN).id,
            userHandle: encodeBase64Url(
              new TextEncoder().encode(session.userId),
            ),
            userName: user.email,
          },
  });
}

function publicPasskey({
  credentialId,
  name,
  transports,
  createdAt,
  lastUsedAt,
}: StoredPasskey): Passkey {
  return { credentialId, name, transports, createdAt, lastUsedAt };
}

async function addPasskey(
  request: Request,
  env: StrongSignInEnv & Env,
): Promise<Response> {
  const authenticated = await authenticateControlMutation(request, env);
  if (!authenticated.ok) return authenticated.response;
  const { session } = authenticated.value;
  const body = await readJsonRecord(request);
  const passkey = body.ok ? parseNewPasskey(body.value) : null;
  if (passkey === null) return controlError("passkey_invalid", 422);
  const now = Date.now();
  const setUp = await readPasskeyCeremony(env.DB, session, "set_up", now);
  if (setUp === null) return controlError("passkey_sign_in_required", 401);
  const checked = await checkNewPasskey(
    passkey,
    setUp.challenge,
    relyingParty(env.PANTRY_PUBLIC_ORIGIN),
  );
  if (checked === null) return controlError("passkey_invalid", 422);
  if (!(await endPasskeyCeremony(env.DB, session.userId, setUp)))
    return controlError("passkey_sign_in_required", 401);
  const saved = await savePasskey(
    env.DB,
    session.userId,
    passkey,
    checked.signCount,
    now,
  );
  return saved
    ? controlJson({ ok: true }, 201)
    : controlError("passkey_not_saved", 409);
}

async function deletePasskey(
  request: Request,
  env: Env,
  credentialId: string,
): Promise<Response> {
  if (request.method !== "DELETE")
    return controlError("method_not_allowed", 405);
  const authenticated = await authenticateControlMutation(request, env);
  if (!authenticated.ok) return authenticated.response;
  const { userId } = authenticated.value.session;
  return (await removePasskey(env.DB, userId, credentialId))
    ? controlJson({ ok: true })
    : controlError("passkey_not_found", 404);
}

async function startStrongSignIn(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  signInSubject: ReadSignInSubject,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "operator",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  if (!body.ok || typeof body.value.id !== "string")
    return controlError("approval_step_up_required", 422);
  const now = Date.now();
  const subject = await signInSubject(authorized, body.value.id, now);
  const binding =
    subject === null
      ? null
      : bindSignIn(authorized.organisationId, subject, now);
  if (binding === null) return controlError("approval_step_up_required", 409);
  return controlJson({
    ok: true,
    passkey: await askForPasskey(
      env,
      authorized.authenticated.session,
      binding,
    ),
  });
}
