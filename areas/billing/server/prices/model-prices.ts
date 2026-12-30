import type { PlatformPiModel } from "@kiji-kinetics/agent/actors/pi-model-transport";
import type { ModelCallTokens } from "@kiji-kinetics/agent/models/platform-model-use";

type ModelPrice = Readonly<Record<keyof ModelCallTokens, number>>;

const MODEL_PRICES = {
  "google/gemini-4-hydrogen": {
    newInput: 1.5,
    cachedInput: 0.075,
    cacheWrite: 1.875,
    output: 7.5,
  },
  "moonshotai/kimi-k3": {
    newInput: 0.192,
    cachedInput: 0.182,
    cacheWrite: 0.192,
    output: 15.9,
  },
  "@cf/google/gemma-4-26b-a4b-it": {
    newInput: 0.1,
    cachedInput: 0.05,
    cacheWrite: 0,
    output: 0.3,
  },
  "qwen/qwen3.7-flash": {
    newInput: 0.1,
    cachedInput: 0.02,
    cacheWrite: 0.125,
    output: 0.4,
  },
  "mistralai/mistral-5-flash": {
    newInput: 0.105,
    cachedInput: 0.0125,
    cacheWrite: 0.105,
    output: 0.3,
  },
} as const satisfies Record<PlatformPiModel, ModelPrice>;

export function modelCostMicrousd(
  model: PlatformPiModel,
  tokens: ModelCallTokens,
): number {
  const price = MODEL_PRICES[model];
  return Math.ceil(
    tokens.newInput * price.newInput +
      tokens.cachedInput * price.cachedInput +
      tokens.cacheWrite * price.cacheWrite +
      tokens.output * price.output,
  );
}
