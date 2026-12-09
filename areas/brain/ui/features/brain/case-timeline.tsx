import React from "react";

import type { AgentRole } from "@kiji-kinetics/contracts";
import type {
  CaseTimelineCase,
  CaseTimelineDay,
  CaseTimelineOutcomeKind,
} from "@kiji-kinetics/control-api";
import { BRAIN_TEXTS } from "@kiji-kinetics/control-api/texts/brain";

import {
  TimeLanesFrame,
  TimeLanesNote,
} from "@kiji-kinetics/ui/time-lanes-frame";
import {
  duration,
  nowIn,
  periodWords,
  timeIn,
  TimeLanes,
  TimeLanesKey,
  usePeriodRange,
  type PeriodControl,
  type TimeLanesItem,
  type TimeLanesSection,
  type TimeLanesStep,
  type TimeLanesTone,
} from "@kiji-kinetics/ui/time-lanes";
import {
  EXECUTION_MESSAGES,
  originLabel,
} from "@kiji-kinetics/area-brain-contract/ui/features/brain/execution-model";
import { TIMELINE_MESSAGES } from "@kiji-kinetics/area-brain-contract/ui/features/brain/timeline-messages";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";

const MESSAGES = defineMessages({
  en: {
    loading: "Loading the Cases",
    truncated: (period: string) =>
      `There are more Cases ${period} than one view shows. The newest are shown.`,
    noCases: (period: string) => `No Cases ${period}`,
    noCasesDetail:
      "A Case appears here at the time it was filed, when you may read it.",
    label: "Cases on a timeline",
    /** The words around the bold count of the summary. */
    countBefore: "",
    countAfter: (count: number): string => (count === 1 ? " Case" : " Cases"),
    settled: "Settled",
    agent: "Agent",
    specialist: "Specialist agent",
    from: (time: string) => `from ${time}`,
    untitled: (origin: string) => `${origin} Case`,
    withheld: (count: number) =>
      count === 1
        ? "1 record of this Case is not shown to you."
        : `${String(count)} records of this Case are not shown to you.`,
    onSchedule: "Started on a schedule",
    throughApi: "Started through the API",
    arrivedFrom: (origin: string) => `Arrived from ${origin}`,
    holderStarted: (holder: string) => `${holder} started`,
    used: (context: string) => `Used ${context}`,
    waited: (time: string) => `Waited ${time} for a person`,
    memories: (count: number) =>
      count === 1 ? "1 memory" : `${String(count)} memories`,
    reads: (count: number) =>
      count === 1 ? "1 read" : `${String(count)} reads`,
    receipt: "Receipt recorded",
  },
  ja: {
    loading: "ケースを読み込んでいます",
    truncated: (period) =>
      `${period}のケースは、1つの表示に収まる数より多くあります。新しいものを表示しています。`,
    noCases: (period) => `${period}のケースはありません`,
    noCasesDetail:
      "ケースは、登録された時刻の位置に表示されます（読める場合）。",
    label: "タイムライン上のケース",
    countBefore: "ケース",
    countAfter: () => "件",
    settled: "完了",
    agent: "エージェント",
    specialist: "専門エージェント",
    from: (time) => `${time}から`,
    untitled: (origin) => `${origin}のケース`,
    withheld: (count) => `このケースの記録${String(count)}件は表示されません。`,
    onSchedule: "スケジュールで開始",
    throughApi: "API から開始",
    arrivedFrom: (origin) => `${origin}から届きました`,
    holderStarted: (holder) => `${holder}が開始`,
    used: (context) => `${context}を使用`,
    waited: (time) => `スタッフの対応を${time}待ちました`,
    memories: (count) => `メモリー${String(count)}件`,
    reads: (count) => `読み取り${String(count)}件`,
    receipt: "受領を記録",
  },
});

export type ActivityTimeline =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{ kind: "ready"; timeline: CaseTimelineDay }>;

/**
 * A day, a week or a month of Cases on a timeline. Each Case is one event: a bar in the
 * colour of whoever held it, its owner and its title. Cases that wait for a
 * person come first. A line joins a side Case to the Case that proposed it.
 * The details of a Case show in a card on hover, focus or click.
 */
