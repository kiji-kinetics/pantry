import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type {
  ApiKeyInferenceSelectionKind,
  OrganisationCodexConnection,
  OrganisationInferenceSelection,
} from "@kiji-kinetics/control-api/portal/settings";
import type { ProviderTileName } from "@kiji-kinetics/ui/page-components";
import type { StatusChipStatus } from "@kiji-kinetics/ui/status-chip";
import type { ClaudeConnectionState } from "./claude-connection";
import { integrationsMessages } from "./integrations-messages";
import type { IntegrationRailStatus } from "./integrations-page";

/**
 * The text of the AI account: the names of the sources, their states, and the
 * words that the Claude, ChatGPT, TypeSafe and Slack answer setups share.
 */
export const AI_ACCOUNT_MESSAGES = defineMessages({
  en: {
    aiAccount: "AI account",
    /** The name of a model key in a list: "OpenAI API key". */
    apiKeyLabel: (provider: string) => `${provider} API key`,
    /** A save button that names what it chooses: "Use ChatGPT". */
    use: (name: string) => `Use ${name}`,
    useKey: (provider: string) => `Use this ${provider} key`,
    /** Google can use the content of free-tier requests for its products. */
    paidProjectNote:
      "Use a key from a Google Cloud project with billing turned on.",
    inUse: "In use",
    finishSignIn: "Finish sign-in",
    signInAgain: "Sign in again",
    checking: (name: string) => `Checking ${name}`,
    providedByKiji: "Provided by Kiji",
    sourceConnected: (name: string) => `${name} connected`,
    /** Follows a sentence, so it starts with its own space in English. */
    agentsWaitForSignIn: " Agents cannot work until you sign in.",
    agentsStop: "Agents stop until you sign in again.",
    signInLater: "You can sign in again later.",
    disconnectQuestion: (name: string) => `Disconnect ${name}?`,
  },
  ja: {
    aiAccount: "AIアカウント",
    apiKeyLabel: (provider) => `${provider} APIキー`,
    use: (name) => `${name} を使う`,
    useKey: (provider) => `この ${provider} キーを使う`,
    paidProjectNote:
      "課金を有効にした Google Cloud プロジェクトのキーを使ってください。",
    inUse: "使用中",
    finishSignIn: "ログインを完了",
    signInAgain: "もう一度ログイン",
    checking: (name) => `${name} を確認しています`,
    providedByKiji: "Kiji が提供",
    sourceConnected: (name) => `${name} 接続済み`,
    agentsWaitForSignIn: "ログインするまで、エージェントは作業できません。",
    agentsStop: "もう一度ログインするまで、エージェントは止まります。",
    signInLater: "あとでもう一度ログインできます。",
    disconnectQuestion: (name) => `${name} の接続を解除しますか？`,
  },
});

export type AiAccountMessages = (typeof AI_ACCOUNT_MESSAGES)["en"];

/** The AI account text in the Portal's language, for code outside a component. */
function aiAccountMessages(): AiAccountMessages {
  return AI_ACCOUNT_MESSAGES[portalLanguage()];
}

/** The AI source that runs the agents of the Organisation. */
export type AiSource = OrganisationInferenceSelection["kind"];

type AiSourcePresentation = Readonly<{
  /** The account, or the provider of a model key. */
  name: string;
  tile: ProviderTileName;
}>;

export const AI_SOURCES: Readonly<Record<AiSource, AiSourcePresentation>> = {
  codex_subscription: { name: "ChatGPT", tile: "codex" },
  claude_oauth: { name: "Claude", tile: "claude" },
  pantry_platform: { name: "Kiji AI", tile: "builtin_commerce" },
  organisation_openai_api_key: { name: "OpenAI", tile: "codex" },
  organisation_anthropic_api_key: { name: "Anthropic", tile: "claude" },
  organisation_google_api_key: { name: "Gemini", tile: "gemini" },
};

/** The name of a source in the list: "ChatGPT", or "OpenAI API key". */
export function aiSourceLabel(
  source: AiSource,
  messages: AiAccountMessages,
): string {
  const { name } = AI_SOURCES[source];
  return aiKeySource(source) === null ? name : messages.apiKeyLabel(name);
}

/** The save button of a source, which names the change that it makes. */
export function aiSourceUse(
  source: AiSource,
  messages: AiAccountMessages,
): string {
  const { name } = AI_SOURCES[source];
  return aiKeySource(source) === null
    ? messages.use(name)
    : messages.useKey(name);
}

export type AiKeySource = Readonly<{
  kind: ApiKeyInferenceSelectionKind;
  /** The form field that `parseInferenceSelectionCommand` reads. */
  field: "openAiApiKey" | "anthropicApiKey" | "googleApiKey";
  /** The company that bills the key. */
  provider: string;
  /** The key must come from a project that pays (`paidProjectNote`). */
  paidProjectOnly: boolean;
}>;

