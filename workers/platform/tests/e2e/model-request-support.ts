import { isRecord } from "@kiji-kinetics/std";
import { toolAnswer } from "./tool-answer-support";

const USE_TOOL = "use_tool";

export function listedToolNames(body: unknown): string[] {
  if (!isRecord(body) || !Array.isArray(body.tools)) return [];
  return body.tools.flatMap((tool: unknown) =>
    isRecord(tool) &&
    isRecord(tool.function) &&
    typeof tool.function.name === "string"
      ? [tool.function.name]
      : [],
  );
}

export function offeredToolNames(body: unknown): string[] {
  return [
    ...new Set([
      ...listedToolNames(body).filter((name) => name !== USE_TOOL),
      ...requestMessages(body).flatMap(foundToolNames),
    ]),
  ].sort();
}

function foundToolNames(message: Record<string, unknown>): string[] {
  if (message.role !== "tool") return [];
  const { content } = message;
  const texts: unknown[] = Array.isArray(content)
    ? content.map((part: unknown) => (isRecord(part) ? part.text : null))
    : [content];
  return texts.flatMap((text) =>
    typeof text === "string" ? foundTools(text) : [],
  );
}

export function foundTools(raw: string): string[] {
  const answer = toolAnswer(raw);
  if (
    !isRecord(answer) ||
    typeof answer.next !== "string" ||
    !Array.isArray(answer.tools)
  )
    return [];
  return answer.tools.flatMap((tool: unknown) =>
    isRecord(tool) && typeof tool.name === "string" ? [tool.name] : [],
  );
}

export function calledToolNames(body: unknown): string[] {
  return requestMessages(body).flatMap(toolNamesCalledIn);
}

export function newestCalls(body: unknown): readonly CalledTool[] {
  const messages = requestMessages(body);
  const answered = messages.findLastIndex(({ role }) => role === "tool");
  const asked = messages
    .slice(0, answered + 1)
    .findLast(({ role }) => role === "assistant");
  return asked === undefined || !Array.isArray(asked.tool_calls)
    ? []
    : asked.tool_calls.flatMap((call: unknown) => calledTool(call) ?? []);
}

export function toolNamesCalledIn(message: unknown): string[] {
  if (
    !isRecord(message) ||
    message.role !== "assistant" ||
    !Array.isArray(message.tool_calls)
  )
    return [];
  return message.tool_calls.flatMap((call: unknown) => {
    const name = calledToolName(call);
    return name === null ? [] : [name];
  });
}

export function calledToolName(call: unknown): string | null {
  return calledTool(call)?.name ?? null;
}

export type CalledTool = Readonly<{ name: string; input: string }>;

export function calledTool(call: unknown): CalledTool | null {
  if (
    !isRecord(call) ||
    !isRecord(call.function) ||
    typeof call.function.name !== "string"
  )
    return null;
  const given = String(call.function.arguments);
  if (call.function.name !== USE_TOOL)
    return { name: call.function.name, input: given };
  const wrapped = toolAnswer(given);
  if (!isRecord(wrapped) || typeof wrapped.name !== "string") return null;
  const { parameters } = wrapped;
  return {
    name: wrapped.name,
    input:
      typeof parameters === "string"
        ? parameters
        : JSON.stringify(parameters ?? {}),
  };
}

function requestMessages(body: unknown): Record<string, unknown>[] {
  return isRecord(body) && Array.isArray(body.messages)
    ? body.messages.filter(isRecord)
    : [];
}
