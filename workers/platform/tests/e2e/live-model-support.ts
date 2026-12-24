// The real model in a journey: each request of Pantry goes to OpenRouter, and
// the journey notes what the model called and what it cost.
import { env } from "cloudflare:workers";
import { bypass, type HttpResponseResolver } from "msw";
import { isRecord } from "@kiji-kinetics/std";

export const OPENROUTER_CHAT = "https://openrouter.ai/api/v1/chat/completions";

export type LiveModelCall = Readonly<{
  model: string;
  /** The tools that the request offered. */
  tools: readonly string[];
  /** The tools that the answer called. */
  called: readonly string[];
  /** The words of the answer. */
  text: string;
  tokens: Readonly<{ input: number; cached: number; output: number }>;
  costUsd: number;
}>;

type LiveAnswer = Readonly<{
  body: string;
  /** The answer as it came: Pantry handles a fault of the provider itself. */
  response: Response;
  /** Null for an answer that is no success. */
  call: LiveModelCall | null;
  /** Why no request can succeed now, such as an account with no credit. */
  refused: string | null;
}>;

/** What this run paid. At the budget, the run ends with no more request. */
let spentUsd = 0;

/** Sends one model request of Pantry to OpenRouter. */
export async function askLiveModel(
  request: Parameters<HttpResponseResolver>[0]["request"],
): Promise<LiveAnswer> {
  const body = await request.text();
  if (spentUsd >= Number(env.TEST_LIVE_BUDGET_USD))
    return {
      body,
      response: new Response(null, { status: 402 }),
      call: null,
      refused: `The run spent its budget: USD ${spentUsd.toFixed(2)}`,
    };
  const response = await fetch(
    bypass(request.url, { method: "POST", headers: request.headers, body }),
  );
  const said = await response.clone().text();
  const asked: unknown = JSON.parse(body);
  const model =
    isRecord(asked) && typeof asked.model === "string" ? asked.model : "";
  if (!response.ok)
    return {
      body,
      response,
      call: null,
      refused: [401, 402, 403].includes(response.status)
        ? `OpenRouter ${String(response.status)} for ${model}: ${said.slice(0, 300)}`
        : null,
    };
  const answer = readStream(said);
  spentUsd += answer.costUsd;
  return {
    body,
    response,
    call: { model, tools: offered(asked), ...answer },
    refused: null,
  };
}

function offered(asked: unknown): readonly string[] {
  if (!isRecord(asked) || !Array.isArray(asked.tools)) return [];
  return asked.tools.flatMap((tool: unknown) =>
    isRecord(tool) &&
    isRecord(tool.function) &&
    typeof tool.function.name === "string"
      ? [tool.function.name]
      : [],
  );
}

/** What a streamed answer says, calls and costs. */
function readStream(
  stream: string,
): Pick<LiveModelCall, "called" | "text" | "tokens" | "costUsd"> {
  const called: string[] = [];
  let text = "";
  let usage: Record<string, unknown> = {};
  for (const line of stream.split("\n")) {
    if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
    const value: unknown = JSON.parse(line.slice(6));
    if (!isRecord(value)) continue;
    if (isRecord(value.usage)) usage = value.usage;
    for (const choice of Array.isArray(value.choices) ? value.choices : []) {
      const delta: unknown = isRecord(choice) ? choice.delta : null;
      if (!isRecord(delta)) continue;
      if (typeof delta.content === "string") text += delta.content;
      for (const call of Array.isArray(delta.tool_calls)
        ? delta.tool_calls
        : [])
        if (
          isRecord(call) &&
          isRecord(call.function) &&
          typeof call.function.name === "string"
        )
          called.push(call.function.name);
    }
  }
  const details = usage.prompt_tokens_details;
  return {
    called,
    text,
    tokens: {
      input: number(usage.prompt_tokens),
      cached: number(isRecord(details) ? details.cached_tokens : 0),
      output: number(usage.completion_tokens),
    },
    costUsd: number(usage.cost),
  };
}

function number(value: unknown): number {
  return typeof value === "number" ? value : 0;
}