export const OPENAI_KEY_SOURCE: AiKeySource = {
  kind: "organisation_openai_api_key",
  field: "openAiApiKey",
  provider: "OpenAI",
  paidProjectOnly: false,
};

export const AI_KEY_SOURCES: readonly AiKeySource[] = [
  OPENAI_KEY_SOURCE,
  {
    kind: "organisation_anthropic_api_key",
    field: "anthropicApiKey",
    provider: "Anthropic",
    paidProjectOnly: false,
  },
  {
    kind: "organisation_google_api_key",
    field: "googleApiKey",
    provider: "Google",
    // Google can use the content of free-tier requests to improve its
    // products, so the key comes from a project that pays.
    paidProjectOnly: true,
  },
];

/** The key source of `kind`, or null for a source that has no key. */
export function aiKeySource(kind: AiSource): AiKeySource | null {
  return AI_KEY_SOURCES.find((source) => source.kind === kind) ?? null;
}

export type AiConnections = Readonly<{
  selected: AiSource;
  chatgpt: OrganisationCodexConnection;
  claude: ClaudeConnectionState;
}>;

/** Whether agents can work with a source, and if not, what it waits for. */
export type AiSourceState =
  | "ready"
  | "not_connected"
  | "signing_in"
  | "sign_in_again"
  | "loading"
  | "unavailable";

export function aiSourceState(
  source: AiSource,
  connections: AiConnections,
): AiSourceState {
  switch (source) {
    case "claude_oauth":
      return claudeState(connections.claude);
    case "codex_subscription":
      return chatGptState(connections.chatgpt);
    case "pantry_platform":
      return "ready";
    case "organisation_openai_api_key":
    case "organisation_anthropic_api_key":
    case "organisation_google_api_key":
      // Pantry holds a model key only while its source is selected.
      return connections.selected === source ? "ready" : "not_connected";
    default:
      return assertNever(source, "Unexpected settings state");
  }
}

function claudeState(state: ClaudeConnectionState): AiSourceState {
  if (state.kind === "loading") return "loading";
  if (state.kind === "failed") return "unavailable";
  const { connection, authorization } = state.view;
  // A connected account works while the person signs in to it again.
  if (connection.kind === "connected") return "ready";
  if (
    authorization.kind === "authorizing" &&
    authorization.authorization.expiresAt > Date.now()
  )
    return "signing_in";
  return connection.kind === "action_required"
    ? "sign_in_again"
    : "not_connected";
}

function chatGptState(connection: OrganisationCodexConnection): AiSourceState {
  switch (connection.kind) {
    case "disconnected":
      return "not_connected";
    case "authorizing":
      return "signing_in";
    case "connected":
      // OpenAI refuses the old sign-in, so that account does not work.
      return connection.signIn === "codex_device" ? "sign_in_again" : "ready";
    case "action_required":
      return "sign_in_again";
    default:
      return assertNever(connection, "Unexpected settings state");
  }
}

/**
 * The one state of a source in the list. "In use" needs both: the source is
 * the saved one, and agents can work with it.
 */
export function aiSourceStatus(
  source: AiSource,
  connections: AiConnections,
): StatusChipStatus | null {
  const messages = aiAccountMessages();
  const selected = connections.selected === source;
  const state = aiSourceState(source, connections);
  switch (state) {
    case "ready":
      if (selected) return { kind: "success", label: messages.inUse };
      return source === "pantry_platform"
        ? null
        : { kind: "neutral", label: integrationsMessages().connected };
    case "not_connected":
      return selected
        ? { kind: "warning", label: integrationsMessages().notConnected }
        : null;
    case "signing_in":
      return { kind: "info", label: messages.finishSignIn };
    case "sign_in_again":
      return { kind: "warning", label: messages.signInAgain };
    case "unavailable":
      return selected
        ? { kind: "danger", label: integrationsMessages().unavailable }
        : null;
    case "loading":
      return null;
    default:
      return assertNever(state, "Unexpected settings state");
  }
}

/** The state of the saved source, for its row in the catalogue. */
export function aiAccountRailStatus(
  connections: AiConnections,
): IntegrationRailStatus {
  const messages = aiAccountMessages();
  const source = connections.selected;
  const label = aiSourceLabel(source, messages);
  if (aiSourceState(source, connections) !== "ready")
    return {
      kind: "attention",
      label:
        aiSourceStatus(source, connections)?.label ?? messages.checking(label),
    };
  if (source === "pantry_platform")
    return { kind: "connected", label: messages.providedByKiji };
  return {
    kind: "connected",
    label:
      aiKeySource(source) === null ? messages.sourceConnected(label) : label,
  };
}
