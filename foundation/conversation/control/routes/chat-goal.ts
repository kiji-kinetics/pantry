import {
  isConversationId,
  type ChatGoalView,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { openChatGoal } from "../../chat/goal";

export type ChatGoalRoute = Readonly<{
  kind: "chatGoal";
  organisationIdRaw: string;
  conversationIdRaw: string;
}>;

export function matchChatGoalRoute(pathname: string): ChatGoalRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/chat\/conversations\/([^/]+)\/goal$/u.exec(
      pathname,
    );
  if (match?.[1] === undefined || match[2] === undefined) return null;
  return {
    kind: "chatGoal",
    organisationIdRaw: decodeURIComponent(match[1]),
    conversationIdRaw: decodeURIComponent(match[2]),
  };
}

export async function handleChatGoalRoute(
  request: Request,
  env: Env,
  route: ChatGoalRoute,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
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
  const opened = await openChatGoal(
    env,
    authorized.executionScope,
    {
      organisationId: authorized.organisationId,
      userId: authorized.authenticated.session.userId,
    },
    route.conversationIdRaw,
  );
  if (!opened.ok)
    switch (opened.error.kind) {
      case "missing":
        return controlError("chat_not_found", 404);
      case "hidden":
        return controlJson(
          opened.error.failure,
          opened.error.failure.code === "chat_history_forbidden" ? 403 : 409,
        );
      case "stopped":
        return controlError(opened.error.code, 409);
    }
  const { goal, support, canEdit, execution } = opened.value;
  return controlJson({
    goal,
    support,
    canEdit,
    execution,
  } satisfies ChatGoalView);
}
