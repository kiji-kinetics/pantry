import type { Env } from "@kiji-kinetics/kernel/env";
import { requirePublicOrigin } from "@kiji-kinetics/kernel/public-origin";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  issueControlSession,
  resolveControlSession,
  revokeControlSession,
  type IssuedControlSession,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { parseCookies, SESSION_COOKIE } from "../authorization";
import { controlError, controlJson } from "../http";
import { openScreenPairing, readScreenPairing } from "../screen-pairing";
import { parsePairedScreen } from "../shared-screen";

export const SHARED_SCREEN_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1_000;

export type SharedScreenRoute =
  | Readonly<{ kind: "sharedScreenPairing" }>
  | Readonly<{ kind: "sharedScreenSession"; pairingId: string }>;

const SESSION_PATH =
  /^\/v1\/control\/shared-screen\/pairings\/(kitchen_[a-f0-9]{24})\/session$/u;

export function matchSharedScreenRoute(
  pathname: string,
): SharedScreenRoute | null {
  if (pathname === "/v1/control/shared-screen/pairings")
    return { kind: "sharedScreenPairing" };
  const pairingId = SESSION_PATH.exec(pathname)?.[1];
  return pairingId === undefined
    ? null
    : { kind: "sharedScreenSession", pairingId };
}

export async function openSharedScreenPairing(
  request: Request,
  env: Env,
): Promise<Response> {
  const refused = refuseForeignPost(request, env);
  if (refused !== null) return refused;
  const opened = await openScreenPairing(request, env.DB, "kitchen");
  return opened.ok
    ? controlJson(opened.pairing, 201)
    : controlError(`shared_screen_pairing_${opened.code}`, 429);
}

export async function collectSharedScreenSession(
  request: Request,
  env: Env,
  pairingId: string,
): Promise<Result<IssuedControlSession, Response>> {
  const refused = refuseForeignPost(request, env);
  if (refused !== null) return { ok: false, error: refused };
  const read = await readScreenPairing(request, env.DB, pairingId);
  if (read.state === "refused")
    return fail(controlError("shared_screen_pairing_refused", 401));
  if (read.state === "expired")
    return fail(controlError("shared_screen_pairing_expired", 404));
  if (read.state === "waiting") return fail(controlJson(read));
  const paired = parsePairedScreen(read.screenToken, read.organisationId);
  if (paired === null)
    throw new Error("The claimed pairing of a shared screen is corrupt");
  const now = Date.now();
  await endPersonSession(request, env, now);
  const { userId, ...screen } = paired;
  return {
    ok: true,
    value: await issueControlSession({
      db: env.DB,
      userId,
      now,
      ttlMs: SHARED_SCREEN_SESSION_TTL_MS,
      screen,
    }),
  };
}

function fail(error: Response): Readonly<{ ok: false; error: Response }> {
  return { ok: false, error };
}

function refuseForeignPost(request: Request, env: Env): Response | null {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  return request.headers.get("origin") ===
    requirePublicOrigin(env.PANTRY_PUBLIC_ORIGIN)
    ? null
    : controlError("origin_invalid", 403);
}

async function endPersonSession(
  request: Request,
  env: Env,
  now: number,
): Promise<void> {
  const token = parseCookies(request.headers.get("cookie")).get(SESSION_COOKIE);
  if (token === undefined) return;
  const session = await resolveControlSession({ db: env.DB, token, now });
  if (session.ok)
    await revokeControlSession({ db: env.DB, session: session.value, now });
}
