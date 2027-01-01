import {
  openCandidate,
  type EvalView,
  type MemoryView,
  type OperationWords,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { chatScopeOf } from "@kiji-kinetics/operations/read-member";
import {
  allCards,
  cardFact,
  type WaitingCard,
  type WaitingCardSource,
} from "@kiji-kinetics/operations/waiting-cards";

import { readEvalViews } from "./evals/access";
import { readMemoryViews } from "./memory/access";

function memoryCards({
  memoryId,
  headRevision,
  revisions,
}: MemoryView): readonly WaitingCard[] {
  const candidate = openCandidate({ revisions });
  return candidate === null
    ? []
    : [
        reviewCard(
          {
            id: memoryId,
            title: { en: "Keep a memory", ja: "記憶を保存" },
            done: { en: "The memory is in use.", ja: "記憶を保存しました。" },
            facts: cardFact({ en: "It says", ja: "内容" }, candidate.statement),
          },
          "memories/commands",
          { memoryId, expectedRevision: headRevision },
          candidate.revision,
        ),
      ];
}

function evalCards({
  evalId,
  headRevision,
  revisions,
}: EvalView): readonly WaitingCard[] {
  const candidate = openCandidate({ revisions });
  return candidate === null
    ? []
    : [
        reviewCard(
          {
            id: evalId,
            title: { en: "Keep an eval", ja: "評価を保存" },
            done: { en: "The eval is in use.", ja: "評価を保存しました。" },
            facts: [
              ...cardFact(
                { en: "Name", ja: "名前" },
                candidate.title,
                "written",
              ),
              ...cardFact(
                { en: "Examples", ja: "例の数" },
                String(candidate.scenarios.length),
              ),
            ],
          },
          "evals/commands",
          { evalId, expectedRevision: headRevision },
          candidate.revision,
        ),
      ];
}

function reviewCard(
  {
    done,
    ...card
  }: Pick<WaitingCard, "id" | "title" | "facts"> &
    Readonly<{ done: OperationWords }>,
  path: string,
  record: Readonly<Record<string, unknown>>,
  revision: number,
): WaitingCard {
  const answer = (kind: "accept" | "reject") => ({
    path,
    body: {
      ...record,
      commandId: `voice-${kind}-${card.id}-${String(revision)}`,
      kind,
      revision,
    },
  });
  return {
    ...card,
    version: revision,
    level: 2,
    heardBy: "person",
    allow: { ...answer("accept"), done },
    refuse: answer("reject"),
  };
}

export const brainCards: readonly WaitingCardSource<Env>[] = [
  {
    kind: "memory",
    read: async (context) => {
      const memories = await readMemoryViews(
        context.env,
        chatScopeOf(context),
        context.scope,
      );
      return memories.ok
        ? allCards(memories.value.flatMap(memoryCards))
        : { cards: [], more: true };
    },
  },
  {
    kind: "eval",
    read: async (context) => {
      const evals = await readEvalViews(
        context.env,
        chatScopeOf(context),
        context.scope,
      );
      return evals.ok
        ? allCards(evals.value.flatMap(evalCards))
        : { cards: [], more: true };
    },
  },
];
