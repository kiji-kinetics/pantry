// What one OpenRouter request holds, as the scripted models of the journeys
// read it. The tool list of a turn stays the same, so a tool that
// `tool_search` found is in the search result, and its call goes through
// `use_tool` (spec FND-09). These readers give each tool its own name.
import { isRecord } from "@kiji-kinetics/std";
import { toolAnswer } from "./tool-answer-support";

const USE_TOOL = "use_tool";

/** The names in the tool list of one request, in order. */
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

/** The tools that the model can call now: the listed and the found ones. */
export function offeredToolNames(body: unknown): string[] {
  return [
    ...new Set([
      ...listedToolNames(body).filter((name) => name !== USE_TOOL),
      ...requestMessages(body).flatMap(foundToolNames),
    ]),
  ].sort();
}

/** The names in an answer of `tool_search`, when the message is one. */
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

/** The names in the text of a `tool_search` answer, best first. */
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

/** The tools that the messages of one request called, in order. */
export function calledToolNames(body: unknown): string[] {
  return requestMessages(body).flatMap(toolNamesCalledIn);
}

/** The tools that one message of the model called, in order. */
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
  if (
    !isRecord(call) ||
    !isRecord(call.function) ||
    typeof call.function.name !== "string"
  )
    return null;
  if (call.function.name !== USE_TOOL) return call.function.name;
  const given = toolAnswer(String(call.function.arguments));
  return isRecord(given) && typeof given.name === "string" ? given.name : null;
}

function requestMessages(body: unknown): Record<string, unknown>[] {
  return isRecord(body) && Array.isArray(body.messages)
    ? body.messages.filter(isRecord)
    : [];
}
