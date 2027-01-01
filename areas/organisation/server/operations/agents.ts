import {
  type AgentDefinition,
  type AgentOperationsSnapshot,
} from "@kiji-kinetics/agent/data/agent-operations";
import { readAgentDefinitionRevisions } from "@kiji-kinetics/agent/data/agent-operations/revisions";
import { capabilityWords } from "@kiji-kinetics/authority/authorization/capability-words";
import type { AgentSkillRef } from "@kiji-kinetics/control-api";
import { longTextFacts } from "@kiji-kinetics/operations/draft-change";
import {
  defineOperation,
  refused,
  type OperationFact,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { orNull, RECORD_ID } from "@kiji-kinetics/operations/read";
import { Type } from "typebox";
import {
  AGENT_NAME,
  agentChange,
  AGENT_STEP,
  AREA_NAME,
  findAgent,
  findArea,
  findPlace,
  installationsAtWork,
  isRefused,
  LABELS,
  named,
  PAGE_VERSION,
  permissionChange,
  PERMISSIONS,
  PLACE,
  sameName,
  SKILL_NAME,
  typedText,
  type AgentPlan,
} from "./agent-change";
import { chosenSkills, skillTitle } from "./agent-skills";

const SKILLS = Type.Array(SKILL_NAME, { maxItems: 32, uniqueItems: true });
const INSTRUCTIONS = typedText(1, 50_000);
const VERSION = Type.Integer({ minimum: 1 });

const AGENT_LABELS = {
  skillRemoved: { en: "Skill removed", ja: "外すスキル" },
  skillAdded: { en: "Skill added", ja: "追加するスキル" },
  responsibility: { en: "Responsibility", ja: "担当" },
  permission: { en: "Permission it keeps", ja: "引き続き使う権限" },
  permissions: { en: "Permissions", ja: "権限" },
  budget: {
    en: "Token limit of one session",
    ja: "1セッションのトークン上限",
  },
  asks: {
    en: "Permission that it asks for",
    ja: "このエージェントが求める権限",
  },
} as const satisfies Readonly<Record<string, Words>>;

const NO_PERMISSION: Words = { en: "None", ja: "なし" };
const SHOP_LIMIT: Words = { en: "The limit of the shop", ja: "店舗の上限" };

const AGENT_OUTCOME = Type.Object(
  { agentId: RECORD_ID, version: VERSION, changed: Type.Boolean() },
  { additionalProperties: false },
);

type AgentMade = Readonly<{
  agentId: string;
  version: number;
  changed: boolean;
}>;

export const ONE_AGENT = {
  ...AGENT_STEP,
  subject: (
    _input: unknown,
    outcome: Readonly<{ agentId: string }> | null,
  ) => ({
    type: "agent",
    id: outcome?.agentId ?? null,
  }),
  level: 3,
  undo: { kind: "final" },
  readBack: "agent_read",
} as const;

function skillFacts(
  shop: AgentOperationsSnapshot,
  before: readonly AgentSkillRef[],
  after: readonly AgentSkillRef[],
): readonly OperationFact[] {
  const lacks = (refs: readonly AgentSkillRef[]) => (ref: AgentSkillRef) =>
    !refs.some(
      ({ skillId, revision }) =>
        skillId === ref.skillId && revision === ref.revision,
    );
  return [
    ...after
      .filter(lacks(before))
      .map((ref) => named(AGENT_LABELS.skillAdded, skillTitle(shop, ref))),
    ...before.filter(lacks(after)).map((ref) => ({
      label: AGENT_LABELS.skillRemoved,
      before: skillTitle(shop, ref),
      after: null,
      written: true as const,
    })),
  ];
}

type VersionText = Readonly<{
  instructions: string;
  requested: readonly string[];
  skillRefs: readonly AgentSkillRef[];
}>;

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return (
    left.length === right.length && left.every((entry) => right.includes(entry))
  );
}

function sameVersion(
  { currentRevision }: AgentDefinition,
  { instructions, requested, skillRefs }: VersionText,
): boolean {
  const names = (refs: readonly AgentSkillRef[]) =>
    refs.map(({ skillId, revision }) => `${skillId}@${revision}`);
  return (
    currentRevision.instructions === instructions &&
    sameList(currentRevision.requestedCapabilities, requested) &&
    sameList(names(currentRevision.skillRefs), names(skillRefs))
  );
}

