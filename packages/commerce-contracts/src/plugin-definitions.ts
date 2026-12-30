import type { PluginDefinition } from "./records/plugins.ts";

const PLUGIN_ID = /^[a-z0-9_]{2,64}$/u;

function pluginProblems(plugin: PluginDefinition): string[] {
  const id = plugin.pluginId;
  const problems: string[] = [];
  if (!PLUGIN_ID.test(id))
    problems.push(`${id}: the identifier is not lower snake case`);
  if (plugin.version === 0) problems.push(`${id}: versions start at 1`);
  if (plugin.title.trim() === "" || plugin.purpose.trim() === "")
    problems.push(`${id}: the title and purpose must not be empty`);
  if (plugin.requirements.dependsOn.includes(id))
    problems.push(`${id}: a plugin cannot depend on itself`);
  return problems;
}

export function pluginSetProblems(
  plugins: readonly PluginDefinition[],
): string[] {
  const problems = plugins.flatMap(pluginProblems);
  const ids = new Set<string>();
  const routes = new Map<string, string>();
  for (const plugin of plugins) {
    if (ids.has(plugin.pluginId))
      problems.push(`${plugin.pluginId}: the identifier is used twice`);
    ids.add(plugin.pluginId);
    for (const route of plugin.contributions.routes) {
      const owner = routes.get(route);
      if (owner !== undefined)
        problems.push(
          `${route}: owned by both ${owner} and ${plugin.pluginId}`,
        );
      routes.set(route, plugin.pluginId);
    }
  }
  for (const plugin of plugins) {
    for (const dependency of plugin.requirements.dependsOn)
      if (!ids.has(dependency))
        problems.push(
          `${plugin.pluginId}: depends on ${dependency}, which does not exist`,
        );
    const pending = [...plugin.requirements.dependsOn];
    const visited = new Set<string>();
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      if (next === plugin.pluginId) {
        problems.push(`${plugin.pluginId}: its dependencies are circular`);
        break;
      }
      if (visited.has(next)) continue;
      visited.add(next);
      const found = plugins.find((candidate) => candidate.pluginId === next);
      if (found !== undefined) pending.push(...found.requirements.dependsOn);
    }
  }
  return problems;
}
