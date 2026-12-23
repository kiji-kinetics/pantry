import type { Env } from "@kiji-kinetics/kernel/env";
import { buildControlAuthority } from "@kiji-kinetics/authority/request-authority/index";
import type { MemberReader } from "@kiji-kinetics/control/worker/authorization";
import { authorizeConversation } from "@kiji-kinetics/conversation/chat/conversation-access";
import { checkConversationDisclosure } from "@kiji-kinetics/conversation/chat/conversation-disclosure";
import type { Conversation } from "@kiji-kinetics/conversation/chat/conversation";
import { authorizeChatForkRead } from "@kiji-kinetics/conversation/chat/forks";
import { authorizeSideCaseChatRead } from "@kiji-kinetics/conversation/chat/side-cases";
import type { ConversationScope } from "@kiji-kinetics/conversation/chat/store";
import { readActiveOrganisationMembershipRevision } from "@kiji-kinetics/tenancy/data/control-plane";
import type { Variant } from "@kiji-kinetics/type-utils";

type ChatRefusal =
  | Readonly<{ kind: "not_found" }>
  /** A source of the history is closed to this person, or cannot be read. */
  | Variant<Awaited<ReturnType<typeof checkConversationDisclosure>>, "rejected">
  /** The chat inherits a history that this person may not read now. */
  | Readonly<{ kind: "inherited_history" }>;

/**
 * Why this person may not open a chat now. Null: they may open it. The page,
 * the live stream and the read of an agent ask the same question.
 */
export async function chatRefusal(
  env: Env,
  reader: Pick<MemberReader, "executionScope" | "membership">,
  scope: ConversationScope,
  conversation: Conversation,
  readAccess?: Awaited<ReturnType<typeof authorizeConversation>>,
): Promise<ChatRefusal | null> {
  const { executionScope, membership } = reader;
  const access =
    readAccess === undefined
      ? await authorizeConversation(
          executionScope.database,
          scope,
          conversation.id,
        )
      : readAccess;
  if (access === null) return { kind: "not_found" };
  if (
    access.access.kind !== "private" ||
    conversation.historyBindings.length > 0
  ) {
    const disclosure = await checkConversationDisclosure(
      env,
      executionScope,
      scope,
      conversation,
      [scope.userId],
      "viewing",
    );
    if (disclosure.kind === "rejected") return disclosure;
  }
  if (conversation.lineage.kind === "original") return null;
  const membershipRevision = await readActiveOrganisationMembershipRevision({
    db: executionScope.database,
    organisationId: scope.organisationId,
  });
  if (membershipRevision === null) return { kind: "inherited_history" };
  const authority = buildControlAuthority({
    organisationId: scope.organisationId,
    requesterPersonId: membership.personId,
    userId: scope.userId,
    membershipRevision,
    role: membership.role,
  }).requestAuthority;
  try {
    if (conversation.lineage.kind === "side_case")
      await authorizeSideCaseChatRead(
        executionScope,
        scope,
        conversation,
        authority,
      );
    else
      await authorizeChatForkRead(
        env,
        executionScope,
        scope,
        conversation,
        authority,
      );
    return null;
  } catch {
    return { kind: "inherited_history" };
  }
}