type NewAgent = Readonly<{
  name: string;
  role: string;
  purpose: string;
  instructions: string;
  skills?: readonly string[];
  permissions?: readonly string[];
}>;

export const agentCreate = defineOperation({
  ...ONE_AGENT,
  id: "agent.create",
  title: { en: "Add an agent", ja: "エージェントを追加" },
  description:
    "Describe a new agent of the shop: its name, role, purpose and instructions, the skills that it uses, and the permissions that it asks for. Permissions are capability ids, such as commerce.entity_plane.context to read commerce data and commerce.action.propose to propose commerce changes. The agent does not work yet and has no permission yet: agent_start or agent_start_with_permissions puts it to work.",
  words: {
    en: "new agent, make an agent, hire an assistant, set up an agent for purchasing, agent definition",
    ja: "エージェントを作る、新しいエージェント、アシスタントを用意する、担当エージェントを設定する",
  },
  repeat: "key",
  input: Type.Object(
    {
      name: typedText(2, 120),
      role: typedText(2, 120),
      purpose: typedText(2, 2_000),
      instructions: INSTRUCTIONS,
      skills: Type.Optional(SKILLS),
      permissions: Type.Optional(PERMISSIONS),
    },
    { additionalProperties: false },
  ),
  outcome: AGENT_OUTCOME,
  next: "The agent does not work yet. agent_start puts it to work in an area. If it asks for permissions, use agent_start_with_permissions.",
  say: {
    en: ({ changed }) =>
      changed
        ? "The agent is ready to start."
        : "The shop has this agent already.",
    ja: ({ changed }) =>
      changed
        ? "エージェントを追加しました。"
        : "このエージェントはすでにあります。",
  },
  ...agentChange((shop, input: NewAgent): AgentPlan<AgentMade> => {
    const text = {
      displayName: input.name.trim(),
      role: input.role.trim(),
      purpose: input.purpose.trim(),
      instructions: input.instructions.trim(),
    };
    const requested = input.permissions ?? [];
    const skillRefs = chosenSkills(shop, input.skills ?? [], []);
    if (isRefused(skillRefs)) return skillRefs;
    const permissions = permissionChange([], requested);
    if (isRefused(permissions)) return permissions;
    const facts = [
      named(LABELS.name, text.displayName),
      named(LABELS.role, text.role),
      named(LABELS.purpose, text.purpose),
      ...skillFacts(shop, [], skillRefs),
      ...permissions.facts.map((fact) => ({
        ...fact,
        label: AGENT_LABELS.asks,
      })),
      ...longTextFacts(LABELS.instructions, null, text.instructions),
    ];
    const same = shop.definitions.find(
      (definition) =>
        definition.lifecycle === "active" &&
        sameName(definition.displayName, text.displayName),
    );
    if (same !== undefined)
      return same.role === text.role &&
        same.purpose === text.purpose &&
        sameVersion(same, {
          instructions: text.instructions,
          requested,
          skillRefs,
        })
        ? {
            kind: "unchanged",
            facts,
            outcome: {
              agentId: same.agentDefinitionId,
              version: same.currentRevision.revision,
              changed: false,
            },
          }
        : refused("name_taken");
    return {
      kind: "change",
      command: {
        kind: "create_agent_definition",
        ...text,
        requestedCapabilities: requested,
        skillRefs,
      },
      facts,
      outcome: ({ recordId }) => ({
        agentId: recordId,
        version: 1,
        changed: true,
      }),
    };
  }),
});

type AgentEdit = Readonly<{
  agent: string;
  instructions?: string;
  skills?: readonly string[];
  permissions?: readonly string[];
  version?: number;
}>;

