import type React from "react";

import type {
  AgentConfigurationProposal,
  AgentDefinition,
  AgentInstallation,
  AgentOperationCommand,
  AgentOperationFormContext,
  AgentOperationKind,
  AgentOperationsSnapshot,
  CueBinding,
  OperationalArea,
  ScheduleBinding,
} from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import type { Skill } from "@kiji-kinetics/control-api";
import type { AgentSkillRef } from "@kiji-kinetics/control-api";

export type AgentOperationMutationState =
  | { readonly kind: "idle" }
  | {
      readonly kind: "submitting";
      readonly formKey: string;
      readonly operation: AgentOperationKind;
    }
  | {
      readonly kind: "succeeded";
      readonly formKey: string;
      readonly message: string;
    }
  | {
      readonly kind: "failed";
      readonly formKey: string;
      readonly operation: AgentOperationKind;
      readonly message: string;
      readonly conflict: boolean;
    };

export type AgentOperationSubmitter = (
  formKey: string,
  kind: AgentOperationKind,
  event: React.FormEvent<HTMLFormElement>,
  context?: AgentOperationFormContext,
) => Promise<boolean>;

export type AgentOperationStep = {
  readonly kind: AgentOperationKind;
  readonly build: (
    current: AgentOperationsSnapshot,
    initial: AgentOperationsSnapshot,
  ) => AgentOperationCommand | null;
};

export type AgentOperationRunner = (
  formKey: string,
  successMessage: string,
  snapshot: AgentOperationsSnapshot,
  steps: readonly AgentOperationStep[],
  form: HTMLFormElement | null,
) => Promise<boolean>;

/** The area a workspace gets when it has none. An agent is active in one. */
const DEFAULT_AREA = {
  name: "General",
  purpose: "Work that agents do for this workspace.",
} as const;

/**
 * Makes an agent active: in the workspace's first area, with the tools that
 * its definition asks for. A workspace with no area gets one first. `find`
 * names the agent in the snapshot of the moment, so that the steps can
 * follow the step that creates it.
 */
export function activateAgentSteps(
  find: (
    current: AgentOperationsSnapshot,
    initial: AgentOperationsSnapshot,
  ) => AgentDefinition | null,
): readonly AgentOperationStep[] {
  return [
    {
      kind: "create_area",
      build: (current) =>
        current.areas.some(areaIsActive)
          ? null
          : { kind: "create_area", ...DEFAULT_AREA },
    },
    {
      kind: "install_agent",
      build: (current, initial) => {
        const definition = find(current, initial);
        const area = current.areas.find(areaIsActive);
        if (definition === null || area === undefined) return null;
        return {
          kind: "install_agent",
          agentDefinitionId: definition.agentDefinitionId,
          definitionRevision: definition.currentRevision.revision,
          areaId: area.areaId,
          responsibility: definition.purpose,
          scopeIds: [],
          policyRevision: 1,
          grantedCapabilities: definition.currentRevision.requestedCapabilities,
        };
      },
    },
  ];
}

function areaIsActive(area: AgentOperationsSnapshot["areas"][number]): boolean {
  return area.lifecycle === "active";
}

export function installationsForDefinition(
  snapshot: AgentOperationsSnapshot,
  agentDefinitionId: string,
): readonly AgentInstallation[] {
  return snapshot.installations.filter(
    (installation) => installation.agentDefinitionId === agentDefinitionId,
  );
}

export function activeInstallationsForDefinition(
  snapshot: AgentOperationsSnapshot,
  agentDefinitionId: string,
): readonly AgentInstallation[] {
  return installationsForDefinition(snapshot, agentDefinitionId).filter(
    (installation) => installation.lifecycle === "active",
  );
}

export function areaById(
  snapshot: AgentOperationsSnapshot,
  areaId: string,
): OperationalArea | null {
  return snapshot.areas.find((area) => area.areaId === areaId) ?? null;
}

export function skillById(
  snapshot: AgentOperationsSnapshot,
  skillId: string,
): Skill | null {
  return snapshot.skills.find((skill) => skill.skillId === skillId) ?? null;
}

export function definitionById(
  snapshot: AgentOperationsSnapshot,
  agentDefinitionId: string,
): AgentDefinition | null {
  return (
    snapshot.definitions.find(
      (definition) => definition.agentDefinitionId === agentDefinitionId,
    ) ?? null
  );
}

/**
 * The skills this agent runs. A definition revision owns its complete skill
 * set, so publication is the only place attachments change.
 */
export function attachedSkillRefs(
  definition: AgentDefinition,
): readonly AgentSkillRef[] {
  return definition.currentRevision.skillRefs;
}

export function agentCueBindings(
  snapshot: AgentOperationsSnapshot,
  agentDefinitionId: string,
): readonly CueBinding[] {
  const installationIds = installationIdSet(snapshot, agentDefinitionId);
  return snapshot.cueBindings.filter((binding) =>
    installationIds.has(binding.installationId),
  );
}

export function agentScheduleBindings(
  snapshot: AgentOperationsSnapshot,
  agentDefinitionId: string,
): readonly ScheduleBinding[] {
  const installationIds = installationIdSet(snapshot, agentDefinitionId);
  return snapshot.scheduleBindings.filter((binding) =>
    installationIds.has(binding.installationId),
  );
}

function installationIdSet(
  snapshot: AgentOperationsSnapshot,
  agentDefinitionId: string,
): ReadonlySet<string> {
  return new Set(
    installationsForDefinition(snapshot, agentDefinitionId).map(
      (installation) => installation.installationId,
    ),
  );
}

export function openProposalsForDefinition(
  snapshot: AgentOperationsSnapshot,
  definition: AgentDefinition,
): readonly AgentConfigurationProposal[] {
  const installationIds = installationIdSet(
    snapshot,
    definition.agentDefinitionId,
  );
  return snapshot.configurationProposals.filter(
    (proposal) =>
      proposal.status === "open" &&
      ((proposal.targetKind === "agent_instructions" &&
        proposal.targetId === definition.agentDefinitionId) ||
        installationIds.has(proposal.installationId)),
  );
}

export function readFormText(values: FormData, name: string): string | null {
  const value = values.get(name);
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length === 0 ? null : normalized;
}

export function readFormList(
  values: FormData,
  name: string,
): readonly string[] {
  return values
    .getAll(name)
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

export function runAsync(operation: () => Promise<void>): void {
  void operation();
}
