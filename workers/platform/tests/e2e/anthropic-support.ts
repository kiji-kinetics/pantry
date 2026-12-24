import { http, HttpResponse, type HttpResponseResolver } from "msw";
import { isRecord } from "@kiji-kinetics/std";

import { textAnswer, type ChatGptAnswer } from "./chatgpt-subscription-support";
import { MODEL_EXIT_EGRESS_HEADER } from "./model-exit-network";
import { network } from "./network";

/**
 * A fake Anthropic Messages API for the organisation's own API key. It only
 * records each request and answers it. Like Anthropic, it refuses a key that
 * it did not issue, and it refuses each request that did not leave through
 * the model exit Worker, as Anthropic refuses a region that it does not
 * serve.
 */
export class FakeAnthropicApi {
  readonly requests: Record<string, unknown>[] = [];
  answer: (request: Record<string, unknown>, index: number) => ChatGptAnswer =
    textAnswer.bind(null, "Done.");
  /** The next this many model requests are refused at the rate limit. */
  rateLimitRefusals = 0;
  refusedRequests = 0;

  /** Optional OAuth bearer token accepted alongside `apiKey`. */
  bearerToken: string | null = null;

  constructor(readonly apiKey: string) {}

  install(): void {
    network.use(
      http.post(
        "https://api.anthropic.com/v1/messages",
        this.respond.bind(this),
      ),
    );
  }

  private async respond({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> {
    if (!request.headers.has(MODEL_EXIT_EGRESS_HEADER))
      return anthropicError(403, "forbidden", "Request not allowed");
    const apiKeyMatches = request.headers.get("x-api-key") === this.apiKey;
    const bearerMatches =
      this.bearerToken !== null &&
      request.headers.get("authorization") === `Bearer ${this.bearerToken}` &&
      request.headers.get("x-api-key") === null;
    if (!apiKeyMatches && !bearerMatches)
      return anthropicError(401, "authentication_error", "invalid x-api-key");
    if (this.rateLimitRefusals > 0) {
      this.rateLimitRefusals -= 1;
      this.refusedRequests += 1;
      return anthropicError(
        429,
        "rate_limit_error",
        "This request would exceed the rate limit for your organization of 50 requests per minute.",
        { "retry-after": "1" },
      );
    }
    const body: unknown = await request.json();
    if (!isRecord(body)) throw new Error("Messages request body is invalid");
    const index = this.requests.push(body) - 1;
    return new HttpResponse(
      answerEvents(
        `msg_e2e_${String(index + 1)}`,
        body.model,
        this.answer(body, index),
      )
        .map(
          (event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
        )
        .join(""),
      { headers: { "content-type": "text/event-stream" } },
    );
  }
}

/** The output of the last tool call that a request holds, or null. */
export function anthropicToolOutput(
  body: Record<string, unknown>,
): string | null {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  for (const message of messages.toReversed()) {
    if (!isRecord(message) || !Array.isArray(message.content)) continue;
    for (const block of message.content.toReversed())
      if (isRecord(block) && block.type === "tool_result")
        return JSON.stringify(block.content);
  }
  return null;
}

/**
 * The effort of the turn that a request asks for. A Claude 5.5 request
 * marks the effort of each turn with a system message; the last marker
 * applies to the answer.
 */
export function anthropicTurnEffort(
  body: Record<string, unknown> | undefined,
): unknown {
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const marker: unknown = messages.findLast(
    (message: unknown) =>
      isRecord(message) &&
      message.role === "system" &&
      isRecord(message.output_config),
  );
  return isRecord(marker) && isRecord(marker.output_config)
    ? marker.output_config.effort
    : null;
}

/** The events of one streamed answer, as the Messages API sends them. */
function answerEvents(id: string, model: unknown, answer: ChatGptAnswer) {
  const call = answer.kind === "tool_call";
  return [
    {
      type: "message_start",
      message: {
        id,
        type: "message",
        role: "assistant",
        model,
        content: [],
        stop_reason: null,
        usage: { input_tokens: 12, output_tokens: 0 },
      },
    },
    {
      type: "content_block_start",
      index: 0,
      content_block: call
        ? { type: "tool_use", id: answer.callId, name: answer.name, input: {} }
        : { type: "text", text: "" },
    },
    {
      type: "content_block_delta",
      index: 0,
      delta: call
        ? {
            type: "input_json_delta",
            partial_json: JSON.stringify(answer.arguments),
          }
        : { type: "text_delta", text: answer.text },
    },
    { type: "content_block_stop", index: 0 },
    {
      type: "message_delta",
      delta: {
        stop_reason: call ? "tool_use" : "end_turn",
        stop_sequence: null,
      },
      usage: { output_tokens: 3 },
    },
    { type: "message_stop" },
  ];
}

function anthropicError(
  status: number,
  type: string,
  message: string,
  headers: Record<string, string> = {},
): Response {
  return HttpResponse.json(
    { type: "error", error: { type, message }, request_id: "req_e2e_refusal" },
    { status, headers },
  );
}
