import { acceptedExecutionAuthority } from "@kiji-kinetics/tenancy/organisation-access/access";
import { readAdmittedChatInput } from "@kiji-kinetics/conversation/chat/turn-access";
import { validateLiveRequestAuthority } from "@kiji-kinetics/authority/request-authority/index";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";

type TurnChat = NonNullable<Awaited<ReturnType<typeof readAdmittedChatInput>>>;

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
  const chat = await readAdmittedChatInput(scope.database, authority, turnId);
  return chat === null || !turnId.startsWith("turn_trigger_") ? null : chat;
}
