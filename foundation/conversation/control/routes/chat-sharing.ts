import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  readConversationStatus,
  reconcileRevokedConversationRun,
} from "../../chat/store";
import { isProjectId, isConversationId } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeConversation } from "../../chat/conversation-access";
import {
  authorizeProject,
  listProjectMembers,
} from "../../projects/access";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlJson, controlError } from "@kiji-kinetics/control/worker/http";

export type ChatSharingRoute = Readonly<{
  kind: "chatSharing";
  organisationIdRaw: string;
  conversationIdRaw: string;
}>;

export function matchChatSharingRoute(
  pathname: string,
): ChatSharingRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/chat\/conversations\/([^/]+)\/access$/u.exec(
      pathname,
    );
  if (match?.[1] === undefined || match[2] === undefined) return null;
  return {
    kind: "chatSharing",
    organisationIdRaw: decodeURIComponent(match[1]),
    conversationIdRaw: decodeURIComponent(match[2]),
  };
}

export async function handleChatSharingRoute(
  request: Request,
  env: Env,
  route: ChatSharingRoute,
): Promise<Response> {
  if (request.method !== "GET")
    return controlError("method_not_allowed", 405);
  if (!isConversationId(route.conversationIdRaw))
    return controlError("chat_not_found", 404);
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
  const placement = await OrganisationExecutionScope.resolve(env, scope.organisationId);
  if (!placement.ok) return controlError(placement.error.code, 409);
  await reconcileRevokedConversationRun(
    placement.value,
    scope.userId,
    route.conversationIdRaw,
  );
  const access = await authorizeConversation(
    authorized.executionScope.database,
    scope,
    route.conversationIdRaw,
  );
  if (access === null) return controlError("chat_not_found", 404);
  const stored = await readConversationStatus(
    authorized.executionScope.database,
    scope,
    route.conversationIdRaw,
  );
  if (stored === null) return controlError("chat_not_found", 404);
  const rawProject = new URL(request.url).searchParams.get("project");
  if (rawProject === null)
    return controlJson({ ...access, revision: stored.revision });
  if (!isProjectId(rawProject))
    return controlError("chat_destination_unavailable", 404);
  const project = await authorizeProject(
    authorized.executionScope.database,
    scope,
    rawProject,
    "read",
  );
  if (project === null)
    return controlError("chat_destination_unavailable", 404);
  const members = await listProjectMembers(authorized.executionScope.database, scope, rawProject);
  if (members === null)
    return controlError("chat_destination_unavailable", 404);
  return controlJson({
    ...access,
    revision: stored.revision,
    project: { id: rawProject, access: project.access },
    members,
  });
}
