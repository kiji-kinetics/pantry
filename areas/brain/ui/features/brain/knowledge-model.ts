import type { EvalView, MemoryView } from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";

import type {
  AgentDefinition,
} from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import type { Skill } from "@kiji-kinetics/control-api";
import { formatLifecycle } from "@kiji-kinetics/ui/formatting";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type { StatusChipStatus } from "@kiji-kinetics/ui/status-chip";
import type { KnowledgeState } from "@kiji-kinetics/area-brain-contract/ui/features/brain/address";
import {
  acceptedEval,
  evalStatuses,
  leadEval,
  openEvalCandidate,
} from "./evals-model";
import {
  acceptedRevision,
  applicabilityLabel,
  lastChangedAt,
  leadRevision,
  memoryStatuses,
  openCandidate,
  revisionChangedAt,
} from "./model";
import { brainMessages } from "./brain-messages";

const MESSAGES = defineMessages({
  en: {
    kind: {
      memory: "Memory",
      evals: "Evals",
      // Playbooks are the skills of the agents: one name, as on the Skills tab.
      playbooks: "Skills",
      agents: "Agents",
    },
    evalScope: (scenarios: number) =>
      `Replies of one mailbox, ${scenarios === 1 ? "1 scenario" : `${scenarios} scenarios`}`,
    sensitiveSkill: "A skill for sensitive work",
    skill: "A skill that agents load",
    anAgent: "An agent",
    all: "All",
  },
  ja: {
    kind: {
      memory: "メモリー",
      evals: "テスト",
      playbooks: "スキル",
      agents: "エージェント",
    },
    evalScope: (scenarios) =>
      `1つのメールボックスの返信、シナリオ${scenarios}件`,
    sensitiveSkill: "機密性の高い作業用のスキル",
    skill: "エージェントが読み込むスキル",
    anAgent: "エージェント",
    all: "すべて",
  },
});

function messages(): (typeof MESSAGES)["en"] {
  return MESSAGES[portalLanguage()];
}

/** The kinds of record that the Knowledge view lists, in the rail's order. */
export type KnowledgeKind = "memory" | "evals" | "playbooks" | "agents";

export const KNOWLEDGE_KINDS: readonly KnowledgeKind[] = [
  "memory",
  "evals",
  "playbooks",
  "agents",
];

export function knowledgeKindLabel(kind: KnowledgeKind): string {
  return messages().kind[kind];
}

/** One record of the Knowledge list, whatever its kind. */
export type KnowledgeRow = Readonly<{
  kind: KnowledgeKind;
  id: string;
  title: string;
  /** Where it applies, in words. */
  scope: string;
  /** The time of its last change, when its record holds one. */
  changedAt: number | null;
  statuses: readonly StatusChipStatus[];
  /** What the record is doing now. One in use can also have a candidate. */
  states: readonly KnowledgeState[];
}>;

function reviewedStates(
  waits: boolean,
  inUse: boolean,
): readonly KnowledgeState[] {
  if (waits && inUse) return ["review", "in_use"];
  if (waits) return ["review"];
  return inUse ? ["in_use"] : ["not_in_use"];
}

export function memoryRow(memory: MemoryView): KnowledgeRow | null {
  const lead = leadRevision(memory);
  if (lead === null) return null;
  return {
    kind: "memory",
    id: memory.memoryId,
    title: lead.statement,
    scope: applicabilityLabel(lead.applicability),
    changedAt: lastChangedAt(memory),
    statuses: memoryStatuses(memory),
    states: reviewedStates(
      openCandidate(memory) !== null,
      acceptedRevision(memory) !== null,
    ),
  };
}

function evalChangedAt(view: EvalView): number {
  let latest = 0;
  for (const revision of view.revisions)
    latest = Math.max(
      latest,
      revision.proposedAt,
      revisionChangedAt(revision) ?? 0,
    );
  return latest;
}

export function evalRow(view: EvalView): KnowledgeRow | null {
  const lead = leadEval(view);
  if (lead === null) return null;
  const scenarios = lead.scenarios.length;
  return {
    kind: "evals",
    id: view.evalId,
    title: lead.title,
    scope: messages().evalScope(scenarios),
    changedAt: evalChangedAt(view),
    statuses: evalStatuses(view),
    states: reviewedStates(
      openEvalCandidate(view) !== null,
      acceptedEval(view) !== null,
    ),
  };
}

export function playbookRow(skill: Skill): KnowledgeRow {
  const published = skill.lifecycle === "published";
  return {
    kind: "playbooks",
    id: skill.skillId,
    title: skill.title,
    scope:
      skill.sensitivity === "sensitive"
        ? messages().sensitiveSkill
        : messages().skill,
    changedAt: null,
    // A published skill is the normal state, as on the Skills tab.
    statuses: published
      ? []
      : [{ kind: "neutral", label: formatLifecycle("archived") }],
    states: [published ? "in_use" : "not_in_use"],
  };
}

export function agentRow(agent: AgentDefinition): KnowledgeRow {
  const active = agent.lifecycle === "active";
  return {
    kind: "agents",
    id: agent.agentDefinitionId,
    title: agent.displayName,
    scope: agent.purpose.length > 0 ? agent.purpose : messages().anAgent,
    changedAt: null,
    // An active agent is the normal state, as on the Agents page.
    statuses: active
      ? []
      : [{ kind: "neutral", label: formatLifecycle("archived") }],
    states: [active ? "in_use" : "not_in_use"],
  };
}

/**
 * The order of one kind: what waits for a decision first, then the rest.
 * Each group has its most recent change first. Records with no time keep the
 * order of their read.
 */
export function rowsForReview(
  rows: readonly KnowledgeRow[],
): readonly KnowledgeRow[] {
  return [...rows].sort(
    (left, right) =>
      Number(right.states.includes("review")) -
        Number(left.states.includes("review")) ||
      (right.changedAt ?? 0) - (left.changedAt ?? 0),
  );
}

/** The rows that a state filter and a search leave. */
export function filterRows(
  rows: readonly KnowledgeRow[],
  state: KnowledgeState | null,
  search: string,
): readonly KnowledgeRow[] {
  const words = search
    .toLocaleLowerCase()
    .split(/\s+/u)
    .filter((word) => word.length > 0);
  return rows.filter((row) => {
    if (state !== null && !row.states.includes(state)) return false;
    const text = `${row.title} ${row.scope}`.toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export function stateFilterLabel(state: KnowledgeState | null): string {
  const shared = brainMessages();
  switch (state) {
    case null:
      return messages().all;
    case "review":
      return shared.needsReview;
    case "in_use":
      return shared.inUse;
    case "not_in_use":
      return shared.notInUse;
    default:
      return assertNever(state, "Unexpected value");
  }
}
