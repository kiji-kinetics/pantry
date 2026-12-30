import { withSpan } from "@kiji-kinetics/kernel/observability";
import { currentGrantedCapabilityIds } from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import type { ActiveCapabilityId } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type {
  OrganisationAdmissionAction,
  RequestAuthority,
} from "@kiji-kinetics/contracts";
import type { Variant } from "@kiji-kinetics/type-utils";
import { buildControlAuthority } from "@kiji-kinetics/authority/request-authority/index";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  activeOrganisationMembershipFencedRead,
  authorizeOrganisationControl,
  parseFencedOrganisationMembership,
  readActiveOrganisationMembership,
  readActiveOrganisationMembershipRevision,
  resolveControlSession,
  validateControlCsrf,
  type ActiveControlSession,
  type ActiveOrganisationMembership,
  type ControlRole,
  type ControlSessionError,
  type OrganisationMembershipRow,
} from "@kiji-kinetics/tenancy/data/control-plane";
import {
  authenticatedConversationScope,
  type OrganisationUserAuthority,
} from "@kiji-kinetics/tenancy/organisation-access/access";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { requirePublicOrigin } from "@kiji-kinetics/kernel/public-origin";
import { controlError, readJsonRecord, type JsonRecord } from "./http";
import { noteAuthorizedChange } from "./request-change";

export const SESSION_COOKIE = "pantry_session";
export const CSRF_COOKIE = "pantry_csrf";
const CSRF_HEADER = "x-pantry-csrf";
export const APPROVAL_GRANT_COOKIE = "pantry_approval";

export type AuthenticatedControlRequest = {
  readonly session: ActiveControlSession;
  readonly token: string;
};

export type AuthorizedOrganisationRequest = {
  readonly ok: true;
  readonly executionScope: OrganisationExecutionScope;
  readonly organisationId: OrganisationId;
  readonly authenticated: AuthenticatedControlRequest;
  readonly membership: ActiveOrganisationMembership;
};

/**
 * The control authority of a member request: the person, the role and the
 * current membership revision. Null when the membership is not active.
 */
export async function memberControlAuthority(
  authorized: Pick<
    MemberReader,
    "organisationId" | "executionScope" | "membership"
  >,
): Promise<Variant<RequestAuthority, "control"> | null> {
  const membershipRevision = await readActiveOrganisationMembershipRevision({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
  });
  if (membershipRevision === null) return null;
  return buildControlAuthority({
    organisationId: authorized.organisationId,
    requesterPersonId: authorized.membership.personId,
    userId: authorized.membership.userId,
    membershipRevision,
    role: authorized.membership.role,
  }).requestAuthority;
}

/** True when the Access page gives this member the capability now. */
export async function memberHasCapability(
  member: Parameters<typeof memberControlAuthority>[0],
  capabilityId: ActiveCapabilityId,
): Promise<boolean> {
  const requestAuthority = await memberControlAuthority(member);
  if (requestAuthority === null) return false;
  const granted = await currentGrantedCapabilityIds({
    db: member.executionScope.database,
    organisationId: member.organisationId,
    requestAuthority,
  });
  return granted.ok && granted.value.has(capabilityId);
}

/**
 * The person behind a read of the stores of a page: the Organisation, its
 * scope, the person's membership and live control session. A request gives
 * it.
 */
export type OrganisationReader = Readonly<{
  organisationId: OrganisationId;
  executionScope: OrganisationExecutionScope;
  authenticated: Readonly<{ session: ActiveControlSession }>;
  membership: ActiveOrganisationMembership;
}>;

/**
 * A live member of an Organisation who reads: with a Portal sign-in, or
 * through an agent that the member asked. The caller checked the role now.
 */
export type MemberReader = Readonly<{
  organisationId: OrganisationId;
  executionScope: OrganisationExecutionScope;
  membership: Pick<
    ActiveOrganisationMembership,
    "personId" | "userId" | "role"
  >;
  /** The authority of the person's account for this read. */
  accountAuthority: OrganisationUserAuthority;
}>;

