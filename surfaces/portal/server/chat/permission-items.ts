import type {
  ChatPermissionItem,
  ChatPermissionRequest,
} from "@kiji-kinetics/control-api";
import { readAgentPermissionRequest } from "@kiji-kinetics/authority/data/agent-permission-request";
import { readOrganisationCapabilityPolicies } from "@kiji-kinetics/authority/data/capability-policy";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { ConversationScope } from "@kiji-kinetics/conversation/chat/store";

export async function missingChatPermissionItems(
  db: OrganisationDatabase,
  scope: ConversationScope,
  permission: ChatPermissionRequest,
): Promise<readonly ChatPermissionItem[] | null> {
  if (permission.items.every(isAgentRequestItem)) {
    const request = await readAgentPermissionRequest(
      db,
      scope.organisationId,
      permission.permissionRequestId,
    );
    if (request === null) return null;
    return request.status === "allowed" ? [] : permission.items;
  }
  const policies = await readOrganisationCapabilityPolicies({
    db,
    organisationId: scope.organisationId,
  });
  if (!policies.ok) return null;
  return permission.items.filter(
    (item) =>
      item.kind !== "capability" ||
      !policies.value.some(
        (policy) =>
          policy.capabilityId === item.capabilityId &&
          policy.capabilityVersion === item.capabilityVersion &&
          policy.mode === "enabled",
      ),
  );
}

function isAgentRequestItem(item: ChatPermissionItem): boolean {
  return item.kind === "agent_request";
}
