import React from "react";
import type { AgentRole } from "@kiji-kinetics/contracts";

import {
  duration,
  periodWords,
  startOfDay,
  timeIn,
  TimeLanes,
  TimeLanesFrame,
  TimeLanesKey,
  usePeriodRange,
  type PeriodControl,
  type TimeLanesItem,
  type TimeLanesStatus,
  type TimeLanesStep,
  type TimeLanesTone,
} from "@kiji-kinetics/ui/index";
import { TIMELINE_MESSAGES } from "@kiji-kinetics/area-brain-contract/ui/features/brain/timeline-messages";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";

const MESSAGES = defineMessages({
  en: {
    runs: (count: number) => `${String(count)} runs`,
    oneOfRuns: (count: number, note: string) =>
      `One of ${String(count)} runs on this day. ${note}`.trim(),
    /** The words around each bold number of the summary. */
    summary: {
      runs: { before: "", after: " runs" },
      waiting: (count: number) => ({
        before: "",
        after: ` ${count === 1 ? "waits" : "wait"} for a person`,
      }),
      failed: { before: "", after: " failed" },
      next: { before: "Next at ", after: "" },
    },
    noRuns: (period: string) => `No scheduled runs ${period}`,
    noRunsDetail: "A run shows here when its schedule starts it.",
    label: "Scheduled runs on a timeline",
    planned: "Planned",
    plannedToStart: "Planned to start",
    startedOnSchedule: "Started on its schedule",
    startedByRun: "Started by a run",
    ran: "Ran",
    notShown: "What the agent did in this run is not shown to you.",
  },
  ja: {
    runs: (count) => `${String(count)}回`,
    oneOfRuns: (count, note) =>
      `この日の${String(count)}回の実行のうちの1回です。${note}`.trim(),
    summary: {
      runs: { before: "実行 ", after: "件" },
      waiting: () => ({ before: "スタッフの対応待ち ", after: "件" }),
      failed: { before: "失敗 ", after: "件" },
      next: { before: "次回 ", after: "" },
    },
    noRuns: (period) => `${period}の予定された実行はありません`,
    noRunsDetail: "スケジュールが実行を開始すると、ここに表示されます。",
    label: "タイムライン上の予定された実行",
    planned: "予定",
    plannedToStart: "開始予定",
    startedOnSchedule: "スケジュールで開始",
    startedByRun: "実行から開始",
    ran: "実行済み",
    notShown: "この実行でエージェントが行ったことは、表示されません。",
  },
});

type LaneMessages = Readonly<{
  own: (typeof MESSAGES)["en"];
  timeline: (typeof TIMELINE_MESSAGES)["en"];
}>;

// The day of each agent's scheduled runs: the runs that already went, the
// one that runs now, and the ones still planned for the day. A run that
// waits for a person is hatched, and a side Case that a run started joins
// it with a line. The view only shows what the caller gives it; it reads
// nothing.

export type ScheduledAgent = Readonly<{
  agentId: string;
  name: string;
  role: AgentRole;
}>;

export type ScheduleRun = Readonly<{
  runId: string;
  agentId: string;
  /** "Daily at 07:00", or "Side Case" for work that a run started. */
  schedule: string;
  title: string;
  /** When the window opened, or when a planned run will start. */
  at: number;
  /** When the run ended; null while it runs, waits or is planned. */
  endedAt: number | null;
  /** "ran" when the run's Case records are not shown to this reader. */
  state: "planned" | "running" | "waiting" | "done" | "failed" | "ran";
  /** Since when a waiting run waits for a person. */
  waitsSince: number | null;
  /** The run that started this one, for a side Case. */
  startedBy: string | null;
  caseId: string | null;
}>;

type ScheduleLanesProps = Readonly<{
  control: PeriodControl;
  now: number | null;
  agents: readonly ScheduledAgent[];
  runs: readonly ScheduleRun[];
  onOpenCase: (caseId: string) => void;
  status?: TimeLanesStatus;
  notes?: React.ReactNode;
}>;

const ROLE_TONE: Record<ScheduledAgent["role"], TimeLanesTone> = {
  coordinator: "violet",
  specialist: "green",
};

const ROLE_LETTER: Record<ScheduledAgent["role"], string> = {
  coordinator: "A",
  specialist: "S",
};