function planVersion(
  shop: AgentOperationsSnapshot,
  input: AgentEdit,
  givesPermissions: boolean,
): AgentPlan<AgentMade> {
  const agent = findAgent(shop, input.agent);
  if (isRefused(agent)) return agent;
  const { agentDefinitionId, displayName, currentRevision } = agent.row;
  const { revision } = currentRevision;
  const skillRefs =
    input.skills === undefined
      ? currentRevision.skillRefs
      : chosenSkills(shop, input.skills, currentRevision.skillRefs);
  if (isRefused(skillRefs)) return skillRefs;
  const requested = input.permissions ?? currentRevision.requestedCapabilities;
  const permissions = permissionChange(
    currentRevision.requestedCapabilities,
    requested,
  );
  if (isRefused(permissions)) return permissions;
  if (permissions.added.length > 0 && !givesPermissions)
    return refused("permission_is_new", { permissions: permissions.added });
  const instructions =
    input.instructions?.trim() ?? currentRevision.instructions;
  const facts = [
    named(LABELS.agent, displayName),
    ...permissions.facts,
    ...skillFacts(shop, currentRevision.skillRefs, skillRefs),
    ...(instructions === currentRevision.instructions
      ? []
      : longTextFacts(
          LABELS.instructions,
          currentRevision.instructions,
          instructions,
        )),
  ];
  if (sameVersion(agent.row, { instructions, requested, skillRefs }))
    return {
      kind: "unchanged",
      facts,
      outcome: {
        agentId: agentDefinitionId,
        version: revision,
        changed: false,
      },
    };
  if (input.version !== undefined && input.version !== revision)
    return refused("version_changed");
  return {
    kind: "change",
    command: {
      kind: "publish_agent_definition_revision",
      agentDefinitionId,
      expectedRevision: revision,
      instructions,
      requestedCapabilities: requested,
      skillRefs,
    },
    facts,
    outcome: () => ({
      agentId: agentDefinitionId,
      version: revision + 1,
      changed: true,
    }),
  };
}

const SAY_VERSION = {
  en: ({ changed, version }: AgentMade) =>
    changed
      ? `Version ${version} of the agent is published.`
      : "The agent is like this already.",
  ja: ({ changed, version }: AgentMade) =>
    changed
      ? `エージェントのバージョン${version}を公開しました。`
      : "エージェントはすでにこの内容です。",
};

export const agentUpdate = defineOperation({
  ...ONE_AGENT,
  id: "agent.change",
  title: { en: "Change an agent", ja: "エージェントを変更" },
  description:
    "Publish a new version of one agent. Give the agent, and only what changes: instructions is the whole new text, skills is the whole new list, and permissions is the whole new list with no new permission in it. Read the agent first with agent_read. A skill that the agent has keeps its version; write title@3 to choose version 3. To ask for a new permission, use agent_permissions_set.",
  words: {
    en: "edit the agent, tell the agent to work differently, new instructions for the agent, add a skill to the agent, take a skill away from the agent, take a permission away",
    ja: "エージェントを直す、指示を変える、エージェントのスキルを増やす、スキルを外す、権限を減らす",
  },
  input: Type.Object(
    {
      agent: AGENT_NAME,
      instructions: Type.Optional(INSTRUCTIONS),
      skills: Type.Optional(SKILLS),
      permissions: Type.Optional(PERMISSIONS),
      version: PAGE_VERSION,
    },
    { additionalProperties: false },
  ),
  outcome: AGENT_OUTCOME,
  next: "The agent works with its earlier version until agent_version_use puts the new one into use.",
  say: SAY_VERSION,
  ...agentChange((shop, input: AgentEdit) => planVersion(shop, input, false)),
});

export const agentPermissionsSet = defineOperation({
  ...ONE_AGENT,
  id: "agent.permissions_set",
  title: {
    en: "Change what an agent may ask for",
    ja: "エージェントが求める権限を変更",
  },
  description:
    "Publish a new version of one agent with another list of permissions. Give the whole new list of capability ids. Use it when the list has a permission that the agent does not ask for now. The agent gets the permission when agent_start_with_permissions puts that version to work.",
  words: {
    en: "give the agent a permission, let the agent propose commerce changes, more rights for the agent, the agent may read the sales",
    ja: "エージェントに権限を与える、販売の変更を提案させる、権限を増やす、売上を読ませる",
  },
  level: 4,
  input: Type.Object(
    { agent: AGENT_NAME, permissions: PERMISSIONS, version: PAGE_VERSION },
    { additionalProperties: false },
  ),
  outcome: AGENT_OUTCOME,
  next: "The agent at work does not have a new permission yet. agent_start_with_permissions puts this version to work with its permissions.",
  say: SAY_VERSION,
  ...agentChange((shop, input: AgentEdit) => planVersion(shop, input, true)),
});

type Start = Readonly<{
  agent: string;
  area: string;
  responsibility?: string;
  scopes?: readonly string[];
  permissions?: readonly string[];
  version?: number;
}>;

type Started = Readonly<{
  agentId: string;
  installationId: string;
  areaId: string;
  version: number;
  changed: boolean;
}>;

