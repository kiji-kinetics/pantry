import { acceptedRevision } from "@kiji-kinetics/control-api";
import type {
  EvalRunView,
  EvalView,
  MemoryEvidence,
  MemoryRevisionState,
  MemoryView,
} from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";

import { evalConfigurationVerdict } from "@kiji-kinetics/control-api";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

import { isRunInProgress } from "./evals-model";
import { evidenceKindLabel, evidenceText } from "./model";

/** The words of the learning flow and of each line of its log. */
const MESSAGES = defineMessages({
  en: {
    source: {
      proposal_correction: "Corrections of email replies",
      operator_instruction: "Instructions of a person",
      case_observation: "Observations in a Case",
    },
    aPerson: "A person",
    theAgent: "The agent",
    memory: (statement: string) => `the memory "${statement}"`,
    eval: (title: string) => `the eval "${title}"`,
    anEval: "an eval",
    proposed: (author: string, subject: string) =>
      `${author} proposed ${subject}.`,
    accepted: (subject: string) => `A person accepted ${subject}.`,
    declined: (subject: string) => `A person declined ${subject}.`,
    revoked: (subject: string) => `A person revoked ${subject}.`,
    runInProgress: (title: string) => `A run of "${title}" is in progress.`,
    runCancelled: (title: string) => `A run of "${title}" was cancelled.`,
    runIncomplete: (title: string) =>
      `A run of "${title}" ended with no complete result.`,
    runFinished: (title: string, parts: readonly string[]) =>
      `A run of "${title}" finished: ${parts.join(", ")}.`,
    proposedMemory: "the proposed memory",
    memoryInUse: "the memory in use",
    passed: (name: string) => `${name} passed`,
    failed: (name: string) => `${name} failed`,
    noCompleteAnswer: (name: string) => `${name} has no complete answer`,
    knowledgePage: "The Knowledge page",
    evalRun: "An eval run",
  },
  ja: {
    source: {
      proposal_correction: "メール返信の修正",
      operator_instruction: "スタッフの指示",
      case_observation: "ケースでの観察",
    },
    aPerson: "スタッフ",
    theAgent: "エージェント",
    memory: (statement) => `メモリー「${statement}」`,
    eval: (title) => `テスト「${title}」`,
    anEval: "テスト",
    proposed: (author, subject) => `${author}が${subject}を提案しました。`,
    accepted: (subject) => `スタッフが${subject}を承認しました。`,
    declined: (subject) => `スタッフが${subject}を却下しました。`,
    revoked: (subject) => `スタッフが${subject}を取り消しました。`,
    runInProgress: (title) => `テスト「${title}」を実行しています。`,
    runCancelled: (title) => `テスト「${title}」の実行はキャンセルされました。`,
    runIncomplete: (title) =>
      `テスト「${title}」の実行は、完全な結果がないまま終わりました。`,
    runFinished: (title, parts) =>
      `テスト「${title}」の実行が終わりました: ${parts.join("、")}。`,
    proposedMemory: "提案中のメモリー",
    memoryInUse: "使用中のメモリー",
    passed: (name) => `${name}は合格`,
    failed: (name) => `${name}は不合格`,
    noCompleteAnswer: (name) => `${name}は完全な回答なし`,
    knowledgePage: "ナレッジのページ",
    evalRun: "テストの実行",
  },
});

function messages(): (typeof MESSAGES)["en"] {
  return MESSAGES[portalLanguage()];
}

/**
 * The learning loop as the records show it: what the agents learned from,
 * what was proposed, what was tried, what a person decided and what is in
 * use. Each number counts records that this person may read. Nothing here
 * reads a connected system.
 */
export type LearningFlow = Readonly<{
  /** The records that a Memory or an Eval cites, by their kind. */
  sources: readonly Readonly<{
    kind: MemoryEvidence["kind"];
    label: string;
    count: number;
  }>[];
  /** Versions of a Memory that the agent or a person proposed. */
  proposed: number;
  /** Runs of an Eval, in progress or settled. */
  runs: number;
  /** Decisions of a person: accepted, declined or revoked. */
  decisions: number;
  memoriesInUse: number;
  evalsInUse: number;
}>;

