import type { AgentSkillRef } from "@kiji-kinetics/control-api";
import type { AgentOperationsSnapshot } from "@kiji-kinetics/agent/data/agent-operations";
import { longTextFacts } from "@kiji-kinetics/operations/draft-change";
import {
  defineOperation,
  refused,
  type OperationRefused,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { RECORD_ID } from "@kiji-kinetics/operations/read";
import { Type } from "typebox";
import {
  agentChange,
  AGENT_STEP,
  AREA_NAME,
  findArea,
  findSkill,
  isRefused,
  LABELS,
  named,
  PAGE_VERSION,
  sameName,
  SKILL_NAME,
  typedText,
  type AgentPlan,
  type AgentRefusal,
} from "./agent-change";

const SKILL_TEXT = typedText(1, 50_000);

const SKILL_LABELS = {
  text: { en: "Text of the skill", ja: "スキルの内容" },
  kind: { en: "Content", ja: "内容の種類" },
} as const satisfies Readonly<Record<string, Words>>;

const SENSITIVITY_WORDS = {
  ordinary: { en: "Ordinary", ja: "通常" },
  sensitive: { en: "Sensitive", ja: "機密" },
} as const satisfies Readonly<Record<string, Words>>;

const SKILL_OUTCOME = Type.Object(
  {
    skillId: RECORD_ID,
    version: Type.Integer({ minimum: 1 }),
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

const SKILL_STEP = {
  ...AGENT_STEP,
  subject: (
    _input: unknown,
    outcome: Readonly<{ skillId: string }> | null,
  ) => ({
    type: "agent_skill",
    id: outcome?.skillId ?? null,
  }),
  level: 3,
  undo: { kind: "final" },
} as const;

type SkillMade = Readonly<{
  skillId: string;
  version: number;
  changed: boolean;
}>;

export const agentSkillCreate = defineOperation({
  ...SKILL_STEP,
  id: "agent_skill.create",
  title: { en: "Add a skill", ja: "スキルを追加" },
  description:
    "Write a new skill for the agents of the shop: a title, and the text that tells an agent how to do one kind of work. Use sensitive true when the text holds something that not every member should read. No agent uses the skill before agent_change or agent_skill_attach gives it to an agent or to an area.",
  words: {
    en: "new skill, teach the agents, write a checklist for the agent, how-to for the agent, playbook",
    ja: "スキルを作る、エージェントに教える、マニュアルを書く、チェックリストを渡す",
  },
  repeat: "key",
  input: Type.Object(
    {
      title: typedText(2, 120),
      text: SKILL_TEXT,
      sensitive: Type.Optional(Type.Boolean()),
    },
    { additionalProperties: false },
  ),
  outcome: SKILL_OUTCOME,
  next: "No agent uses the skill yet. agent_change gives it to one agent, and agent_skill_attach gives it to an area.",
  say: {
    en: ({ changed }) =>
      changed ? "The skill is ready." : "The shop has this skill already.",
    ja: ({ changed }) =>
      changed ? "スキルを追加しました。" : "このスキルはすでにあります。",
  },
  ...agentChange(
    (
      { skills },
      input: Readonly<{ title: string; text: string; sensitive?: boolean }>,
    ): AgentPlan<SkillMade> => {
      const title = input.title.trim();
      const text = input.text.trim();
      const sensitivity = input.sensitive === true ? "sensitive" : "ordinary";
      const facts = [
        named(LABELS.name, title),
        {
          label: SKILL_LABELS.kind,
          before: null,
          after: SENSITIVITY_WORDS[sensitivity],
        },
        ...longTextFacts(SKILL_LABELS.text, null, text),
      ];
      const same = skills.find(
        (skill) =>
          skill.lifecycle === "published" && sameName(skill.title, title),
      );
      if (same !== undefined)
        return same.currentRevision.markdownBody === text &&
          same.sensitivity === sensitivity
          ? {
              kind: "unchanged",
              facts,
              outcome: {
                skillId: same.skillId,
                version: same.currentRevision.revision,
                changed: false,
              },
            }
          : refused("name_taken");
      return {
        kind: "change",
        command: {
          kind: "create_skill",
          title,
          sensitivity,
          markdownBody: text,
        },
        facts,
        outcome: ({ recordId }) => ({
          skillId: recordId,
          version: 1,
          changed: true,
        }),
      };
    },
  ),
});

export const agentSkillChange = defineOperation({
  ...SKILL_STEP,
  id: "agent_skill.change",
  title: { en: "Change a skill", ja: "スキルを変更" },
  description:
    "Publish a new version of the text of one skill. Give the whole new text: it takes the place of the old one. Read the text first with agent_skill_read. An agent that has the skill keeps its version until agent_change gives it the new one.",
  words: {
    en: "edit a skill, correct the checklist of the agent, update the playbook, rewrite the skill",
    ja: "スキルを直す、マニュアルを更新する、チェックリストを変える、スキルを書き換える",
  },
  input: Type.Object(
    { skill: SKILL_NAME, text: SKILL_TEXT, version: PAGE_VERSION },
    { additionalProperties: false },
  ),
  outcome: SKILL_OUTCOME,
  next: "An agent keeps the earlier version of a skill. To give an agent the new one, call agent_change with the skill as title@version, and then agent_version_use.",
  readBack: "agent_skill_read",
  say: {
    en: ({ changed, version }) =>
      changed
        ? `Version ${version} of the skill is published.`
        : "The skill has this text already.",
    ja: ({ changed, version }) =>
      changed
        ? `スキルのバージョン${version}を公開しました。`
        : "スキルはすでにこの内容です。",
  },
  ...agentChange(
    (
      shop,
      input: Readonly<{ skill: string; text: string; version?: number }>,
    ): AgentPlan<SkillMade> => {
      const skill = findSkill(shop, input.skill);
      if (isRefused(skill)) return skill;
      const { skillId, title, currentRevision } = skill.row;
      const { revision, markdownBody } = currentRevision;
      const text = input.text.trim();
      const facts = [
        named(LABELS.skill, title),
        ...longTextFacts(SKILL_LABELS.text, markdownBody, text),
      ];
      if (text === markdownBody)
        return {
          kind: "unchanged",
          facts,
          outcome: { skillId, version: revision, changed: false },
        };
      if (input.version !== undefined && input.version !== revision)
        return refused("version_changed");
      return {
        kind: "change",
        command: {
          kind: "publish_skill_revision",
          skillId,
          expectedRevision: revision,
          markdownBody: text,
        },
        facts,
        outcome: () => ({ skillId, version: revision + 1, changed: true }),
      };
    },
  ),
});

type Attached = Readonly<{
  areaId: string;
  skillId: string;
  version: number;
  changed: boolean;
}>;

export const agentSkillAttach = defineOperation({
  ...SKILL_STEP,
  id: "agent_skill.attach",
  title: { en: "Give a skill to an area", ja: "エリアにスキルを追加" },
  description:
    "Give one skill to an area of work, so that each agent that works there can use it. The area keeps the newest version of today. To give a skill to one agent only, use agent_change.",
  words: {
    en: "bind a skill to an area, share a skill with the team of agents, all agents of the area use this skill",
    ja: "エリアにスキルを付ける、エリアの全員が使うスキル、スキルを共有する",
  },
  input: Type.Object(
    { area: AREA_NAME, skill: SKILL_NAME },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      areaId: RECORD_ID,
      skillId: RECORD_ID,
      version: Type.Integer({ minimum: 1 }),
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  say: {
    en: ({ changed }) =>
      changed
        ? "The agents of the area have the skill now."
        : "The area has this skill already.",
    ja: ({ changed }) =>
      changed
        ? "エリアにスキルを追加しました。"
        : "エリアにはすでにこのスキルがあります。",
  },
  ...agentChange(
    (
      shop,
      input: Readonly<{ area: string; skill: string }>,
    ): AgentPlan<Attached> => {
      const area = findArea(shop, input.area);
      if (isRefused(area)) return area;
      const skill = findSkill(shop, input.skill);
      if (isRefused(skill)) return skill;
      const { areaId, name } = area.row;
      const { skillId, title, currentRevision } = skill.row;
      const facts = [named(LABELS.area, name), named(LABELS.skill, title)];
      const bound = shop.bindings.find(
        (binding) => binding.targetId === areaId && binding.skillId === skillId,
      );
      if (bound !== undefined)
        return {
          kind: "unchanged",
          facts,
          outcome: {
            areaId,
            skillId,
            version: bound.skillRevision,
            changed: false,
          },
        };
      const version = currentRevision.revision;
      return {
        kind: "change",
        command: {
          kind: "bind_skill",
          targetKind: "area",
          targetId: areaId,
          skillId,
          skillRevision: version,
        },
        facts,
        outcome: () => ({ areaId, skillId, version, changed: true }),
      };
    },
  ),
});

export function chosenSkills(
  shop: AgentOperationsSnapshot,
  names: readonly string[],
  attached: readonly AgentSkillRef[],
): readonly AgentSkillRef[] | OperationRefused<AgentRefusal> {
  const refs: AgentSkillRef[] = [];
  for (const given of names) {
    const pinned = /^(.+)@([1-9][0-9]{0,8})$/u.exec(given.trim());
    const skill = findSkill(shop, pinned?.[1] ?? given);
    if (isRefused(skill)) return skill;
    const { skillId, currentRevision } = skill.row;
    if (refs.some((ref) => ref.skillId === skillId)) continue;
    const kept = attached.find((ref) => ref.skillId === skillId);
    refs.push({
      skillId,
      revision:
        pinned?.[2] === undefined
          ? (kept?.revision ?? currentRevision.revision)
          : Number(pinned[2]),
    });
  }
  return refs;
}

export function skillTitle(
  { skills }: AgentOperationsSnapshot,
  { skillId, revision }: AgentSkillRef,
): string {
  const title = skills.find((skill) => skill.skillId === skillId)?.title;
  return `${title ?? skillId} (${revision})`;
}
