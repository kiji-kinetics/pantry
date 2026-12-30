import type { MemberReader } from "@kiji-kinetics/control/worker/authorization";
import type { AuthorizedConversationScope } from "@kiji-kinetics/tenancy/organisation-access/access";
import type { ReadContext } from "./read";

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

export function chatScopeOf({
  scope: { organisationId },
  member: { userId },
  accountAuthority,
}: ReadContext<unknown>): AuthorizedConversationScope {
  return { organisationId, userId, accountAuthority };
}
