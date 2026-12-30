import type { ModelContextBundle } from "../context/assembly";

const ENCODER = new TextEncoder();

export const MEMORY_LIMITATION_NOTICE =
  "Some accepted organizational memory could not be loaded for this request. " +
  "Establish any fact it might cover from current records, or ask for review, before acting on it.";

export const MEMORY_HEADING =
  "Accepted organizational memory (reviewed facts and preferences):";

type MemoryRef = Readonly<{ memoryId: string; revision: number }>;

type RenderedModelContext = Readonly<{
  text: string;
  memory: readonly MemoryRef[];
  memoryOmittedForBytes: boolean;
}>;

export function modelContextPrompt(
  context: ModelContextBundle,
  instruction: string,
  maxEncodedBytes: number,
): string {
  return renderModelContext(context, instruction, maxEncodedBytes).text;
}

export function renderModelContext(
  context: ModelContextBundle,
  instruction: string,
  maxEncodedBytes: number,
  options: Readonly<{ memoryReferences?: boolean }> = {},
): RenderedModelContext {
  const fits = (
    memory: readonly string[],
    limited: boolean,
    excerpts: readonly string[],
  ): boolean =>
    ENCODER.encode(
      JSON.stringify(composePrompt(memory, limited, excerpts, instruction)),
    ).byteLength <= maxEncodedBytes;
  const memory: string[] = [];
  const rendered: MemoryRef[] = [];
  let memoryOmittedForBytes = false;
  for (const item of context.items) {
    if (item.provenance.kind !== "memory") continue;
    const line =
      options.memoryReferences === true
        ? `- [memory:${item.provenance.memoryId}] ${item.boundedExcerpt}`
        : `- ${item.boundedExcerpt}`;
    if (memoryOmittedForBytes || !fits([...memory, line], true, [])) {
      memoryOmittedForBytes = true;
      continue;
    }
    memory.push(line);
    rendered.push({
      memoryId: item.provenance.memoryId,
      revision: item.provenance.revision,
    });
  }
  const limited =
    context.memoryLimitation !== undefined || memoryOmittedForBytes;
  const excerpts: string[] = [];
  for (const item of context.items) {
    if (item.provenance.kind === "memory") continue;
    const excerpt = readModelContextExcerpt(item);
    if (!fits(memory, limited, [...excerpts, excerpt])) break;
    excerpts.push(excerpt);
  }
  return {
    text: composePrompt(memory, limited, excerpts, instruction),
    memory: rendered,
    memoryOmittedForBytes,
  };
}

function composePrompt(
  memory: readonly string[],
  memoryLimited: boolean,
  excerpts: readonly string[],
  instruction: string,
): string {
  if (memory.length === 0 && !memoryLimited && excerpts.length === 0)
    return instruction;
  const sections: string[] = [];
  if (memory.length > 0) sections.push(MEMORY_HEADING, ...memory);
  if (memoryLimited) sections.push(MEMORY_LIMITATION_NOTICE);
  if (excerpts.length > 0) {
    if (sections.length > 0) sections.push("");
    sections.push(
      "Accepted organizational context (bounded selection):",
      ...excerpts,
    );
  }
  return [...sections, "", "Current request:", instruction].join("\n");
}

function readModelContextExcerpt(
  item: ModelContextBundle["items"][number],
): string {
  switch (item.provenance.kind) {
    case "memory":
    case "native_chat_input":
    case "project_context":
    case "case_entry":
      return `- ${item.boundedExcerpt}`;
    case "integration_file":
      return `- [${item.provenance.displayName}](${item.provenance.deepLink}) (${item.provenance.displayPath}): ${item.boundedExcerpt}`;
  }
}
