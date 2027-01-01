import type {
  AgentChange,
  AgentOperationCommand,
  AgentOperationsSnapshot,
} from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import { activeInstallationsForDefinition } from "@kiji-kinetics/area-organisation-contract/ui/pages/agent-console-shared";
import type { AgentSkillRef, ScheduleSpec } from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";

const EVERY = { hourly: "hour", daily: "day", weekly: "week" } as const;

export function agentChangeOf(
  command: AgentOperationCommand,
  snapshot: AgentOperationsSnapshot,
): AgentChange {
  switch (command.kind) {
    case "create_area":
      return {
        operation: "agent_area.create",
        input: { name: command.name, purpose: command.purpose },
      };
    case "publish_responsibility_scope":
      return {
        operation: "agent_area.scope_add",
        input: { area: command.areaId, ...scopeRecords(command.scope) },
      };
    case "create_skill":
      return {
        operation: "agent_skill.create",
        input: {
          title: command.title,
          text: command.markdownBody,
          sensitive: command.sensitivity === "sensitive",
        },
      };
    case "publish_skill_revision":
      return {
        operation: "agent_skill.change",
        input: {
          skill: command.skillId,
          text: command.markdownBody,
          version: command.expectedRevision,
        },
      };
    case "bind_skill":
      return {
        operation: "agent_skill.attach",
        input: { area: command.targetId, skill: command.skillId },
      };
    case "create_agent_definition":
      return {
        operation: "agent.create",
        input: {
          name: command.displayName,
          role: command.role,
          purpose: command.purpose,
          instructions: command.instructions,
          skills: command.skillRefs.map(skillVersion),
          permissions: command.requestedCapabilities,
        },
      };
    case "publish_agent_definition_revision":
      return versionChange(command, snapshot);
    case "install_agent":
      return start(command, snapshot);
    case "activate_agent_definition_revision":
      return {
        operation: "agent.version_use",
        input: {
          agent: command.installationId,
          version: command.definitionRevision,
        },
      };
    case "configure_installation_governance":
      return {
        operation: "agent.budget_set",
        input: {
          agent: command.installationId,
          tokens: command.maxSessionBudgetTokens,
        },
      };
    case "dispatch_manual_run":
      return {
        operation: "agent.run_now",
        input: {
          agent: command.installationId,
          task: command.instructionBody,
        },
      };
    case "configure_cue_binding":
      return {
        operation: "agent_cue.set",
        input: {
          agent: command.installationId,
          area: command.areaId,
          event: command.cueEventType,
          on: command.enabled,
          task: command.instructionBody ?? "",
        },
      };
    case "configure_schedule_binding":
      return {
        operation: "agent_schedule.set",
        input: {
          agent: command.installationId,
          area: command.areaId,
          ...scheduleTime(command.spec),
          on: command.enabled,
          task: command.instructionBody ?? "",
        },
      };
    case "update_cue_binding": {
      const binding = bindingOf(snapshot.cueBindings, command.bindingId);
      return {
        operation: "agent_cue.set",
        input: {
          agent: binding.installationId,
          area: binding.areaId,
          event: binding.cueEventType,
          on: command.enabled,
          task: command.instructionBody ?? "",
          version: command.expectedRevision,
        },
      };
    }
    case "update_schedule_binding": {
      const binding = bindingOf(snapshot.scheduleBindings, command.bindingId);
      return {
        operation: "agent_schedule.set",
        input: {
          agent: binding.installationId,
          area: binding.areaId,
          ...scheduleTime(binding.spec),
          on: command.enabled,
          task: command.instructionBody ?? "",
          version: command.expectedRevision,
        },
      };
    }
    case "accept_configuration_proposal":
      return {
        operation: "agent_proposal.accept",
        input: { proposalId: command.proposalId },
      };
    case "dismiss_configuration_proposal":
      return {
        operation: "agent_proposal.dismiss",
        input: { proposalId: command.proposalId },
      };
    default:
      return assertNever(command, "Unhandled agent change");
  }
}

function skillVersion({ skillId, revision }: AgentSkillRef): string {
  return `${skillId}@${revision}`;
}

function versionChange(
  command: Variant<AgentOperationCommand, "publish_agent_definition_revision">,
  { definitions }: AgentOperationsSnapshot,
): AgentChange {
  const input = {
    agent: command.agentDefinitionId,
    permissions: command.requestedCapabilities,
    version: command.expectedRevision,
  };
  const asked =
    definitions.find(
      ({ agentDefinitionId }) =>
        agentDefinitionId === command.agentDefinitionId,
    )?.currentRevision.requestedCapabilities ?? [];
  return lacksOne(command.requestedCapabilities, asked)
    ? { operation: "agent.permissions_set", input }
    : {
        operation: "agent.change",
        input: {
          ...input,
          instructions: command.instructions,
          skills: command.skillRefs.map(skillVersion),
        },
      };
}

function start(
  command: Variant<AgentOperationCommand, "install_agent">,
  snapshot: AgentOperationsSnapshot,
): AgentChange {
  const held = activeInstallationsForDefinition(
    snapshot,
    command.agentDefinitionId,
  ).flatMap(({ grantedCapabilities }) => grantedCapabilities);
  return {
    operation: lacksOne(command.grantedCapabilities, held)
      ? "agent.start_with_permissions"
      : "agent.start",
    input: {
      agent: command.agentDefinitionId,
      area: command.areaId,
      responsibility: command.responsibility,
      scopes: command.scopeIds,
      permissions: command.grantedCapabilities,
      version: command.definitionRevision,
    },
  };
}

function lacksOne(wanted: readonly string[], held: readonly string[]): boolean {
  return wanted.some((permission) => !held.includes(permission));
}

function scheduleTime(spec: ScheduleSpec) {
  return {
    every: EVERY[spec.cadence],
    ...(spec.cadence === "hourly"
      ? { time: `00:${String(spec.minuteOfHour).padStart(2, "0")}` }
      : { time: spec.timeOfDay, timeZone: spec.timezone }),
    ...(spec.cadence === "weekly" ? { weekday: spec.weekday } : {}),
  };
}

function bindingOf<Binding extends Readonly<{ bindingId: string }>>(
  bindings: readonly Binding[],
  bindingId: string,
): Binding {
  const binding = bindings.find((one) => one.bindingId === bindingId);
  if (binding === undefined) throw new Error("The trigger is not on the page.");
  return binding;
}

function scopeRecords(
  scope: Variant<
    AgentOperationCommand,
    "publish_responsibility_scope"
  >["scope"],
) {
  switch (scope.kind) {
    case "entity_type":
      return {
        records:
          scope.entityTypeId.origin === "system"
            ? "record_type"
            : "own_record_type",
        recordsId: String(scope.entityTypeId.typeId),
      };
    case "commerce_list":
      return { records: "list", recordsId: scope.listId };
    case "saved_selector":
      return {
        records: "saved_view",
        recordsId: scope.selector.selectorId,
        viewVersion: scope.selector.revision,
      };
    case "relationship":
    case "commerce_list_entry":
      throw new Error("The page does not publish this kind of records.");
    default:
      return assertNever(scope, "Unhandled responsibility scope");
  }
}
