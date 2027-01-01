import { readOrganisationInferenceSelection } from "@kiji-kinetics/agent/data/organisation-inference-selection";
import { prepareOrganisationSlackReasoningEffortWrite } from "@kiji-kinetics/agent/data/organisation-inference-selection";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { prepareSlackDmSelectionAuditEvent } from "@kiji-kinetics/authority/data/slack-installation-records";
import {
  configureSlackChannelDefault,
  listSlackOrganisationRouting,
  prepareSlackRoutingAuditEvent,
  slackDmSelection,
  type SlackOrganisationRoutingProjection,
} from "@kiji-kinetics/authority/slack/installation-store";
import { resolveIntegrationAccount } from "@kiji-kinetics/connections/data/integration-account";
import { readProviderResourceNames } from "@kiji-kinetics/connections/data/provider-resource";
import {
  SLACK_REASONING_EFFORTS,
  type SlackReasoningEffort,
} from "@kiji-kinetics/control-api";
import { operationMutation } from "@kiji-kinetics/control/worker/admission/operation-mutation";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseChannelId, type ChannelId } from "@kiji-kinetics/kernel/ids";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefusal,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { prepareControlMutationReceipt } from "@kiji-kinetics/tenancy/data/control-mutation";
import { Type } from "typebox";
import { grantSlackChannelBaseline } from "../slack/channel-baseline-grant";
import {
  slackDirectMessagesGoTo,
  slackDmPerson,
} from "../slack/direct-messages";

const WORKSPACE_ID = Type.String({ pattern: "^[A-Z0-9]{2,40}$" });
const CHANNEL_ID = Type.String({ pattern: "^[A-Z0-9]{2,40}$" });
const EFFORT = orNull(oneOf(SLACK_REASONING_EFFORTS));

const LABELS = {
  workspace: { en: "Slack workspace", ja: "Slackのワークスペース" },
  channel: { en: "Channel", ja: "チャンネル" },
  answers: { en: "In this channel", ja: "このチャンネルでは" },
  direct: {
    en: "Your direct messages go to",
    ja: "あなたのダイレクトメッセージの送り先",
  },
  effort: {
    en: "Thinking level of Slack answers",
    ja: "Slackの回答で考える深さ",
  },
  effect: { en: "Effect now", ja: "現在の効果" },
} as const satisfies Readonly<Record<string, Words>>;

const WORDS = {
  answers: {
    en: "the agent answers each member of this shop when they mention it",
    ja: "この店舗のメンバーがメンションすると、エージェントが答えます",
  },
  here: { en: "this shop", ja: "この店舗" },
  another: { en: "another organisation", ja: "別の組織" },
  notChosen: { en: "not chosen", ja: "未選択" },
  chatGpt: {
    en: "none: ChatGPT answers now, and it has its own level",
    ja: "なし。現在はChatGPTが答え、独自の深さを使います",
  },
} as const satisfies Readonly<Record<string, Words>>;

const EFFORT_WORDS: Readonly<Record<SlackReasoningEffort, Words>> = {
  low: { en: "low", ja: "低" },
  medium: { en: "medium", ja: "中" },
  high: { en: "high", ja: "高" },
};
const STANDARD: Words = { en: "standard of the model", ja: "モデルの標準" };

const WORKSPACE_MISSING = {
  status: 409,
  words: {
    en: "That Slack workspace is not connected to the shop now. Connect it on the Integrations page. Nothing changed.",
    ja: "そのSlackワークスペースは現在接続されていません。「連携」ページで接続してください。変更していません。",
  },
  agent:
    "Call slack_routing_read for the workspaces. No tool connects one: a person does that on the Integrations page.",
} as const satisfies OperationRefusal;

const SLACK_STEP = {
  content: {
    scope: "integrations:slack",
    reaches: "organisation",
    readers: "every_member",
  },
  repeat: "value",
  readBack: "slack_routing_read",
} as const;

const ADMIN_STEP = {
  capability: CAPABILITY_KEYS.slackRoutingChange,
  role: "admin",
  readRole: "viewer",
} as const;

type StepContext = OperationCardContext<Env>;

async function workspaceOf(
  { env, scope }: StepContext,
  workspaceId: string,
): Promise<SlackOrganisationRoutingProjection | null> {
  const workspaces = await listSlackOrganisationRouting(
    env.DB,
    scope.organisationId,
  );
  return (
    workspaces.find(
      (each) => each.workspaceId === workspaceId && each.lifecycle === "active",
    ) ?? null
  );
}

async function workspaceFact(
  { scope }: StepContext,
  { integrationAccountId, workspaceId }: SlackOrganisationRoutingProjection,
): Promise<OperationFact> {
  const account = await resolveIntegrationAccount({
    db: scope.database,
    organisationId: scope.organisationId,
    integrationAccountId,
  });
  return {
    label: LABELS.workspace,
    before: null,
    after: account.ok ? account.value.displayName : workspaceId,
    written: true,
  };
}

