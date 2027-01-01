import { readAgentOperations } from "@kiji-kinetics/agent/data/agent-operations";
import {
  WHATSAPP_LIMIT_BOUNDS,
  type WhatsAppIngressLimits,
  type WhatsAppSettings,
} from "@kiji-kinetics/control-api";
import { resolveIntegrationAccount } from "@kiji-kinetics/connections/data/integration-account";
import { readInstallationPins } from "@kiji-kinetics/control/worker/installation-pins";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationContext,
  type OperationFact,
  type OperationRefusal,
  type OperationRefused,
  type OperationRun,
  type Words,
  type Attempt,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { Type, type Static } from "typebox";
import {
  channelAgents,
  chosenChannelAgent,
  type ChannelAgent,
} from "../channel-agent";
import {
  assignWhatsAppSupportAgent,
  ensureWhatsAppSupportContextGrant,
  publishWhatsAppIngressPolicy,
  readWhatsAppSettings,
  readWhatsAppSupportBinding,
  selectWhatsAppPhoneNumberAccount,
  type WhatsAppSupportBinding,
} from "../data/whatsapp";
import { whatsappConnector } from "../mail-inbox/agent-mailbox-connector";
import {
  pausedWhatsAppMessageId,
  readWhatsAppRuntime,
} from "../whatsapp/accounts";
import { resolveWhatsAppOrganisationCredential } from "../whatsapp/credential";
import {
  changedSettings,
  settingFacts,
  type ChannelSetting,
} from "./channel-settings";
import {
  ACCOUNT_ID,
  authority,
  LABELS,
  MESSAGE_ID,
  numberFact,
  WHATSAPP_MISSING,
  whatsappContent,
  whatsappNumberOf,
  WORDS,
  type StepContext,
} from "./channel-agents";

const AGENT_MODES = {
  off: { en: "people answer alone", ja: "人だけが返信する" },
  draft: {
    en: "drafts that a person approves",
    ja: "下書きを作り、人が承認する",
  },
  answer: { en: "answers customers", ja: "お客様に返信する" },
} as const satisfies Readonly<Record<string, Words>>;

const NUMBER_SETTINGS = [
  {
    field: "agentMode",
    key: "agentMode",
    label: { en: "What the agent does", ja: "エージェントの役割" },
    choices: AGENT_MODES,
  },
  {
    field: "alwaysWaitTopics",
    key: "alwaysWaitTopics",
    label: {
      en: "Topics that always wait for a person",
      ja: "必ず人が答える話題",
    },
    written: true,
  },
  {
    field: "relevantTopics",
    key: "relevantMessageTopics",
    label: { en: "Topics that the agent takes", ja: "エージェントが扱う話題" },
    written: true,
  },
  {
    field: "acknowledgement",
    key: "automaticAcknowledgementText",
    label: { en: "First text to a customer", ja: "最初の自動メッセージ" },
    written: true,
  },
  {
    field: "activeChats",
    key: "maxActiveCases",
    label: { en: "Chats at one time", ja: "同時に扱うチャット" },
  },
  {
    field: "messagesEachHour",
    key: "maxMessagesPerHour",
    label: { en: "Messages in one hour", ja: "1時間のメッセージ" },
  },
  {
    field: "tokensEachDay",
    key: "dailyAgentTokenBudget",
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
    field: "messagesEachChat",
    key: "maxActiveCaseMessages",
    label: { en: "Messages in one chat", ja: "1つのチャットのメッセージ" },
  },
  {
    field: "bytesEachChat",
    key: "maxActiveCaseBytes",
    label: {
      en: "Size of one chat, in bytes",
      ja: "1つのチャットのサイズ（バイト）",
    },
  },
  {
    field: "waitSeconds",
    key: "debounceSeconds",
    label: {
      en: "Wait before an answer, in seconds",
      ja: "返信までの待ち時間（秒）",
    },
  },
] as const satisfies readonly ChannelSetting<string, keyof WhatsAppSettings>[];

