import type { Message, TranscriptContext } from "@earendil-works/pi-ai";
import { normalizeContext } from "@earendil-works/pi-ai/utils/transcript";

export const CHARACTERS_PER_TOKEN = 4;
const REQUESTS_KEPT_FOR_REPORT = 2.2;

type SpentLimit = "tool_calls" | "tokens";

const REPORT_TEXT =
  "Write your report for the person now, in their language: what you changed, what waits for their yes, what you did not do, and what you could not check. State only results that a tool gave you. If a step is left, say that this request reached its limit and that an owner or admin can raise the limit under Access in the Portal.";

const REPORT_NOTE: Record<SpentLimit, string> = {
  tool_calls: `This request used its budget of tool calls, so you can call no tool now. ${REPORT_TEXT}`,
  tokens: `This request is near the end of its AI token budget, so you can call no tool now. ${REPORT_TEXT}`,
};

export function requestTokens(
  { messages }: Pick<TranscriptContext, "messages">,
  measured: number | null,
): number {
  const added =
    measured === null
      ? messages
      : messages.slice(
          messages.findLastIndex(({ role }) => role === "assistant") + 1,
        );
  return (
    (measured ?? 0) +
    Math.ceil(
      JSON.stringify(added, withoutFileData).length / CHARACTERS_PER_TOKEN,
    )
  );
}

function withoutFileData(key: string, value: unknown): unknown {
  return key === "data" && typeof value === "string" ? "" : value;
}

export function spentLimit(
  left: Readonly<{ toolCalls: number; tokens: number }>,
  requestSize: number,
): SpentLimit | null {
  if (left.toolCalls <= 0) return "tool_calls";
  return left.tokens < requestSize * REQUESTS_KEPT_FOR_REPORT ? "tokens" : null;
}

export function answersTool({ messages }: TranscriptContext): boolean {
  return messages[lastSpoken(messages)]?.role === "toolResult";
}

export function withReportNote(
  context: TranscriptContext,
  limit: SpentLimit,
): TranscriptContext {
  const noted = lastSpoken(context.messages);
  return normalizeContext({
    messages: context.messages.map((message, index) =>
      index === noted ? withText(message, REPORT_NOTE[limit]) : message,
    ),
  });
}

function lastSpoken(messages: readonly Message[]): number {
  return messages.findLastIndex(({ role }) => role !== "system");
}

function withText(message: Message, text: string): Message {
  const note = { type: "text", text } as const;
  switch (message.role) {
    case "toolResult":
      return { ...message, content: [...message.content, note] };
    case "user":
      return {
        ...message,
        content:
          typeof message.content === "string"
            ? [{ type: "text", text: message.content }, note]
            : [...message.content, note],
      };
    default:
      return message;
  }
}
