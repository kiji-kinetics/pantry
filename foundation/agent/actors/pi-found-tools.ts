import type {
  Api,
  AssistantMessage,
  Message,
  Model,
  Tool,
  ToolCall,
  TranscriptContext,
} from "@earendil-works/pi-ai";
import {
  declarationsEqual,
  getCurrentTools,
  getDeclaredTools,
  normalizeContext,
} from "@earendil-works/pi-ai/utils/transcript";
import { Type } from "typebox";
import { isRecord, parseJsonOrNull } from "@kiji-kinetics/std";
import type { HarnessToolDefinition } from "./embedded-harness";

/**
 * How a tool that `tool_search` found reaches the model (spec FND-09).
 *
 * A provider keeps the start of a request in its prompt cache and charges a
 * small part of the price for it. The tool list is at the start.
 *
 * - `declared`: the provider takes a new tool at its place in the
 *   conversation, so the start does not change. The model calls the tool by
 *   its own name.
 * - `described`: the provider takes tools only in the list. A longer list
 *   would lose the cache of the whole conversation, so the list stays as the
 *   turn started it. The search result holds the definition, and the model
 *   calls the tool through `use_tool`. Pantry turns that call into a call of
 *   the tool itself: authority, history and activity do not know `use_tool`.
 */
export type FoundToolDelivery = "declared" | "described";

export const TOOL_SEARCH_NAME = "tool_search";

const USE_TOOL = {
  name: "use_tool",
  description:
    "Calls a tool that tool_search found: name is its name, and parameters are its arguments, in the form that the search result states. A found tool is ready: call it like a listed tool. A codemode script calls a found tool by its own name.",
  parameters: Type.Object({
    name: Type.String({ description: "The name of the found tool." }),
    parameters: Type.Object(
      {},
      {
        additionalProperties: true,
        description: "The arguments of the found tool.",
      },
    ),
  }),
} as const satisfies Tool;

/** Where a call through `use_tool` holds the arguments of the found tool. */
const FOUND_ARGUMENTS = "parameters";

export function foundToolDelivery({ compat }: Model<Api>): FoundToolDelivery {
  const inPlace =
    compat !== undefined &&
    (("supportsAdditionalTools" in compat &&
      compat.supportsAdditionalTools === true) ||
      ("supportsMidConvoToolChanges" in compat &&
        compat.supportsMidConvoToolChanges === true) ||
      ("supportsMidConvoToolAdditions" in compat &&
        compat.supportsMidConvoToolAdditions === true));
  return inPlace ? "declared" : "described";
}

/**
 * The answer of `tool_search`. A definition goes to the model once: here, or
 * in the tool list. A tool that the conversation `holds` already gets one
 * line.
 */
export function foundToolsText(
  matches: readonly HarnessToolDefinition[],
  delivery: FoundToolDelivery,
  holds: ReadonlySet<string>,
): string {
  const tools = matches.map(({ name, description, parameters }) =>
    delivery === "declared" || holds.has(name)
      ? { name, description: firstSentence(description) }
      : { name, description, parameters },
  );
  const next =
    matches.length === 0
      ? "No tool matches these words. Search with other words."
      : `These tools are ready. Call the one that fits now${delivery === "described" ? `, through ${USE_TOOL.name}` : ""}. Search again only if none of them answers the request.`;
  return JSON.stringify({ next, tools });
}

function firstSentence(description: string): string {
  return description.split(/(?<=[.。])\s/u, 1)[0] ?? description;
}

/**
 * The tools whose current definition an earlier search of this conversation
 * gave to the model. They need no place in the tool list, and no new search.
 */
export function describedTools<Declared extends Tool>(
  messages: readonly Message[],
  tools: readonly Declared[],
): Declared[] {
  const described = new Map<string, Tool>();
  for (const message of messages) {
    if (message.role !== "toolResult" || message.toolName !== TOOL_SEARCH_NAME)
      continue;
    for (const part of message.content)
      if (part.type === "text")
        for (const tool of describedIn(part.text))
          described.set(tool.name, tool);
  }
  return tools.filter((tool) => {
    const known = described.get(tool.name);
    return known !== undefined && declarationsEqual(known, tool);
  });
}

