import {
  isApiKeySelectionKind,
  readOrganisationInferenceSelection,
  type OrganisationInferenceSelection,
} from "@kiji-kinetics/agent/data/organisation-inference-selection";
import {
  modelSelectionProblem,
  selectOrganisationModel,
  type ModelSelectionProblem,
} from "@kiji-kinetics/agent/models/select-organisation-model";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  OVERTAKEN,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefusal,
  type Words,
  type Attempt,
  type NotDone,
} from "@kiji-kinetics/operations/operation";
import { oneOf } from "@kiji-kinetics/operations/read";
import { Type } from "typebox";

type ModelAccount = OrganisationInferenceSelection["kind"];

const KEYLESS_ACCOUNTS = [
  "codex_subscription",
  "claude_oauth",
  "pantry_platform",
] as const satisfies readonly ModelAccount[];

const KEYLESS_ACCOUNT = oneOf(KEYLESS_ACCOUNTS);

const ACCOUNT_WORDS: Readonly<Record<ModelAccount, Words>> = {
  codex_subscription: { en: "ChatGPT account", ja: "ChatGPTのアカウント" },
  claude_oauth: { en: "Claude account", ja: "Claudeのアカウント" },
  pantry_platform: { en: "Kiji AI", ja: "Kiji AI" },
  organisation_openai_api_key: {
    en: "OpenAI key of the shop",
    ja: "店舗のOpenAIキー",
  },
  organisation_anthropic_api_key: {
    en: "Anthropic key of the shop",
    ja: "店舗のAnthropicキー",
  },
  organisation_google_api_key: {
    en: "Gemini key of the shop",
    ja: "店舗のGeminiキー",
  },
};

const LABELS = {
  answers: { en: "AI that answers", ja: "回答するAI" },
  key: { en: "Saved key", ja: "保存したキー" },
} as const satisfies Readonly<Record<string, Words>>;

const KEY_SAVED: Words = { en: "saved", ja: "保存済み" };
const KEY_DELETED: Words = {
  en: "deleted. A person types it again to go back.",
  ja: "削除します。元に戻すには、人がもう一度入力します。",
};