export function CaseTimeline(props: {
  readonly timeline: ActivityTimeline;
  readonly control: PeriodControl;
  readonly now: number;
  readonly onReload: () => void;
  readonly onOpenCase: (caseId: string) => void;
}): React.ReactNode {
  const language = useLanguage();
  const messages = MESSAGES[language];
  const shared = TIMELINE_MESSAGES[language];
  const { timeline, control } = props;
  const { period } = control;
  const now = nowIn(period, props.now);
  const bounds = [period.from, period.to] as const;
  const [range, setRange] = usePeriodRange(period);
  return (
    <TimeLanesFrame
      control={control}
      now={now}
      status={
        timeline.kind === "loading"
          ? { kind: "loading", label: messages.loading }
          : timeline.kind === "failed"
            ? {
                kind: "failed",
                message: timeline.message,
                retry: props.onReload,
              }
            : { kind: "ready" }
      }
      range={range}
      onFit={() => setRange(null)}
      summary={
        timeline.kind === "ready" ? (
          <TimelineSummary cases={timeline.timeline.cases} />
        ) : null
      }
      notes={
        timeline.kind === "ready" && timeline.timeline.truncated ? (
          <TimeLanesNote>
            {messages.truncated(periodWords(period))}
          </TimeLanesNote>
        ) : null
      }
      empty={
        timeline.kind === "ready" && timeline.timeline.cases.length === 0
          ? {
              title: messages.noCases(periodWords(period)),
              detail: messages.noCasesDetail,
            }
          : null
      }
    >
      {timeline.kind === "ready" ? (
        <TimeLanes
          label={messages.label}
          sections={sections(language)}
          items={timeline.timeline.cases.map((event) =>
            caseItem(event, now, bounds, language, () =>
              props.onOpenCase(event.caseId),
            ),
          )}
          bounds={bounds}
          now={now}
          range={range}
          onRange={setRange}
          legend={<OwnerKey />}
          linkWords={{
            parent: shared.sideCaseOf,
            child: shared.started,
          }}
        />
      ) : null}
    </TimeLanesFrame>
  );
}

/**
 * The number of Cases in the period. Each lane is a state and shows its own
 * count, so the summary does not repeat them.
 */
function TimelineSummary(props: {
  readonly cases: readonly CaseTimelineCase[];
}): React.ReactNode {
  const messages = MESSAGES[useLanguage()];
  return (
    <span>
      {messages.countBefore}
      <b>{props.cases.length}</b>
      {messages.countAfter(props.cases.length)}
    </span>
  );
}

/* ---------- Cases as timeline items ---------- */

type Section = "waiting" | "failed" | "running" | "settled";

function sections(language: Language): readonly TimeLanesSection[] {
  const timeline = TIMELINE_MESSAGES[language];
  return [
    { key: "waiting", name: timeline.waitsForPerson, emphasis: true },
    { key: "failed", name: timeline.failed, emphasis: false },
    { key: "running", name: timeline.running, emphasis: false },
    { key: "settled", name: MESSAGES[language].settled, emphasis: false },
  ];
}
type Holder = AgentRole | "person";

const HOLDER_TONE: Record<Holder, TimeLanesTone> = {
  coordinator: "violet",
  specialist: "green",
  person: "coral",
};

function OwnerKey(): React.ReactNode {
  const language = useLanguage();
  return (
    <TimeLanesKey
      owners={(["coordinator", "specialist", "person"] as const).map(
        (holder) => ({
          tone: HOLDER_TONE[holder],
          letter: holder === "person" ? null : holderInitial(holder),
          name: holderLabel(holder, language),
        }),
      )}
      link={TIMELINE_MESSAGES[language].sideCaseOf}
    />
  );
}

function caseItem(
  event: CaseTimelineCase,
  now: number | null,
  bounds: readonly [number, number],
  language: Language,
  open: () => void,
): TimeLanesItem {
  const messages = MESSAGES[language];
  const section = stateOf(event);
  const holder = holderOf(event);
  const role = event.agent?.role ?? "coordinator";
  const origin = originLabel(event.origin, language);
  const meta = [
    origin,
    event.agent === null ? null : holderLabel(event.agent.role, language),
    messages.from(timeIn(bounds, event.startedAt)),
  ].filter((part) => part !== null);
  return {
    id: event.caseId,
    section,
    start: event.startedAt,
    end: endOf(event, now),
    title:
      event.title === null
        ? messages.untitled(origin)
        : BRAIN_TEXTS.in(language, event.title),
    untitled: event.title === null,
    suffix: suffixOf(event, now, language),
    suffixTone:
      section === "waiting"
        ? "coral"
        : section === "failed"
          ? "red"
          : section === "running"
            ? HOLDER_TONE[holder]
            : null,
    tone: HOLDER_TONE[role],
    avatar: {
      tone: HOLDER_TONE[holder],
      letter: holder === "person" ? null : holderInitial(holder),
    },
    waits: event.spans
      .filter((span) => span.holder === "person")
      .map((span) => ({ from: span.from, to: span.to })),
    parent: event.sideCaseOf,
    muted: section === "settled",
    card: {
      meta: meta.join(" · "),
      steps: stepsOf(event, now, language),
      note: event.withheld === 0 ? null : messages.withheld(event.withheld),
      action: { label: TIMELINE_MESSAGES[language].openCaseTrace, run: open },
    },
  };
}

function stateOf(event: CaseTimelineCase): Section {
  switch (event.outcome?.kind) {
    case "waiting":
      return "waiting";
    case "failed":
      return "failed";
    case "running":
      return "running";
    default:
      return "settled";
  }
}

