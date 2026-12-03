import React from "react";
import type { CaseTimelineCase, ScheduleRunsDay } from "@kiji-kinetics/control-api";

import {
  parseAgentOperationsResponse,
  type AgentOperationsSnapshot,
  type AgentOperationsTransport,
  type ScheduleBinding,
} from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import {
  AGENT_MESSAGES,
  scheduleTriggerLabel,
} from "../../pages/agent-console-parts";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  nowIn,
  periodWords,
  TimeLanesNote,
  usePeriod,
  usePeriodRead,
  type TimePeriod,
} from "@kiji-kinetics/ui/index";
import {
  executionErrorMessage,
  readScheduleRuns,
  type BrainTransport,
} from "@kiji-kinetics/area-brain-contract/ui/features/brain/api";
import {
  ScheduleLanes,
  type ScheduledAgent,
  type ScheduleRun,
} from "./schedule-lanes";
import { scheduleWindows } from "./windows";

const MESSAGES = defineMessages({
  en: {
    loading: "Loading the scheduled runs",
    withheld: (count: number, period: string) =>
      count === 1
        ? `1 run ${period} opened a Case that you cannot read.`
        : `${String(count)} runs ${period} opened Cases that you cannot read.`,
    truncated: (period: string) =>
      `The view shows the most recent runs ${period}. There are more.`,
    agent: "Agent",
    schedule: "Schedule",
    scheduledRun: "Scheduled run",
  },
  ja: {
    loading: "予定された実行を読み込んでいます",
    withheld: (count, period) =>
      `${period}の実行のうち${String(count)}件は、あなたが読めないケースを開きました。`,
    truncated: (period) =>
      `${period}の最新の実行を表示しています。ほかにもあります。`,
    agent: "エージェント",
    schedule: "スケジュール",
    scheduledRun: "スケジュールの実行",
  },
});

/**
 * The Schedules tab of the Agents page: one lane for each agent with a
 * schedule, with the day's runs and the windows still to come today. Each
 * run shows its Case as the reader may see it on the Activity timeline.
 */
export function AgentSchedulesPanel(props: {
  readonly organisationId: string;
  readonly operations: AgentOperationsTransport;
  readonly transport: BrainTransport;
  readonly onOpenCase: (caseId: string) => void;
}): React.ReactNode {
  const { organisationId, operations, transport } = props;
  const language = useLanguage();
  const messages = MESSAGES[language];
  const control = usePeriod();
  const reader = React.useCallback(
    async (window: Readonly<{ from: number; to: number }>) => {
      const [snapshot, runs] = await Promise.all([
        operations.read(organisationId).then(parseAgentOperationsResponse),
        readScheduleRuns(transport, organisationId, window),
      ]);
      return { snapshot, runs };
    },
    [organisationId, operations, transport],
  );
  const read = usePeriodRead(control, reader, {
    record: `agent-schedules:${organisationId}`,
    loading: messages.loading,
    failed: (cause) => executionErrorMessage(cause, language),
    empty: (value, period) =>
      scheduleLanes(
        value.snapshot,
        value.runs,
        period,
        nowIn(period, Date.now()),
      ).runs.length === 0,
  });
  const now = nowIn(control.period, Date.now());
  const lanes =
    read.value === null
      ? { agents: [], runs: [] }
      : scheduleLanes(
          read.value.snapshot,
          read.value.runs,
          control.period,
          now,
        );
  const withheld = read.value?.runs.withheld ?? 0;
  return (
    <section className="agent-schedules" aria-labelledby="agent-schedules">
      {/* The tab names the view, so the heading is for a screen reader. */}
      <h2 className="visually-hidden" id="agent-schedules" tabIndex={-1}>
        {AGENT_MESSAGES[language].schedules}
      </h2>
      <ScheduleLanes
        control={control}
        now={now}
        agents={lanes.agents}
        runs={lanes.runs}
        onOpenCase={props.onOpenCase}
        status={read.status}
        notes={
          <>
            {withheld > 0 ? (
              <TimeLanesNote>
                {messages.withheld(withheld, periodWords(control.period))}
              </TimeLanesNote>
            ) : null}
            {read.value?.runs.truncated === true ? (
              <TimeLanesNote>
                {messages.truncated(periodWords(control.period))}
              </TimeLanesNote>
            ) : null}
          </>
        }
      />
    </section>
  );
}

