import React from "react";

import type { EvalView, MemoryView } from "@kiji-kinetics/control-api";

import { isPrimaryNavigationClick } from "@kiji-kinetics/ui/page-address";
import { EmptyState } from "@kiji-kinetics/ui/index";
import type { KnowledgeState } from "@kiji-kinetics/area-brain-contract/ui/features/brain/address";
import { openEvalCandidate } from "./evals-model";
import { KnowledgeRows, type KnowledgeLinks } from "./knowledge";
import { evalRow, memoryRow, type KnowledgeRow } from "./knowledge-model";
import { openCandidate, overviewCounts } from "./model";
import type { SeenRecords } from "./seen";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { BRAIN_MESSAGES } from "./brain-messages";

const MESSAGES = defineMessages({
  en: {
    atAGlance: "At a glance",
    evalsToReview: "Evals to review",
    nothingToReview: "Nothing to review",
    nothingToReviewDetail:
      "A proposed memory or eval appears here. The agent does not use it until an owner or admin accepts it.",
    waitingRecords: "Records that wait for review",
    statusUnavailable: "Review status is unavailable.",
    nothingAwaits: "Nothing awaits review.",
    awaitOwner: (count: number) =>
      count === 1
        ? "1 item awaits review by an owner or admin."
        : `${String(count)} items await review by an owner or admin.`,
    awaitYou: (count: number) =>
      count === 1
        ? "1 item waits for your decision."
        : `${String(count)} items wait for your decision.`,
  },
  ja: {
    atAGlance: "概要",
    evalsToReview: "確認するテスト",
    nothingToReview: "確認するものはありません",
    nothingToReviewDetail:
      "提案されたメモリーやテストがここに表示されます。オーナーか管理者が承認するまで、エージェントは使いません。",
    waitingRecords: "確認待ちの記録",
    statusUnavailable: "確認の状況を表示できません。",
    nothingAwaits: "確認待ちのものはありません。",
    awaitOwner: (count) =>
      `${String(count)}件がオーナーか管理者の確認を待っています。`,
    awaitYou: (count) => `${String(count)}件があなたの判断を待っています。`,
  },
});

type OverviewMessages = (typeof MESSAGES)["en"];

/**
 * The counts as filters, then what waits for a decision. The heading of the
 * list is the present state in one sentence.
 *
 * `toDecide` is how many items wait for this person. It is null while the
 * page does not know it.
 */
export function BrainOverview(props: {
  readonly memories: readonly MemoryView[];
  readonly evals: readonly EvalView[] | null;
  readonly toDecide: number | null;
  readonly canManage: boolean;
  readonly seen: SeenRecords;
  readonly onSeen: (key: string, changedAt: number | null) => void;
  readonly links: KnowledgeLinks;
  readonly stateHref: (state: KnowledgeState) => string;
  readonly onState: (state: KnowledgeState) => void;
  readonly evalsHref: string;
  readonly onOpenEvals: () => void;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(BRAIN_MESSAGES);
  const counts = overviewCounts(props.memories);
  const evalsToReview =
    props.evals === null
      ? null
      : props.evals.filter((entry) => openEvalCandidate(entry) !== null).length;
  // What waits for a decision, of both kinds, the most recent change first.
  const waiting: KnowledgeRow[] = [];
  for (const memory of props.memories) {
    const row = openCandidate(memory) === null ? null : memoryRow(memory);
    if (row !== null) waiting.push(row);
  }
  for (const entry of props.evals ?? []) {
    const row = openEvalCandidate(entry) === null ? null : evalRow(entry);
    if (row !== null) waiting.push(row);
  }
  waiting.sort((left, right) => (right.changedAt ?? 0) - (left.changedAt ?? 0));
  return (
    <>
      <section aria-labelledby="brain-summary">
        <h2 className="visually-hidden" id="brain-summary">
          {messages.atAGlance}
        </h2>
        <ul className="brain-counts">
          <BrainCount
            label={shared.waitingForReview}
            value={counts.needsReview}
            href={props.stateHref("review")}
            onOpen={() => props.onState("review")}
          />
          <BrainCount
            label={shared.inUse}
            value={counts.inUse}
            href={props.stateHref("in_use")}
            onOpen={() => props.onState("in_use")}
          />
          <BrainCount
            label={shared.notInUse}
            value={counts.notInUse}
            href={props.stateHref("not_in_use")}
            onOpen={() => props.onState("not_in_use")}
          />
          {evalsToReview === null ? null : (
            <BrainCount
              label={messages.evalsToReview}
              value={evalsToReview}
              href={props.evalsHref}
              onOpen={props.onOpenEvals}
            />
          )}
        </ul>
      </section>
      <section className="brain-kind" aria-labelledby="brain-status-line">
        {/* With nothing to review, the empty state says so one time. */}
        <h2
          className={
            waiting.length === 0 && props.toDecide === 0
              ? "visually-hidden"
              : "brain-kind-heading"
          }
          id="brain-status-line"
        >
          {statusLine(messages, props.toDecide, props.canManage)}
        </h2>
        {waiting.length === 0 ? (
          <EmptyState
            title={messages.nothingToReview}
            description={messages.nothingToReviewDetail}
          />
        ) : (
          <KnowledgeRows
            label={messages.waitingRecords}
            rows={waiting}
            seen={props.seen}
            showKind
            impliedStatus={shared.needsReview}
            links={props.links}
            onSeen={props.onSeen}
          />
        )}
      </section>
    </>
  );
}

function statusLine(
  messages: OverviewMessages,
  toDecide: number | null,
  canManage: boolean,
): string {
  if (toDecide === null) return messages.statusUnavailable;
  if (toDecide === 0) return messages.nothingAwaits;
  return canManage
    ? messages.awaitYou(toDecide)
    : messages.awaitOwner(toDecide);
}

function BrainCount(props: {
  readonly label: string;
  readonly value: number;
  readonly href: string;
  readonly onOpen: () => void;
}): React.ReactNode {
  return (
    <li>
      <a
        className="brain-count"
        href={props.href}
        onClick={(event) => {
          if (!isPrimaryNavigationClick(event)) return;
          event.preventDefault();
          props.onOpen();
        }}
      >
        <span className="brain-count-label">{props.label}</span>
        <span className="brain-count-value">{props.value}</span>
      </a>
    </li>
  );
}
