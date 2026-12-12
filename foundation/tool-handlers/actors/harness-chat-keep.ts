import { updateConversationMetadata } from "@kiji-kinetics/conversation/chat/store";
import { parseUserId } from "@kiji-kinetics/control-api/ids";
import type { HarnessChatKeepResult } from "@kiji-kinetics/agent-tools/catalog/types";
import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import { readLiveTurnChat } from "./turn-chat";

/**
 * Keeps the Portal chat of this turn from the expiry (Plan 112): the same
 * Keep as the chat page, with the person's own authority. It restores the
 * chat for the person and sets their pin. The turn must come from a
 * person's message in that chat, and the person must still open it.
 */
export async function keepChatForHarness(
  input: SessionToolContext,
): Promise<HarnessChatKeepResult> {
  await requireSessionExecution(input.execution, input.lease);
  const authority = input.lease.requestAuthority;
  const turnId = String(input.lease.turn.turnId);
  if (authority.kind !== "control" || !turnId.startsWith("turn_trigger_"))
    throw new Error("Only a person's message in a Portal chat can keep it.");
  const requester = parseUserId(authority.userId);
  if (!requester.ok) throw new Error("chat keep requester invalid");
  const scope = input.execution.scope;
  const chat = await readLiveTurnChat(
    input,
    authority,
    "chat keep authority has changed",
  );
  if (chat === null)
    throw new Error("Only a person's message in a Portal chat can keep it.");
  await requireSessionExecution(input.execution, input.lease);
  const kept = await updateConversationMetadata(
    scope,
    requester.value,
    chat.source.conversationId,
    { kind: "keep" },
    Date.now(),
  );
  if (!kept.ok) throw new Error(`The chat was not kept: ${kept.code}.`);
  return {
    kind: "chat_kept",
    receiptId: `chat_keep:${chat.source.conversationId}`,
    detail:
      "The chat is pinned for the person, so the delete of old chats skips it. Tell them in one sentence.",
  };
}
