import type {
  AgentDefinition,
  AgentInstallation,
  AgentOperationsSnapshot,
} from "@kiji-kinetics/agent/data/agent-operations";

export type ChannelAgent = Readonly<{
  definition: AgentDefinition;
  installation: AgentInstallation | null;
}>;

export function channelAgents({
  definitions,
  installations,
}: AgentOperationsSnapshot): readonly ChannelAgent[] {
  const active = definitions.filter(({ lifecycle }) => lifecycle === "active");
  const atWork = installations
    .filter(({ lifecycle }) => lifecycle === "active")
    .flatMap((installation) =>
      active
        .filter(
          ({ agentDefinitionId }) =>
            agentDefinitionId === installation.agentDefinitionId,
        )
        .map((definition) => ({ definition, installation })),
    );
  const idle = active
    .filter(
      (definition) => !atWork.some((agent) => agent.definition === definition),
    )
    .map((definition) => ({ definition, installation: null }));
  return [...atWork, ...idle];
}

export function chosenChannelAgent(
  agents: readonly ChannelAgent[],
  given: string,
): ChannelAgent | null {
  const byId = agents.find(
    ({ definition, installation }) =>
      installation?.installationId === given ||
      definition.agentDefinitionId === given,
  );
  if (byId !== undefined) return byId;
  const name = comparable(given);
  const named = agents.filter(
    ({ definition }) => comparable(definition.displayName) === name,
  );
  return new Set(named.map(({ definition }) => definition)).size === 1
    ? (named[0] ?? null)
    : null;
}

function comparable(name: string): string {
  return name.normalize("NFKC").trim().toLowerCase();
}
