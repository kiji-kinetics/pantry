import { assertNever } from "@kiji-kinetics/std";
import type {
  ApiKeyInferenceSelectionKind,
  OrganisationCodexConnection,
  OrganisationInferenceSelection,
} from "@kiji-kinetics/control-api/portal/settings";
import type { ProviderTileName } from "@kiji-kinetics/ui/page-components";
import type { StatusChipStatus } from "@kiji-kinetics/ui/status-chip";
import type { ClaudeConnectionState } from "./claude-connection";
import type { IntegrationRailStatus } from "./integrations-page";

/** The AI source that runs the agents of the Organisation. */
export type AiSource = OrganisationInferenceSelection["kind"];

type AiSourcePresentation = Readonly<{
  label: string;
  tile: ProviderTileName;
  /** The save button, which names the change that it makes. */
  use: string;
}>;

export const AI_SOURCES: Readonly<Record<AiSource, AiSourcePresentation>> = {
  codex_subscription: { label: "ChatGPT", tile: "codex", use: "Use ChatGPT" },
  claude_oauth: { label: "Claude", tile: "claude", use: "Use Claude" },
  pantry_platform: {
    label: "Kiji AI",
    tile: "builtin_commerce",
    use: "Use Kiji AI",
  },
  organisation_openai_api_key: {
    label: "OpenAI API key",
    tile: "codex",
    use: "Use this OpenAI key",
  },
  organisation_anthropic_api_key: {
    label: "Anthropic API key",
    tile: "claude",
    use: "Use this Anthropic key",
  },
  organisation_google_api_key: {
    label: "Gemini API key",
    tile: "gemini",
    use: "Use this Gemini key",
  },
};

export type AiKeySource = Readonly<{
  kind: ApiKeyInferenceSelectionKind;
  /** The form field that `parseInferenceSelectionCommand` reads. */
  field: "openAiApiKey" | "anthropicApiKey" | "googleApiKey";
  segment: string;
  provider: string;
  /** What the person must know about this provider's key, if anything. */
  note: string | null;
}>;

export const OPENAI_KEY_SOURCE: AiKeySource = {
  kind: "organisation_openai_api_key",
  field: "openAiApiKey",
  segment: "OpenAI",
  provider: "OpenAI",
  note: null,
};

export const AI_KEY_SOURCES: readonly AiKeySource[] = [
  OPENAI_KEY_SOURCE,
  {
    kind: "organisation_anthropic_api_key",
    field: "anthropicApiKey",
    segment: "Anthropic",
    provider: "Anthropic",
    note: null,
  },
  {
    kind: "organisation_google_api_key",
    field: "googleApiKey",
    segment: "Gemini",
    provider: "Google",
    // Google can use the content of free-tier requests to improve its
    // products, so the key comes from a project that pays.
    note: "Use a key from a Google Cloud project with billing turned on.",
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
  const selected = connections.selected === source;
  const state = aiSourceState(source, connections);
  switch (state) {
    case "ready":
      if (selected) return { kind: "success", label: "In use" };
      return source === "pantry_platform"
        ? null
        : { kind: "neutral", label: "Connected" };
    case "not_connected":
      return selected ? { kind: "warning", label: "Not connected" } : null;
    case "signing_in":
      return { kind: "info", label: "Finish sign-in" };
    case "sign_in_again":
      return { kind: "warning", label: "Sign in again" };
    case "unavailable":
      return selected ? { kind: "danger", label: "Unavailable" } : null;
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
  const source = connections.selected;
  if (aiSourceState(source, connections) !== "ready")
    return {
      kind: "attention",
      label:
        aiSourceStatus(source, connections)?.label ??
        `Checking ${AI_SOURCES[source].label}`,
    };
  if (source === "pantry_platform")
    return { kind: "connected", label: "Provided by Kiji" };
  return {
    kind: "connected",
    label:
      aiKeySource(source) === null
        ? `${AI_SOURCES[source].label} connected`
        : AI_SOURCES[source].label,
  };
}
