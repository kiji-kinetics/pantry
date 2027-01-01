import {
  organisationPath,
  organisationPathPair,
} from "@kiji-kinetics/control/worker/path-match";
import { lifecycleFenceOf } from "@kiji-kinetics/tenancy/data/organisation-lifecycle-moves";
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import type { Env } from "@kiji-kinetics/kernel/env";
import { createOwnedOrganisation } from "@kiji-kinetics/tenancy/organisation-access/creation";
import { readOrganisationCreationRequest } from "@kiji-kinetics/control-api";
import {
  acceptInvitation,
  issueInvitation,
  listPendingInvitations,
  revokeInvitation,
  type InvitationMutation,
} from "@kiji-kinetics/tenancy/organisation-access/invitations";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { commerceSystemReadiness } from "@kiji-kinetics/area-commerce-contract/server/system-readiness";
import {
  ensureCurrentReadiness,
  ensureCurrentReadinessFromSignals,
  recordOnboardingStageViewed,
  setupCatalog,
} from "../../data/onboarding";
import {
  buildOnboardingProjection,
  type OnboardingProjection,
} from "../../data/onboarding-projection";
import {
  listEligibleControlMemberships,
  listOrganisationMemberProfiles,
  parseAssignableControlRole,
  parseOrganisationInvitationEmail,
  readActiveOrganisationMembership,
} from "@kiji-kinetics/tenancy/data/control-plane";
import {
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import { providerServices } from "@kiji-kinetics/area-integrations-contract/server/provider-services";
import {
  admitUserMutation,
  controlMutationIdentity,
  parseMutationBoundary,
  replayControlMutation,
  resolveMutationUser,
} from "@kiji-kinetics/control/worker/admission/control-mutation";
import {
  authenticateControlMutation,
  authenticateControlRead,
  authorizeOrganisationJsonPost,
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
} from "@kiji-kinetics/control/worker/authorization";
import {
  readOrganisationHomeRegions,
  selectOrganisationHomePlacement,
} from "@kiji-kinetics/control/worker/home-region";
import {
  readJsonRecord,
  controlError,
  controlHeaders,
  controlJson,
} from "@kiji-kinetics/control/worker/http";
import { runtimeAdmissionStatus } from "../onboarding-runtime";
import { assertNever, hasExactKeys } from "@kiji-kinetics/std";

export type OnboardingControlRoute =
  | Readonly<{ kind: "organisations" }>
  | Readonly<{ kind: "organisation"; organisationIdRaw: string }>
  | Readonly<{ kind: "members"; organisationIdRaw: string }>
  | Readonly<{ kind: "invitations"; organisationIdRaw: string }>
  | Readonly<{
      kind: "revokeInvitation";
      organisationIdRaw: string;
      organisationInvitationIdRaw: string;
    }>
  | Readonly<{ kind: "setupCatalog" }>
  | Readonly<{
      kind: "acceptInvitation";
      organisationIdRaw: string;
      invitationIdRaw: string;
    }>
  | Readonly<{ kind: "homeRegions" }>
  | Readonly<{ kind: "stageViewed"; organisationIdRaw: string }>
  | Readonly<{ kind: "readiness"; organisationIdRaw: string }>;

export function matchOnboardingControlRoute(
  pathname: string,
): OnboardingControlRoute | null {
  if (pathname === "/v1/control/organisations")
    return { kind: "organisations" };
  if (pathname === "/v1/control/setup/catalog") return { kind: "setupCatalog" };
  if (pathname === "/v1/control/home-regions") return { kind: "homeRegions" };
  const acceptInvitation = organisationPathPair(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/invitations\/([^/]+)\/accept$/u,
  );
  if (acceptInvitation !== null)
    return {
      kind: "acceptInvitation",
      organisationIdRaw: acceptInvitation.organisationIdRaw,
      invitationIdRaw: acceptInvitation.valueRaw,
    };
  const revokeInvitation = organisationPathPair(
    pathname,
    /^\/v1\/control\/organisations\/([^/]+)\/invitations\/([^/]+)\/revoke$/u,
  );
  if (revokeInvitation !== null) {
    return {
      kind: "revokeInvitation",
      organisationIdRaw: revokeInvitation.organisationIdRaw,
      organisationInvitationIdRaw: revokeInvitation.valueRaw,
    };
  }
  const members = organisationPath(pathname, "members");
  if (members !== null) return { kind: "members", organisationIdRaw: members };
  const invitations = organisationPath(pathname, "invitations");
  if (invitations !== null)
    return { kind: "invitations", organisationIdRaw: invitations };
  const stageViewed = organisationPath(pathname, "onboarding/stage-viewed");
  if (stageViewed !== null)
    return { kind: "stageViewed", organisationIdRaw: stageViewed };
  const readiness = organisationPath(pathname, "readiness");
  if (readiness !== null)
    return { kind: "readiness", organisationIdRaw: readiness };
  const root = /^\/v1\/control\/organisations\/([^/]+)$/u.exec(pathname);
  return root?.[1] === undefined
    ? null
    : { kind: "organisation", organisationIdRaw: decodeURIComponent(root[1]) };
}

export function handleOnboardingControlRoute(
  request: Request,
  env: Env,
  route: OnboardingControlRoute,
): Promise<Response> {
  switch (route.kind) {
    case "organisations":
      return handleOrganisations(request, env);
    case "organisation":
      return handleOrganisation(request, env, route.organisationIdRaw);
    case "members":
      return handleMembers(request, env, route.organisationIdRaw);
    case "invitations":
      return handleInvitations(request, env, route.organisationIdRaw);
    case "revokeInvitation":
      return handleRevokeInvitation(
        request,
        env,
        route.organisationIdRaw,
        route.organisationInvitationIdRaw,
      );
    case "setupCatalog":
      return handleSetupCatalog(request, env);
    case "acceptInvitation":
      return handleAcceptInvitation(
        request,
        env,
        route.organisationIdRaw,
        route.invitationIdRaw,
      );
    case "homeRegions":
      return handleHomeRegions(request, env);
    case "stageViewed":
      return handleStageViewed(request, env, route.organisationIdRaw);
    case "readiness":
      return handleReadiness(request, env, route.organisationIdRaw);
    default:
      return assertNever(route);
  }
}

async function handleOrganisations(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method === "POST") return handleCreateOrganisation(request, env);
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const authenticated = await authenticateControlRead(request, env);
  if (!authenticated.ok) return authenticated.response;
  const memberships = await listEligibleControlMemberships({
    env,
    session: authenticated.value.session,
  });
  return controlJson({
    ok: true,
    memberships: memberships.memberships,
    membershipAvailability: memberships.availability,
  });
}