/** The member of an authorized request, as a store of the Portal needs it. */
export function memberReader({
  organisationId,
  executionScope,
  authenticated,
  membership,
}: OrganisationReader): MemberReader {
  return {
    organisationId,
    executionScope,
    membership,
    accountAuthority: authenticatedConversationScope(
      organisationId,
      authenticated.session,
    ).accountAuthority,
  };
}

/**
 * The same member, asked again now. A read that waited for a provider asks
 * before it answers. Null when the account or the membership ended.
 */
export async function currentMemberReader(
  reader: MemberReader,
): Promise<MemberReader | null> {
  const { executionScope, organisationId, membership } = reader;
  const account = await executionScope.accountAccess.checkUser({
    userId: membership.userId,
    authority: reader.accountAuthority,
    action: "disclose",
  });
  if (!account.ok) return null;
  const current = await readActiveOrganisationMembership(
    executionScope.database,
    organisationId,
    membership.userId,
  );
  return current === null ? null : { ...reader, membership: current };
}

type AuthenticatedControlResult =
  | { readonly ok: true; readonly value: AuthenticatedControlRequest }
  | { readonly ok: false; readonly response: Response };

/**
 * The start of a POST route with a JSON body: the method, the caller's
 * authorization at the role, then the body. A refusal is the response to
 * return; a body that is not a JSON object answers 422 with `invalidCode`.
 */
export async function authorizeOrganisationJsonPost(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  role: ControlRole,
  mutation: boolean,
  invalidCode: string,
): Promise<
  | {
      readonly ok: true;
      readonly authorized: AuthorizedOrganisationRequest;
      readonly body: JsonRecord;
    }
  | { readonly ok: false; readonly response: Response }
> {
  if (request.method !== "POST")
    return { ok: false, response: controlError("method_not_allowed", 405) };
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    role,
    mutation,
  );
  if (!authorized.ok) return authorized;
  const body = await readJsonRecord(request);
  return body.ok
    ? { ok: true, authorized, body: body.value }
    : { ok: false, response: controlError(invalidCode, 422) };
}

/**
 * A mutation asks the access check for `execute` unless it names another
 * action: a write that only opens a view for its reader asks for `disclose`.
 */
export function authorizeOrganisationRequest(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  role: ControlRole,
  mutation: boolean,
  action: OrganisationAdmissionAction = mutation ? "execute" : "disclose",
): Promise<OrganisationAuthorization> {
  return withSpan("authorization", { "pantry.role": role }, async (span) => {
    const authorization = await decideOrganisationRequest(
      request,
      env,
      organisationIdRaw,
      role,
      mutation,
      action,
    );
    span.note({ "pantry.outcome": authorization.ok ? "allowed" : "refused" });
    return authorization;
  });
}

type OrganisationAuthorization =
  | AuthorizedOrganisationRequest
  | { readonly ok: false; readonly response: Response };

