import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { authorizeOrganisationSocket } from "../admission/organisation-socket";
import {
  authorizeOrganisationRequest,
  memberReader,
  type AuthorizedOrganisationRequest,
} from "../authorization";
import { controlError, controlJson } from "../http";
import {
  listPendingDecisions,
  type PendingDecisionSources,
} from "../pending-decisions";

export type PendingDecisionsRoute = Readonly<{
  kind: "pendingDecisions";
  organisationIdRaw: string;
}>;

export function matchPendingDecisionsRoute(
  pathname: string,
): PendingDecisionsRoute | null {
  const matched = /^\/v1\/control\/organisations\/([^/]+)\/decisions$/u.exec(
    pathname,
  );
  if (matched === null) return null;
  try {
    return {
      kind: "pendingDecisions",
      organisationIdRaw: decodeURIComponent(matched[1] ?? ""),
    };
  } catch {
    return null;
  }
}

export async function handlePendingDecisionsRoute(
  request: Request,
  env: Env,
  route: PendingDecisionsRoute,
  sources: PendingDecisionSources,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const reader = memberReader(authorized);
  if (authorized.sharedScreen !== null)
    return controlJson(
      await sources.sharedScreen(reader, authorized.sharedScreen),
    );
  const decisions = await listPendingDecisions(sources, reader);
  return decisions === null
    ? controlError("pending_decisions_unavailable", 503)
    : controlJson(decisions);
}

export type DecisionSocketRoute = Readonly<{ organisationId: OrganisationId }>;

export function matchDecisionSocketRoute(
  pathname: string,
): DecisionSocketRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/decisions\/socket$/u.exec(
      pathname,
    );
  if (match === null) return null;
  let raw: string;
  try {
    raw = decodeURIComponent(match[1] ?? "");
  } catch {
    return null;
  }
  const organisationId = parseOrganisationId(raw);
  return organisationId.ok ? { organisationId: organisationId.value } : null;
}

export function authorizeDecisionSocketRequest(
  request: Request,
  env: Env,
  route: DecisionSocketRoute,
): Promise<
  AuthorizedOrganisationRequest | Readonly<{ ok: false; response: Response }>
> {
  return authorizeOrganisationSocket(
    request,
    env,
    route.organisationId,
    "viewer",
  );
}

export async function handleDecisionSocketRoute(
  request: Request,
  env: Env,
  route: DecisionSocketRoute,
): Promise<Response> {
  const authorized = await authorizeDecisionSocketRequest(request, env, route);
  if (!authorized.ok) return authorized.response;
  try {
    const organisation = await requireActiveOrganisationActor({
      env,
      organisationId: route.organisationId,
      now: Date.now(),
    });
    return await organisation.fetch(request);
  } catch {
    return controlError("decision_signal_unavailable", 503);
  }
}