async function handleCreateOrganisation(
  request: Request,
  env: Env,
): Promise<Response> {
  const authenticated = await authenticateControlMutation(request, env);
  if (!authenticated.ok) return authenticated.response;
  const body = await readJsonRecord(request);
  const input = body.ok ? readOrganisationCreationRequest(body.value) : null;
  if (input === null) return controlError("organisation_create_invalid", 422);
  const owner = await resolveMutationUser(
    env,
    authenticated.value.session.userId,
  );
  if (owner instanceof Response) return owner;
  const placement = selectOrganisationHomePlacement(env, request);
  if (!placement.ok) return controlError(placement.error.code, 503);
  const created = await createOwnedOrganisation({
    env,
    owner,
    request: input,
    placement: placement.value,
    now: Date.now(),
  });
  if (created.ok) return controlJson({ ok: true, organisation: created.value });
  switch (created.error.code) {
    case "organisation_create_invalid":
      return controlError(created.error.code, 422);
    case "organisation_owner_unverified":
    case "organisation_test_not_allowed":
      return controlError(created.error.code, 403);
    case "organisation_limit_reached":
    case "idempotency_key_conflict":
      return controlError(created.error.code, 409);
    case "authority_unavailable":
      return controlError(created.error.code, 503);
    default:
      return assertNever(created.error.code);
  }
}

async function handleOrganisation(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const organisationId = parseOrganisationId(organisationIdRaw);
  if (!organisationId.ok) {
    return controlError("organisation_not_found", 404);
  }
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const now = Date.now();
  await ensureCurrentReadinessFromSignals({
    db: authorized.executionScope.database,
    organisationId: organisationId.value,
    fence: lifecycleFenceOf(authorized.executionScope),
    now,
    signals: readReadinessSignals.bind(null, env, organisationId.value, now),
  });
  const projection = await buildOnboardingProjection({
    db: authorized.executionScope.database,
    organisationId: organisationId.value,
    membership: authorized.membership,
    now: Date.now(),
  });
  if (projection === null) {
    return controlError("organisation_not_found", 404);
  }
  return onboardingProjectionResponse(request, projection);
}

async function readReadinessSignals(
  env: Env,
  organisationId: OrganisationId,
  now: number,
) {
  const [runtimeAdmission, commerce] = await Promise.all([
    runtimeAdmissionStatus(env, organisationId, now),
    commerceSystemReadiness(env, organisationId, now),
  ]);
  return { runtimeAdmission, commerceSystemReadiness: commerce };
}

