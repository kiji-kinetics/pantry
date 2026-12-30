import type { AnyRegisteredTool } from "../define-tool";

export type ToolRegistry = {
  readonly tools: readonly AnyRegisteredTool[];
  readonly find: (name: string) => AnyRegisteredTool | undefined;
};

export function createToolRegistry(
  tools: readonly AnyRegisteredTool[],
): ToolRegistry {
  const byName = new Map<string, AnyRegisteredTool>();
  for (const tool of tools) {
    if (byName.has(tool.name)) {
      throw new Error(`${tool.name} is registered twice`);
    }
    byName.set(tool.name, tool);
  }
  return { tools, find: (name) => byName.get(name) };
}

export type ToolServiceSet = Readonly<Record<string, object | undefined>>;

export function toolHandler(tool: AnyRegisteredTool, services: ToolServiceSet) {
  return tool.handler((services[tool.family] ?? {}) as never);
}

export function toolPrepare(tool: AnyRegisteredTool, services: ToolServiceSet) {
  return tool.prepare?.((services[tool.family] ?? {}) as never);
}

export function toolAvailable(
  tool: AnyRegisteredTool,
  services: ToolServiceSet,
): boolean {
  return (
    (tool.prepare === undefined
      ? toolHandler(tool, services)
      : toolPrepare(tool, services)) !== undefined
  );
}