function planStart(
  shop: AgentOperationsSnapshot,
  input: Start,
  givesPermissions: boolean,
): AgentPlan<Started> {
  const agent = findAgent(shop, input.agent);
  if (isRefused(agent)) return agent;
  const area = findArea(shop, input.area);
  if (isRefused(area)) return area;
  const { agentDefinitionId, displayName, purpose, currentRevision } =
    agent.row;
  const { areaId, name } = area.row;
  const version = currentRevision.revision;
  if (input.version !== undefined && input.version !== version)
    return refused("version_changed");
  const asked = currentRevision.requestedCapabilities;
  const granted = input.permissions ?? asked;
  if (granted.some((permission) => !asked.includes(permission)))
    return refused("permission_not_asked");
  const atWork = installationsAtWork(shop, agentDefinitionId);
  const held = new Set(
    atWork.flatMap(({ grantedCapabilities }) => grantedCapabilities),
  );
  const kept = granted.filter((permission) => held.has(permission));
  const added = permissionChange(kept, granted);
  if (isRefused(added)) return added;
  if (added.added.length > 0 && !givesPermissions)
    return refused("permission_is_new", { permissions: added.added });
  const responsibility = input.responsibility?.trim() ?? purpose;
  const scopeIds = [...new Set(input.scopes ?? [])];
  const facts: readonly OperationFact[] = [
    named(LABELS.agent, displayName),
    named(LABELS.area, name),
    named(AGENT_LABELS.responsibility, responsibility),
    ...added.facts,
    ...kept.map((permission) => ({
      label: AGENT_LABELS.permission,
      before: null,
      after: capabilityWords(permission),
    })),
    ...(granted.length === 0
      ? [
          {
            label: AGENT_LABELS.permissions,
            before: null,
            after: NO_PERMISSION,
          },
        ]
      : []),
  ];
  const same = atWork.find(
    (one) =>
      one.definitionRevision === version &&
      sameList(one.grantedCapabilities, granted) &&
      one.areaAssignments.some(
        (place) =>
          place.areaId === areaId &&
          place.responsibility === responsibility &&
          sameList(place.scopeIds, scopeIds),
      ),
  );
  const outcome = (installationId: string, changed: boolean): Started => ({
    agentId: agentDefinitionId,
    installationId,
    areaId,
    version,
    changed,
  });
  return same === undefined
    ? {
        kind: "change",
        command: {
          kind: "install_agent",
          agentDefinitionId,
          definitionRevision: version,
          areaId,
          responsibility,
          scopeIds,
          policyRevision: 1,
          grantedCapabilities: granted,
        },
        facts,
        outcome: ({ recordId }) => outcome(recordId, true),
      }
    : {
        kind: "unchanged",
        facts,
        outcome: outcome(same.installationId, false),
      };
}

