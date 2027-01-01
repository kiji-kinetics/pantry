import { applyAccessRequests } from "@kiji-kinetics/authority/access-control/access-requests";
import { operationMutation } from "@kiji-kinetics/control/worker/admission/operation-mutation";
import { readInstallationPins } from "@kiji-kinetics/control/worker/installation-pins";
import {
  sameMailboxModel,
  type MailboxModelConsentRequest,
  type MailboxModelReview,
} from "@kiji-kinetics/control-api";
import { runAgentOperation } from "@kiji-kinetics/conversation/data/agent-operation-runner";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { IntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import {
  capabilityWords,
  MODE_NAMES,
} from "@kiji-kinetics/authority/authorization/capability-words";
import { orNull } from "@kiji-kinetics/operations/read";
import { sha256Hex } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import { Type } from "typebox";
import {
  assignAgentMailbox,
  DEFAULT_MAILBOX_LIMITS,
  mailboxPolicyWithLimits,
  publishMailboxIngressPolicy,
  readLastMailboxLimits,
  type MailboxIngressPolicy,
  type MailboxLimits,
} from "../data/email-mailbox";
import {
  agentMailboxConnector,
  emailLimitsFromPolicy,
} from "../mail-inbox/agent-mailbox-connector";
import type { AgentMailboxState } from "../mail-inbox/agent-mailbox-projection";
import { consentToGmailModel } from "../mail-inbox/gmail-model-consent";
import {
  missingMailboxAccess,
  readMailboxSetup,
  type MailboxSetup,
} from "../mail-inbox/mailbox-setup";
import {
  changedSettings,
  settingFacts,
  type ChannelSetting,
} from "./channel-settings";
import {
  ACCOUNT_ID,
  authority,
  LABELS,
  MAILBOX_MISSING,
  MAILBOX_OFF,
  mailboxContent,
  mailboxFact,
  mailboxOf,
  WORDS,
  type StepContext,
} from "./channel-agents";

const SETUP_LABELS = {
  agent: { en: "Agent", ja: "エージェント" },
  newAgent: { en: "New agent", ja: "新しいエージェント" },
  context: {
    en: "The agent uses what the shop knows about the sender",
    ja: "エージェントが送信者について店が知っていることを使う",
  },
  review: {
    en: "Owners and admins read this mailbox in Pantry",
    ja: "オーナーと管理者がPantryでこのメールボックスを読む",
  },
  model: { en: "AI model that reads the mail", ja: "メールを読むAIモデル" },
  recipients: { en: "Who gets the mail text", ja: "メール本文の送信先" },
  terms: { en: "Terms of the model", ja: "モデルの規約" },
} as const satisfies Readonly<Record<string, Words>>;

const LIMIT_SETTINGS = [
  {
    field: "activeCases",
    key: "maxActiveCases",
    label: { en: "Mail threads at one time", ja: "同時に扱うスレッド" },
  },
  {
    field: "messagesEachHour",
    key: "maxMessagesPerHour",
    label: { en: "Messages in one hour", ja: "1時間のメッセージ" },
  },
  {
    field: "tokensEachDay",
    key: "dailyTokenBudget",
    label: { en: "AI tokens in one day", ja: "1日のAIトークン" },
  },
  {
    field: "messageBytes",
    key: "maxMessageBytes",
    label: {
      en: "Largest message, in bytes",
      ja: "メッセージの最大サイズ（バイト）",
    },
  },
  {
    field: "attachmentBytes",
    key: "maxAttachmentBytes",
    label: {
      en: "Largest attachment, in bytes",
      ja: "添付ファイルの最大サイズ（バイト）",
    },
  },
] as const satisfies readonly ChannelSetting<string, keyof MailboxLimits>[];

type EnabledPolicy = Variant<MailboxIngressPolicy, "enabled">;

type Mailbox = Readonly<{ id: IntegrationAccountId; state: AgentMailboxState }>;

async function publishLimits(
  { scope, actor, now }: OperationContext<Env>,
  { id, state }: Mailbox,
  limits: MailboxLimits,
): Promise<EnabledPolicy> {
  const published = await publishMailboxIngressPolicy({
    db: scope.database,
    organisationId: scope.organisationId,
    integrationAccountId: id,
    environment: state.mailbox.environment,
    request: mailboxPolicyWithLimits(limits),
    publishedBy: actor.member.userId,
    now,
  });
  if (!published.ok || published.value.kind !== "enabled")
    throw new Error("The policy of the mailbox was not saved");
  return published.value;
}

async function processMail(
  { env, scope, now }: OperationContext<Env>,
  integrationAccountId: IntegrationAccountId,
  policy: EnabledPolicy,
): Promise<boolean> {
  const connector = await agentMailboxConnector(
    env,
    scope.organisationId,
    integrationAccountId,
  );
  if (!connector.ok) return false;
  const { stub, identity } = connector.value;
  const activated = await stub.activateEmailProcessing({
    identity,
    integrationAccountId,
    policyVersion: policy.policyVersion,
    limits: emailLimitsFromPolicy(policy),
    now,
  });
  return activated.ok;
}

type TurnOnRefusal =
  | "agent_mailbox_missing"
  | "agent_mailbox_connection_inactive"
  | "mailbox_agent_not_found"
  | "mailbox_model_unavailable"
  | "mailbox_model_not_reviewed"
  | "mailbox_model_changed"
  | "mailbox_model_terms_needed";

type TurnOnInput = Readonly<{
  accountId: string;
  agent: string | null;
  acceptedModel: MailboxModelConsentRequest | null;
}>;

type TurnOnPlan = Mailbox &
  Readonly<{
    kind: "plan";
    setup: MailboxSetup;
    consent: MailboxModelReview | null;
    starts: boolean;
  }>;

async function setupOf(
  { env, scope, now }: StepContext,
  integrationAccountId: IntegrationAccountId,
  agent: string | null,
) {
  const setup = await readMailboxSetup({
    env,
    scope,
    integrationAccountId,
    agent,
    now,
  });
  if (!setup.ok && setup.error === "mailbox_setup_unavailable")
    throw new Error("The rights of the mailbox agent were not read");
  return setup;
}

async function planTurnOn(
  context: StepContext,
  { accountId, agent, acceptedModel }: TurnOnInput,
): Promise<TurnOnPlan | OperationRefused<TurnOnRefusal>> {
  const found = await mailboxOf(context, accountId);
  if (found === null || found.state.account.lifecycle.kind === "revoked")
    return refused("agent_mailbox_missing");
  const { id, state } = found;
  if (state.account.lifecycle.kind !== "active")
    return refused("agent_mailbox_connection_inactive");
  const read = await setupOf(context, id, agent);
  if (!read.ok)
    return refused(
      read.error === "agent_mailbox_not_connected"
        ? "agent_mailbox_missing"
        : "mailbox_agent_not_found",
    );
  const setup = read.value;
  const { model } = setup.plan;
  if (model.kind === "unavailable") return refused("mailbox_model_unavailable");
  if (model.kind === "not_reviewed")
    return refused("mailbox_model_not_reviewed", { model: model.name });
  if (acceptedModel !== null && !sameMailboxModel(acceptedModel, model.review))
    return refused("mailbox_model_changed");
  const consent = model.kind === "consent_needed" ? model.review : null;
  if (consent !== null && acceptedModel === null)
    return refused("mailbox_model_terms_needed", {
      model: consent.name,
      recipients: consent.recipients,
      termsUrl: consent.termsUrl,
    });
  return {
    kind: "plan",
    id,
    state,
    setup,
    consent,
    starts: !runsPolicy(state),
  };
}

function runsPolicy({ policy, runtime }: AgentMailboxState): boolean {
  return (
    policy.kind === "enabled" &&
    (runtime.kind === "unreachable" ||
      (runtime.kind === "read" &&
        runtime.status.disabledAt === null &&
        runtime.status.policyVersion === policy.policyVersion))
  );
}

function isReady({ setup, consent, starts }: TurnOnPlan): boolean {
  return (
    !starts &&
    consent === null &&
    setup.agentStep === null &&
    setup.binding !== null &&
    setup.agentReadsContext &&
    setup.rightsToAllow.length === 0 &&
    setup.rolesWithoutMail.length === 0
  );
}

function turnOnFacts({
  state,
  setup,
  consent,
  starts,
}: TurnOnPlan): readonly OperationFact[] {
  const { agent } = setup.plan;
  const facts: OperationFact[] = [
    mailboxFact(state),
    {
      label:
        agent.state === "absent" ? SETUP_LABELS.newAgent : SETUP_LABELS.agent,
      before: setup.agentBefore === agent.name ? null : setup.agentBefore,
      after: agent.name,
      written: true,
    },
  ];
  for (const { capabilityId, before } of setup.rightsToAllow)
    facts.push({
      label: capabilityWords(capabilityId),
      before: before === null ? null : MODE_NAMES[before],
      after: MODE_NAMES.enabled,
    });
  if (!setup.agentReadsContext)
    facts.push({
      label: SETUP_LABELS.context,
      before: WORDS.no,
      after: WORDS.yes,
    });
  if (setup.rolesWithoutMail.length > 0)
    facts.push({
      label: SETUP_LABELS.review,
      before: WORDS.no,
      after: WORDS.yes,
    });
  if (consent !== null)
    facts.push(
      { label: SETUP_LABELS.model, before: null, after: consent.name },
      {
        label: SETUP_LABELS.recipients,
        before: null,
        after: consent.recipients,
      },
      { label: SETUP_LABELS.terms, before: null, after: consent.termsUrl },
    );
  if (starts)
    facts.push({ label: LABELS.reads, before: WORDS.no, after: WORDS.yes });
  return facts;
}

async function putAgentToWork(
  context: OperationContext<Env>,
  integrationAccountId: IntegrationAccountId,
  first: MailboxSetup,
): Promise<MailboxSetup | null> {
  const { env, scope, actor, key, now } = context;
  const { userId, personId, role } = actor.member;
  const recordKey = (await sha256Hex(key)).slice(0, 32);
  const made = new Set<string>();
  let setup = first;
  while (setup.agentStep !== null) {
    const { record, operation } = setup.agentStep;
    if (made.has(record)) return null;
    made.add(record);
    const operationId = `${record}_${recordKey}`;
    const end = await runAgentOperation({
      env,
      scope,
      operation,
      actor: { userId, personId, role, origin: { kind: "slack" } },
      operationId,
      now,
    });
    if (!end.ok) return null;
    const next = await setupOf(
      context,
      integrationAccountId,
      record === "area" ? setup.plan.agent.agentId : operationId,
    );
    if (!next.ok) return null;
    setup = next.value;
  }
  return setup;
}

async function bindingOf(
  { scope, actor, now }: OperationContext<Env>,
  integrationAccountId: IntegrationAccountId,
  { binding, installationId }: MailboxSetup,
) {
  if (binding !== null || installationId === null) return binding;
  const pins = await readInstallationPins(scope, installationId);
  if (pins === null) return null;
  const assigned = await assignAgentMailbox({
    db: scope.database,
    organisationId: scope.organisationId,
    integrationAccountId,
    mailboxBindingId: `mailbox_binding_${crypto.randomUUID()}`,
    installationId,
    ...pins,
    createdBy: actor.member.userId,
    now,
  });
  return assigned.ok ? assigned.value : null;
}

const MODEL_TERMS = Type.Object(
  {
    keySource: Type.String({ pattern: "^[a-z][a-z0-9_]{0,63}$" }),
    provider: Type.String({ pattern: "^[a-z0-9][a-z0-9_.-]{0,63}$" }),
    model: Type.String({ pattern: "^[A-Za-z0-9@][A-Za-z0-9@_.:/-]{0,159}$" }),
    termsUrl: Type.String({ pattern: "^https://[^\\s]{1,500}$" }),
  },
  { additionalProperties: false },
);

const AGENT_NAME = "^[^\\u0000-\\u001f]{1,160}$";

type TurnOnOutcome = Readonly<{
  accountId: string;
  agentId: string;
  changed: boolean;
  turnedOn: boolean;
}>;

export const agentMailboxTurnOn = defineOperation({
  id: "agent_mailbox.turn_on",
  title: {
    en: "Turn on the agent of a mailbox",
    ja: "メールボックスのエージェントをオンにする",
  },
  description:
    "Let an agent read and answer the new mail of one connected mailbox, with all that it needs: the agent, its rights, the model and its terms. One card shows every step, and a person allows it with one sign-in. " +
    "Give an accountId from mailboxes_read. agent: null for the agent that the mailbox has, or else the first one of the shop (Pantry makes a mail agent when the shop has none). To choose, give the name or the agentId of agents_read. " +
    "acceptedModel: the model and the terms that the person accepted. When termsToAccept of mailboxes_read is not null, tell the person the model, its recipients and the termsUrl, wait for the yes, and give keySource, provider, model and termsUrl of it. Give null when it is null. Never accept the terms for the person. " +
    "Use it also for a mailbox that is on, when its setup is not complete or its agent must change. Only when an admin or the owner asks.",
  words: {
    en: "turn on the email agent, let the agent answer our mail, start the mail assistant, finish the mailbox setup, change the agent of the mailbox, accept the mail model",
    ja: "メールのエージェントをオンにする、メールに返信させる、メール担当を始める、メールボックスの設定を完了する、メールボックスの担当を変える、メールのモデルに同意する",
  },
  input: Type.Object(
    {
      accountId: Type.String({ pattern: ACCOUNT_ID }),
      agent: orNull(Type.String({ pattern: AGENT_NAME })),
      acceptedModel: orNull(MODEL_TERMS),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      accountId: Type.String({ pattern: ACCOUNT_ID }),
      agentId: Type.String({ pattern: ACCOUNT_ID }),
      changed: Type.Boolean(),
      turnedOn: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {
    agent_mailbox_missing: MAILBOX_MISSING,
    agent_mailbox_connection_inactive: {
      status: 409,
      words: {
        en: "The connection to this mailbox does not work. Connect it again first. Nothing changed.",
        ja: "このメールボックスの接続が切れています。先に接続し直してください。変更していません。",
      },
      agent: "Tell the person to sign in to Google again on Integrations.",
    },
    mailbox_agent_not_found: {
      status: 409,
      words: {
        en: "No agent of the shop has that name, or more than one has it. Nothing changed.",
        ja: "その名前のエージェントがないか、同じ名前が複数あります。変更していません。",
      },
      agent:
        "Call agents_read and give the agentId, or null for the agent that Pantry picks.",
    },
    mailbox_model_unavailable: {
      status: 409,
      words: {
        en: "The shop has no AI model. Connect one under AI account first. Nothing changed.",
        ja: "AIモデルがありません。先に「AIアカウント」で接続してください。変更していません。",
      },
      agent: "Tell the person. Do not call the tool again in this turn.",
    },
    mailbox_model_not_reviewed: {
      status: 409,
      words: {
        en: "The AI model of the shop is not available for email. Choose another provider under AI account. Nothing changed.",
        ja: "現在のAIモデルはメールでは使えません。「AIアカウント」で別のプロバイダーを選んでください。変更していません。",
      },
      agent: "Tell the person. Do not call the tool again in this turn.",
    },
    mailbox_model_changed: {
      status: 409,
      words: {
        en: "The AI model for email changed after you read its terms. Read the new terms. Nothing changed.",
        ja: "規約を読んだ後に、メール用のAIモデルが変わりました。新しい規約を確認してください。変更していません。",
      },
      agent:
        "Call mailboxes_read again and show the person the new termsToAccept.",
    },
    mailbox_model_terms_needed: {
      status: 409,
      words: {
        en: "A person must read and accept the terms of the AI model for email first. Nothing changed.",
        ja: "先に、メール用のAIモデルの規約を人が読んで同意する必要があります。変更していません。",
      },
      agent:
        "Tell the person the model, its recipients and the termsUrl, and ask for the yes. Then call again with acceptedModel from termsToAccept of mailboxes_read.",
    },
  },
  subject: ({ accountId }) => ({ type: "mailbox", id: accountId }),
  authority,
  content: mailboxContent,
  level: 4,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "agent_mailbox.turn_off",
    input: ({ accountId }, { turnedOn }) => (turnedOn ? { accountId } : null),
  },
  readBack: "mailboxes_read",
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<TurnOnRefusal, TurnOnOutcome>> => {
    const plan = await planTurnOn(context, input);
    if (plan.kind === "refused") return plan;
    const facts = turnOnFacts(plan);
    const { installationId } = plan.setup;
    return isReady(plan) && installationId !== null
      ? {
          kind: "unchanged",
          facts,
          outcome: {
            accountId: input.accountId,
            agentId: installationId,
            changed: false,
            turnedOn: false,
          },
        }
      : { kind: "card", facts };
  },
  say: {
    en: ({ changed, turnedOn }) =>
      turnedOn
        ? "The agent of the mailbox is on. It reads the new mail."
        : changed
          ? "The setup of the mailbox is complete. Its agent is on."
          : "The agent of the mailbox was on already. Nothing changed.",
    ja: ({ changed, turnedOn }) =>
      turnedOn
        ? "メールボックスのエージェントをオンにしました。新着メールを読みます。"
        : changed
          ? "メールボックスの設定が完了しました。エージェントはオンです。"
          : "メールボックスのエージェントはすでにオンです。変更していません。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<TurnOnOutcome, TurnOnRefusal>> => {
    const { env, scope, actor, now } = context;
    const plan = await planTurnOn(context, input);
    if (plan.kind === "refused") return plan;
    const { id, state, consent, starts } = plan;
    const setup = await putAgentToWork(context, id, plan.setup);
    if (setup === null || setup.installationId === null)
      return { kind: "unavailable" };
    const binding = await bindingOf(context, id, setup);
    if (binding === null) return { kind: "unavailable" };
    const requests = await missingMailboxAccess(setup, scope, id, binding);
    if (requests.length > 0) {
      const applied = await applyAccessRequests(
        env,
        scope,
        requests,
        await operationMutation(context, "agent_mailbox.access", requests),
      );
      if (!applied.ok) return { kind: "unavailable" };
    }
    if (consent !== null && input.acceptedModel !== null) {
      const accepted = await consentToGmailModel({
        env,
        scope,
        request: input.acceptedModel,
        consentedBy: actor.member.userId,
        mutation: await operationMutation(
          context,
          "agent_mailbox.model_consent",
          input.acceptedModel,
        ),
        now,
      });
      if (!accepted.ok) return { kind: "unavailable" };
    }
    if (starts) {
      const policy =
        state.policy.kind === "enabled"
          ? state.policy
          : await publishLimits(
              context,
              plan,
              (await readLastMailboxLimits({
                db: scope.database,
                organisationId: scope.organisationId,
                integrationAccountId: id,
              })) ?? DEFAULT_MAILBOX_LIMITS,
            );
      if (!(await processMail(context, id, policy)))
        return { kind: "unavailable" };
    }
    return {
      kind: "done",
      outcome: {
        accountId: input.accountId,
        agentId: setup.installationId,
        changed: !isReady(plan),
        turnedOn: starts,
      },
    };
  },
});

const upTo = (maximum: number) => Type.Integer({ minimum: 1, maximum });

const LIMITS = {
  activeCases: upTo(100),
  messagesEachHour: upTo(1_000),
  tokensEachDay: upTo(100_000_000),
  messageBytes: upTo(26_214_400),
  attachmentBytes: upTo(26_214_400),
} as const;

type LimitsRefusal = "agent_mailbox_missing" | "agent_mailbox_not_processing";

export const agentMailboxLimitsSet = defineOperation({
  id: "agent_mailbox.limits_set",
  title: {
    en: "Change the limits of a mailbox agent",
    ja: "メールボックスのエージェントの上限を変更する",
  },
  description:
    "Change how much the agent of one mailbox does before it pauses: mail threads at one time, messages in one hour, AI tokens in one day, and the largest message and attachment in bytes. " +
    "Give an accountId from mailboxes_read, where limits has the present values, and null for each limit that stays. The agent of the mailbox must be on. " +
    "A higher limit can cost more. When the agent is paused because of a limit, call agent_mailbox_resume after the change. Only when an admin or the owner asks.",
  words: {
    en: "raise the mail limit, more messages an hour for the email agent, token budget of the mailbox, the mail agent stopped at its limit",
    ja: "メールの上限を上げる、1時間のメッセージ数、メールのエージェントの予算、上限で止まった",
  },
  input: Type.Object(
    {
      accountId: Type.String({ pattern: ACCOUNT_ID }),
      activeCases: orNull(LIMITS.activeCases),
      messagesEachHour: orNull(LIMITS.messagesEachHour),
      tokensEachDay: orNull(LIMITS.tokensEachDay),
      messageBytes: orNull(LIMITS.messageBytes),
      attachmentBytes: orNull(LIMITS.attachmentBytes),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      accountId: Type.String({ pattern: ACCOUNT_ID }),
      changed: Type.Boolean(),
      before: Type.Object(
        {
          activeCases: Type.Integer({ minimum: 1 }),
          messagesEachHour: Type.Integer({ minimum: 1 }),
          tokensEachDay: Type.Integer({ minimum: 1 }),
          messageBytes: Type.Integer({ minimum: 1 }),
          attachmentBytes: Type.Integer({ minimum: 1 }),
        },
        { additionalProperties: false },
      ),
    },
    { additionalProperties: false },
  ),
  refusals: {
    agent_mailbox_missing: MAILBOX_MISSING,
    agent_mailbox_not_processing: MAILBOX_OFF,
  },
  subject: ({ accountId }) => ({ type: "mailbox", id: accountId }),
  authority,
  content: mailboxContent,
  level: 4,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "agent_mailbox.limits_set",
    input: ({ accountId }, { changed, before }) =>
      changed ? { accountId, ...before } : null,
  },
  readBack: "mailboxes_read",
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<LimitsRefusal, LimitsOutcome>> => {
    const plan = await planLimits(context, input);
    if (plan.kind === "refused") return plan;
    const { state, policy, limits, outcome } = plan;
    const changes = settingFacts(LIMIT_SETTINGS, policy, limits);
    const facts = [mailboxFact(state), ...changes];
    return outcome.changed
      ? { kind: "card", facts }
      : { kind: "unchanged", facts, outcome };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The mailbox agent has new limits."
        : "The mailbox agent had these limits already.",
    ja: ({ changed }) =>
      changed
        ? "メールボックスのエージェントの上限を変更しました。"
        : "上限はすでにこの値です。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<LimitsOutcome, LimitsRefusal>> => {
    const plan = await planLimits(context, input);
    if (plan.kind === "refused") return plan;
    const { id, limits, outcome } = plan;
    if (!outcome.changed) return { kind: "done", outcome };
    const policy = await publishLimits(context, plan, limits);
    return (await processMail(context, id, policy))
      ? { kind: "done", outcome }
      : { kind: "unavailable" };
  },
});

type Limits = Readonly<
  Record<(typeof LIMIT_SETTINGS)[number]["field"], number>
>;

type LimitsOutcome = Readonly<{
  accountId: string;
  changed: boolean;
  before: Limits;
}>;

async function planLimits(
  context: StepContext,
  input: Readonly<{ accountId: string } & Record<keyof Limits, number | null>>,
): Promise<
  | (Mailbox &
      Readonly<{
        kind: "plan";
        policy: EnabledPolicy;
        limits: MailboxLimits;
        outcome: LimitsOutcome;
      }>)
  | OperationRefused<LimitsRefusal>
> {
  const { accountId } = input;
  const found = await mailboxOf(context, accountId);
  if (found === null) return refused("agent_mailbox_missing");
  const { policy } = found.state;
  if (policy.kind !== "enabled") return refused("agent_mailbox_not_processing");
  const limits = changedSettings<
    keyof Limits,
    keyof MailboxLimits,
    MailboxLimits
  >(LIMIT_SETTINGS, emailLimitsFromPolicy(policy), input);
  return {
    kind: "plan",
    ...found,
    policy,
    limits,
    outcome: {
      accountId,
      changed:
        !runsPolicy(found.state) ||
        settingFacts(LIMIT_SETTINGS, policy, limits).length > 0,
      before: {
        activeCases: policy.maxActiveCases,
        messagesEachHour: policy.maxMessagesPerHour,
        tokensEachDay: policy.dailyTokenBudget,
        messageBytes: policy.maxMessageBytes,
        attachmentBytes: policy.maxAttachmentBytes,
      },
    },
  };
}
