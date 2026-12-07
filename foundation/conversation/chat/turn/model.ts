import {
  selectStoredOrganisationChatModel,
  organisationChatModelOptions,
  type OrganisationModelRoute,
} from "@kiji-kinetics/agent/models/route";
import type { Conversation } from "../conversation";
import { chooseChatEffort, type ChatEffort } from "@kiji-kinetics/control-api";

/**
 * The tier of a turn on the route's model, by the same rule as the Portal
 * composer (`chooseChatEffort`). `stored` is the chat's own tier: a chat
 * that began on a model with a higher tier steps down on this one.
 */
export function turnChatEffort(
  route: OrganisationModelRoute,
  stored: ChatEffort | null,
): ChatEffort {
  return chooseChatEffort(
    stored,
    organisationChatModelOptions(route).find(
      modelOptionHasId.bind(null, route.model),
    )?.capabilities.effortOptions ?? [],
  );
}

export function modelOptionHasId(
  id: string,
  option: { readonly id: string },
): boolean {
  return option.id === id;
}

export function selectStoredConversationModel(
  workspace: OrganisationModelRoute,
  conversation: Conversation,
): ReturnType<typeof selectStoredOrganisationChatModel> {
  const stored = conversation.modelRoute;
  if (
    stored.keySource !== workspace.keySource ||
    stored.provider !== workspace.provider
  )
    return { ok: true, value: workspace };
  return selectStoredOrganisationChatModel(workspace, stored.model);
}

export function conversationUsesInferenceSource(
  conversation: Conversation,
  workspace: OrganisationModelRoute,
): boolean {
  const stored = conversation.modelRoute;
  return (
    stored.keySource === workspace.keySource &&
    stored.provider === workspace.provider
  );
}