type LearningEventKind =
  "memory_proposed" | "eval_proposed" | "decision" | "eval_run";

/** One line of the learning log. */
export type LearningEvent = Readonly<{
  key: string;
  at: number;
  kind: LearningEventKind;
  /** Where the event came from, in words. */
  source: string;
  sentence: string;
  /** The record that the line is about. */
  target: Readonly<
    { kind: "memory"; memoryId: string } | { kind: "eval"; evalId: string }
  >;
}>;

const SOURCE_KINDS: readonly MemoryEvidence["kind"][] = [
  "proposal_correction",
  "operator_instruction",
  "case_observation",
  "case_context_collection",
];

function sourceLabel(kind: MemoryEvidence["kind"]): string {
  switch (kind) {
    case "proposal_correction":
    case "operator_instruction":
    case "case_observation":
      return messages().source[kind];
    // The same words as the evidence of one Memory.
    case "case_context_collection":
      return evidenceKindLabel(kind);
    default:
      return assertNever(kind, "Unexpected value");
  }
}

function countDecisions(revisions: readonly MemoryRevisionState[]): number {
  let decisions = 0;
  for (const revision of revisions)
    switch (revision.kind) {
      case "candidate":
        break;
      case "accepted":
      case "superseded":
        decisions += 1;
        break;
      case "rejected":
        // A reviewer's edit replaces a candidate. It decides nothing.
        if (revision.rejection.reason === "declined") decisions += 1;
        break;
      case "revoked":
        decisions += 2;
        break;
      default:
        assertNever(revision, "Unexpected value");
    }
  return decisions;
}

export function learningFlow(
  memories: readonly MemoryView[],
  evals: readonly EvalView[],
  runs: Readonly<Record<string, readonly EvalRunView[]>>,
): LearningFlow {
  const cited = new Map<MemoryEvidence["kind"], Set<string>>();
  const cite = (evidence: readonly MemoryEvidence[]): void => {
    for (const record of evidence) {
      const records = cited.get(record.kind) ?? new Set<string>();
      records.add(JSON.stringify(record));
      cited.set(record.kind, records);
    }
  };
  let proposed = 0;
  let decisions = 0;
  for (const memory of memories) {
    proposed += memory.revisions.length;
    decisions += countDecisions(memory.revisions);
    for (const revision of memory.revisions) cite(revision.evidence);
  }
  for (const entry of evals) {
    decisions += countDecisions(entry.revisions);
    for (const revision of entry.revisions) cite(revision.evidence);
  }
  return {
    sources: SOURCE_KINDS.flatMap((kind) => {
      const count = cited.get(kind)?.size ?? 0;
      return count === 0 ? [] : [{ kind, label: sourceLabel(kind), count }];
    }),
    proposed,
    runs: Object.values(runs).reduce((sum, list) => sum + list.length, 0),
    decisions,
    memoriesInUse: memories.filter(
      (memory) => acceptedRevision(memory) !== null,
    ).length,
    evalsInUse: evals.filter((entry) => acceptedRevision(entry) !== null)
      .length,
  };
}

function shorten(text: string): string {
  return text.length > 140 ? `${text.slice(0, 137)}...` : text;
}

function authorWords(
  by: Readonly<{ kind: "agent" | "operator" | "pantry" }>,
): string {
  return by.kind === "operator" ? messages().aPerson : messages().theAgent;
}

