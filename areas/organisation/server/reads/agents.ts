import {
  readAgentOperations,
  type AgentDefinition,
  type AgentOperationsSnapshot,
  type AgentResponsibilityScope,
  type ScheduleBinding,
} from "@kiji-kinetics/agent/data/agent-operations";
import { readLastScheduleStarts } from "@kiji-kinetics/agent/data/agent-operations/schedule-dispatch";
import { readAgentDefinitionRevisions } from "@kiji-kinetics/agent/data/agent-operations/revisions";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { listOrganisationMembers } from "@kiji-kinetics/tenancy/data/control-plane";
import { assertNever } from "@kiji-kinetics/std";
import { Type, type Static } from "typebox";
import { findSkill, SKILL_NAME } from "../operations/agent-change";

const AGENTS = 40;
const SKILLS = 60;
const PARTS = 20;
const REVISIONS = 10;
const PROPOSALS = 5;
const WHOLE_TEXT = 50_000;

const STATE = oneOf(["working", "suspended", "not_started", "archived"]);
const SCHEDULE = Type.Object({
  every: oneOf(["hour", "day", "week"]),
  weekday: orNull(oneOf(["mon", "tue", "wed", "thu", "fri", "sat", "sun"])),
  time: writtenText("pantry", 10),
  timeZone: orNull(writtenText("pantry", 60)),
  on: Type.Boolean(),
  place: orNull(writtenText("member", 200)),
  task: orNull(writtenText("member", 400)),
  lastStart: orNull(ISO_TIME),
});
const SKILL = Type.Object({
  skillId: RECORD_ID,
  title: writtenText("member", 200),
  revision: Type.Integer(),
});

const AREA = Type.Object({
  areaId: RECORD_ID,
  name: writtenText("member", 200),
  purpose: writtenText("member", 400),
  records: Type.Object(
    boundedList(
      "list",
      Type.Object({
        scopeId: RECORD_ID,
        kind: oneOf([
          "record_type",
          "own_record_type",
          "list",
          "list_entry",
          "relationship",
          "saved_view",
        ]),
        recordsId: orNull(RECORD_ID),
      }),
      PARTS,
    ),
  ),
  skills: Type.Object(boundedList("list", SKILL, PARTS)),
});

export const agentsRead = defineRead({
  id: "agents.read",
  title: { en: "Agents of the shop", ja: "エージェント" },
  description:
    "Read the agents of the shop: what each one is for, whether it works now, its schedules and its skills. areas are the areas of work, each with the records that it looks after and its shared skills, and skills are all the skills of the shop with their newest version. state not_started means that the agent is described and nobody put it to work; suspended means that a person paused it. A schedule with on false does not run. lastStart is the last time that a schedule started, and null when it never started. Its agentId goes into agent_read, which gives the instructions and the earlier versions, and a skillId goes into agent_skill_read, which gives the text. For the work that an agent did call agent_work_read.",
  words: {
    en: "which agents do we have, Sous Chef agents, what does the agent do, which agent runs every morning, agent schedule, is the agent paused, skills of the agent, automatic tasks, agents that work for the shop",
    ja: "どんなエージェントがいますか、エージェントの一覧、エージェントは何をしますか、毎朝動くエージェント、エージェントの予定、止まっているエージェント、エージェントを止める、エージェントのスキル、自動の仕事、働いているエージェント、自動で始まるエージェント",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "agents", id: null }),
  view: Type.Object({
    ...boundedList(
      "agents",
      Type.Object({
        agentId: RECORD_ID,
        name: writtenText("member", 200),
        role: writtenText("member", 200),
        purpose: writtenText("member", 400),
        state: STATE,
        schedules: Type.Object(boundedList("list", SCHEDULE, PARTS)),
        skills: Type.Object(boundedList("list", SKILL, PARTS)),
      }),
      AGENTS,
    ),
    areas: Type.Object(boundedList("list", AREA, PARTS)),
    skills: Type.Object(
      boundedList(
        "list",
        Type.Object({
          ...SKILL.properties,
          sensitive: Type.Boolean(),
        }),
        SKILLS,
      ),
    ),
  }),
  run: async ({ scope }: ReadContext<unknown>) => {
    const [agents, starts] = await Promise.all([
      readAgentOperations(scope.database, scope.organisationId),
      readLastScheduleStarts(scope.database, scope.organisationId),
    ]);
    return {
      kind: "found",
      view: {
        agents: agents.definitions.map((definition) =>
          agentSummary(agents, starts, definition),
        ),
        more: agents.definitions.length > AGENTS,
        areas: bounded(
          agents.areas
            .filter(({ lifecycle }) => lifecycle === "active")
            .map((area) => areaView(agents, area)),
          PARTS,
        ),
        skills: bounded(
          agents.skills
            .filter(({ lifecycle }) => lifecycle === "published")
            .map(({ skillId, title, sensitivity, currentRevision }) => ({
              skillId,
              title,
              revision: currentRevision.revision,
              sensitive: sensitivity === "sensitive",
            })),
          SKILLS,
        ),
      },
    };
  },
});