type SettingField = (typeof NUMBER_SETTINGS)[number]["field"];

const AGENT_LABEL = { en: "Agent", ja: "エージェント" } as const;
const SKIP = {
  en: "Skip the message that stopped the agent",
  ja: "エージェントが止まったメッセージを飛ばす",
} as const;
const IN_USE = {
  en: "The shop uses this number",
  ja: "店がこの番号を使う",
} as const;

const AGENT_MODE = oneOf(["off", "draft", "answer"]);

const LIMITS = {
  activeChats: Type.Integer(WHATSAPP_LIMIT_BOUNDS.maxActiveCases),
  messagesEachHour: Type.Integer(WHATSAPP_LIMIT_BOUNDS.maxMessagesPerHour),
  tokensEachDay: Type.Integer(WHATSAPP_LIMIT_BOUNDS.dailyAgentTokenBudget),
  messageBytes: Type.Integer(WHATSAPP_LIMIT_BOUNDS.maxMessageBytes),
  messagesEachChat: Type.Integer(WHATSAPP_LIMIT_BOUNDS.maxActiveCaseMessages),
  bytesEachChat: Type.Integer(WHATSAPP_LIMIT_BOUNDS.maxActiveCaseBytes),
  waitSeconds: Type.Integer(WHATSAPP_LIMIT_BOUNDS.debounceSeconds),
} as const;

const SETTINGS = Type.Object(
  {
    agentMode: orNull(AGENT_MODE),
    alwaysWaitTopics: orNull(textLimit(Type.String({ maxLength: 2_000 }))),
    relevantTopics: orNull(
      textLimit(Type.String({ maxLength: 2_000, pattern: "\\S" })),
    ),
    acknowledgement: orNull(
      textLimit(Type.String({ maxLength: 1_000, pattern: "\\S" })),
    ),
    activeChats: orNull(LIMITS.activeChats),
    messagesEachHour: orNull(LIMITS.messagesEachHour),
    tokensEachDay: orNull(LIMITS.tokensEachDay),
    messageBytes: orNull(LIMITS.messageBytes),
    messagesEachChat: orNull(LIMITS.messagesEachChat),
    bytesEachChat: orNull(LIMITS.bytesEachChat),
    waitSeconds: orNull(LIMITS.waitSeconds),
  },
  { additionalProperties: false },
);

type GivenSettings = Readonly<Record<SettingField, string | number | null>>;

const ACCOUNT = Type.String({ pattern: ACCOUNT_ID });
const AGENT = Type.String({ pattern: "^[^\\u0000-\\u001f]{1,160}$" });

const SETTINGS_TEXT =
  "agentMode off: people answer alone, draft: a person approves each reply, answer: the agent answers without a person. alwaysWaitTopics always wait for a person. relevantTopics say which messages the agent takes. acknowledgement is the first text that a customer gets: use only the words that the person gave. Give null for each setting that stays. ";