async function handleMembers(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method !== "GET") {
    return controlError("method_not_allowed", 405);
  }
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) {
    return authorized.response;
  }
  const members = await listOrganisationMemberProfiles({
    db: authorized.executionScope.database,
    identityDatabase: env.DB,
    organisationId: authorized.organisationId,
  });
  return controlJson({ ok: true, members });
}

async function handleInvitations(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST")
    return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    request.method === "GET" ? "viewer" : "admin",
    request.method === "POST",
  );
  if (!authorized.ok) return authorized.response;
  if (request.method === "GET")
    return controlJson({
      ok: true,
      invitations: await listPendingInvitations(
        authorized.executionScope,
        Date.now(),
      ),
    });
  const body = await readJsonRecord(request);
  if (!body.ok || !hasExactKeys(body.value, ["email", "role"]))
    return controlError("organisation_invitation_invalid", 422);
  const role = parseAssignableControlRole(body.value.role);
  const email = parseOrganisationInvitationEmail(body.value.email);
  if (!role.ok || !email.ok)
    return controlError("organisation_invitation_invalid", 422);
  const admitted = await admitInvitationMutation(
    request,
    env,
    authorized,
    body.value,
    "organisation.invitation.issue",
  );
  if (admitted instanceof Response) return admitted;
  const issued = await issueInvitation(authorized.executionScope, {
    email: email.value.value,
    role: role.value,
    invitedBy: admitted.userId,
    now: admitted.now,
    mutation: admitted.mutation,
  });
  if (!issued.ok) return invitationError(issued.error.code);
  return issued.value.kind === "issued"
    ? controlJson(
        {
          ok: true,
          invitation: issued.value.invitation,
          token: issued.value.token,
        },
        201,
      )
    : controlJson({ ok: true, invitation: issued.value.invitation });
}

async function admitInvitationMutation(
  request: Request,
  env: Env,
  authorized: AuthorizedOrganisationRequest,
  body: Readonly<Record<string, unknown>>,
  operation: string,
): Promise<
  | Response
  | Readonly<{ userId: UserId; now: number; mutation: InvitationMutation }>
> {
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body,
    boundary: "unversioned",
    user: "before_replay",
    route: new URL(request.url).pathname,
    operation,
  });
  if (admitted instanceof Response) return admitted;
  const now = Date.now();
  return {
    userId: admitted.user.userId,
    now,
    mutation: {
      boundary: admitted.boundary,
      scope: admitted.scope,
      identity: await controlMutationIdentity(request, admitted.user, now),
    },
  };
}

async function handleRevokeInvitation(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  invitationId: string,
): Promise<Response> {
  const started = await authorizeOrganisationJsonPost(
    request,
    env,
    organisationIdRaw,
    "admin",
    true,
    "organisation_invitation_revoke_invalid",
  );
  if (!started.ok) return started.response;
  const { authorized, body } = started;
  if (
    !hasExactKeys(body, []) ||
    invitationId.length === 0 ||
    invitationId.trim() !== invitationId
  )
    return controlError("organisation_invitation_revoke_invalid", 422);
  const admitted = await admitInvitationMutation(
    request,
    env,
    authorized,
    body,
    "organisation.invitation.revoke",
  );
  if (admitted instanceof Response) return admitted;
  const revoked = await revokeInvitation(authorized.executionScope, {
    invitationId,
    revokedBy: admitted.userId,
    now: admitted.now,
    mutation: admitted.mutation,
  });
  return revoked.ok
    ? controlJson({ ok: true, invitation: revoked.value })
    : invitationError(revoked.error.code);
}