/** The decisions that the states of one version record, each with its time. */
function decisionEvents(
  revision: MemoryRevisionState & Readonly<{ revision: number }>,
  subject: string,
): readonly Readonly<{ at: number; sentence: string; step: string }>[] {
  const words = messages();
  switch (revision.kind) {
    case "candidate":
      return [];
    case "accepted":
      return [
        {
          at: revision.acceptance.decidedAt,
          sentence: words.accepted(subject),
          step: "accepted",
        },
      ];
    case "superseded":
      return [
        {
          at: revision.acceptance.decidedAt,
          sentence: words.accepted(subject),
          step: "accepted",
        },
      ];
    case "rejected":
      return revision.rejection.reason === "declined"
        ? [
            {
              at: revision.rejection.decidedAt,
              sentence: words.declined(subject),
              step: "declined",
            },
          ]
        : [];
    case "revoked":
      return [
        {
          at: revision.acceptance.decidedAt,
          sentence: words.accepted(subject),
          step: "accepted",
        },
        {
          at: revision.revocation.decidedAt,
          sentence: words.revoked(subject),
          step: "revoked",
        },
      ];
    default:
      return assertNever(revision, "Unexpected value");
  }
}

function runSentence(run: EvalRunView, title: string): string {
  const words = messages();
  if (isRunInProgress(run)) return words.runInProgress(title);
  if (run.state === "cancelled") return words.runCancelled(title);
  if (run.state !== "completed") return words.runIncomplete(title);
  const parts = run.configurations.map((configuration) => {
    const verdicts = run.routes.map((route) =>
      evalConfigurationVerdict(run, configuration.kind, route),
    );
    const name =
      configuration.kind === "candidate"
        ? words.proposedMemory
        : words.memoryInUse;
    if (verdicts.every((verdict) => verdict === "passed"))
      return words.passed(name);
    if (verdicts.some((verdict) => verdict === "failed"))
      return words.failed(name);
    return words.noCompleteAnswer(name);
  });
  return words.runFinished(title, parts);
}

/** The learning log, the newest event first. */
export function learningLog(
  memories: readonly MemoryView[],
  evals: readonly EvalView[],
  runs: Readonly<Record<string, readonly EvalRunView[]>>,
): readonly LearningEvent[] {
  const words = messages();
  const events: LearningEvent[] = [];
  for (const memory of memories) {
    const target = { kind: "memory", memoryId: memory.memoryId } as const;
    for (const revision of memory.revisions) {
      const subject = words.memory(shorten(revision.statement));
      const source = evidenceText(revision.evidence);
      events.push({
        key: `memory:${memory.memoryId}:${String(revision.revision)}:proposed`,
        at: revision.proposedAt,
        kind: "memory_proposed",
        source,
        sentence: words.proposed(authorWords(revision.proposedBy), subject),
        target,
      });
      for (const decision of decisionEvents(revision, subject))
        events.push({
          key: `memory:${memory.memoryId}:${String(revision.revision)}:${decision.step}`,
          at: decision.at,
          kind: "decision",
          source: words.knowledgePage,
          sentence: decision.sentence,
          target,
        });
    }
  }
  for (const entry of evals) {
    const target = { kind: "eval", evalId: entry.evalId } as const;
    for (const revision of entry.revisions) {
      const subject = words.eval(shorten(revision.title));
      events.push({
        key: `eval:${entry.evalId}:${String(revision.revision)}:proposed`,
        at: revision.proposedAt,
        kind: "eval_proposed",
        source: evidenceText(revision.evidence),
        sentence: words.proposed(authorWords(revision.proposedBy), subject),
        target,
      });
      for (const decision of decisionEvents(revision, subject))
        events.push({
          key: `eval:${entry.evalId}:${String(revision.revision)}:${decision.step}`,
          at: decision.at,
          kind: "decision",
          source: words.knowledgePage,
          sentence: decision.sentence,
          target,
        });
    }
    const title = shorten(
      (acceptedRevision(entry) ?? entry.revisions.at(-1))?.title ??
        words.anEval,
    );
    for (const run of runs[entry.evalId] ?? [])
      events.push({
        key: `run:${run.runId}`,
        at: isRunInProgress(run) ? run.startedAt : run.settledAt,
        kind: "eval_run",
        source: words.evalRun,
        sentence: runSentence(run, title),
        target,
      });
  }
  return events.sort((left, right) => right.at - left.at);
}
