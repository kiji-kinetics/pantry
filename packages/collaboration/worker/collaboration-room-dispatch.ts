import { controlError } from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Result } from "@kiji-kinetics/kernel/result";
import { isOrganisationExecutionActive } from "@kiji-kinetics/actor-runtime/actors/actor-execution-quiescence";
import type {
  CollaborationRoomKind,
  CollaborationSocketRoom,
  CollaborationSocketRoute,
} from "./collaboration-room";

type CollaborationRoomRequest = Readonly<{
  authorize(
    request: Request,
    env: Env,
  ): Promise<
    | Readonly<{
        ok: true;
        organisationId: OrganisationId;
        respond(
          scope: OrganisationExecutionScope,
        ): Response | Promise<Response>;
      }>
    | Readonly<{ ok: false; response: Response }>
  >;
  checksOrganisationRecord: boolean;
}>;

export type CollaborationRoomRoute = (
  pathname: string,
) => CollaborationRoomRequest | null;

export type CollaborationSocketRooms = Readonly<
  Record<
    CollaborationRoomKind,
    (
      organisationId: OrganisationId,
      key: string,
    ) =>
      CollaborationSocketRoom | null | Promise<CollaborationSocketRoom | null>
  >
>;

export async function resolveCollaborationSocket(
  sockets: CollaborationSocketRooms,
  organisationId: OrganisationId,
  route: CollaborationSocketRoute,
): Promise<CollaborationSocketRoom | null> {
  return sockets[route.kind](organisationId, route.key);
}

export async function dispatchCollaborationFetch(
  input: Readonly<{
    request: Request;
    pathname: string;
    env: Env;
    sql: SqlStorage;
    scope: OrganisationExecutionScope;
    routes: readonly CollaborationRoomRoute[];
    validateOrganisation: (
      organisationId: OrganisationId,
    ) => Result<unknown, Readonly<{ code: string }>>;
  }>,
): Promise<Response> {
  const { request, pathname, env, sql, scope, validateOrganisation } = input;
  for (const route of input.routes) {
    const matched = route(pathname);
    if (matched === null) continue;
    const authorized = await matched.authorize(request, env);
    if (!authorized.ok) return authorized.response;
    if (
      authorized.organisationId !== scope.organisationId ||
      !(await isOrganisationExecutionActive(sql, scope))
    ) {
      return controlError("organisation_placement_conflict", 409);
    }
    if (matched.checksOrganisationRecord) {
      const organisation = validateOrganisation(authorized.organisationId);
      if (!organisation.ok) return controlError(organisation.error.code, 404);
    }
    return authorized.respond(scope);
  }
  return controlError("not_found", 404);
}