const NUMBER_REFUSALS = {
  whatsapp_account_missing: WHATSAPP_MISSING,
  whatsapp_connection_inactive: {
    status: 409,
    words: {
      en: "The connection to this WhatsApp number does not work. Connect it again first. Nothing changed.",
      ja: "この番号の接続が切れています。先に接続し直してください。変更していません。",
    },
    agent: "Tell the person to connect WhatsApp again on Integrations.",
  },
  whatsapp_agent_not_found: {
    status: 409,
    words: {
      en: "No agent of the shop has that name, or more than one has it. Nothing changed.",
      ja: "その名前のエージェントがないか、同じ名前が複数あります。変更していません。",
    },
    agent: "Call agents_read and give the agentId.",
  },
  whatsapp_agent_not_at_work: {
    status: 409,
    words: {
      en: "The shop has no agent at work that can take this number. Start an agent first. Nothing changed.",
      ja: "この番号を担当できる稼働中のエージェントがいません。先に開始してください。変更していません。",
    },
    agent:
      "Call agents_read and offer agent_start or agent_create. Do not start an agent without a request.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type NumberRefusal = keyof typeof NUMBER_REFUSALS;

const PHONE_CLAIMED = {
  status: 409,
  words: {
    en: "Another workspace uses this WhatsApp number. Nothing changed.",
    ja: "この番号は別のワークスペースで使われています。変更していません。",
  },
  agent: "Tell the person. Do not call the tool again in this turn.",
} as const satisfies OperationRefusal;

const NUMBER_OFF = {
  status: 409,
  words: {
    en: "The agent of this WhatsApp number is off. Turn it on first. Nothing changed.",
    ja: "この番号のエージェントはオフです。先にオンにしてください。変更していません。",
  },
  agent: "Offer whatsapp_account_turn_on. Do not turn it on without a request.",
} as const satisfies OperationRefusal;

type GivenNumber = Readonly<{
  accountId: string;
  agent: string | null;
  settings: GivenSettings | null;
}>;

type ConnectedNumber = NonNullable<
  Awaited<ReturnType<typeof whatsappNumberOf>>
>;

type NumberPlan = Readonly<{
  kind: "plan";
  number: ConnectedNumber;
  binding: WhatsAppSupportBinding | null;
  agentBefore: string | null;
  agent: Readonly<{ installationId: string; name: string }>;
  current: WhatsAppSettings;
  settings: WhatsAppSettings;
  runs: boolean;
  changed: boolean;
}>;

async function planNumber(
  context: StepContext,
  given: GivenNumber,
): Promise<NumberPlan | OperationRefused<NumberRefusal>> {
  const number = await whatsappNumberOf(context, given.accountId);
  if (number === null) return refused("whatsapp_account_missing");
  const { env, scope } = context;
  const { id, policy } = number;
  const target = {
    db: scope.database,
    organisationId: scope.organisationId,
    integrationAccountId: id,
  };
  const [account, bound, shop, runtime, current] = await Promise.all([
    resolveIntegrationAccount(target),
    readWhatsAppSupportBinding(target),
    readAgentOperations(scope.database, scope.organisationId),
    readWhatsAppRuntime(env, scope, id),
    readWhatsAppSettings(target),
  ]);
  if (!account.ok || account.value.lifecycle.kind === "revoked")
    return refused("whatsapp_account_missing");
  if (account.value.lifecycle.kind !== "active")
    return refused("whatsapp_connection_inactive");
  const binding = bound.ok ? bound.value : null;
  const agents = channelAgents(shop);
  const serving = agents.find(
    ({ installation }) =>
      installation !== null &&
      installation.installationId === binding?.installationId,
  );
  const agent: ChannelAgent | null =
    given.agent === null
      ? (serving ?? agents[0] ?? null)
      : chosenChannelAgent(agents, given.agent);
  if (agent === null && given.agent !== null)
    return refused("whatsapp_agent_not_found");
  const installationId = agent?.installation?.installationId;
  if (agent === null || installationId === undefined)
    return refused("whatsapp_agent_not_at_work");
  const settings = changedSettings<
    SettingField,
    keyof WhatsAppSettings,
    WhatsAppSettings
  >(NUMBER_SETTINGS, current, given.settings);
  const runs =
    policy.kind === "enabled" &&
    (runtime.kind === "unreachable" ||
      (runtime.kind === "read" &&
        runtime.status.disabledAt === null &&
        runtime.status.policyVersion === policy.policyVersion &&
        runtime.status.bindingRevision === binding?.currentRevision));
  return {
    kind: "plan",
    number,
    binding,
    agentBefore: serving?.definition.displayName ?? null,
    agent: { installationId, name: agent.definition.displayName },
    current,
    settings,
    runs,
    changed:
      !runs ||
      installationId !== binding?.installationId ||
      settingFacts(NUMBER_SETTINGS, current, settings).length > 0,
  };
}

function numberFacts({
  number,
  binding,
  agentBefore,
  agent,
  current,
  settings,
}: NumberPlan): readonly OperationFact[] {
  const { account, on } = number;
  return [
    numberFact(account),
    ...(account.selectedAt === null
      ? [{ label: IN_USE, before: WORDS.no, after: WORDS.yes }]
      : []),
    ...(on && agent.installationId === binding?.installationId
      ? []
      : [
          {
            label: AGENT_LABEL,
            before: agentBefore === agent.name ? null : agentBefore,
            after: agent.name,
            written: true as const,
          },
        ]),
    ...settingFacts(NUMBER_SETTINGS, on ? current : null, settings),
    ...(on
      ? []
      : [{ label: LABELS.answers, before: WORDS.no, after: WORDS.yes }]),
  ];
}

function limitsOf(settings: WhatsAppIngressLimits): WhatsAppIngressLimits {
  return {
    maxActiveCases: settings.maxActiveCases,
    maxMessagesPerHour: settings.maxMessagesPerHour,
    dailyAgentTokenBudget: settings.dailyAgentTokenBudget,
    maxMessageBytes: settings.maxMessageBytes,
    maxActiveCaseMessages: settings.maxActiveCaseMessages,
    maxActiveCaseBytes: settings.maxActiveCaseBytes,
    debounceSeconds: settings.debounceSeconds,
  };
}

async function serveNumber(
  { env, scope, actor, now }: OperationContext<Env>,
  { number, binding, agent, current, settings }: NumberPlan,
): Promise<
  | "served"
  | "overtaken"
  | "unavailable"
  | "whatsapp_connection_inactive"
  | "whatsapp_phone_number_claimed"
> {
  const { id: integrationAccountId, account, policy } = number;
  const target = {
    db: scope.database,
    organisationId: scope.organisationId,
    integrationAccountId,
  };
  const { userId } = actor.member;
  const credential = await resolveWhatsAppOrganisationCredential({
    env,
    scope,
    integrationAccountId,
    now,
  });
  if (!credential.ok) return "whatsapp_connection_inactive";
  if (account.selectedAt === null) {
    const selected = await selectWhatsAppPhoneNumberAccount({ ...target, now });
    if (!selected.ok) return "whatsapp_phone_number_claimed";
  }
  const serving = await servingBinding(
    { scope, userId, now },
    { integrationAccountId, binding, installationId: agent.installationId },
  );
  if (serving === null) return "overtaken";
  const published =
    policy.kind === "enabled" &&
    settingFacts(NUMBER_SETTINGS, current, settings).length === 0
      ? policy
      : await publishSettings({ ...target, account, settings, userId, now });
  if (published === null) return "overtaken";
  const connector = await whatsappConnector(
    env,
    scope.organisationId,
    integrationAccountId,
  );
  if (!connector.ok) return "unavailable";
  const { stub, identity } = connector.value;
  const activated = await stub.activateWhatsAppProcessing({
    identity,
    integrationAccountId,
    policyVersion: published.policyVersion,
    limits: limitsOf(published),
    supportBindingId: serving.supportBindingId,
    bindingRevision: serving.currentRevision,
    credentialGeneration: credential.value.credentialGeneration,
    now,
  });
  return activated.ok ? "served" : "overtaken";
}

async function servingBinding(
  {
    scope,
    userId,
    now,
  }: Pick<OperationContext<Env>, "scope" | "now"> &
    Readonly<{ userId: string }>,
  {
    integrationAccountId,
    binding,
    installationId,
  }: Readonly<{
    integrationAccountId: ConnectedNumber["id"];
    binding: WhatsAppSupportBinding | null;
    installationId: string;
  }>,
): Promise<WhatsAppSupportBinding | null> {
  if (binding?.installationId === installationId) {
    const granted = await ensureWhatsAppSupportContextGrant({
      scope,
      integrationAccountId,
      supportBindingId: binding.supportBindingId,
      bindingRevision: binding.currentRevision,
      now,
    });
    return granted.ok ? binding : null;
  }
  const pins = await readInstallationPins(scope, installationId);
  if (pins === null) return null;
  const assigned = await assignWhatsAppSupportAgent({
    scope,
    integrationAccountId,
    supportBindingId: `whatsapp_binding_${crypto.randomUUID()}`,
    installationId,
    ...pins,
    createdBy: userId,
    now,
  });
  return assigned.ok ? assigned.value : null;
}

async function publishSettings({
  db,
  organisationId,
  integrationAccountId,
  account,
  settings,
  userId,
  now,
}: Readonly<{
  db: StepContext["scope"]["database"];
  organisationId: StepContext["scope"]["organisationId"];
  integrationAccountId: ConnectedNumber["id"];
  account: ConnectedNumber["account"];
  settings: WhatsAppSettings;
  userId: string;
  now: number;
}>) {
  const published = await publishWhatsAppIngressPolicy({
    db,
    organisationId,
    integrationAccountId,
    environment: account.environment,
    request: { ...settings, kind: "enabled" },
    publishedBy: userId,
    now,
  });
  return published.ok && published.value.kind === "enabled"
    ? published.value
    : null;
}

type NumberOutcome = Readonly<{
  accountId: string;
  agentId: string;
  changed: boolean;
  turnedOn: boolean;
}>;

type NumberTurnOnRefusal = NumberRefusal | "whatsapp_phone_number_claimed";

export const whatsappAccountTurnOn = defineOperation({
  id: "whatsapp_account.turn_on",
  title: {
    en: "Turn on the agent of a WhatsApp number",
    ja: "WhatsAppの番号のエージェントをオンにする",
  },
  description:
    "Let an agent help the customers who write to one WhatsApp number of the shop. One card shows the number, the agent and each setting, and a person allows it with one sign-in. " +
    "Give an accountId from whatsapp_accounts_read; a number with selectedAt null then comes into use. agent: null for the agent that the number has, or else the first one at work. To choose, give the name or the agentId of agents_read. " +
    "settings: null for the settings that the number had before, or the normal ones for a new number. " +
    SETTINGS_TEXT +
    "Only when an admin or the owner asks.",
  words: {
    en: "turn on the WhatsApp agent, answer customers on WhatsApp, use this WhatsApp number, start the chat agent, let the agent draft WhatsApp replies",
    ja: "WhatsAppのエージェントをオンにする、WhatsAppでお客様に返信する、この番号を使う、チャットの対応を始める",
  },
  input: Type.Object(
    {
      accountId: ACCOUNT,
      agent: orNull(AGENT),
      settings: orNull(SETTINGS),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      accountId: ACCOUNT,
      agentId: ACCOUNT,
      changed: Type.Boolean(),
      turnedOn: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {
    ...NUMBER_REFUSALS,
    whatsapp_phone_number_claimed: PHONE_CLAIMED,
  },
  subject: ({ accountId }) => ({ type: "whatsapp_account", id: accountId }),
  authority,
  content: whatsappContent,
  level: 4,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "whatsapp_account.turn_off",
    input: ({ accountId }, { turnedOn }) => (turnedOn ? { accountId } : null),
  },
  readBack: "whatsapp_accounts_read",
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<NumberTurnOnRefusal, NumberOutcome>> => {
    const plan = await planNumber(context, input);
    if (plan.kind === "refused") return plan;
    const facts = numberFacts(plan);
    return plan.changed
      ? { kind: "card", facts }
      : { kind: "unchanged", facts, outcome: turnOnOutcome(input, plan) };
  },
  say: {
    en: ({ changed, turnedOn }) =>
      turnedOn
        ? "The agent of the WhatsApp number is on."
        : changed
          ? "The agent of the WhatsApp number has the new settings."
          : "The agent of the WhatsApp number was on already. Nothing changed.",
    ja: ({ changed, turnedOn }) =>
      turnedOn
        ? "WhatsAppの番号のエージェントをオンにしました。"
        : changed
          ? "WhatsAppの番号のエージェントの設定を変更しました。"
          : "WhatsAppの番号のエージェントはすでにオンです。変更していません。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<Attempt<NumberOutcome, NumberTurnOnRefusal>> => {
    const plan = await planNumber(context, input);
    if (plan.kind === "refused") return plan;
    const end = plan.changed ? await serveNumber(context, plan) : "served";
    return end === "served"
      ? { kind: "done", outcome: turnOnOutcome(input, plan) }
      : end === "unavailable" || end === "overtaken"
        ? { kind: end }
        : refused(end);
  },
});

function turnOnOutcome(
  { accountId }: GivenNumber,
  { agent, changed, number }: NumberPlan,
): NumberOutcome {
  return {
    accountId,
    agentId: agent.installationId,
    changed,
    turnedOn: !number.on,
  };
}

const AMOUNTS = Type.Object(
  {
    agentMode: AGENT_MODE,
    activeChats: Type.Integer({ minimum: 1 }),
    messagesEachHour: Type.Integer({ minimum: 1 }),
    tokensEachDay: Type.Integer({ minimum: 1 }),
    messageBytes: Type.Integer({ minimum: 1 }),
    messagesEachChat: Type.Integer({ minimum: 1 }),
    bytesEachChat: Type.Integer({ minimum: 1 }),
    waitSeconds: Type.Integer({ minimum: 1 }),
  },
  { additionalProperties: false },
);

type SettingsOutcome = Readonly<{
  accountId: string;
  changed: boolean;
  textChanged: boolean;
  agentBefore: string | null;
  before: Static<typeof AMOUNTS>;
}>;

type SettingsRefusal = NumberRefusal | "whatsapp_account_off";

function settingsOutcome(
  { accountId }: GivenNumber,
  { binding, current, settings, changed }: NumberPlan,
): SettingsOutcome {
  return {
    accountId,
    changed,
    textChanged:
      settingFacts(
        NUMBER_SETTINGS.filter((setting) => "written" in setting),
        current,
        settings,
      ).length > 0,
    agentBefore: binding?.installationId ?? null,
    before: {
      agentMode: current.agentMode,
      activeChats: current.maxActiveCases,
      messagesEachHour: current.maxMessagesPerHour,
      tokensEachDay: current.dailyAgentTokenBudget,
      messageBytes: current.maxMessageBytes,
      messagesEachChat: current.maxActiveCaseMessages,
      bytesEachChat: current.maxActiveCaseBytes,
      waitSeconds: current.debounceSeconds,
    },
  };
}

async function planSettings(
  context: StepContext,
  given: GivenNumber,
): Promise<NumberPlan | OperationRefused<SettingsRefusal>> {
  const plan = await planNumber(context, given);
  return plan.kind === "plan" && !plan.number.on
    ? refused("whatsapp_account_off")
    : plan;
}

export const whatsappAccountSettingsSet = defineOperation({
  id: "whatsapp_account.settings_set",
  title: {
    en: "Change how the agent helps on a WhatsApp number",
    ja: "WhatsAppの番号でのエージェントの対応を変更する",
  },
  description:
    "Change the agent of one WhatsApp number that is on, what the agent does there, its topics, its first text and its limits. Give an accountId from whatsapp_accounts_read, which has the present settings. " +
    SETTINGS_TEXT +
    "agent: null to keep the agent, or the name or the agentId of agents_read. Only when an admin or the owner asks.",
  words: {
    en: "let the WhatsApp agent only draft, the agent must ask me before it answers on WhatsApp, topics that wait for a person, change the first WhatsApp text, WhatsApp limits, change the agent of the number",
    ja: "WhatsAppは下書きだけにする、返信前に確認する、人が答える話題を変える、最初の自動メッセージを変える、WhatsAppの上限、番号の担当を変える",
  },
  input: Type.Object(
    { accountId: ACCOUNT, agent: orNull(AGENT), settings: SETTINGS },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      accountId: ACCOUNT,
      changed: Type.Boolean(),
      textChanged: Type.Boolean(),
      agentBefore: orNull(ACCOUNT),
      before: AMOUNTS,
    },
    { additionalProperties: false },
  ),
  refusals: { ...NUMBER_REFUSALS, whatsapp_account_off: NUMBER_OFF },
  subject: ({ accountId }) => ({ type: "whatsapp_account", id: accountId }),
  authority,
  content: whatsappContent,
  level: 4,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "whatsapp_account.settings_set",
    input: ({ accountId }, { changed, textChanged, agentBefore, before }) =>
      changed && !textChanged
        ? {
            accountId,
            agent: agentBefore,
            settings: {
              ...before,
              alwaysWaitTopics: null,
              relevantTopics: null,
              acknowledgement: null,
            },
          }
        : null,
  },
  readBack: "whatsapp_accounts_read",
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<SettingsRefusal, SettingsOutcome>> => {
    const plan = await planSettings(context, input);
    if (plan.kind === "refused") return plan;
    const facts = numberFacts(plan);
    return plan.changed
      ? { kind: "card", facts }
      : { kind: "unchanged", facts, outcome: settingsOutcome(input, plan) };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The agent of the WhatsApp number has the new settings."
        : "The agent of the WhatsApp number had these settings already.",
    ja: ({ changed }) =>
      changed
        ? "WhatsAppの番号のエージェントの設定を変更しました。"
        : "WhatsAppの番号のエージェントの設定はすでにこの内容です。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<Attempt<SettingsOutcome, SettingsRefusal>> => {
    const plan = await planSettings(context, input);
    if (plan.kind === "refused") return plan;
    const end = plan.changed ? await serveNumber(context, plan) : "served";
    return end === "served"
      ? { kind: "done", outcome: settingsOutcome(input, plan) }
      : end === "whatsapp_connection_inactive"
        ? refused(end)
        : { kind: end === "overtaken" ? end : "unavailable" };
  },
});

type ResumeRefusal =
  | "whatsapp_account_missing"
  | "whatsapp_connection_inactive"
  | "whatsapp_account_off"
  | "whatsapp_account_not_paused"
  | "whatsapp_skip_target_invalid";

type ResumeInput = Readonly<{
  accountId: string;
  skipMessageId: string | null;
}>;

async function pausedNumber(
  context: StepContext,
  { accountId, skipMessageId }: ResumeInput,
) {
  const number = await whatsappNumberOf(context, accountId);
  if (number === null) return refused("whatsapp_account_missing");
  const { id, policy } = number;
  if (policy.kind !== "enabled") return refused("whatsapp_account_off");
  const runtime = await readWhatsAppRuntime(context.env, context.scope, id);
  if (runtime.kind === "unreachable")
    throw new Error("The WhatsApp number did not answer");
  if (
    runtime.kind === "none" ||
    runtime.status.disabledAt !== null ||
    runtime.status.processing.kind !== "paused"
  )
    return refused("whatsapp_account_not_paused");
  return skipMessageId !== null &&
    pausedWhatsAppMessageId(runtime.status) !== skipMessageId
    ? refused("whatsapp_skip_target_invalid")
    : { kind: "paused" as const, id, account: number.account, policy };
}

export const whatsappAccountResume = defineOperation({
  id: "whatsapp_account.resume",
  title: {
    en: "Resume the agent of a WhatsApp number",
    ja: "WhatsAppの番号のエージェントを再開する",
  },
  description:
    "Let the agent of one WhatsApp number work again after it paused. Give an accountId from whatsapp_accounts_read, where agentWork is paused. " +
    "skipMessageId: null to try again. When the agent paused at one message, give pausedMessageId of whatsapp_accounts_read: the agent then skips that message, and a person must answer it. " +
    "Only when an admin or the owner asks.",
  words: {
    en: "the WhatsApp agent stopped, resume WhatsApp, WhatsApp agent paused, skip the message",
    ja: "WhatsAppのエージェントが止まった、WhatsAppを再開する、メッセージを飛ばす",
  },
  input: Type.Object(
    {
      accountId: ACCOUNT,
      skipMessageId: orNull(Type.String({ pattern: MESSAGE_ID })),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      accountId: ACCOUNT,
      changed: Type.Boolean(),
      skipped: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {
    whatsapp_account_missing: WHATSAPP_MISSING,
    whatsapp_connection_inactive: NUMBER_REFUSALS.whatsapp_connection_inactive,
    whatsapp_account_off: NUMBER_OFF,
    whatsapp_account_not_paused: {
      status: 409,
      words: {
        en: "The agent of this WhatsApp number is not paused. Nothing changed.",
        ja: "この番号のエージェントは一時停止していません。変更していません。",
      },
      agent: "Tell the person. Do not call the tool again in this turn.",
    },
    whatsapp_skip_target_invalid: {
      status: 422,
      words: {
        en: "The agent did not pause at that message, so it cannot skip it. Nothing changed.",
        ja: "エージェントはそのメッセージで止まっていないため、飛ばせません。変更していません。",
      },
      agent:
        "Call whatsapp_accounts_read and give its pausedMessageId, or null when it has none.",
    },
  },
  subject: ({ accountId }) => ({ type: "whatsapp_account", id: accountId }),
  authority,
  content: whatsappContent,
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "whatsapp_accounts_read",
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<ResumeRefusal>> => {
    const paused = await pausedNumber(context, input);
    return paused.kind === "refused"
      ? paused
      : {
          kind: "card",
          facts: [
            numberFact(paused.account),
            { label: LABELS.work, before: WORDS.paused, after: WORDS.active },
            ...(input.skipMessageId === null
              ? []
              : [{ label: SKIP, before: null, after: WORDS.yes }]),
          ],
        };
  },
  say: {
    en: ({ changed, skipped }) =>
      !changed
        ? "The agent of the WhatsApp number was not paused."
        : skipped
          ? "The agent works again. It skipped one message, which a person must answer."
          : "The agent of the WhatsApp number works again.",
    ja: ({ changed, skipped }) =>
      !changed
        ? "WhatsAppの番号のエージェントは一時停止していません。"
        : skipped
          ? "エージェントを再開しました。メッセージを1件飛ばしました。人が返信してください。"
          : "WhatsAppの番号のエージェントを再開しました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<
      Readonly<{ accountId: string; changed: boolean; skipped: boolean }>,
      ResumeRefusal
    >
  > => {
    const { env, scope, now } = context;
    const { accountId, skipMessageId } = input;
    const paused = await pausedNumber(context, input);
    if (paused.kind === "refused") return paused;
    const { id: integrationAccountId, policy } = paused;
    const [binding, credential, connector] = await Promise.all([
      readWhatsAppSupportBinding({
        db: scope.database,
        organisationId: scope.organisationId,
        integrationAccountId,
      }),
      resolveWhatsAppOrganisationCredential({
        env,
        scope,
        integrationAccountId,
        now,
      }),
      whatsappConnector(env, scope.organisationId, integrationAccountId),
    ]);
    if (!credential.ok) return refused("whatsapp_connection_inactive");
    if (!binding.ok || !connector.ok) return { kind: "unavailable" };
    const { stub, identity } = connector.value;
    const resumed = await stub.resumeWhatsAppProcessing({
      identity,
      policyVersion: policy.policyVersion,
      limits: limitsOf(policy),
      supportBindingId: binding.value.supportBindingId,
      bindingRevision: binding.value.currentRevision,
      credentialGeneration: credential.value.credentialGeneration,
      skipProviderMessageId: skipMessageId,
      now,
    });
    if (resumed.ok)
      return {
        kind: "done",
        outcome: { accountId, changed: true, skipped: skipMessageId !== null },
      };
    switch (resumed.error.code) {
      case "connector_whatsapp_not_paused":
        return refused("whatsapp_account_not_paused");
      case "connector_whatsapp_skip_target_invalid":
        return refused("whatsapp_skip_target_invalid");
      default:
        return { kind: "unavailable" };
    }
  },
});
