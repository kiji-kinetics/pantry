import { isProjectId } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  authorizeProject,
  listProjectCandidates,
  listProjectMembers,
} from "../../projects/access";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";

export type ProjectAccessRoute = Readonly<{
  kind: "projectAccess";
  organisationIdRaw: string;
  projectIdRaw: string;
}>;

export function matchProjectAccessRoute(
  pathname: string,
): ProjectAccessRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/projects\/([^/]+)\/access$/u.exec(
      pathname,
    );
  if (match?.[1] === undefined || match[2] === undefined) return null;
  return {
    kind: "projectAccess",
    organisationIdRaw: decodeURIComponent(match[1]),
    projectIdRaw: decodeURIComponent(match[2]),
  };
}

export async function handleProjectAccessRoute(
  request: Request,
  env: Env,
  route: ProjectAccessRoute,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  if (!isProjectId(route.projectIdRaw))
    return controlError("project_unavailable", 404);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "admin",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const scope = {
    organisationId: authorized.organisationId,
    userId: authorized.authenticated.session.userId,
  };
  const project = await authorizeProject(
    authorized.executionScope.database,
    scope,
    route.projectIdRaw,
    "read",
  );
  if (project === null) return controlError("project_unavailable", 404);
  const members = await listProjectMembers(
    authorized.executionScope.database,
    scope,
    route.projectIdRaw,
  );
  if (members === null) return controlError("project_unavailable", 404);
  const candidates = await listProjectCandidates(
    authorized.executionScope.database,
    scope,
    route.projectIdRaw,
  );
  const current = await authorizeProject(
    authorized.executionScope.database,
    scope,
    route.projectIdRaw,
    "read",
  );
  if (
    current === null ||
    current.access.accessRevision !== project.access.accessRevision
  ) {
    return controlError("project_access_conflict", 409);
  }
  return controlJson({ access: current.access, members, candidates });
}