export function ScheduleLanes(props: ScheduleLanesProps): React.ReactNode {
  const language = useLanguage();
  const words: LaneMessages = {
    own: MESSAGES[language],
    timeline: TIMELINE_MESSAGES[language],
  };
  const messages = words.own;
  const { period } = props.control;
  const [range, setRange] = usePeriodRange(period);
  const bounds = [period.from, period.to] as const;
  const now = props.now;
  const byAgent = new Map(props.agents.map((agent) => [agent.agentId, agent]));
  // The first run of a series carries its title; the repeats show only
  // their suffix, so an hourly schedule fits one lane.
  const seen = new Set<string>();
  const sorted = [...props.runs].sort((left, right) => left.at - right.at);
  const items = (
    period.span === "day" ? sorted.map((run) => [run]) : runsByDay(sorted)
  ).flatMap((runs) => {
    const run = runs.reduce((shown, other) =>
      STATE_WEIGHT[other.state] > STATE_WEIGHT[shown.state] ? other : shown,
    );
    const agent = byAgent.get(run.agentId);
    if (agent === undefined) return [];
    const series = `${run.agentId}:${run.schedule}:${run.title}`;
    const repeat = seen.has(series);
    seen.add(series);
    const item = runItem(words, run, agent, now, props.onOpenCase);
    const joined = runs.length > 1;
    // A planned repeat is a mark alone: the key says what grey means.
    return [
      {
        ...item,
        start: runs[0]?.at ?? run.at,
        end: Math.max(
          ...runs.map(
            (other) => runItem(words, other, agent, now, props.onOpenCase).end,
          ),
        ),
        quiet: repeat,
        suffix:
          joined && !repeat
            ? messages.runs(runs.length)
            : (repeat && period.span !== "day" && run.state !== "failed") ||
                (repeat && run.state === "planned")
              ? null
              : item.suffix,
        card: joined
          ? {
              ...item.card,
              note: messages.oneOfRuns(runs.length, item.card.note ?? ""),
            }
          : item.card,
      },
    ];
  });
  const failed = props.runs.filter((run) => run.state === "failed").length;
  const waiting = props.runs.filter((run) => run.state === "waiting").length;
  const next = props.runs
    .filter((run) => run.state === "planned")
    .sort((left, right) => left.at - right.at)[0];
  return (
    <TimeLanesFrame
      control={props.control}
      now={now}
      {...(props.status === undefined ? {} : { status: props.status })}
      range={range}
      onFit={() => setRange(null)}
      summary={
        <>
          <span>
            {messages.summary.runs.before}
            <b>{props.runs.filter((run) => run.state !== "planned").length}</b>
            {messages.summary.runs.after}
          </span>
          {waiting > 0 ? (
            <span className="time-lanes-summary-wait">
              {messages.summary.waiting(waiting).before}
              <b>{waiting}</b>
              {messages.summary.waiting(waiting).after}
            </span>
          ) : null}
          {failed > 0 ? (
            <span className="time-lanes-summary-failed">
              {messages.summary.failed.before}
              <b>{failed}</b>
              {messages.summary.failed.after}
            </span>
          ) : null}
          {next === undefined ? null : (
            <span>
              {messages.summary.next.before}
              <b>{timeIn(bounds, next.at)}</b>
              {messages.summary.next.after}
            </span>
          )}
        </>
      }
      notes={props.notes}
      empty={
        props.runs.length === 0
          ? {
              title: messages.noRuns(periodWords(period)),
              detail: messages.noRunsDetail,
            }
          : null
      }
    >
      <TimeLanes
        label={messages.label}
        sections={props.agents.map((agent) => ({
          key: agent.agentId,
          name: agent.name,
          emphasis: false,
        }))}
        items={items}
        bounds={bounds}
        now={now}
        range={range}
        onRange={setRange}
        // Each lane is one agent and names it, and a run carries the badge of
        // its lane's agent. The key names only what no lane says.
        legend={
          <TimeLanesKey
            owners={[
              { tone: "coral", letter: null, name: words.timeline.aPerson },
              { tone: "grey", letter: "·", name: messages.planned },
            ]}
            link={words.timeline.sideCaseOf}
          />
        }
        linkWords={{
          parent: words.timeline.sideCaseOf,
          child: words.timeline.started,
        }}
      />
    </TimeLanesFrame>
  );
}

