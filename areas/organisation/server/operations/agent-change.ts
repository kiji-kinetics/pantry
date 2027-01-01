import {
  parseAgentOperationInput,
  readAgentOperations,
  type AgentDefinition,
  type AgentInstallation,
  type AgentOperationInput,
  type AgentOperationsError,
  type AgentOperationsSnapshot,
  type OperationalArea,
  type Skill,
} from "@kiji-kinetics/agent/data/agent-operations";
import type { PublishedResourceBoundaryError } from "@kiji-kinetics/agent/data/agent-operations/scope-commerce";
import {
  CAPABILITY_CATALOGUE,
  CAPABILITY_KEYS,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";
import {
  runAgentOperation,
  type AgentOperationEnd,
} from "@kiji-kinetics/conversation/data/agent-operation-runner";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefusal,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { textLimit } from "@kiji-kinetics/contract-schema";
import { assertNever, sha256Hex } from "@kiji-kinetics/std";
import { Type } from "typebox";

const CALL_AGENTS =
  "Call agents_read for the agents, areas and skills of the shop.";

export const AGENT_REFUSALS = {
  agent_not_found: {
    status: 404,
    words: {
      en: "The shop has no agent with that name. Nothing changed.",
      ja: "その名前のエージェントはありません。変更していません。",
    },
    agent: CALL_AGENTS,
  },
  area_not_found: {
    status: 404,
    words: {
      en: "The shop has no area with that name. Nothing changed.",
      ja: "その名前のエリアはありません。変更していません。",
    },
    agent: `${CALL_AGENTS} agent_area_create makes an area.`,
  },
  skill_not_found: {
    status: 404,
    words: {
      en: "The shop has no skill with that name. Nothing changed.",
      ja: "その名前のスキルはありません。変更していません。",
    },
    agent: `${CALL_AGENTS} agent_skill_create makes a skill.`,
  },
  proposal_not_found: {
    status: 404,
    words: {
      en: "This suggestion does not exist. Nothing changed.",
      ja: "この提案は見つかりません。変更していません。",
    },
    agent: "Call agent_read and use a proposalId from its proposals.",
  },
  version_not_found: {
    status: 404,
    words: {
      en: "This version does not exist. Nothing changed.",
      ja: "このバージョンはありません。変更していません。",
    },
    agent: "Call agent_read for the versions of the agent.",
  },
  records_not_found: {
    status: 404,
    words: {
      en: "The shop does not publish these records now. Nothing changed.",
      ja: "この記録は現在公開されていません。変更していません。",
    },
  },
  name_not_clear: {
    status: 409,
    words: {
      en: "More than one record has this name. Nothing changed.",
      ja: "この名前の記録が複数あります。変更していません。",
    },
    agent: "Ask the person which one they mean, and give its id.",
  },
  name_taken: {
    status: 409,
    words: {
      en: "The shop uses this name already. Use another name. Nothing changed.",
      ja: "この名前はすでに使われています。別の名前にしてください。変更していません。",
    },
  },
  agent_not_at_work: {
    status: 409,
    words: {
      en: "This agent does not work in that area now. Start it there first. Nothing changed.",
      ja: "このエージェントは現在そのエリアで動いていません。先に開始してください。変更していません。",
    },
    agent: "agent_start puts the agent to work in an area.",
  },
  area_not_clear: {
    status: 409,
    words: {
      en: "This agent works in more than one area. Choose the area. Nothing changed.",
      ja: "このエージェントは複数のエリアで動いています。エリアを選んでください。変更していません。",
    },
    agent: "agent_read lists its places. Ask the person which area they mean.",
  },
  area_has_no_records: {
    status: 409,
    words: {
      en: "This area has no records to watch. Publish a responsibility scope for the area first. Nothing changed.",
      ja: "このエリアには対象の記録がありません。先にエリアの担当範囲を公開してください。変更していません。",
    },
    agent: "agent_area_scope_add publishes the records of an area.",
  },
  version_changed: {
    status: 409,
    words: {
      en: "Another change came first. Look at the newest version and try again. Nothing changed.",
      ja: "別の変更が先に保存されました。最新の内容を確認して、もう一度お試しください。変更していません。",
    },
  },
  proposal_decided: {
    status: 409,
    words: {
      en: "This suggestion has an answer already. Nothing changed.",
      ja: "この提案にはすでに回答があります。変更していません。",
    },
  },
  permission_is_new: {
    status: 409,
    words: {
      en: "This gives the agent a permission that it does not have. That step needs a new sign-in. Nothing changed.",
      ja: "エージェントに新しい権限を与える変更です。この手順には再度のサインインが必要です。変更していません。",
    },
    agent:
      "agent_permissions_set changes what an agent asks for, and agent_start_with_permissions gives it. A person signs in again to confirm each one.",
  },
  permission_not_asked: {
    status: 409,
    words: {
      en: "The agent does not ask for this permission. Add it to the permissions of the agent first. Nothing changed.",
      ja: "このエージェントはこの権限を求めていません。先にエージェントの権限に追加してください。変更していません。",
    },
    agent: "agent_permissions_set changes what the agent asks for.",
  },
  permission_unknown: {
    status: 422,
    words: {
      en: "Kiji Pantry has no permission with that name. Nothing changed.",
      ja: "その名前の権限は Kiji Pantry にありません。変更していません。",
    },
    agent:
      "A permission is a capability id, such as commerce.entity_plane.context to read commerce data or commerce.action.propose to propose commerce changes.",
  },
  value_not_valid: {
    status: 422,
    words: {
      en: "One of the values is not valid. Nothing changed.",
      ja: "入力した値のいずれかが正しくありません。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

export type AgentRefusal = keyof typeof AGENT_REFUSALS;

export type StepContext = OperationCardContext<Env>;

type Refused = OperationRefused<AgentRefusal>;

export const AGENT_STEP = {
  refusals: AGENT_REFUSALS,
  authority: {
    capability: CAPABILITY_KEYS.organisationAgentManage,
    role: "admin",
    readRole: "viewer",
  },
  content: {
    scope: "organisation:agents",
    reaches: "organisation",
    readers: "every_member",
  },
  repeat: "value",
  readBack: "agents_read",
} as const;

export const LABELS = {
  agent: { en: "Agent", ja: "エージェント" },
  area: { en: "Area", ja: "エリア" },
  skill: { en: "Skill", ja: "スキル" },
  name: { en: "Name", ja: "名前" },
  purpose: { en: "Purpose", ja: "目的" },
  role: { en: "Role", ja: "役割" },
  instructions: { en: "Instructions", ja: "指示" },
  task: { en: "Task", ja: "作業" },
  version: { en: "Version in use", ja: "使用するバージョン" },
  newPermission: { en: "New permission", ja: "新しい権限" },
  removedPermission: { en: "Permission removed", ja: "削除する権限" },
} as const satisfies Readonly<Record<string, Words>>;

export const ON: Words = { en: "On", ja: "オン" };
export const OFF: Words = { en: "Off", ja: "オフ" };

export function typedText(
  minLength: number,
  maxLength: number,
  options: Readonly<{ description?: string }> = {},
) {
  return textLimit(Type.String({ ...options, minLength, maxLength }));
}

export const AGENT_NAME = typedText(1, 200, {
  description: "The name of the agent, or its agentId.",
});
export const AREA_NAME = typedText(1, 200, {
  description: "The name of the area, or its areaId.",
});
export const SKILL_NAME = typedText(1, 200, {
  description: "The title of the skill, or its skillId.",
});
export const PLACE = Type.Optional(
  typedText(1, 200, {
    description:
      "The area where the agent works. Leave it out when the agent works in one area.",
  }),
);
export const PAGE_VERSION = Type.Optional(
  Type.Integer({
    minimum: 1,
    description:
      "The version that the change starts from. Leave it out for the newest one.",
  }),
);
export const PERMISSIONS = Type.Array(
  Type.String({ pattern: "^[a-z0-9_.]{1,120}$" }),
  { maxItems: 32, uniqueItems: true },
);

export type AgentPlan<Outcome, Refusal extends string = AgentRefusal> =
  | Readonly<{
      kind: "change";
      command: AgentOperationInput;
      facts: readonly OperationFact[];
      outcome: (done: AgentOperationEnd & { recordId: string }) => Outcome;
    }>
  | Readonly<{
      kind: "unchanged";
      facts: readonly OperationFact[];
      outcome: Outcome;
    }>
  | OperationRefused<Refusal | AgentRefusal>;

export function agentChange<
  Input,
  Outcome,
  Refusal extends string = AgentRefusal,
>(
  plan: (
    shop: AgentOperationsSnapshot,
    input: Input,
    context: StepContext,
  ) => AgentPlan<Outcome, Refusal> | Promise<AgentPlan<Outcome, Refusal>>,
) {
  const planned = async (
    context: StepContext,
    input: Input,
  ): Promise<AgentPlan<Outcome, Refusal>> => {
    const { database, organisationId } = context.scope;
    const step = await plan(
      await readAgentOperations(database, organisationId),
      input,
      context,
    );
    if (step.kind !== "change") return step;
    const command = parseAgentOperationInput(step.command);
    return command.ok
      ? { ...step, command: command.value }
      : refused("value_not_valid");
  };
  return {
    card: async (
      context: StepContext,
      input: Input,
    ): Promise<OperationCard<Refusal | AgentRefusal, Outcome>> => {
      const step = await planned(context, input);
      return step.kind === "change"
        ? { kind: "card", facts: step.facts }
        : step;
    },
    run: async (
      context: OperationContext<Env>,
      input: Input,
    ): Promise<OperationRun<Outcome, Refusal | AgentRefusal>> => {
      const step = await planned(context, input);
      if (step.kind === "refused") return step;
      if (step.kind === "unchanged")
        return { kind: "done", outcome: step.outcome };
      const { env, scope, actor, now, key } = context;
      const { userId, personId, role } = actor.member;
      const recordId = `${recordPrefix(step.command.kind)}_${(await sha256Hex(key)).slice(0, 32)}`;
      const end = await runAgentOperation({
        env,
        scope,
        operation: step.command,
        actor: { userId, personId, role, origin: { kind: "slack" } },
        operationId: recordId,
        now,
      });
      return end.ok
        ? {
            kind: "done",
            outcome: step.outcome({ ...end.value, recordId }),
          }
        : notChanged(end.error);
    },
  };
}

function recordPrefix(kind: AgentOperationInput["kind"]): string {
  switch (kind) {
    case "create_area":
      return "area";
    case "publish_responsibility_scope":
      return "scope";
    case "create_skill":
      return "skill";
    case "create_agent_definition":
      return "agent_definition";
    case "install_agent":
      return "installation";
    case "dispatch_manual_run":
      return "manual_run";
    default:
      return "binding";
  }
}

const MISSING: Readonly<Record<string, AgentRefusal>> = {
  agentDefinitionId: "agent_not_found",
  areaId: "area_not_found",
  targetId: "area_not_found",
  skillId: "skill_not_found",
  skillRefs: "skill_not_found",
  proposalId: "proposal_not_found",
  definitionRevision: "version_not_found",
  installationId: "agent_not_at_work",
  scopeIds: "records_not_found",
};

const CONFLICT: Readonly<Record<string, AgentRefusal>> = {
  proposalId: "proposal_decided",
  grantedCapabilities: "permission_not_asked",
};

const INVALID: Readonly<Record<string, AgentRefusal>> = {
  grantedCapabilities: "permission_is_new",
  publishedResourceEvidence: "records_not_found",
};

function notChanged(
  error: AgentOperationsError | PublishedResourceBoundaryError,
): Refused | Readonly<{ kind: "unavailable" }> {
  switch (error.code) {
    case "agent_operation_not_found":
      return refused(MISSING[error.field] ?? "version_changed");
    case "agent_operation_conflict":
      return refused(CONFLICT[error.field] ?? "version_changed");
    case "agent_operation_invalid":
      return refused(INVALID[error.field] ?? "value_not_valid");
    case "invalid_reference":
    case "not_published":
    case "organisation_mismatch":
    case "merchant_mismatch":
      return refused("records_not_found");
    case "revision_conflict":
      return refused("version_changed");
    case "agent_operation_persistence_failed":
    case "unavailable":
      return { kind: "unavailable" };
    default:
      return assertNever(error);
  }
}

type Found<Row> = Readonly<{ kind: "found"; row: Row }> | Refused;

function plain(name: string): string {
  return name.normalize("NFKC").trim().toLocaleLowerCase("en");
}

export function sameName(left: string, right: string): boolean {
  return plain(left) === plain(right);
}

function findNamed<Row>(
  rows: readonly Row[],
  given: string,
  read: Readonly<{
    ids: (row: Row) => readonly string[];
    name: (row: Row) => string;
    missing: AgentRefusal;
  }>,
): Found<Row> {
  const exact = rows.find((row) => read.ids(row).includes(given.trim()));
  if (exact !== undefined) return { kind: "found", row: exact };
  const named = rows.filter((row) => sameName(read.name(row), given));
  const [first, ...others] = named;
  if (first === undefined) return refused(read.missing);
  return others.length === 0
    ? { kind: "found", row: first }
    : refused("name_not_clear", {
        ids: named.flatMap((row) => read.ids(row).slice(0, 1)),
      });
}

export function findArea(
  { areas }: AgentOperationsSnapshot,
  given: string,
): Found<OperationalArea> {
  return findNamed(
    areas.filter(({ lifecycle }) => lifecycle === "active"),
    given,
    {
      ids: ({ areaId }) => [areaId],
      name: ({ name }) => name,
      missing: "area_not_found",
    },
  );
}

export function findSkill(
  { skills }: AgentOperationsSnapshot,
  given: string,
): Found<Skill> {
  return findNamed(
    skills.filter(({ lifecycle }) => lifecycle === "published"),
    given,
    {
      ids: ({ skillId }) => [skillId],
      name: ({ title }) => title,
      missing: "skill_not_found",
    },
  );
}

export function installationsAtWork(
  { installations }: AgentOperationsSnapshot,
  agentDefinitionId: string,
): readonly AgentInstallation[] {
  return installations.filter(
    (one) =>
      one.agentDefinitionId === agentDefinitionId && one.lifecycle === "active",
  );
}

export function findAgent(
  shop: AgentOperationsSnapshot,
  given: string,
): Found<AgentDefinition> {
  return findNamed(
    shop.definitions.filter(({ lifecycle }) => lifecycle === "active"),
    given,
    {
      ids: ({ agentDefinitionId }) => [
        agentDefinitionId,
        ...installationsAtWork(shop, agentDefinitionId).map(
          ({ installationId }) => installationId,
        ),
      ],
      name: ({ displayName }) => displayName,
      missing: "agent_not_found",
    },
  );
}

type AgentPlace = Readonly<{
  definition: AgentDefinition;
  installation: AgentInstallation;
  area: OperationalArea;
  scopeIds: readonly string[];
}>;

export function findPlace(
  shop: AgentOperationsSnapshot,
  input: Readonly<{ agent: string; area?: string }>,
): Found<AgentPlace> {
  const agent = findAgent(shop, input.agent);
  if (agent.kind === "refused") return agent;
  const named = input.area === undefined ? null : findArea(shop, input.area);
  if (named?.kind === "refused") return named;
  const definition = agent.row;
  const places = installationsAtWork(shop, definition.agentDefinitionId)
    .flatMap((installation) =>
      installation.areaAssignments.flatMap(({ areaId, scopeIds }) => {
        const area = shop.areas.find((one) => one.areaId === areaId);
        return area === undefined || area.lifecycle !== "active"
          ? []
          : [{ definition, installation, area, scopeIds }];
      }),
    )
    .filter(({ area }) => named === null || area.areaId === named.row.areaId)
    .toSorted(
      (one, other) => other.installation.createdAt - one.installation.createdAt,
    );
  const exact = places.find(
    ({ installation }) => installation.installationId === input.agent.trim(),
  );
  const place = exact ?? places[0];
  if (place === undefined) return refused("agent_not_at_work");
  return exact === undefined &&
    places.some(({ area }) => area.areaId !== place.area.areaId)
    ? refused("area_not_clear", {
        areas: [...new Set(places.map(({ area }) => area.areaId))],
      })
    : { kind: "found", row: place };
}

export function watchedRecords(
  { responsibilityScopes }: AgentOperationsSnapshot,
  { area, scopeIds }: Pick<AgentPlace, "area" | "scopeIds">,
): readonly string[] {
  return scopeIds.length > 0
    ? scopeIds
    : responsibilityScopes
        .filter(
          ({ areaId, lifecycle }) =>
            areaId === area.areaId && lifecycle === "published",
        )
        .map(({ scopeId }) => scopeId);
}

const PERMISSION_LABELS: ReadonlyMap<string, string> = new Map(
  CAPABILITY_CATALOGUE.map(({ capabilityId, label }) => [capabilityId, label]),
);

export function permissionWords(permission: string): Words {
  const label = PERMISSION_LABELS.get(permission) ?? permission;
  return { en: label, ja: CAPABILITY_TEXTS.in("ja", label) };
}

export type PermissionChange = Readonly<{
  added: readonly string[];
  facts: readonly OperationFact[];
}>;

export function permissionChange(
  before: readonly string[],
  after: readonly string[],
): PermissionChange | Refused {
  const added = after.filter((permission) => !before.includes(permission));
  const unknown = added.filter(
    (permission) => !PERMISSION_LABELS.has(permission),
  );
  if (unknown.length > 0)
    return refused("permission_unknown", { permissions: unknown });
  return {
    added,
    facts: [
      ...added.map((permission) => ({
        label: LABELS.newPermission,
        before: null,
        after: permissionWords(permission),
      })),
      ...before
        .filter((permission) => !after.includes(permission))
        .map((permission) => ({
          label: LABELS.removedPermission,
          before: permissionWords(permission),
          after: null,
        })),
    ],
  };
}

export function isRefused(value: object): value is Refused {
  return "kind" in value && value.kind === "refused";
}

export function named(label: Words, name: string): OperationFact {
  return { label, before: null, after: name, written: true };
}
