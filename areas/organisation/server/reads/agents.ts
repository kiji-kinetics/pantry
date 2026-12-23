import {
  readAgentOperations,
  type AgentDefinition,
  type AgentOperationsSnapshot,
  type ScheduleBinding,
} from "@kiji-kinetics/agent/data/agent-operations";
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
import { Type, type Static } from "typebox";

const AGENTS = 40;
const PARTS = 20;
const REVISIONS = 10;

const STATE = oneOf(["working", "suspended", "not_started", "archived"]);
const SCHEDULE = Type.Object({
  every: oneOf(["hour", "day", "week"]),
  weekday: orNull(oneOf(["mon", "tue", "wed", "thu", "fri", "sat", "sun"])),
  /** `07:30`, or the minute of each hour as `:15`. */
  time: writtenText("pantry", 10),
  timeZone: orNull(writtenText("pantry", 60)),
  on: Type.Boolean(),
  place: orNull(writtenText("member", 200)),
  task: orNull(writtenText("member", 400)),
  /** The last time that it was due and started, in the time of the schedule. */
  lastStart: orNull(writtenText("pantry", 200)),
});
const SKILL = Type.Object({
  skillId: RECORD_ID,
  title: writtenText("member", 200),
  revision: Type.Integer(),
});

/** The agents of the shop, with what they do and when. */
export const agentsRead = defineRead({
  id: "agents.read",
  title: { en: "Agents of the shop", ja: "エージェント" },
  description:
    "Read the agents of the shop: what each one is for, whether it works now, its schedules and its skills. state not_started means that the agent is described and nobody put it to work; suspended means that a person paused it. A schedule with on false does not run. lastStart is the last time that a schedule started. Its agentId goes into agent_read, which gives the instructions and the earlier versions. For the work that an agent did call agent_work_read.",
  words: {
    en: "which agents do we have, Sous Chef agents, what does the agent do, which agent runs every morning, agent schedule, is the agent paused, skills of the agent, automatic tasks, agents that work for the shop",
    ja: "どんなエージェントがいますか、エージェントの一覧、エージェントは何をしますか、毎朝動くエージェント、エージェントの予定、止まっているエージェント、エージェントを止める、エージェントのスキル、自動の仕事、働いているエージェント、自動で始まるエージェント",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "agents", id: null }),
  view: Type.Object(
    boundedList(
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
  ),
  run: async ({ scope }: ReadContext<unknown>) => {
    const agents = await readAgentOperations(
      scope.database,
      scope.organisationId,
    );
    return {
      kind: "found",
      view: {
        agents: agents.definitions.map((definition) =>
          agentSummary(agents, definition),
        ),
        more: agents.definitions.length > AGENTS,
      },
    };
  },
});

/** One agent, with its instructions and its earlier versions. */
export const agentRead = defineRead({
  id: "agent.read",
  title: { en: "One agent", ja: "エージェントの詳細" },
  description:
    "Read one agent of the shop: its instructions, where it works, what starts it, which permissions it has, and its versions, the newest first. agentId comes from agents_read. permissions are the capabilities that were given to the agent, and asksFor those that its description asks for; a name in asksFor that is not in permissions was not given. startedBy are the events that start it without a schedule. openProposals counts the changes to the agent that wait for a decision.",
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
    instructions: writtenText("member", 8_000),
    places: Type.Object(
      boundedList(
        "list",
        Type.Object({
          name: writtenText("member", 200),
          responsibility: writtenText("member", 400),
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
    openProposals: Type.Integer(),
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
    const [revisions, members] = await Promise.all([
      readAgentDefinitionRevisions(
        scope.database,
        scope.organisationId,
        agentId,
      ),
      listOrganisationMembers({
        db: scope.database,
        organisationId: scope.organisationId,
      }),
    ]);
    const people = new Map<string, string>(
      members.map(({ userId, displayName }) => [userId, displayName]),
    );
    const installations = installationsOf(agents, agentId);
    const installed = new Set(
      installations.map(({ installationId }) => installationId),
    );
    const places = installations.flatMap(({ areaAssignments }) =>
      areaAssignments.map(({ areaId, responsibility }) => ({
        name: placeName(agents, areaId) ?? areaId,
        responsibility,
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
        ...agentSummary(agents, definition),
        instructions,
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
        openProposals: agents.configurationProposals.filter(
          ({ installationId, status }) =>
            status === "open" && installed.has(installationId),
        ).length,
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

function agentSummary(
  agents: AgentOperationsSnapshot,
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
        .map((schedule) => scheduleView(agents, schedule)),
      PARTS,
    ),
    skills: bounded(
      definition.currentRevision.skillRefs.map(({ skillId, revision }) => ({
        skillId,
        title:
          agents.skills.find((skill) => skill.skillId === skillId)?.title ??
          skillId,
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
  {
    spec,
    enabled,
    areaId,
    instructionBody,
    lastDispatchedWindow,
  }: ScheduleBinding,
) {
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
    lastStart: lastDispatchedWindow,
  };
}

/** A bounded list with its `more`, as the view of this file nests them. */
function bounded<Item>(items: readonly Item[], limit: number) {
  return { list: items.slice(0, limit), more: items.length > limit };
}
