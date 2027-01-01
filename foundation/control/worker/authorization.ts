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
  resolvePersonOrScreenSession,
  roleReaches,
  validateControlCsrf,
  type ActiveControlSession,
  type ActiveOrganisationMembership,
  type ControlRole,
  type ControlSessionError,
  type OrganisationMembershipRow,
  type SharedScreen,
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
import { sharedScreenMay } from "./shared-screen";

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
  readonly sharedScreen: AuthorizedSharedScreen | null;
};

export type AuthorizedSharedScreen = SharedScreen &
  Readonly<{ pairedRole: ControlRole }>;

const SHARED_SCREEN_ROLE = "operator";

export function sharedScreenMembership<
  Membership extends Pick<ActiveOrganisationMembership, "role">,
>(membership: Membership): Membership {
  return roleReaches(membership.role, SHARED_SCREEN_ROLE)
    ? { ...membership, role: SHARED_SCREEN_ROLE }
    : membership;
}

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

export async function memberCapabilityIds(
  member: Parameters<typeof memberControlAuthority>[0],
): Promise<ReadonlySet<string> | null> {
  const requestAuthority = await memberControlAuthority(member);
  if (requestAuthority === null) return null;
  const granted = await currentGrantedCapabilityIds({
    db: member.executionScope.database,
    organisationId: member.organisationId,
    requestAuthority,
  });
  return granted.ok ? granted.value : null;
}

export async function memberHasCapability(
  member: Parameters<typeof memberControlAuthority>[0],
  capabilityId: ActiveCapabilityId,
): Promise<boolean> {
  return (await memberCapabilityIds(member))?.has(capabilityId) ?? false;
}

export type OrganisationReader = Readonly<{
  organisationId: OrganisationId;
  executionScope: OrganisationExecutionScope;
  authenticated: Readonly<{ session: ActiveControlSession }>;
  membership: ActiveOrganisationMembership;
}>;

export type MemberReader = Readonly<{
  organisationId: OrganisationId;
  executionScope: OrganisationExecutionScope;
  membership: Pick<
    ActiveOrganisationMembership,
    "personId" | "userId" | "role"
  >;
  accountAuthority: OrganisationUserAuthority;
}>;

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
  if (
    parseCookies(request.headers.get("cookie")).get(SESSION_COOKIE) ===
    undefined
  ) {
    const refused = await authentication;
    if (!refused.ok) return refused;
  }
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
  const { membership } = authorization.value;
  const { screen } = authenticated.value.session;
  if (screen !== null && !roleReaches(SHARED_SCREEN_ROLE, role))
    return { ok: false, response: controlError("shared_screen_refused", 403) };
  const authorized = {
    ok: true,
    organisationId: organisationId.value,
    executionScope: resolved.value.scope,
    authenticated: authenticated.value,
    membership:
      screen === null ? membership : sharedScreenMembership(membership),
    sharedScreen:
      screen === null ? null : { ...screen, pairedRole: membership.role },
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
  const session = await resolvePersonOrScreenSession({
    db: env.DB,
    token,
    now: Date.now(),
  });
  if (!session.ok) return session;
  const { screen } = session.value;
  return screen === null || sharedScreenMay(request, screen)
    ? { ok: true, value: { session: session.value, token } }
    : { ok: false, error: { code: "shared_screen_refused" } };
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
  return controlError(
    error.code,
    error.code === "shared_screen_refused" ? 403 : 401,
  );
}