const START_STEP = {
  ...ONE_AGENT,
  repeat: "key",
  input: Type.Object(
    {
      agent: AGENT_NAME,
      area: AREA_NAME,
      responsibility: Type.Optional(
        typedText(2, 2_000, {
          description:
            "What the agent looks after in this area. Leave it out to use its purpose.",
        }),
      ),
      scopes: Type.Optional(
        Type.Array(RECORD_ID, {
          maxItems: 64,
          description:
            "The scopeId of each record set of the area that the agent looks after, from agents_read.",
        }),
      ),
      permissions: Type.Optional(PERMISSIONS),
      version: PAGE_VERSION,
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      agentId: RECORD_ID,
      installationId: RECORD_ID,
      areaId: RECORD_ID,
      version: VERSION,
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  next: "agent_schedule_set starts the agent at a time of the day, agent_cue_set starts it on an event, and agent_run_now starts one run.",
  say: {
    en: ({ changed }: Started) =>
      changed
        ? "The agent works in this area now."
        : "The agent works in this area already.",
    ja: ({ changed }: Started) =>
      changed
        ? "エージェントを開始しました。"
        : "エージェントはすでにこのエリアで動いています。",
  },
} as const;

export const agentStart = defineOperation({
  ...START_STEP,
  id: "agent.start",
  title: { en: "Put an agent to work", ja: "エージェントを開始" },
  description:
    "Put the newest version of one agent to work in an area. The agent gets the permissions that it asks for; give permissions for a shorter list, or an empty list for none. This step gives no permission that the agent does not have at work now: for that, use agent_start_with_permissions.",
  words: {
    en: "activate the agent, assign the agent to an area, install the agent, switch the agent on",
    ja: "エージェントを有効にする、エリアに割り当てる、エージェントを動かす、エージェントをオンにする",
  },
  ...agentChange((shop, input: Start) => planStart(shop, input, false)),
});

export const agentStartWithPermissions = defineOperation({
  ...START_STEP,
  id: "agent.start_with_permissions",
  title: {
    en: "Put an agent to work with new permissions",
    ja: "新しい権限を与えてエージェントを開始",
  },
  description:
    "Put the newest version of one agent to work in an area and give it permissions that it does not have now. The agent gets the permissions that its version asks for; give permissions for a shorter list. The card names each new permission.",
  words: {
    en: "activate the agent with its permissions, grant the agent its rights, give the agent access to the sales data",
    ja: "権限を与えて有効にする、エージェントに権限を渡す、販売データを使わせる",
  },
  level: 4,
  ...agentChange((shop, input: Start) => planStart(shop, input, true)),
});

type VersionUse = Readonly<{ agent: string; area?: string; version?: number }>;

type VersionUsed = Readonly<{
  agentId: string;
  installationId: string;
  version: number;
  before: number;
  changed: boolean;
}>;

export const agentVersionUse = defineOperation({
  ...ONE_AGENT,
  id: "agent.version_use",
  title: {
    en: "Put a version of an agent into use",
    ja: "エージェントのバージョンを有効にする",
  },
  description:
    "Choose the version of an agent that works in an area. Leave version out for the newest one, or give an earlier one to go back. New work uses this version; work that runs now keeps its version. agent_read lists the versions.",
  words: {
    en: "activate the update of the agent, use the new instructions, roll the agent back, go back to the earlier version of the agent",
    ja: "更新を有効にする、新しい指示を使う、前のバージョンに戻す、エージェントを元に戻す",
  },
  input: Type.Object(
    { agent: AGENT_NAME, area: PLACE, version: Type.Optional(VERSION) },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      agentId: RECORD_ID,
      installationId: RECORD_ID,
      version: VERSION,
      before: VERSION,
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  undo: {
    kind: "operation",
    id: "agent.version_use",
    input: (_input, { installationId, before }) => ({
      agent: installationId,
      version: before,
    }),
  },
  say: {
    en: ({ changed, version }) =>
      changed
        ? `New work of the agent uses version ${version}.`
        : `The agent uses version ${version} already.`,
    ja: ({ changed, version }) =>
      changed
        ? `新しい作業からバージョン${version}を使います。`
        : `エージェントはすでにバージョン${version}を使っています。`,
  },
  ...agentChange(
    async (
      shop,
      input: VersionUse,
      { scope },
    ): Promise<AgentPlan<VersionUsed>> => {
      const place = findPlace(shop, input);
      if (isRefused(place)) return place;
      const { definition, installation, area } = place.row;
      const { agentDefinitionId, displayName } = definition;
      const { installationId, definitionRevision } = installation;
      const version = input.version ?? definition.currentRevision.revision;
      const revisions = await readAgentDefinitionRevisions(
        scope.database,
        scope.organisationId,
        agentDefinitionId,
      );
      const wanted = revisions.find(({ revision }) => revision === version);
      if (wanted === undefined) return refused("version_not_found");
      const facts = [
        named(LABELS.agent, displayName),
        named(LABELS.area, area.name),
        {
          label: LABELS.version,
          before: String(definitionRevision),
          after: String(version),
        },
      ];
      const outcome = {
        agentId: agentDefinitionId,
        installationId,
        version,
        before: definitionRevision,
        changed: version !== definitionRevision,
      };
      if (!outcome.changed) return { kind: "unchanged", facts, outcome };
      const lacking = wanted.requestedCapabilities.filter(
        (permission) => !installation.grantedCapabilities.includes(permission),
      );
      if (lacking.length > 0)
        return refused("permission_is_new", { permissions: lacking });
      return {
        kind: "change",
        command: {
          kind: "activate_agent_definition_revision",
          installationId,
          expectedDefinitionRevision: definitionRevision,
          definitionRevision: version,
          skillRefs: wanted.skillRefs,
        },
        facts,
        outcome: () => outcome,
      };
    },
  ),
});

type Budget = Readonly<{ agent: string; area?: string; tokens: number }>;

type BudgetSet = Readonly<{
  agentId: string;
  installationId: string;
  tokens: number;
  before: number | null;
  changed: boolean;
}>;

export const agentBudgetSet = defineOperation({
  ...ONE_AGENT,
  id: "agent.budget_set",
  title: {
    en: "Set the token limit of an agent",
    ja: "エージェントのトークン上限を設定",
  },
  description:
    "Set how many tokens one session of an agent can use. The session stops at the limit. The number holds for new work of the agent in its area.",
  words: {
    en: "limit what the agent spends, session budget, cap the cost of the agent, the agent uses too much",
    ja: "エージェントの費用を抑える、セッションの予算、使用量の上限、使いすぎを止める",
  },
  input: Type.Object(
    {
      agent: AGENT_NAME,
      area: PLACE,
      tokens: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      agentId: RECORD_ID,
      installationId: RECORD_ID,
      tokens: Type.Integer(),
      before: orNull(Type.Integer()),
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  undo: {
    kind: "operation",
    id: "agent.budget_set",
    input: (_input, { installationId, before }) =>
      before === null ? null : { agent: installationId, tokens: before },
  },
  say: {
    en: ({ tokens }) =>
      `One session of the agent can use ${tokens.toLocaleString("en")} tokens.`,
    ja: ({ tokens }) =>
      `1セッションのトークン上限は${tokens.toLocaleString("en")}です。`,
  },
  ...agentChange((shop, input: Budget): AgentPlan<BudgetSet> => {
    const place = findPlace(shop, input);
    if (isRefused(place)) return place;
    const { definition, installation, area } = place.row;
    const { installationId } = installation;
    const { tokens } = input;
    const before =
      shop.governance.find((one) => one.installationId === installationId)
        ?.maxSessionBudgetTokens ?? null;
    const facts = [
      named(LABELS.agent, definition.displayName),
      named(LABELS.area, area.name),
      {
        label: AGENT_LABELS.budget,
        before: before === null ? SHOP_LIMIT : before.toLocaleString("en"),
        after: tokens.toLocaleString("en"),
      },
    ];
    const outcome = {
      agentId: definition.agentDefinitionId,
      installationId,
      tokens,
      before,
      changed: tokens !== before,
    };
    return outcome.changed
      ? {
          kind: "change",
          command: {
            kind: "configure_installation_governance",
            installationId,
            maxSessionBudgetTokens: tokens,
          },
          facts,
          outcome: () => outcome,
        }
      : { kind: "unchanged", facts, outcome };
  }),
});

type RunNow = Readonly<{ agent: string; area?: string; task: string }>;

type RunStarted = Readonly<{
  agentId: string;
  installationId: string;
  caseId: string | null;
}>;

export const agentRunNow = defineOperation({
  ...ONE_AGENT,
  id: "agent.run_now",
  title: { en: "Run an agent now", ja: "エージェントを今すぐ実行" },
  description:
    "Start one run of an agent of the shop now, with the task that it does. The run uses tokens, and no step takes it back. The result names its caseId, and agent_work_read follows the work. An agent that does not work in an area cannot run.",
  words: {
    en: "start the agent, let the purchasing agent check the deliveries now, run it once, manual run, ask another agent to do it",
    ja: "エージェントを動かす、今すぐ確認させる、1回だけ実行する、手動で実行、別のエージェントに頼む",
  },
  level: 2,
  repeat: "key",
  input: Type.Object(
    {
      agent: AGENT_NAME,
      area: PLACE,
      task: typedText(1, 20_000),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      agentId: RECORD_ID,
      installationId: RECORD_ID,
      caseId: orNull(RECORD_ID),
    },
    { additionalProperties: false },
  ),
  readBack: "agent_work_read",
  say: {
    en: () => "The run started.",
    ja: () => "実行を開始しました。",
  },
  ...agentChange((shop, input: RunNow): AgentPlan<RunStarted> => {
    const place = findPlace(shop, input);
    if (isRefused(place)) return place;
    const { definition, installation, area } = place.row;
    const { installationId } = installation;
    const task = input.task.trim();
    return {
      kind: "change",
      command: {
        kind: "dispatch_manual_run",
        installationId,
        instructionBody: task,
      },
      facts: [
        named(LABELS.agent, definition.displayName),
        named(LABELS.area, area.name),
        ...longTextFacts(LABELS.task, null, task),
      ],
      outcome: ({ caseId }) => ({
        agentId: definition.agentDefinitionId,
        installationId,
        caseId,
      }),
    };
  }),
});