const REFUSALS = {
  claude_connection_required: {
    status: 409,
    words: {
      en: "The Claude account is not connected. Sign in with it on the Integrations page first. Nothing changed.",
      ja: "Claudeのアカウントが接続されていません。先に「連携」ページでサインインしてください。変更していません。",
    },
    agent:
      "Tell the person to sign in on the Integrations page. No tool signs in.",
  },
  codex_subscription_required: {
    status: 409,
    words: {
      en: "The ChatGPT account is not connected. Sign in with it on the Integrations page first. Nothing changed.",
      ja: "ChatGPTのアカウントが接続されていません。先に「連携」ページでサインインしてください。変更していません。",
    },
    agent:
      "Tell the person to sign in on the Integrations page. No tool signs in.",
  },
  pantry_platform_credential_required: {
    status: 409,
    words: {
      en: "Kiji AI is not available here now. Nothing changed.",
      ja: "現在、Kiji AIは利用できません。変更していません。",
    },
  },
  pantry_platform_model_unsupported: {
    status: 409,
    words: {
      en: "Kiji AI is not available here now. Nothing changed.",
      ja: "現在、Kiji AIは利用できません。変更していません。",
    },
  },
  organisation_lifecycle_conflict: {
    status: 409,
    words: {
      en: "The shop is archived, or its start is not finished. Nothing changed.",
      ja: "店舗がアーカイブ済み、または開始処理中です。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type Refusal = keyof typeof REFUSALS;

function isRefusal(problem: ModelSelectionProblem): problem is Refusal {
  return Object.hasOwn(REFUSALS, problem);
}

function notSelected(problem: ModelSelectionProblem): NotDone<Refusal> {
  if (isRefusal(problem)) return refused(problem);
  return problem === "configuration_version_conflict"
    ? OVERTAKEN
    : { kind: "unavailable" };
}

type ModelSelect = Readonly<{
  account: (typeof KEYLESS_ACCOUNTS)[number];
  changed: boolean;
  before: ModelAccount;
}>;

type StepContext = OperationCardContext<Env>;

async function readSelected({ scope }: StepContext) {
  const selected = await readOrganisationInferenceSelection({
    db: scope.database,
    organisationId: scope.organisationId,
  });
  if (selected === null) throw new Error("The shop has no model selection");
  return selected;
}

export const aiModelSelect = defineOperation({
  id: "ai_model.select",
  title: {
    en: "Choose the AI that answers for the shop",
    ja: "店舗の質問に答えるAIを選ぶ",
  },
  description:
    "Choose which AI account answers for the shop, as the AI section of the Integrations page does: codex_subscription (the ChatGPT account), claude_oauth (the Claude account) or pantry_platform (Kiji AI). ai_models_read says which one answers now and which ones are connected. " +
    "Every agent of the shop uses it from its next answer. An account must be connected first: a person signs in on the page. An API key is also typed by a person on the page, and Pantry deletes a saved key when another account is chosen. Only when the person asks to change the AI.",
  words: {
    en: "use Claude instead of ChatGPT, switch AI provider, change the model, use Kiji AI, use our ChatGPT plan, AI account",
    ja: "ChatGPTの代わりにClaudeを使う、AIを切り替える、モデルを変える、Kiji AIを使う、AIのアカウント",
  },
  input: Type.Object(
    { account: KEYLESS_ACCOUNT },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      account: KEYLESS_ACCOUNT,
      changed: Type.Boolean(),
      before: oneOf([
        ...KEYLESS_ACCOUNTS,
        "organisation_openai_api_key",
        "organisation_anthropic_api_key",
        "organisation_google_api_key",
      ]),
    },
    { additionalProperties: false },
  ),
  refusals: REFUSALS,
  subject: () => ({ type: "ai_models", id: null }),
  authority: {
    capability: CAPABILITY_KEYS.aiModelSelect,
    role: "admin",
    readRole: "viewer",
  },
  content: {
    scope: "integrations:ai-models",
    reaches: "organisation",
    readers: "every_member",
  },
  level: 3,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "ai_model.select",
    input: (_input, { before }) =>
      isApiKeySelectionKind(before) ? null : { account: before },
  },
  readBack: "ai_models_read",
  card: async (
    context: StepContext,
    { account },
  ): Promise<OperationCard<Refusal, ModelSelect>> => {
    const { selection } = await readSelected(context);
    const before = selection.kind;
    const facts: readonly OperationFact[] = [
      {
        label: LABELS.answers,
        before: ACCOUNT_WORDS[before],
        after: ACCOUNT_WORDS[account],
      },
      ...(isApiKeySelectionKind(before)
        ? [{ label: LABELS.key, before: KEY_SAVED, after: KEY_DELETED }]
        : []),
    ];
    if (before === account)
      return {
        kind: "unchanged",
        facts,
        outcome: { account, changed: false, before },
      };
    const { env, scope, now } = context;
    const problem = await modelSelectionProblem({
      env,
      scope,
      selection: { kind: account },
      now,
    });
    return problem !== null && isRefusal(problem)
      ? refused(problem)
      : { kind: "card", facts };
  },
  say: {
    en: ({ account, changed }) =>
      changed
        ? `${ACCOUNT_WORDS[account].en} answers for the shop from now on.`
        : `${ACCOUNT_WORDS[account].en} answered for the shop already.`,
    ja: ({ account, changed }) =>
      changed
        ? `これからは${ACCOUNT_WORDS[account].ja}が答えます。`
        : `すでに${ACCOUNT_WORDS[account].ja}が答えています。`,
  },
  run: async (
    context: OperationContext<Env>,
    { account },
  ): Promise<Attempt<ModelSelect, Refusal>> => {
    const { selection, configurationVersion } = await readSelected(context);
    const before = selection.kind;
    if (before === account)
      return { kind: "done", outcome: { account, changed: false, before } };
    const { env, scope, actor, now } = context;
    const selected = await selectOrganisationModel({
      env,
      scope,
      selection: { kind: account },
      expectedConfigurationVersion: configurationVersion,
      selectedByUserId: actor.member.userId,
      now,
    });
    return selected.ok
      ? { kind: "done", outcome: { account, changed: true, before } }
      : notSelected(selected.error.code);
  },
});
