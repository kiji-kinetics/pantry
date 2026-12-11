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

/** The member that a view is for, with what is needed to judge a reader. */
export type MemberViewer = Readonly<{
  env: Env;
  organisationId: OrganisationId;
  execution: OrganisationExecutionScope;
  scope: AuthorizedConversationScope;
  authority: Variant<RequestAuthority, "control">;
}>;

/**
 * Whether a member sees content under `label` in the Portal (Plan 27C). The
 * Portal shows a member every record of their Organisation except a record
 * from a private source: another person's own input, a Portal chat that they
 * cannot open, or a private Slack conversation that they are not in. A
 * policy is private only when each of its readers is private, so one reader
 * of the whole Organisation opens it. A record for some roles only, such as
 * the books, is private too: its role readers open it only for a member with
 * one of those roles. The label shows when each policy does.
 */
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
    // A role, a Case, a schedule, a mailbox and a WhatsApp line belong to
    // the whole Organisation. A Project groups work and hides none of it.
    // `memberMaySee` judges the role of a record for some roles only.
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

/**
 * Whether the member may read a Slack conversation: a public channel of the
 * workspace, or a private one that their linked Slack user is in now. A
 * conversation whose members Pantry cannot read stays hidden.
 */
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
