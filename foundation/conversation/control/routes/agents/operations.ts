import type { Env } from "@kiji-kinetics/kernel/env";
import { readAgentOperations } from "@kiji-kinetics/agent/data/agent-operations";
import {
  readAgentDefinitionRevisions,
  readSkillRevisions,
} from "@kiji-kinetics/agent/data/agent-operations/revisions";
import { readAgentOperationsWithActivity } from "@kiji-kinetics/agent/control/agent-operation-activity";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";

export async function handleAgentOperationRevisions(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  targetKind: "agent_definition" | "skill",
  targetId: string,
): Promise<Response> {
  const authorized = await authorizeRead(request, env, organisationIdRaw);
  if (!authorized.ok) return authorized.response;
  const revisions =
    targetKind === "agent_definition"
      ? await readAgentDefinitionRevisions(
          authorized.executionScope.database,
          authorized.organisationId,
          targetId,
        )
      : await readSkillRevisions(
          authorized.executionScope.database,
          authorized.organisationId,
          targetId,
        );
  if (revisions.length === 0)
    return controlError("agent_operation_not_found", 404);
  return controlJson({ ok: true, targetKind, targetId, revisions });
}

export async function handleAgentOperations(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const authorized = await authorizeRead(request, env, organisationIdRaw);
  if (!authorized.ok) return authorized.response;
  const operations = await readAgentOperationsWithActivity(
    env,
    authorized.organisationId,
    await readAgentOperations(
      authorized.executionScope.database,
      authorized.organisationId,
    ),
  );
  return operations === null
    ? controlError("agent_operations_unavailable", 503)
    : controlJson({ ok: true, operations });
}

async function authorizeRead(
  request: Request,
  env: Env,
  organisationIdRaw: string,
) {
  return request.method === "GET"
    ? authorizeOrganisationRequest(
        request,
        env,
        organisationIdRaw,
        "viewer",
        false,
      )
    : {
        ok: false as const,
        response: controlError("method_not_allowed", 405),
      };
}