export const agentRead = defineRead({
  id: "agent.read",
  title: { en: "One agent", ja: "エージェントの詳細" },
  description:
    "Read one agent of the shop: its instructions, where it works, what starts it, which permissions it has, and its versions, the newest first. agentId comes from agents_read. permissions are the capabilities that were given to the agent, and asksFor those that its description asks for; a name in asksFor that is not in permissions was not given. startedBy are the events that start it without a schedule. places are the areas where it works, each with the version in use there and its token limit for one session. proposals are the changes that the agent suggested to its own instructions or to a skill, and that wait for a decision: agent_proposal_accept or agent_proposal_dismiss takes the proposalId. The text of a proposal and of an earlier version can stop at its beginning. newestVersion can be later than the version in use: agent_version_use puts it into use.",
  words: {
    en: "instructions of the agent, what did we tell the agent, who changed the agent, earlier version of the agent, agent permissions, what starts the agent, agent settings",
    ja: "エージェントへの指示、エージェントに何と伝えましたか、エージェントを変えた人、前のバージョン、エージェントの権限、何で動き始めますか、エージェントの設定",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({ agentId: RECORD_ID }, { additionalProperties: false }),
  subject: ({ agentId }) => ({ type: "agent", id: agentId }),
  view: Type.Object({
    agentId: RECORD_ID,
    name: writtenText("member", 200),
    role: writtenText("member", 200),
    purpose: writtenText("member", 1_000),
    state: STATE,
    instructions: writtenText("member", WHOLE_TEXT),
    newestVersion: Type.Integer(),
    places: Type.Object(
      boundedList(
        "list",
        Type.Object({
          areaId: RECORD_ID,
          name: writtenText("member", 200),
          responsibility: writtenText("member", 400),
          version: Type.Integer(),
          tokenLimit: orNull(Type.Integer()),
        }),
        PARTS,
      ),
    ),
    schedules: Type.Object(boundedList("list", SCHEDULE, PARTS)),
    startedBy: Type.Object(
      boundedList(
        "list",
        Type.Object({
          source: CODE_WORD,
          event: CODE_WORD,
          on: Type.Boolean(),
          task: orNull(writtenText("member", 400)),
        }),
        PARTS,
      ),
    ),
    skills: Type.Object(boundedList("list", SKILL, PARTS)),
    permissions: Type.Object(boundedList("list", CODE_WORD, 100)),
    asksFor: Type.Object(boundedList("list", CODE_WORD, 100)),
    proposals: Type.Object(
      boundedList(
        "list",
        Type.Object({
          proposalId: RECORD_ID,
          about: oneOf(["instructions", "skill"]),
          skill: orNull(writtenText("member", 200)),
          reason: writtenText("outside", 1_000),
          text: writtenText("outside", 4_000),
        }),
        PROPOSALS,
      ),
    ),
    versions: Type.Object(
      boundedList(
        "list",
        Type.Object({
          version: Type.Integer(),
          by: orNull(writtenText("member", 200)),
          at: ISO_TIME,
          instructions: writtenText("member", 600),
        }),
        REVISIONS,
      ),
    ),
  }),
  run: async ({ scope }: ReadContext<unknown>, { agentId }) => {
    const agents = await readAgentOperations(
      scope.database,
      scope.organisationId,
    );
    const definition = agents.definitions.find(
      (candidate) => candidate.agentDefinitionId === agentId,
    );
    if (definition === undefined) return { kind: "missing" };
    const [revisions, members, starts] = await Promise.all([
      readAgentDefinitionRevisions(
        scope.database,
        scope.organisationId,
        agentId,
      ),
      listOrganisationMembers({
        db: scope.database,
        organisationId: scope.organisationId,
      }),
      readLastScheduleStarts(scope.database, scope.organisationId),
    ]);
    const people = new Map<string, string>(
      members.map(({ userId, displayName }) => [userId, displayName]),
    );
    const installations = installationsOf(agents, agentId);
    const installed = new Set(
      installations.map(({ installationId }) => installationId),
    );
    const places = installations.flatMap(
      ({ areaAssignments, definitionRevision, installationId }) =>
        areaAssignments.map(({ areaId, responsibility }) => ({
          areaId,
          name: placeName(agents, areaId) ?? areaId,
          responsibility,
          version: definitionRevision,
          tokenLimit:
            agents.governance.find(
              (limit) => limit.installationId === installationId,
            )?.maxSessionBudgetTokens ?? null,
        })),
    );
    const cues = agents.cueBindings.filter(({ installationId }) =>
      installed.has(installationId),
    );
    const permissions = [
      ...new Set(
        installations.flatMap(({ grantedCapabilities }) => grantedCapabilities),
      ),
    ];
    const { requestedCapabilities, instructions } = definition.currentRevision;
    return {
      kind: "found",
      view: {
        ...agentSummary(agents, starts, definition),
        instructions,
        newestVersion: definition.currentRevision.revision,
        places: bounded(places, PARTS),
        startedBy: bounded(
          cues.map((cue) => ({
            source: cue.cueSource,
            event: cue.cueEventType,
            on: cue.enabled,
            task: cue.instructionBody,
          })),
          PARTS,
        ),
        permissions: bounded(permissions, 100),
        asksFor: bounded(requestedCapabilities, 100),
        proposals: bounded(
          agents.configurationProposals
            .filter(
              ({ installationId, status }) =>
                status === "open" && installed.has(installationId),
            )
            .map(
              ({
                proposalId,
                targetKind,
                targetId,
                rationale,
                proposedBody,
              }) => ({
                proposalId,
                about:
                  targetKind === "skill_markdown"
                    ? ("skill" as const)
                    : ("instructions" as const),
                skill:
                  targetKind === "skill_markdown"
                    ? skillName(agents, targetId)
                    : null,
                reason: rationale,
                text: proposedBody,
              }),
            ),
          PROPOSALS,
        ),
        versions: bounded(
          revisions.map((revision) => ({
            version: revision.revision,
            by: people.get(revision.authoredBy) ?? null,
            at: isoTime(revision.createdAt),
            instructions: revision.instructions,
          })),
          REVISIONS,
        ),
      },
    };
  },
});

export const agentSkillRead = defineRead({
  id: "agent_skill.read",
  title: { en: "One skill of the agents", ja: "エージェントのスキル" },
  description:
    "Read one skill of the agents: its whole text, its newest version, and the agents and areas that use it, each with the version that it uses. skill is the title of the skill or its skillId from agents_read. text is null when sensitive is true: the person reads such a skill on the Agents page.",
  words: {
    en: "what does the skill say, text of the skill, checklist that the agent follows, which agents use this skill, playbook of the agents",
    ja: "スキルの内容、エージェントのマニュアル、チェックリストの中身、このスキルを使うエージェント",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({ skill: SKILL_NAME }, { additionalProperties: false }),
  subject: () => ({ type: "agents", id: null }),
  view: Type.Object({
    skillId: RECORD_ID,
    title: writtenText("member", 200),
    newestVersion: Type.Integer(),
    sensitive: Type.Boolean(),
    text: orNull(writtenText("member", WHOLE_TEXT)),
    usedBy: Type.Object(
      boundedList(
        "list",
        Type.Object({
          kind: oneOf(["agent", "area"]),
          name: writtenText("member", 200),
          version: Type.Integer(),
        }),
        PARTS,
      ),
    ),
  }),
  run: async ({ scope }: ReadContext<unknown>, { skill }) => {
    const agents = await readAgentOperations(
      scope.database,
      scope.organisationId,
    );
    const found = findSkill(agents, skill);
    if (found.kind === "refused") return { kind: "missing" };
    const { skillId, title, sensitivity, currentRevision } = found.row;
    const sensitive = sensitivity === "sensitive";
    return {
      kind: "found",
      view: {
        skillId,
        title,
        newestVersion: currentRevision.revision,
        sensitive,
        text: sensitive ? null : currentRevision.markdownBody,
        usedBy: bounded(
          [
            ...agents.definitions.flatMap(
              ({ displayName, currentRevision: { skillRefs } }) =>
                skillRefs
                  .filter((ref) => ref.skillId === skillId)
                  .map(({ revision }) => ({
                    kind: "agent" as const,
                    name: displayName,
                    version: revision,
                  })),
            ),
            ...agents.bindings
              .filter((binding) => binding.skillId === skillId)
              .map(({ targetId, skillRevision }) => ({
                kind: "area" as const,
                name: placeName(agents, targetId) ?? targetId,
                version: skillRevision,
              })),
          ],
          PARTS,
        ),
      },
    };
  },
});

function areaView(
  agents: AgentOperationsSnapshot,
  { areaId, name, purpose }: AgentOperationsSnapshot["areas"][number],
) {
  return {
    areaId,
    name,
    purpose,
    records: bounded(
      agents.responsibilityScopes
        .filter((one) => one.areaId === areaId && one.lifecycle === "published")
        .map(({ scopeId, scope }) => ({ scopeId, ...recordsView(scope) })),
      PARTS,
    ),
    skills: bounded(
      agents.bindings
        .filter(({ targetId }) => targetId === areaId)
        .map(({ skillId, skillRevision }) => ({
          skillId,
          title: skillName(agents, skillId),
          revision: skillRevision,
        })),
      PARTS,
    ),
  };
}

function recordsView(scope: AgentResponsibilityScope) {
  switch (scope.kind) {
    case "entity_type":
      return {
        kind:
          scope.entityTypeId.origin === "system"
            ? ("record_type" as const)
            : ("own_record_type" as const),
        recordsId: scope.entityTypeId.typeId,
      };
    case "commerce_list":
      return { kind: "list" as const, recordsId: scope.listId };
    case "saved_selector":
      return {
        kind: "saved_view" as const,
        recordsId: scope.selector.selectorId,
      };
    case "relationship":
      return { kind: "relationship" as const, recordsId: null };
    case "commerce_list_entry":
      return { kind: "list_entry" as const, recordsId: null };
    default:
      return assertNever(scope);
  }
}

function skillName(
  { skills }: AgentOperationsSnapshot,
  skillId: string,
): string {
  return skills.find((skill) => skill.skillId === skillId)?.title ?? skillId;
}

function agentSummary(
  agents: AgentOperationsSnapshot,
  starts: ReadonlyMap<string, number>,
  definition: AgentDefinition,
) {
  const installations = installationsOf(agents, definition.agentDefinitionId);
  const installed = new Set(
    installations.map(({ installationId }) => installationId),
  );
  return {
    agentId: definition.agentDefinitionId,
    name: definition.displayName,
    role: definition.role,
    purpose: definition.purpose,
    state: agentState(definition, installations),
    schedules: bounded(
      agents.scheduleBindings
        .filter(({ installationId }) => installed.has(installationId))
        .map((schedule) => scheduleView(agents, starts, schedule)),
      PARTS,
    ),
    skills: bounded(
      definition.currentRevision.skillRefs.map(({ skillId, revision }) => ({
        skillId,
        title: skillName(agents, skillId),
        revision,
      })),
      PARTS,
    ),
  };
}

function agentState(
  { lifecycle }: AgentDefinition,
  installations: AgentOperationsSnapshot["installations"],
): Static<typeof STATE> {
  if (lifecycle === "archived") return "archived";
  if (installations.some((one) => one.lifecycle === "active")) return "working";
  return installations.some((one) => one.lifecycle === "suspended")
    ? "suspended"
    : "not_started";
}

function installationsOf(agents: AgentOperationsSnapshot, agentId: string) {
  return agents.installations.filter(
    ({ agentDefinitionId, lifecycle }) =>
      agentDefinitionId === agentId && lifecycle !== "archived",
  );
}

function placeName(
  { areas }: AgentOperationsSnapshot,
  areaId: string,
): string | null {
  return areas.find((area) => area.areaId === areaId)?.name ?? null;
}

const EVERY = { hourly: "hour", daily: "day", weekly: "week" } as const;

function scheduleView(
  agents: AgentOperationsSnapshot,
  starts: ReadonlyMap<string, number>,
  { bindingId, spec, enabled, areaId, instructionBody }: ScheduleBinding,
) {
  const lastStart = starts.get(bindingId);
  return {
    every: EVERY[spec.cadence],
    weekday: spec.cadence === "weekly" ? spec.weekday : null,
    time:
      spec.cadence === "hourly"
        ? `:${String(spec.minuteOfHour).padStart(2, "0")}`
        : spec.timeOfDay,
    timeZone: spec.cadence === "hourly" ? null : spec.timezone,
    on: enabled,
    place: placeName(agents, areaId),
    task: instructionBody,
    lastStart: lastStart === undefined ? null : isoTime(lastStart),
  };
}

function bounded<Item>(items: readonly Item[], limit: number) {
  return { list: items.slice(0, limit), more: items.length > limit };
}