/** The run that speaks for its day: a fault before work in progress or done. */
const STATE_WEIGHT: Record<ScheduleRun["state"], number> = {
  planned: 0,
  ran: 1,
  done: 1,
  running: 2,
  waiting: 3,
  failed: 4,
};

/**
 * In a week or a month an hourly schedule's marks would touch, so each series
 * joins into one bar for each day. Runs that have happened and planned runs
 * stay apart, because grey says that a run has not happened.
 */
function runsByDay(runs: readonly ScheduleRun[]): readonly ScheduleRun[][] {
  const days = new Map<string, ScheduleRun[]>();
  for (const run of runs) {
    const key = [
      run.agentId,
      run.schedule,
      run.title,
      startOfDay(run.at),
      run.state === "planned",
    ].join(":");
    const day = days.get(key);
    if (day === undefined) days.set(key, [run]);
    else day.push(run);
  }
  return [...days.values()];
}

function runItem(
  words: LaneMessages,
  run: ScheduleRun,
  agent: ScheduledAgent,
  now: number | null,
  open: (caseId: string) => void,
): TimeLanesItem {
  const caseId = run.caseId;
  const end =
    run.endedAt ??
    (run.state === "planned" || run.state === "ran"
      ? run.at
      : Math.max(now ?? run.at, run.at));
  const tone = run.state === "planned" ? "grey" : ROLE_TONE[agent.role];
  const { own, timeline } = words;
  const steps: TimeLanesStep[] =
    run.state === "planned"
      ? [{ at: run.at, text: own.plannedToStart, tone: "info" }]
      : [
          {
            at: run.at,
            text:
              run.startedBy === null ? own.startedOnSchedule : own.startedByRun,
            tone: "info",
          },
          ...(run.waitsSince === null
            ? []
            : [
                {
                  at: null,
                  text:
                    now === null
                      ? timeline.waitsForPerson
                      : timeline.waitsForPersonFor(
                          duration(now - run.waitsSince),
                        ),
                  tone: "wait" as const,
                },
              ]),
          ...(run.state === "done" && run.endedAt !== null
            ? [{ at: run.endedAt, text: timeline.done, tone: "done" as const }]
            : run.state === "failed" && run.endedAt !== null
              ? [
                  {
                    at: run.endedAt,
                    text: timeline.failed,
                    tone: "failed" as const,
                  },
                ]
              : run.state === "running"
                ? [{ at: null, text: timeline.running, tone: "info" as const }]
                : []),
        ];
  return {
    id: run.runId,
    section: agent.agentId,
    start: run.at,
    end,
    title: run.title,
    untitled: false,
    suffix:
      run.state === "planned"
        ? own.planned
        : run.state === "ran"
          ? own.ran
          : run.state === "failed"
            ? timeline.failed
            : run.state === "waiting"
              ? now === null || run.waitsSince === null
                ? timeline.waits
                : duration(now - run.waitsSince)
              : run.state === "running"
                ? now === null
                  ? timeline.running
                  : duration(now - run.at)
                : run.endedAt === null
                  ? null
                  : duration(run.endedAt - run.at),
    suffixTone:
      run.state === "failed"
        ? "red"
        : run.state === "waiting"
          ? "coral"
          : run.state === "running"
            ? ROLE_TONE[agent.role]
            : "grey",
    tone,
    avatar:
      run.state === "waiting"
        ? { tone: "coral", letter: null }
        : run.state === "planned"
          ? { tone: "grey", letter: "·" }
          : {
              tone: run.state === "failed" ? "red" : tone,
              letter: ROLE_LETTER[agent.role],
            },
    waits: run.waitsSince === null ? [] : [{ from: run.waitsSince, to: null }],
    parent: run.startedBy,
    muted:
      run.state === "done" || run.state === "planned" || run.state === "ran",
    card: {
      meta: `${run.schedule} · ${agent.name}`,
      steps,
      note: run.state === "ran" ? own.notShown : null,
      action:
        caseId === null
          ? null
          : { label: timeline.openCaseTrace, run: () => open(caseId) },
    },
  };
}