async function handleAcceptInvitation(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  invitationId: string,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const authenticated = await authenticateControlMutation(request, env);
  if (!authenticated.ok) return authenticated.response;
  const organisation = parseOrganisationId(organisationIdRaw);
  const body = await readJsonRecord(request);
  if (
    !organisation.ok ||
    !body.ok ||
    !hasExactKeys(body.value, ["token"]) ||
    typeof body.value.token !== "string" ||
    body.value.token.trim() !== body.value.token ||
    body.value.token.length === 0 ||
    body.value.token.length > 256 ||
    invitationId.trim() !== invitationId ||
    invitationId.length === 0
  )
    return controlError("organisation_invitation_accept_invalid", 422);
  const boundary = await parseMutationBoundary(
    request,
    body.value,
    "unversioned",
  );
  if (boundary instanceof Response) return boundary;
  const execution = await OrganisationExecutionScope.resolve(
    env,
    organisation.value,
  );
  if (!execution.ok)
    return controlError("organisation_invitation_not_found", 404);
  const user = await resolveMutationUser(
    env,
    authenticated.value.session.userId,
  );
  if (user instanceof Response) return user;
  const scope = {
    userId: user.userId,
    organisationScope: organisation.value,
    route: new URL(request.url).pathname,
    operation: "organisation.invitation.accept",
  };
  const replayed = await replayControlMutation({
    boundary,
    scope,
    db: execution.value.database,
    replay: async () => {
      const member = await readActiveOrganisationMembership(
        execution.value.database,
        organisation.value,
        user.userId,
      );
      return member === null
        ? invitationError("organisation_invitation_closed")
        : controlJson({ ok: true, member });
    },
  });
  if (replayed !== null) return replayed;
  const now = Date.now();
  const accepted = await acceptInvitation(execution.value, {
    invitationId,
    token: body.value.token,
    user,
    now,
    mutation: {
      boundary,
      scope,
      identity: await controlMutationIdentity(request, user, now),
    },
  });
  return accepted.ok
    ? controlJson({ ok: true, member: accepted.value })
    : invitationError(accepted.error.code);
}

function invitationError(
  code:
    | "organisation_invitation_not_found"
    | "organisation_invitation_closed"
    | "organisation_invitation_expired"
    | "organisation_invitation_email_mismatch"
    | "organisation_placement_conflict",
): Response {
  switch (code) {
    case "organisation_invitation_not_found":
      return controlError(code, 404);
    case "organisation_invitation_email_mismatch":
      return controlError(code, 403);
    case "organisation_invitation_closed":
    case "organisation_invitation_expired":
    case "organisation_placement_conflict":
      return controlError(code, 409);
    default:
      return assertNever(code);
  }
}

async function handleSetupCatalog(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "GET") {
    return controlError("method_not_allowed", 405);
  }
  const authenticated = await authenticateControlRead(request, env);
  return authenticated.ok
    ? controlJson({ ok: true, catalog: setupCatalog() })
    : authenticated.response;
}

async function handleHomeRegions(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "GET") {
    return controlError("method_not_allowed", 405);
  }
  const authenticated = await authenticateControlRead(request, env);
  if (!authenticated.ok) return authenticated.response;
  const homeRegions = readOrganisationHomeRegions(env, request);
  return homeRegions.ok
    ? controlJson({ ok: true, homeRegions: homeRegions.value })
    : controlError(homeRegions.error.code, 503);
}

async function handleReadiness(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method !== "GET") {
    return controlError("method_not_allowed", 405);
  }
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) {
    return authorized.response;
  }
  const now = Date.now();
  await providerServices.use().reconcileProviderManifestObservations({
    env,
    organisationId: authorized.organisationId,
    now,
    fetcher: runtimeFetch,
  });
  const assessment = await ensureCurrentReadiness({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    fence: lifecycleFenceOf(authorized.executionScope),
    now,
    runtimeAdmission: await runtimeAdmissionStatus(
      env,
      authorized.organisationId,
      now,
    ),
    commerceSystemReadiness: await commerceSystemReadiness(
      env,
      authorized.organisationId,
      now,
    ),
  });
  if (assessment === null) return controlError("organisation_not_found", 404);
  return controlJson({ kind: "success", assessment });
}

async function handleStageViewed(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method !== "POST") {
    return controlError("method_not_allowed", 405);
  }
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    true,
    "disclose",
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  if (
    !body.ok ||
    typeof body.value.stage !== "string" ||
    !/^[a-z][a-z0-9_:-]{0,63}$/u.test(body.value.stage)
  ) {
    return controlError("onboarding_stage_invalid", 422);
  }
  const identity = await resolveMutationUser(
    env,
    authorized.authenticated.session.userId,
  );
  if (identity instanceof Response) return identity;
  const recorded = await recordOnboardingStageViewed({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    identity: await controlMutationIdentity(request, identity, Date.now()),
    stage: body.value.stage,
  });
  return recorded.ok
    ? controlJson({ kind: "success" })
    : controlError(recorded.error.code, 404);
}

function onboardingProjectionResponse(
  request: Request,
  projection: OnboardingProjection,
): Response {
  const headers = controlHeaders();
  const etag = `"organisation:${projection.organisation.organisation_id}:revision:${projection.projection_revision}"`;
  headers.set("cache-control", "private, no-cache");
  headers.set("etag", etag);
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(projection), { status: 200, headers });
}
