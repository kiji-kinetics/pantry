import { acceptedExecutionAuthority } from "@kiji-kinetics/tenancy/organisation-access/access";
import { readAdmittedChatInput } from "@kiji-kinetics/conversation/chat/turn-access";
import { validateLiveRequestAuthority } from "@kiji-kinetics/authority/request-authority/index";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";

type TurnChat = NonNullable<Awaited<ReturnType<typeof readAdmittedChatInput>>>;

/**
 * The Portal chat of a turn that a person's message started, read under the
 * person's live authority: the chat tools of a turn (a Memory proposal, a
 * side Case proposal, the chat keep) act only for that person and chat.
 * Null when the turn has no such chat. Throws `failure` when the person's
 * authority changed since the turn started.
 */
export async function readLiveTurnChat(
  input: SessionToolContext,
  authority: Parameters<typeof readAdmittedChatInput>[1],
  failure: string,
): Promise<TurnChat | null> {
  const scope = input.execution.scope;
  const live = await validateLiveRequestAuthority({
    db: scope.database,
    accountAccess: scope.accountAccess,
    userAuthority: acceptedExecutionAuthority(
      input.lease.session.sessionId,
      input.lease.turn.turnId,
    ),
    action: "execute",
    authority,
  });
  if (!live.ok) throw new Error(failure);
  const turnId = String(input.lease.turn.turnId);
  // The read also checks that the person may still open the chat.
  const chat = await readAdmittedChatInput(scope.database, authority, turnId);
  return chat === null || !turnId.startsWith("turn_trigger_") ? null : chat;
}