const CHANNEL_REFUSALS = {
  slack_channel_destination_inactive: WORKSPACE_MISSING,
  slack_channel_unknown: {
    status: 404,
    words: {
      en: "Pantry does not see that channel. Invite the Pantry app to it in Slack, then refresh the channels. Nothing changed.",
      ja: "そのチャンネルが見つかりません。SlackでPantryアプリを招待してから、チャンネルを読み直してください。変更していません。",
    },
    agent:
      "Call account_resources_read with the accountId of the workspace, and use a resourceId of its list as channelId. Do not guess one.",
  },
  slack_channel_default_conflict: {
    status: 409,
    words: {
      en: "Another organisation uses this channel. Remove Slack from that organisation first. Nothing changed.",
      ja: "別の組織がこのチャンネルを使っています。先にその組織からSlackを削除してください。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type ChannelRefusal = keyof typeof CHANNEL_REFUSALS;

type ChannelBind = Readonly<{
  workspaceId: string;
  channelId: string;
  changed: boolean;
}>;

async function channelOf(
  context: StepContext,
  input: Readonly<{ workspaceId: string; channelId: string }>,
): Promise<
  | Readonly<{
      kind: "found";
      workspace: SlackOrganisationRoutingProjection;
      channelId: ChannelId;
      name: string;
      bound: boolean;
    }>
  | ReturnType<typeof refused<ChannelRefusal>>
> {
  const workspace = await workspaceOf(context, input.workspaceId);
  if (workspace === null) return refused("slack_channel_destination_inactive");
  const channelId = parseChannelId(input.channelId);
  if (!channelId.ok) return refused("slack_channel_unknown");
  const names = await readProviderResourceNames({
    db: context.scope.database,
    organisationId: context.scope.organisationId,
    integrationAccountId: workspace.integrationAccountId,
    providerResourceIds: [channelId.value],
  });
  const bound = workspace.channelDefaults.some(
    (each) => each.channelId === channelId.value,
  );
  const name = names.get(channelId.value);
  if (name === undefined && !bound) return refused("slack_channel_unknown");
  return {
    kind: "found",
    workspace,
    channelId: channelId.value,
    name: name ?? channelId.value,
    bound,
  };
}

export const slackChannelBind = defineOperation({
  id: "slack_channel.bind",
  title: {
    en: "Add a Slack channel to the shop",
    ja: "Slackのチャンネルを店舗に追加",
  },
  description:
    "Add one Slack channel to the shop, as Add a channel does on the Integrations page. Give workspaceId from slack_routing_read, and channelId: the resourceId of the channel in account_resources_read of that workspace. " +
    "The agent then answers for this shop in that channel. It posts nothing now. One channel belongs to one organisation, and no tool takes the channel away again. Only when the person names the channel.",
  words: {
    en: "answer in this Slack channel, connect a channel, use the orders channel, add channel to Pantry, let the agent work in a channel",
    ja: "このチャンネルで答える、チャンネルをつなぐ、注文のチャンネルを使う、チャンネルを追加",
  },
  ...SLACK_STEP,
  input: Type.Object(
    { workspaceId: WORKSPACE_ID, channelId: CHANNEL_ID },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      workspaceId: WORKSPACE_ID,
      channelId: CHANNEL_ID,
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: CHANNEL_REFUSALS,
  subject: ({ channelId }) => ({ type: "slack_channel", id: channelId }),
  authority: ADMIN_STEP,
  level: 3,
  undo: { kind: "final" },
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<ChannelRefusal, ChannelBind>> => {
    const channel = await channelOf(context, input);
    if (channel.kind !== "found") return channel;
    const facts: readonly OperationFact[] = [
      await workspaceFact(context, channel.workspace),
      {
        label: LABELS.channel,
        before: null,
        after: channel.name,
        written: true,
      },
      { label: LABELS.answers, before: null, after: WORDS.answers },
    ];
    return channel.bound
      ? { kind: "unchanged", facts, outcome: { ...input, changed: false } }
      : { kind: "card", facts };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The channel belongs to this shop now. The agent answers there."
        : "The channel belonged to this shop already.",
    ja: ({ changed }) =>
      changed
        ? "チャンネルを店舗に追加しました。エージェントがそこで答えます。"
        : "このチャンネルはすでに店舗のものです。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<ChannelBind, ChannelRefusal>> => {
    const channel = await channelOf(context, input);
    if (channel.kind !== "found") return channel;
    if (channel.bound)
      return { kind: "done", outcome: { ...input, changed: false } };
    const { env, scope, actor, now } = context;
    const { workspace, channelId } = channel;
    const change = {
      installationId: workspace.installationId,
      channelId,
      destinationConnectionId: workspace.connectionId,
      destinationOrganisationId: scope.organisationId,
      boundByUserId: actor.member.userId,
      changedAt: now,
    };
    const bound = await configureSlackChannelDefault(env.DB, change);
    if (!bound.ok) {
      if (bound.error.code === "slack_channel_default_corrupt")
        throw new Error("The binding of the Slack channel is not readable");
      return refused(bound.error.code);
    }
    if (!(await grantSlackChannelBaseline(env, scope, bound.value)))
      throw new Error("The bound Slack channel has no grant");
    const mutation = await operationMutation(
      context,
      "slack.channel_default.change",
      input,
    );
    await env.DB.batch([
      prepareControlMutationReceipt(env.DB, {
        ...mutation,
        responseStatus: 200,
        responseBody: { channelDefault: bound.value },
      }),
      prepareSlackRoutingAuditEvent(env.DB, {
        change,
        revision: bound.value.revision,
        nextConnectionId: bound.value.connectionId,
        mutationIdentity: mutation.identity,
      }),
    ]);
    return { kind: "done", outcome: { ...input, changed: true } };
  },
});

const DM_REFUSALS = {
  slack_installation_not_found: WORKSPACE_MISSING,
  slack_dm_organisation_selection_unauthorised: {
    status: 409,
    words: {
      en: "Pantry does not know your Slack user yet. Write to the Pantry app in Slack and open the link that it sends. Nothing changed.",
      ja: "あなたのSlackユーザーはまだPantryとつながっていません。SlackでPantryアプリにメッセージを送り、届いたリンクを開いてください。変更していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type DmRefusal = keyof typeof DM_REFUSALS;

type DmChoice = Readonly<{ workspaceId: string; changed: boolean }>;

export const slackDmChoose = defineOperation({
  id: "slack_dm.choose",
  title: {
    en: "Send my Slack direct messages to this shop",
    ja: "Slackのダイレクトメッセージをこの店舗に送る",
  },
  description:
    "Choose this shop for the direct messages that the person who asks writes to the Pantry app in Slack. Give workspaceId from slack_routing_read. It matters only when shared is true there: then more than one organisation uses the workspace, and each person chooses for themselves. " +
    "It changes nothing for other people. To send the messages to another organisation, the person makes the same choice there. Only for the person who asks.",
  words: {
    en: "my Slack DMs go to the wrong shop, use this organisation for direct messages, which shop answers my DM, switch Slack DM organisation",
    ja: "SlackのDMが別の店舗に届く、DMの送り先を変える、DMに答える組織を選ぶ",
  },
  ...SLACK_STEP,
  readBack: "slack_direct_messages_read",
  content: { ...SLACK_STEP.content, readers: "asker" },
  input: Type.Object(
    { workspaceId: WORKSPACE_ID },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { workspaceId: WORKSPACE_ID, changed: Type.Boolean() },
    { additionalProperties: false },
  ),
  refusals: DM_REFUSALS,
  subject: ({ workspaceId }) => ({ type: "slack_workspace", id: workspaceId }),
  authority: {
    capability: CAPABILITY_KEYS.slackRoutingChange,
    role: "operator",
    readRole: "viewer",
  },
  level: 2,
  undo: { kind: "final" },
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<DmRefusal, DmChoice>> => {
    const { env, scope, actor } = context;
    const workspace = await workspaceOf(context, input.workspaceId);
    if (workspace === null) return refused("slack_installation_not_found");
    const today =
      actor.kind === "person"
        ? await slackDirectMessagesGoTo(env, {
            organisationId: scope.organisationId,
            workspace,
            userId: actor.member.userId,
          })
        : "not_linked";
    if (today === "not_linked")
      return refused("slack_dm_organisation_selection_unauthorised");
    const facts: readonly OperationFact[] = [
      await workspaceFact(context, workspace),
      {
        label: LABELS.direct,
        before:
          today === "here"
            ? WORDS.here
            : today === "not_chosen"
              ? WORDS.notChosen
              : WORDS.another,
        after: WORDS.here,
      },
    ];
    return today === "here"
      ? { kind: "unchanged", facts, outcome: { ...input, changed: false } }
      : { kind: "card", facts };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "Your Slack direct messages come to this shop now."
        : "Your Slack direct messages came to this shop already.",
    ja: ({ changed }) =>
      changed
        ? "Slackのダイレクトメッセージは、この店舗に届きます。"
        : "Slackのダイレクトメッセージは、すでにこの店舗に届いています。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<DmChoice, DmRefusal>> => {
    const { env, scope, actor, now } = context;
    const workspace = await workspaceOf(context, input.workspaceId);
    if (workspace === null) return refused("slack_installation_not_found");
    const { userId } = actor.member;
    const person = {
      organisationId: scope.organisationId,
      workspace,
      userId,
    };
    if ((await slackDirectMessagesGoTo(env, person)) === "here")
      return { kind: "done", outcome: { ...input, changed: false } };
    const selected = await slackDmSelection.use().selectOrganisation(env, {
      ...slackDmPerson(person),
      selectedAt: now,
    });
    if (!selected.ok) return refused(selected.error.code);
    const { changed, revision, externalUserId } = selected.value;
    if (changed) {
      const mutation = await operationMutation(
        context,
        "slack.dm_organisation.select",
        input,
      );
      const { installationId, connectionId } = workspace;
      await env.DB.batch([
        prepareControlMutationReceipt(env.DB, {
          ...mutation,
          responseStatus: 200,
          responseBody: { installationId, revision },
        }),
        prepareSlackDmSelectionAuditEvent(env.DB, {
          ...mutation.identity,
          installationId,
          externalUserId,
          connectionId,
          revision,
          actorUserId: userId,
          occurredAt: now,
        }),
      ]);
    }
    return { kind: "done", outcome: { ...input, changed } };
  },
});

type EffortSet = Readonly<{
  effort: SlackReasoningEffort | null;
  changed: boolean;
  before: SlackReasoningEffort | null;
}>;

function effortWords(effort: SlackReasoningEffort | null): Words {
  return effort === null ? STANDARD : EFFORT_WORDS[effort];
}

async function readInference({ scope }: StepContext) {
  const inference = await readOrganisationInferenceSelection({
    db: scope.database,
    organisationId: scope.organisationId,
  });
  if (inference === null) throw new Error("The shop has no model selection");
  return inference;
}

export const slackEffortSet = defineOperation({
  id: "slack_effort.set",
  title: {
    en: "Set the thinking level of Slack answers",
    ja: "Slackの回答で考える深さを設定",
  },
  description:
    "Set how long the model thinks before it answers in Slack: low, medium or high, or null for the standard level of the model. It is for each answer in Slack, not for the chat in Pantry. A higher level is slower and uses more of the plan. While ChatGPT answers for the shop, the level has no effect.",
  words: {
    en: "Slack answers are too slow, faster Slack replies, think longer in Slack, reasoning effort, thinking level",
    ja: "Slackの回答が遅い、Slackで速く答える、Slackで深く考える、推論の深さ",
  },
  ...SLACK_STEP,
  input: Type.Object({ effort: EFFORT }, { additionalProperties: false }),
  outcome: Type.Object(
    { effort: EFFORT, changed: Type.Boolean(), before: EFFORT },
    { additionalProperties: false },
  ),
  refusals: {},
  subject: () => ({ type: "slack_effort", id: null }),
  authority: ADMIN_STEP,
  level: 2,
  undo: {
    kind: "operation",
    id: "slack_effort.set",
    input: (_input, { before }) => ({ effort: before }),
  },
  card: async (
    context: StepContext,
    { effort },
  ): Promise<OperationCard<never, EffortSet>> => {
    const { slackReasoningEffort: before, selection } =
      await readInference(context);
    const facts: readonly OperationFact[] = [
      {
        label: LABELS.effort,
        before: effortWords(before),
        after: effortWords(effort),
      },
      ...(selection.kind === "codex_subscription"
        ? [{ label: LABELS.effect, before: null, after: WORDS.chatGpt }]
        : []),
    ];
    return before === effort
      ? {
          kind: "unchanged",
          facts,
          outcome: { effort, changed: false, before },
        }
      : { kind: "card", facts };
  },
  say: {
    en: ({ effort, changed }) =>
      changed
        ? `Slack answers use this thinking level now: ${effortWords(effort).en}.`
        : `Slack answers used this thinking level already: ${effortWords(effort).en}.`,
    ja: ({ effort, changed }) =>
      changed
        ? `Slackの回答で考える深さを「${effortWords(effort).ja}」にしました。`
        : `Slackの回答で考える深さは、すでに「${effortWords(effort).ja}」です。`,
  },
  run: async (
    context: OperationContext<Env>,
    { effort },
  ): Promise<OperationRun<EffortSet, never>> => {
    const { slackReasoningEffort: before } = await readInference(context);
    const changed = before !== effort;
    if (changed) {
      const { scope, actor, now } = context;
      await prepareOrganisationSlackReasoningEffortWrite(scope.database, {
        organisationId: scope.organisationId,
        effort,
        selectedByUserId: actor.member.userId,
        now,
      }).run();
    }
    return { kind: "done", outcome: { effort, changed, before } };
  },
});
