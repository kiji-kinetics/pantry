import { readOrganisationInferenceSelection } from "@kiji-kinetics/agent/data/organisation-inference-selection";
import { listSlackOrganisationRouting } from "@kiji-kinetics/authority/slack/installation-store";
import {
  listIntegrationAccounts,
  type IntegrationAccount,
} from "@kiji-kinetics/connections/data/integration-account";
import { readProviderResourceNames } from "@kiji-kinetics/connections/data/provider-resource";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { listOrganisationMembers } from "@kiji-kinetics/tenancy/data/control-plane";
import { Type } from "typebox";
import { slackDirectMessagesGoTo } from "../slack/direct-messages";

const WORKSPACES = 10;
const CHANNELS = 50;

function namesOf(
  accounts: readonly IntegrationAccount[],
): ReadonlyMap<string, string> {
  return new Map(
    accounts.map(({ integrationAccountId, displayName }) => [
      integrationAccountId,
      displayName,
    ]),
  );
}

export const slackRoutingRead = defineRead({
  id: "slack_routing.read",
  title: { en: "Slack channels", ja: "Slackのチャンネル" },
  description:
    "Read the Slack workspaces that are connected to the shop, the channels that belong to it, and the effort of the Slack answers. In a channel of the list the agent answers for this shop without a question. A channel name is null when Slack did not give it to Pantry yet. shared means that another organisation uses the same workspace, so each person chooses where their direct messages go: slack_direct_messages_read gives that choice. effort null means that the model uses its own level. It gives no message of Slack.",
  words: {
    en: "which Slack channel, does the agent answer in Slack, Slack workspace connected, Slack channel of the shop, who added the channel, Slack direct messages, Slack answer effort, thinking level",
    ja: "どのSlackチャンネル、Slackでエージェントは答えますか、Slackのワークスペース、Slackの接続、チャンネルを追加した人、SlackのDM、Slackの回答の考える深さ",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "slack_routing", id: null }),
  view: Type.Object({
    effort: orNull(oneOf(["low", "medium", "high"])),
    ...boundedList(
      "workspaces",
      Type.Object({
        workspaceId: RECORD_ID,
        name: orNull(writtenText("member", 200)),
        accountId: RECORD_ID,
        state: oneOf(["active", "disabled", "revoked"]),
        shared: Type.Boolean(),
        ...boundedList(
          "channels",
          Type.Object({
            channelId: RECORD_ID,
            name: orNull(writtenText("member", 200)),
            addedBy: orNull(writtenText("member", 200)),
            addedAt: ISO_TIME,
          }),
          CHANNELS,
        ),
      }),
      WORKSPACES,
    ),
  }),
  run: async ({ env, scope }: ReadContext<Pick<Env, "DB">>) => {
    const organisation = {
      db: scope.database,
      organisationId: scope.organisationId,
    };
    const [selection, routing, accounts, members] = await Promise.all([
      readOrganisationInferenceSelection(organisation),
      listSlackOrganisationRouting(env.DB, scope.organisationId),
      listIntegrationAccounts(organisation),
      listOrganisationMembers(organisation),
    ]);
    if (selection === null) return { kind: "missing" };
    const workspaceNames = namesOf(accounts);
    const people = new Map(
      members.map(({ userId, displayName }) => [userId, displayName]),
    );
    return {
      kind: "found",
      view: {
        effort: selection.slackReasoningEffort,
        workspaces: await Promise.all(
          routing.slice(0, WORKSPACES).map(async (workspace) => {
            const channels = workspace.channelDefaults.slice(0, CHANNELS);
            const names = await readProviderResourceNames({
              ...organisation,
              integrationAccountId: workspace.integrationAccountId,
              providerResourceIds: channels.map(({ channelId }) => channelId),
            });
            return {
              workspaceId: workspace.workspaceId,
              name: workspaceNames.get(workspace.integrationAccountId) ?? null,
              accountId: workspace.integrationAccountId,
              state: workspace.lifecycle,
              shared: workspace.sharedWorkspace,
              channels: channels.map((channel) => ({
                channelId: channel.channelId,
                name: names.get(channel.channelId) ?? null,
                addedBy: people.get(channel.boundByUserId) ?? null,
                addedAt: isoTime(channel.boundAt),
              })),
              more: workspace.channelDefaults.length > CHANNELS,
            };
          }),
        ),
        more: routing.length > WORKSPACES,
      },
    };
  },
});

export const slackDirectMessagesRead = defineRead({
  id: "slack_direct_messages.read",
  title: {
    en: "My Slack direct messages",
    ja: "自分のSlackのダイレクトメッセージ",
  },
  description:
    "Read which organisation answers the direct messages that the person who asks writes to the Pantry app in Slack. goTo here means this shop, another_organisation means that the person chose a different one, not_chosen means that the person must choose first, and not_linked means that Pantry does not know the Slack user of the person: then they write to the app in Slack and open the link that it sends. slack_dm_choose sends the messages to this shop. It is only about the person who asks, and it gives no message.",
  words: {
    en: "where do my Slack DMs go, who answers my direct messages, my DM in Slack goes to the wrong shop, am I linked to Slack",
    ja: "自分のSlackのDMはどこに届きますか、ダイレクトメッセージに答えるのは誰ですか、DMが別の店舗に届く、自分のSlackはつながっていますか",
  },
  role: "viewer",
  readers: "asker",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "slack_direct_messages", id: null }),
  view: Type.Object(
    boundedList(
      "workspaces",
      Type.Object({
        workspaceId: RECORD_ID,
        name: orNull(writtenText("member", 200)),
        goTo: oneOf([
          "here",
          "another_organisation",
          "not_chosen",
          "not_linked",
        ]),
      }),
      WORKSPACES,
    ),
  ),
  run: async ({ env, scope, member }: ReadContext<Env>) => {
    const [routing, accounts] = await Promise.all([
      listSlackOrganisationRouting(env.DB, scope.organisationId),
      listIntegrationAccounts({
        db: scope.database,
        organisationId: scope.organisationId,
      }),
    ]);
    const names = namesOf(accounts);
    const active = routing.filter(({ lifecycle }) => lifecycle === "active");
    return {
      kind: "found",
      view: {
        workspaces: await Promise.all(
          active.slice(0, WORKSPACES).map(async (workspace) => {
            return {
              workspaceId: workspace.workspaceId,
              name: names.get(workspace.integrationAccountId) ?? null,
              goTo: await slackDirectMessagesGoTo(env, {
                organisationId: scope.organisationId,
                workspace,
                userId: member.userId,
              }),
            };
          }),
        ),
        more: active.length > WORKSPACES,
      },
    };
  },
});
