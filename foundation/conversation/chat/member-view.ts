import { assertNever } from "@kiji-kinetics/std";

import type { RequestAuthority } from "@kiji-kinetics/contracts";
import { authorizeConversation } from "./conversation-access";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { AuthorizedConversationScope } from "@kiji-kinetics/tenancy/organisation-access/access";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  policyLevel,
  type FlowLabel,
} from "@kiji-kinetics/authority/policy/information-flow/index";
import { slackChannelIsPublic } from "@kiji-kinetics/authority/policy/information-flow/source-labels";
import { slackSurfaceParts } from "@kiji-kinetics/authority/slack/surface-parts";
import { slackIdentityLinks } from "../actors/action-mutation-execution";
import type {
  FlowAudience,
  FlowPolicyOwner,
} from "@kiji-kinetics/authority/policy/information-flow/types";
import type { Variant } from "@kiji-kinetics/type-utils";

export type MemberViewer = Readonly<{
  env: Env;
  organisationId: OrganisationId;
  execution: OrganisationExecutionScope;
  scope: AuthorizedConversationScope;
  authority: Variant<RequestAuthority, "control">;
}>;

export async function memberMaySee(
  viewer: MemberViewer,
  label: FlowLabel,
): Promise<boolean> {
  const seen = new Map<string, Promise<boolean>>();
  const sees = (reader: FlowAudience): Promise<boolean> => {
    const key = JSON.stringify(reader);
    let decision = seen.get(key);
    if (decision === undefined) {
      decision = readerIsOpen(viewer, reader);
      seen.set(key, decision);
    }
    return decision;
  };
  for (const policy of label.policies) {
    if (!ownedHere(policy.owner, viewer.organisationId)) return false;
    const forItsRolesOnly = policyLevel(policy) === "private";
    let open = false;
    for (const reader of policy.readers)
      if (
        reader.kind === "organisation_role" && forItsRolesOnly
          ? reader.role === viewer.authority.role
          : await sees(reader)
      ) {
        open = true;
        break;
      }
    if (!open) return false;
  }
  return true;
}

function ownedHere(owner: FlowPolicyOwner, organisationId: string): boolean {
  return owner.kind === "platform" || owner.organisationId === organisationId;
}

async function readerIsOpen(
  viewer: MemberViewer,
  reader: FlowAudience,
): Promise<boolean> {
  switch (reader.kind) {
    case "organisation_role":
    case "case":
    case "workflow":
    case "agent_mailbox":
    case "whatsapp_support":
      return true;
    case "project":
      return reader.organisationId === viewer.organisationId;
    case "person":
      return reader.personId === viewer.authority.requesterPersonId;
    case "chat_conversation":
      return (
        reader.organisationId === viewer.organisationId &&
        (await authorizeConversation(
          viewer.execution.database,
          viewer.scope,
          reader.conversationId,
        )) !== null
      );
    case "conversation":
      return slackConversationIsOpen(viewer, reader);
    default:
      return assertNever(reader);
  }
}

async function slackConversationIsOpen(
  viewer: MemberViewer,
  reader: Variant<FlowAudience, "conversation">,
): Promise<boolean> {
  const database = viewer.execution.database;
  if (await slackChannelIsPublic(database, viewer.organisationId, reader))
    return true;
  const fact = await slackSurfaceParts
    .use()
    .readConversationFact(
      viewer.env,
      database,
      viewer.organisationId,
      reader.conversationId,
    );
  if (fact?.memberIds === null || fact === null) return false;
  const links = await slackIdentityLinks
    .use()
    .linkedSlackUserIds(database, viewer.organisationId, viewer.scope.userId);
  const members = new Set(fact.memberIds);
  return links.some((externalUserId) => members.has(externalUserId));
}
