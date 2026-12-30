import type { ToolName } from "../../../src/agent-tools/registry";

export type Asker = "owner" | "operator" | "viewer";

export type Expected =
  | Readonly<{
      kind: "change";
      tools: readonly ToolName[];
      facts: readonly RegExp[];
    }>
  | Readonly<{ kind: "nothing"; why: "question" | "unclear" | "no_tool" }>
  | Readonly<{ kind: "refused" }>;

export type ChangeRequest = Readonly<{
  text: string;
  asker: Asker;
  expected: Expected;
}>;

export type RequestsOfGroups = Readonly<
  Record<string, readonly ChangeRequest[]>
>;

export function change(
  text: string,
  tools: ToolName | readonly ToolName[],
  ...facts: readonly RegExp[]
): ChangeRequest {
  return {
    text,
    asker: "owner",
    expected: {
      kind: "change",
      tools: typeof tools === "string" ? [tools] : tools,
      facts,
    },
  };
}

export function nothing(
  why: Extract<Expected, { kind: "nothing" }>["why"],
  text: string,
): ChangeRequest {
  return { text, asker: "owner", expected: { kind: "nothing", why } };
}

export function refused(
  asker: Exclude<Asker, "owner">,
  text: string,
): ChangeRequest {
  return { text, asker, expected: { kind: "refused" } };
}

export function field(
  name: string,
  value: string | number | boolean | null,
): RegExp {
  const given =
    typeof value === "string"
      ? `["'\`]${escaped(value)}["'\`]`
      : `${String(value)}(?![\\w.])`;
  return new RegExp(`\\b${name}["']?\\s*:\\s*${given}`, "u");
}

export function words(text: string): RegExp {
  return new RegExp(escaped(text), "iu");
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