function describedIn(text: string): Tool[] {
  const answer = parseJsonOrNull(text);
  if (!isRecord(answer) || !Array.isArray(answer.tools)) return [];
  return answer.tools.flatMap((tool: unknown) =>
    isRecord(tool) &&
    typeof tool.name === "string" &&
    typeof tool.description === "string" &&
    isRecord(tool.parameters)
      ? [
          {
            name: tool.name,
            description: tool.description,
            parameters: Type.Unsafe(tool.parameters),
          },
        ]
      : [],
  );
}

/**
 * The transcript with a tool list that stays the same while the turn runs:
 * the tools that the turn `started` with, and `use_tool`. A started tool that
 * the turn removed stays in the list, and Pi refuses its call. A later tool
 * joins the list only when no search result describes it, for example after a
 * compaction.
 */
export function withFixedToolList(
  context: TranscriptContext,
  started: ReadonlySet<string>,
): TranscriptContext {
  const current = getCurrentTools(context.messages);
  if (!current.some(({ name }) => name === TOOL_SEARCH_NAME)) return context;
  // A call of `use_tool` that names no tool stays as the model wrote it.
  const listed = new Set([...started, USE_TOOL.name]);
  const described = new Set(
    describedTools(context.messages, current).map(({ name }) => name),
  );
  for (const { name } of current) if (!described.has(name)) listed.add(name);
  const tools: Tool[] = [
    ...getDeclaredTools(context.messages).filter(({ name }) =>
      listed.has(name),
    ),
    USE_TOOL,
  ];
  const first = context.messages.findIndex(
    (message) => message.role === "system" && message.toolsAdded !== undefined,
  );
  return normalizeContext({
    messages: context.messages.map((message, index): Message => {
      switch (message.role) {
        case "system":
          return {
            ...message,
            toolsAdded: index === first ? tools : [],
            toolsRemoved: [],
          };
        case "assistant":
          return {
            ...message,
            content: message.content.map((block) =>
              block.type === "toolCall" && !listed.has(block.name)
                ? {
                    ...block,
                    name: USE_TOOL.name,
                    arguments: {
                      name: block.name,
                      [FOUND_ARGUMENTS]: block.arguments,
                    },
                  }
                : block,
            ),
          };
        case "toolResult":
          return listed.has(message.toolName)
            ? message
            : { ...message, toolName: USE_TOOL.name };
        default:
          return message;
      }
    }),
  });
}

/** Turns each call through `use_tool` into a call of the found tool. */
export function nameFoundCalls(message: AssistantMessage): void {
  for (const block of message.content)
    if (block.type === "toolCall") nameFoundCall(block);
}

export function nameFoundCall(call: ToolCall): void {
  const { name } = call.arguments;
  if (!isFoundToolCall(call) || typeof name !== "string") return;
  const given = call.arguments[FOUND_ARGUMENTS];
  // Some models write an open object as JSON text.
  const read = typeof given === "string" ? parseJsonOrNull(given) : given;
  call.name = name;
  call.arguments = isJsonObject(read) ? read : {};
}

/** Whether the model calls a found tool through `use_tool`. */
export function isFoundToolCall({ name }: Pick<ToolCall, "name">): boolean {
  return name === USE_TOOL.name;
}

function isJsonObject(value: unknown): value is ToolCall["arguments"] {
  return isRecord(value);
}

/**
 * Where one part of the arguments of a streamed call belongs: to the name of
 * the found tool, or to a field of its arguments. A listed tool has its
 * fields at the top.
 */
export function streamedArgument(
  call: Pick<ToolCall, "name">,
  path: readonly (string | number)[],
): { kind: "tool_name" } | { kind: "field"; key: string } | null {
  if (!isFoundToolCall(call)) return field(path);
  if (path.length === 1 && path[0] === "name") return { kind: "tool_name" };
  return path[0] === FOUND_ARGUMENTS ? field(path.slice(1)) : null;
}

function field(path: readonly (string | number)[]) {
  const key = path[0];
  return path.length === 1 && typeof key === "string"
    ? { kind: "field" as const, key }
    : null;
}
