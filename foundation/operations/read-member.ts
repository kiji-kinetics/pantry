import type { MemberReader } from "@kiji-kinetics/control/worker/authorization";
import type { AuthorizedConversationScope } from "@kiji-kinetics/tenancy/organisation-access/access";
import type { ReadContext } from "./read";

/* The member of a read in the shapes that the stores of the pages take. */

/** The member of a read, as the stores of the Portal pages need it. */
export function readerOf<Bindings>({
  scope,
  member,
  accountAuthority,
}: ReadContext<Bindings>): MemberReader {
  return {
    organisationId: scope.organisationId,
    executionScope: scope,
    membership: member,
    accountAuthority,
  };
}

/** The member as a reader of chats, Cases and Memory. */
export function chatScopeOf({
  scope: { organisationId },
  member: { userId },
  accountAuthority,
}: ReadContext<unknown>): AuthorizedConversationScope {
  return { organisationId, userId, accountAuthority };
}
