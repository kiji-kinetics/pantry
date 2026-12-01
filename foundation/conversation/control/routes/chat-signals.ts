import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import { controlError } from "@kiji-kinetics/control/worker/http";
import {
  type ChatSignalRoute,
  authorizeChatSignalRequest,
} from "../admission/chat-signals";

export async function handleChatSignalRoute(
  request: Request,
  env: Env,
  route: ChatSignalRoute,
): Promise<Response> {
  const authorized = await authorizeChatSignalRequest(request, env, route);
  if (!authorized.ok) return authorized.response;
  try {
    const organisation = await requireActiveOrganisationActor({
      env,
      organisationId: route.organisationId,
      now: Date.now(),
    });
    return await organisation.fetch(request);
  } catch {
    return controlError("chat_signal_unavailable", 503);
  }
}