/** When the event ends on the timeline: its last known time, or now. */
function endOf(event: CaseTimelineCase, now: number | null): number {
  let end = event.startedAt;
  for (const at of [event.source.at, event.agent?.at, event.context?.at])
    if (at !== undefined) end = Math.max(end, at);
  if (event.outcome !== null) end = Math.max(end, event.outcome.at);
  for (const span of event.spans)
    end = Math.max(end, span.to ?? now ?? span.from);
  const open = stateOf(event);
  if (now !== null && (open === "waiting" || open === "running"))
    end = Math.max(end, now);
  return end;
}

/** Who holds the Case now, or who held it last. */
function holderOf(event: CaseTimelineCase): Holder {
  if (stateOf(event) === "waiting") return "person";
  return event.agent?.role ?? "coordinator";
}

function suffixOf(
  event: CaseTimelineCase,
  now: number | null,
  language: Language,
): string | null {
  const timeline = TIMELINE_MESSAGES[language];
  switch (stateOf(event)) {
    case "waiting": {
      const open = event.spans.filter(
        (span) => span.holder === "person" && span.to === null,
      );
      const since = open.at(-1)?.from ?? event.outcome?.at ?? event.startedAt;
      return now === null ? timeline.waits : duration(now - since);
    }
    case "running":
      return now === null
        ? timeline.running
        : duration(now - (event.agent?.at ?? event.startedAt));
    case "failed":
      return timeline.failed;
    default:
      return null;
  }
}

/** What the Case's records show, in time order. */
function stepsOf(
  event: CaseTimelineCase,
  now: number | null,
  language: Language,
): TimeLanesStep[] {
  const messages = MESSAGES[language];
  const steps: TimeLanesStep[] = [
    {
      at: event.source.at,
      text:
        event.source.trigger === "cue"
          ? messages.onSchedule
          : event.source.trigger === "api"
            ? messages.throughApi
            : messages.arrivedFrom(originLabel(event.origin, language)),
      tone: "info",
    },
  ];
  if (event.agent !== null)
    steps.push({
      at: event.agent.at,
      text: messages.holderStarted(holderLabel(event.agent.role, language)),
      tone: "info",
    });
  if (event.context !== null)
    steps.push({
      at: event.context.at,
      text: messages.used(contextLabel(event.context, language)),
      tone: "info",
    });
  for (const span of event.spans)
    if (span.holder === "person" && span.to !== null)
      steps.push({
        at: span.from,
        text: messages.waited(duration(span.to - span.from)),
        tone: "wait",
      });
  if (event.outcome !== null) {
    const waiting = event.outcome.kind === "waiting";
    steps.push({
      at: waiting || event.outcome.kind === "running" ? null : event.outcome.at,
      text:
        waiting && now !== null
          ? TIMELINE_MESSAGES[language].waitsForPersonFor(
              duration(now - event.outcome.at),
            )
          : outcomeLabel(event.outcome.kind, language),
      tone: waiting
        ? "wait"
        : event.outcome.kind === "failed" || event.outcome.kind === "rejected"
          ? "failed"
          : "done",
    });
  }
  return steps.sort(
    (left, right) =>
      (left.at ?? Number.MAX_SAFE_INTEGER) -
      (right.at ?? Number.MAX_SAFE_INTEGER),
  );
}

/* ---------- words ---------- */

function holderLabel(holder: Holder, language: Language): string {
  const messages = MESSAGES[language];
  switch (holder) {
    case "coordinator":
      return messages.agent;
    case "specialist":
      return messages.specialist;
    case "person":
      return TIMELINE_MESSAGES[language].aPerson;
    default:
      return messages.agent;
  }
}

function holderInitial(holder: Holder): string {
  return holder === "specialist" ? "S" : "A";
}

function contextLabel(
  context: NonNullable<CaseTimelineCase["context"]>,
  language: Language,
): string {
  const messages = MESSAGES[language];
  const parts: string[] = [];
  if (context.memories > 0) parts.push(messages.memories(context.memories));
  if (context.reads > 0) parts.push(messages.reads(context.reads));
  return parts.join(" · ");
}

function outcomeLabel(
  kind: CaseTimelineOutcomeKind,
  language: Language,
): string {
  const timeline = TIMELINE_MESSAGES[language];
  const status = EXECUTION_MESSAGES[language].status;
  switch (kind) {
    case "waiting":
      return timeline.waitsForPerson;
    case "approved":
      return status.approved;
    case "rejected":
      return status.rejected;
    case "receipt":
      return MESSAGES[language].receipt;
    case "delivered":
      return status.delivered;
    case "failed":
      return timeline.failed;
    case "running":
      return timeline.running;
    case "done":
      return timeline.done;
    default:
      return "";
  }
}
