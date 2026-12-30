import type {
  AssistantMessageEventStream,
  AssistantMessage,
  Model,
  Api,
} from "@earendil-works/pi-ai";
import type { PiModelResponse } from "./pi-model-transport";
export function providerAllowanceSpent(
  response: PiModelResponse,
  message: string | undefined,
): boolean {
  return (
    response.status === 402 ||
    (message !== undefined &&
      (/^402\b/u.test(message) ||
        /\binsufficient_quota\b/u.test(message) ||
        /^You have hit your ChatGPT usage limit\b/u.test(message)))
  );
}

export function errorStatusWithoutTokens(
  response: PiModelResponse,
  error: AssistantMessage,
): boolean {
  return (
    response.errorStatus === true &&
    error.usage.totalTokens === 0 &&
    !providerAllowanceSpent(response, error.errorMessage)
  );
}

export function failNativeStream(
  output: AssistantMessageEventStream,
  model: Model<Api>,
  error: unknown,
): void {
  const message: AssistantMessage = {
    role: "assistant",
    api: model.api,
    provider: model.provider,
    model: model.id,
    content: [],
    stopReason: "error",
    errorMessage: String(error),
    timestamp: Date.now(),
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
  };
  output.push({ type: "error", reason: "error", error: message });
  output.end(message);
}
