import { isProjectId } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseCaseId } from "@kiji-kinetics/kernel/ids";
import { listProjectCases, readCaseProject } from "../../projects/case-moves";
import { searchProjectReferences } from "../../projects/references";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";

export type ProjectsRoute = Readonly<{
  kind: "projects";
  organisationIdRaw: string;
  target:
    | Readonly<{ kind: "references" }>
    | Readonly<{ kind: "project_cases"; projectIdRaw: string }>
    | Readonly<{ kind: "case_project"; caseIdRaw: string }>;
}>;

export function matchProjectsRoute(pathname: string): ProjectsRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/(?:projects\/(?:(references)|([^/]+)\/cases)|cases\/([^/]+)\/project)$/u.exec(
      pathname,
    );
  if (match?.[1] === undefined) return null;
  const organisationIdRaw = decodeURIComponent(match[1]);
  if (match[4] !== undefined)
    return {
      kind: "projects",
      organisationIdRaw,
      target: { kind: "case_project", caseIdRaw: decodeURIComponent(match[4]) },
    };
  if (match[3] !== undefined)
    return {
      kind: "projects",
      organisationIdRaw,
      target: {
        kind: "project_cases",
        projectIdRaw: decodeURIComponent(match[3]),
      },
    };
  return {
    kind: "projects",
    organisationIdRaw,
    target: { kind: "references" },
  };
}

export async function handleProjectsRoute(
  request: Request,
  env: Env,
  route: ProjectsRoute,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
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
  const target = route.target;
  if (target.kind === "references") {
    const query = (new URL(request.url).searchParams.get("search") ?? "")
      .trim()
      .toLocaleLowerCase();
    if (query.length > 120) return controlError("project_request_invalid", 422);
    return controlJson({
      references: await searchProjectReferences(
        env,
        authorized.executionScope,
        scope,
        query,
      ),
    });
  }
  if (target.kind === "project_cases") {
    if (!isProjectId(target.projectIdRaw))
      return controlError("project_unavailable", 404);
    const cases = await listProjectCases(
      authorized.executionScope,
      scope,
      target.projectIdRaw,
    );
    return cases === null
      ? controlError("project_unavailable", 404)
      : controlJson({ cases });
  }
  const caseId = parseCaseId(target.caseIdRaw);
  if (!caseId.ok) return controlError("case_not_found", 404);
  const placement = await readCaseProject(
    authorized.executionScope,
    scope,
    caseId.value,
  );
  return placement === null
    ? controlError("case_not_found", 404)
    : controlJson({ placement });
}