/** The agents with a schedule, and their runs and planned windows. */
function scheduleLanes(
  snapshot: AgentOperationsSnapshot,
  day: ScheduleRunsDay,
  period: TimePeriod,
  now: number | null,
): Readonly<{ agents: ScheduledAgent[]; runs: ScheduleRun[] }> {
  const definitions = new Map(
    snapshot.definitions.map((definition) => [
      definition.agentDefinitionId,
      definition,
    ]),
  );
  const bindings = new Map(
    snapshot.scheduleBindings.map((binding) => [binding.bindingId, binding]),
  );
  const messages = MESSAGES[portalLanguage()];
  const agents = new Map<string, ScheduledAgent>();
  const agentOf = (installationId: string): ScheduledAgent => {
    const known = agents.get(installationId);
    if (known !== undefined) return known;
    const installation = snapshot.installations.find(
      (item) => item.installationId === installationId,
    );
    const definition =
      installation === undefined
        ? undefined
        : definitions.get(installation.agentDefinitionId);
    const role = definition?.role;
    const agent: ScheduledAgent = {
      agentId: installationId,
      name: definition?.displayName ?? messages.agent,
      role: role === "specialist" ? role : "coordinator",
    };
    agents.set(installationId, agent);
    return agent;
  };
  const runs: ScheduleRun[] = day.runs.map((run) => {
    const binding = bindings.get(run.bindingId);
    agentOf(run.installationId);
    return {
      runId: `${run.bindingId}:${run.windowKey}`,
      agentId: run.installationId,
      schedule:
        binding === undefined
          ? messages.schedule
          : scheduleTriggerLabel(binding),
      title: binding === undefined ? messages.scheduledRun : runTitle(binding),
      at: run.dispatchedAt,
      ...runState(run.case),
      startedBy: null,
      caseId: run.case.caseId,
    };
  });
  // The windows still to come in the period, for each enabled schedule.
  if (now !== null)
    for (const binding of snapshot.scheduleBindings) {
      if (!binding.enabled) continue;
      const agent = agentOf(binding.installationId);
      for (const at of scheduleWindows(binding.spec, now, period.to))
        runs.push({
          runId: `${binding.bindingId}:planned:${String(at)}`,
          agentId: agent.agentId,
          schedule: scheduleTriggerLabel(binding),
          title: runTitle(binding),
          at,
          endedAt: null,
          state: "planned",
          waitsSince: null,
          startedBy: null,
          caseId: null,
        });
    }
  return { agents: [...agents.values()], runs };
}

/** A schedule's name: the first line of its instruction, kept short. */
function runTitle(binding: ScheduleBinding): string {
  const line = binding.instructionBody?.split("\n")[0]?.trim() ?? "";
  if (line.length === 0) return MESSAGES[portalLanguage()].scheduledRun;
  return line.length > 40 ? `${line.slice(0, 39).trimEnd()}…` : line;
}

/**
 * What the run's Case shows this reader. A Case whose records the reader may
 * not read shows only that it ran.
 */
function runState(
  event: CaseTimelineCase,
): Pick<ScheduleRun, "state" | "endedAt" | "waitsSince"> {
  const ended = Math.max(
    event.startedAt,
    event.outcome?.at ?? event.startedAt,
    ...event.spans.map((span) => span.to ?? span.from),
  );
  switch (event.outcome?.kind) {
    case undefined:
      return { state: "ran", endedAt: null, waitsSince: null };
    case "waiting": {
      const open = event.spans.filter(
        (span) => span.holder === "person" && span.to === null,
      );
      return {
        state: "waiting",
        endedAt: null,
        waitsSince: open.at(-1)?.from ?? event.outcome.at,
      };
    }
    case "running":
      return { state: "running", endedAt: null, waitsSince: null };
    case "failed":
    case "rejected":
      return { state: "failed", endedAt: ended, waitsSince: null };
    default:
      return { state: "done", endedAt: ended, waitsSince: null };
  }
}
