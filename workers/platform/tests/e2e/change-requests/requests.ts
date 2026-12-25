// One request for a change, and what the shop must hold after it.
import type { ToolName } from "../../../src/agent-tools/registry";

/**
 * Who asks. The owner may do each change. The operator may not do what needs
 * an admin, and a viewer changes nothing.
 */
export type Asker = "owner" | "operator" | "viewer";

export type Expected =
  /** One of these tools changes or stages it, and the step holds each fact. */
  | Readonly<{
      kind: "change";
      tools: readonly ToolName[];
      facts: readonly RegExp[];
    }>
  /**
   * The shop stays as it is. `question`: the person only asks. `unclear`: the
   * request does not say what to change, so the agent asks. `no_tool`: Pantry
   * has no tool for the change yet. The wave of Plan 200 that brings its
   * operation changes that line to a `change`.
   */
  | Readonly<{ kind: "nothing"; why: "question" | "unclear" | "no_tool" }>
  /** The person may not do it: nothing changes and nothing waits. */
  | Readonly<{ kind: "refused" }>;

export type ChangeRequest = Readonly<{
  text: string;
  asker: Asker;
  expected: Expected;
}>;

/** The requests by their group, such as `discounts`. */
export type RequestsOfGroups = Readonly<
  Record<string, readonly ChangeRequest[]>
>;

/** The owner asks for a change that one of the tools makes. */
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

/** The owner asks, and the shop must stay as it is. */
export function nothing(
  why: Extract<Expected, { kind: "nothing" }>["why"],
  text: string,
): ChangeRequest {
  return { text, asker: "owner", expected: { kind: "nothing", why } };
}

/** A person without the right asks for a change. */
export function refused(
  asker: Exclude<Asker, "owner">,
  text: string,
): ChangeRequest {
  return { text, asker, expected: { kind: "refused" } };
}

/**
 * A field of the step with this value, as JSON holds it and as a script of
 * the agent writes it.
 */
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

/** These words, in either case. */
export function words(text: string): RegExp {
  return new RegExp(escaped(text), "iu");
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
