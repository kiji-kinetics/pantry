import type { Api, Model } from "@earendil-works/pi-ai";
import { getSupportedThinkingLevels } from "@earendil-works/pi-ai/models";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { googleProvider } from "@earendil-works/pi-ai/providers/google";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { openaiCodexProvider } from "@earendil-works/pi-ai/providers/openai-codex";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  CHAT_EFFORTS,
  type ChatEffort,
  type ChatModelCapabilities,
} from "@kiji-kinetics/control-api";
import { MODEL_TEXTS } from "@kiji-kinetics/control-api/texts/models";

// A model description that has its Japanese in `MODEL_TEXTS` (Plan 101).
const modelText = MODEL_TEXTS.text;

/**
 * The reasoning tiers that a model takes, by the provider's own names, read
 * from Pi's model catalog. The harness sends a turn's tier through Pi, and
 * Pi's catalog holds the tiers that each provider accepts for each model, so
 * the menu offers no tier that the provider refuses and needs no list of its
 * own. Pi's `off` and `minimal` are not tiers of the menu. A model that Pi
 * does not have offers no tier; its route refuses the turn.
 */
function modelEffortOptions(
  models: readonly Model<Api>[],
  id: string,
): readonly ChatEffort[] {
  const model = models.find(piModelHasId.bind(null, id));
  if (model === undefined) return [];
  const supported: readonly string[] = getSupportedThinkingLevels(model);
  return CHAT_EFFORTS.filter(tierIsIn.bind(null, supported));
}

function piModelHasId(id: string, model: Model<Api>): boolean {
  return model.id === id;
}

function tierIsIn(tiers: readonly string[], effort: ChatEffort): boolean {
  return tiers.includes(effort);
}

/** The tiers of the model on the OpenAI key route. */
export function openAiKeyModelEffortOptions(id: string): readonly ChatEffort[] {
  return modelEffortOptions(openaiProvider().getModels(), id);
}

const TEXT_TOOLS_CAPABILITIES: ChatModelCapabilities = {
  input: { text: true, images: true, documents: false },
  tools: true,
  progressSummaries: true,
  citations: false,
  effortOptions: ["low", "medium", "high"],
  contextWindowTokens: 256_000,
};

/**
 * A ChatGPT plan reaches a model through Pi's Codex provider or through
 * "Sign in with ChatGPT" on Pi's OpenAI provider, by the lease. The menu
 * offers the tiers that both take.
 */
function codexCapabilities(id: string): ChatModelCapabilities {
  const signIn = modelEffortOptions(openaiProvider().getModels(), id);
  return {
    ...TEXT_TOOLS_CAPABILITIES,
    effortOptions: modelEffortOptions(
      openaiCodexProvider().getModels(),
      id,
    ).filter(tierIsIn.bind(null, signIn)),
  };
}

export const ORGANISATION_CODEX_MODEL_OPTIONS = [
  {
    id: "gpt-6-astra",
    name: "GPT-6 Astra",
    description: modelText(
      "Most capable for complex research and connector design.",
    ),
    capabilities: codexCapabilities("gpt-6-astra"),
  },
  {
    id: "gpt-5.6-sol",
    name: "GPT-5.6 Sol",
    description: modelText("Strong reasoning for demanding work."),
    capabilities: codexCapabilities("gpt-5.6-sol"),
  },
  {
    id: "gpt-5.6-terra",
    name: "GPT-5.6 Terra",
    description: modelText("Balanced intelligence and speed."),
    capabilities: codexCapabilities("gpt-5.6-terra"),
  },
  {
    id: "gpt-5.6-luna",
    name: "GPT-5.6 Luna",
    description: modelText("Fast for everyday requests."),
    capabilities: codexCapabilities("gpt-5.6-luna"),
  },
] as const;

function claudeCapabilities(id: string): ChatModelCapabilities {
  return {
    input: { text: true, images: true, documents: true },
    tools: true,
    progressSummaries: true,
    citations: true,
    effortOptions: modelEffortOptions(anthropicProvider().getModels(), id),
    contextWindowTokens: 1_000_000,
  };
}

// Sonnet 4.6 stays: chats that began on it keep their model.
export const ORGANISATION_ANTHROPIC_MODEL_OPTIONS = [
  {
    id: "claude-opus-5-5",
    name: "Claude Opus 5.5",
    description: modelText(
      "Most capable Claude for complex research and planning.",
    ),
    capabilities: claudeCapabilities("claude-opus-5-5"),
  },
  {
    id: "claude-sonnet-5-5",
    name: "Claude Sonnet 5.5",
    description: modelText("Balanced Claude intelligence for everyday work."),
    capabilities: claudeCapabilities("claude-sonnet-5-5"),
  },
  {
    id: "claude-sonnet-4-6",
    name: "Claude Sonnet 4.6",
    description: modelText("The earlier Sonnet, for chats that began on it."),
    capabilities: claudeCapabilities("claude-sonnet-4-6"),
  },
] as const;

