import { assertNever } from "@kiji-kinetics/std";
import type { TSchema } from "typebox";
import type { ToolRegistry } from "@kiji-kinetics/agent-tools/catalog/tool-registry";

type ToolRerun = "any_caller" | "script" | "none";

export type ToolCaller = "model" | "script";

function toolRerun(registry: ToolRegistry, name: string): ToolRerun {
  const registered = registry.find(name);
  if (registered !== undefined) return registered.rerun.kind;
  return RERUN_BY_ANY_CALLER.has(name) ? "any_caller" : "none";
}

function piToolReplay(registry: ToolRegistry, name: string): "safe" | "unsafe" {
  return toolRerun(registry, name) === "none" ? "unsafe" : "safe";
}

export type PiToolRules = Readonly<{
  replay: "safe" | "unsafe";
  modelOnly: boolean;
  structuredOutput: TSchema | undefined;
  search: string | null;
  /** Words for the tool search that do not defer the tool. */
  words: string | null;
}>;

export function piToolRules(registry: ToolRegistry, name: string): PiToolRules {
  const registered = registry.find(name);
  return {
    replay: piToolReplay(registry, name),
    modelOnly: registered?.modelOnly === true,
    structuredOutput: registered?.structuredOutput,
    search:
      registered?.search === undefined
        ? null
        : Object.values(registered.search).join(" "),
    words:
      registered?.words === undefined
        ? null
        : Object.values(registered.words).join(" "),
  };
}

export function mayRerunToolCall(
  registry: ToolRegistry,
  name: string,
  caller: ToolCaller,
): boolean {
  const rerun = toolRerun(registry, name);
  switch (rerun) {
    case "any_caller":
      return true;
    case "script":
      return caller === "script";
    case "none":
      return false;
    default:
      return assertNever(rerun);
  }
}

const RERUN_BY_ANY_CALLER = new Set([
  "tool_search",
  "codemode",
  "request_permission",
]);