async function decideOrganisationRequest(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  role: ControlRole,
  mutation: boolean,
  action: OrganisationAdmissionAction,
): Promise<OrganisationAuthorization> {
  const organisationId = parseOrganisationId(organisationIdRaw);
  if (!organisationId.ok) {
    return { ok: false, response: controlError("organisation_not_found", 404) };
  }
  const authentication = mutation
    ? authenticateControlMutation(request, env)
    : authenticateControlRead(request, env);
  // A request that presents no session is refused before any other read.
  if (
    parseCookies(request.headers.get("cookie")).get(SESSION_COOKIE) ===
    undefined
  ) {
    const refused = await authentication;
    if (!refused.ok) return refused;
  }
  // The session read and the placement read do not depend on each other, so
  // they share one wait. The membership is then read in one statement with
  // the regional fence, so it comes from the placement that the fence admits.
  const resolution =
    OrganisationExecutionScope.resolveWithRead<OrganisationMembershipRow>(
      env,
      organisationId.value,
      async function membershipRead() {
        const authenticated = await authentication;
        return authenticated.ok
          ? activeOrganisationMembershipFencedRead(
              authenticated.value.session.userId,
            )
          : null;
      },
    ).then(resolvedScope, failedScope);
  // The session decides first, whatever the placement read gave.
  const authenticated = await authentication;
  if (!authenticated.ok) return authenticated;
  const settled = await resolution;
  if (settled.kind === "failed") throw settled.error;
  const resolved = settled.value;
  if (!resolved.ok)
    return { ok: false, response: controlError(resolved.error.code, 409) };
  if (resolved.value === null)
    throw new Error("organisation membership read was withdrawn");
  const authorization = await authorizeOrganisationControl({
    db: resolved.value.scope.database,
    accountAccess: resolved.value.scope.accountAccess,
    action,
    session: authenticated.value.session,
    organisationId: organisationId.value,
    requiredRole: role,
    membership: parseFencedOrganisationMembership(resolved.value.row),
  });
  if (!authorization.ok)
    return {
      ok: false,
      response: controlError(
        authorization.error.code,
        authorization.error.code === "authority_unavailable" ? 503 : 404,
      ),
    };
  const authorized = {
    ok: true,
    organisationId: organisationId.value,
    executionScope: resolved.value.scope,
    authenticated: authenticated.value,
    membership: authorization.value.membership,
  } as const;
  if (mutation && action === "execute")
    noteAuthorizedChange(request, authorized);
  return authorized;
}

type ScopeWithMembership = Awaited<
  ReturnType<
    typeof OrganisationExecutionScope.resolveWithRead<OrganisationMembershipRow>
  >
>;

function resolvedScope(value: ScopeWithMembership) {
  return { kind: "resolved", value } as const;
}

function failedScope(error: unknown) {
  return { kind: "failed", error } as const;
}

export async function authenticateControlRead(
  request: Request,
  env: Env,
): Promise<AuthenticatedControlResult> {
  const authenticated = await authenticateControlRequest(request, env);
  return authenticated.ok
    ? authenticated
    : { ok: false, response: controlSessionError(authenticated.error) };
}

export async function authenticateControlMutation(
  request: Request,
  env: Env,
): Promise<AuthenticatedControlResult> {
  if (
    request.headers.get("origin") !==
    requirePublicOrigin(env.PANTRY_PUBLIC_ORIGIN)
  ) {
    return { ok: false, response: controlError("origin_invalid", 403) };
  }
  const authenticated = await authenticateControlRead(request, env);
  if (!authenticated.ok) return authenticated;

  const cookies = parseCookies(request.headers.get("cookie"));
  const csrfCookie = cookies.get(CSRF_COOKIE);
  const csrfHeader = request.headers.get(CSRF_HEADER);
  if (
    csrfCookie === undefined ||
    csrfHeader === null ||
    csrfCookie !== csrfHeader
  ) {
    return { ok: false, response: controlError("csrf_invalid", 403) };
  }
  const valid = await validateControlCsrf({
    db: env.DB,
    session: authenticated.value.session,
    csrfToken: csrfHeader,
  });
  return valid.ok
    ? authenticated
    : { ok: false, response: controlError("csrf_invalid", 403) };
}

export async function authenticateControlRequest(
  request: Request,
  env: Env,
): Promise<
  | { readonly ok: true; readonly value: AuthenticatedControlRequest }
  | { readonly ok: false; readonly error: ControlSessionError }
> {
  const token = parseCookies(request.headers.get("cookie")).get(SESSION_COOKIE);
  if (token === undefined) {
    return { ok: false, error: { code: "control_session_missing" } };
  }
  const session = await resolveControlSession({
    db: env.DB,
    token,
    now: Date.now(),
  });
  return session.ok
    ? { ok: true, value: { session: session.value, token } }
    : session;
}

export function parseCookies(
  header: string | null,
): ReadonlyMap<string, string> {
  const cookies = new Map<string, string>();
  if (header === null) return cookies;

  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator <= 0) continue;
    cookies.set(
      part.slice(0, separator).trim(),
      decodeURIComponent(part.slice(separator + 1).trim()),
    );
  }
  return cookies;
}

export function controlSessionError(error: ControlSessionError): Response {
  return controlError(error.code, 401);
}