function geminiCapabilities(id: string): ChatModelCapabilities {
  return {
    input: { text: true, images: true, documents: false },
    tools: true,
    progressSummaries: true,
    citations: false,
    effortOptions: modelEffortOptions(googleProvider().getModels(), id),
    contextWindowTokens: 256_000,
  };
}

/**
 * The Gemini models of an Organisation's own Gemini API key (spec FND-04).
 * Pi's catalog has each id. The context window stays at 256,000 tokens, as
 * on the other routes, although each model takes 1,048,576.
 */
export const ORGANISATION_GOOGLE_MODEL_OPTIONS = [
  {
    id: "gemini-4-hydrogen",
    name: "Gemini 4 Hydrogen",
    description: modelText(
      "The lowest-cost Gemini 4 model, for everyday work.",
    ),
    capabilities: geminiCapabilities("gemini-4-hydrogen"),
  },
  {
    id: "gemini-4-carbon",
    name: "Gemini 4 Carbon",
    description: modelText("Gemini 4 for demanding research and planning."),
    capabilities: geminiCapabilities("gemini-4-carbon"),
  },
  {
    id: "gemini-4-argon",
    name: "Gemini 4 Argon",
    description: modelText(
      "Gemini 4 at the price of Carbon, for everyday and complex work.",
    ),
    capabilities: geminiCapabilities("gemini-4-argon"),
  },
  {
    id: "gemini-4-neon",
    name: "Gemini 4 Neon",
    description: modelText(
      "The highest-priced Gemini 4 model, for the hardest work.",
    ),
    capabilities: geminiCapabilities("gemini-4-neon"),
  },
] as const;

export type OrganisationGoogleModel =
  (typeof ORGANISATION_GOOGLE_MODEL_OPTIONS)[number]["id"];

export const DEFAULT_ORGANISATION_GOOGLE_MODEL: OrganisationGoogleModel =
  "gemini-4-hydrogen";

export type OrganisationAnthropicModel =
  (typeof ORGANISATION_ANTHROPIC_MODEL_OPTIONS)[number]["id"];

export const DEFAULT_ORGANISATION_ANTHROPIC_MODEL: OrganisationAnthropicModel =
  "claude-sonnet-5-5";

export type OrganisationCodexModel =
  (typeof ORGANISATION_CODEX_MODEL_OPTIONS)[number]["id"];

export const DEFAULT_ORGANISATION_CODEX_MODEL: OrganisationCodexModel =
  "gpt-5.6-luna";

/** The menu name of a model that a provider's own account runs. */
export function directModelName(
  id:
    | OrganisationCodexModel
    | OrganisationAnthropicModel
    | OrganisationGoogleModel,
): string {
  const options: readonly { readonly id: string; readonly name: string }[] = [
    ...ORGANISATION_CODEX_MODEL_OPTIONS,
    ...ORGANISATION_ANTHROPIC_MODEL_OPTIONS,
    ...ORGANISATION_GOOGLE_MODEL_OPTIONS,
  ];
  return options.find((option) => option.id === id)?.name ?? id;
}

/** The id of the option that `raw` names, from one model menu. */
function optionId<Id extends string>(
  options: readonly { readonly id: Id }[],
  raw: unknown,
): Result<Id, { readonly code: "chat_model_invalid" }> {
  for (const option of options) {
    if (raw === option.id) return { ok: true, value: option.id };
  }
  return { ok: false, error: { code: "chat_model_invalid" } };
}

export function parseOrganisationCodexModel(
  raw: unknown,
): Result<OrganisationCodexModel, { readonly code: "chat_model_invalid" }> {
  return optionId(ORGANISATION_CODEX_MODEL_OPTIONS, raw);
}

export function isOrganisationCodexModel(
  raw: string,
): raw is OrganisationCodexModel {
  return parseOrganisationCodexModel(raw).ok;
}

export function parseOrganisationAnthropicModel(
  raw: unknown,
): Result<OrganisationAnthropicModel, { readonly code: "chat_model_invalid" }> {
  return optionId(ORGANISATION_ANTHROPIC_MODEL_OPTIONS, raw);
}

export function isOrganisationAnthropicModel(
  raw: string,
): raw is OrganisationAnthropicModel {
  return parseOrganisationAnthropicModel(raw).ok;
}

export function parseOrganisationGoogleModel(
  raw: unknown,
): Result<OrganisationGoogleModel, { readonly code: "chat_model_invalid" }> {
  return optionId(ORGANISATION_GOOGLE_MODEL_OPTIONS, raw);
}

export function isOrganisationGoogleModel(
  raw: string,
): raw is OrganisationGoogleModel {
  return parseOrganisationGoogleModel(raw).ok;
}
