import type { SendMemberMessage } from "@kiji-kinetics/conversation/member-message";
import { organisationServices } from "@kiji-kinetics/area-organisation-contract/server/organisation-services";
import {
  newRequestId,
  parseIntegrationAccountId,
  parseWorkspaceId,
} from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";

import {
  readMemberSlackLinks,
  type MemberSlackLink,
} from "./data/identity-link-reads";
import { slackClientMessageId } from "./messages";
import {
  organisationBotToken,
  postSlackText,
  resolveOperationsChannel,
} from "./operations-post";

/**
 * A message from Sous Chef to members, outside a Case (FND member messages).
 * One member with a Slack link gets it in the app's direct message, which
 * `chat:write` permits with the user id as the channel; a reply there is a
 * direct message to Sous Chef, which the DM route of the Organisation takes.
 * Else, and for several members, it goes to the operations channel and
 * names each member: a mention for a link in the channel's workspace, else
 * the name. The key of the message is the client id of each post, so Slack
 * keeps one message for a repeated post. Nothing here writes to D1.
 */
export const sendSlackMemberMessage: SendMemberMessage = async (
  env,
  scope,
  message,
) => {
  const links = await readMemberSlackLinks(
    scope.database,
    scope.organisationId,
    message.members.map((member) => member.userId),
  );
  const language = await organisationServices
    .use()
    .readPersonLanguage(env.DB, message.languageOf);
  const clientMessageId = await slackClientMessageId(
    `member_message:${message.messageKey}`,
  );
  const only = message.members.length === 1 ? message.members[0] : undefined;
  if (message.direct && only !== undefined) {
    for (const link of links.filter((each) => each.userId === only.userId)) {
      const posted = await postDirect(env, scope.organisationId, link, {
        text: message.text(language, only.name),
        clientMessageId,
      });
      if (posted) return { kind: "sent", channel: "direct_message" };
    }
  }
  const channel = await resolveOperationsChannel(
    env,
    scope.database,
    scope.organisationId,
  );
  if (!channel.ok)
    return {
      kind: "not_sent",
      reason:
        channel.error === "destination_unselected"
          ? "no_channel"
          : "not_delivered",
    };
  const names = message.members
    .map((member) => {
      const link = links.find(
        (each) =>
          each.userId === member.userId &&
          each.workspaceId === channel.value.workspaceId,
      );
      return link === undefined ? member.name : `<@${link.slackUserId}>`;
    })
    .join(", ");
  const posted = await postSlackText({
    token: channel.value.token,
    channelId: channel.value.channelId,
    text: message.text(language, names),
    clientMessageId,
  });
  if (posted.ok) return { kind: "sent", channel: "operations" };
  traceWarn("slack.member_message_not_delivered", {
    requestId: newRequestId(),
    organisationId: scope.organisationId,
    outcome: posted.error,
  });
  return { kind: "not_sent", reason: "not_delivered" };
};

/** The post to the app's direct message of one member; false when it failed. */
async function postDirect(
  env: Parameters<SendMemberMessage>[0],
  organisationId: Parameters<SendMemberMessage>[1]["organisationId"],
  link: MemberSlackLink,
  post: Readonly<{ text: string; clientMessageId: string }>,
): Promise<boolean> {
  const workspaceId = parseWorkspaceId(link.workspaceId);
  const integrationAccountId = parseIntegrationAccountId(
    link.integrationAccountId,
  );
  if (!workspaceId.ok || !integrationAccountId.ok) return false;
  const token = await organisationBotToken(env, {
    organisationId,
    integrationAccountId: integrationAccountId.value,
    workspaceId: workspaceId.value,
  });
  if (token === null) return false;
  const posted = await postSlackText({
    token,
    channelId: link.slackUserId,
    ...post,
  });
  if (!posted.ok)
    traceWarn("slack.member_direct_message_not_delivered", {
      requestId: newRequestId(),
      organisationId,
      outcome: posted.error,
    });
  return posted.ok;
}
