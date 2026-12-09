import React from "react";
import type {
  BakeRunActionInput,
  BakeRunRecord,
  BakeRunSeen,
  BakeRunTaskView,
  BakeRunView,
  BakeShadowMatch,
} from "@kiji-kinetics/kitchen-control-api";

import {
  Button,
  TimeLanes,
  TimeLanesKey,
  useLatestRead,
  useMutation,
  type TimeLanesItem,
  type TimeLanesSection,
  type TimeLanesTone,
  type TimeRange,
} from "@kiji-kinetics/ui/index";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { Select } from "@kiji-kinetics/ui/select";
import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import { BAKES_MESSAGES, type BakesText } from "./bakes-messages";
import { actOnBakeRun, readBakeRun, refusalText } from "./requests";
import { runStateWords } from "./run-words";
import "./run-panel.css";

/**
 * The bake run of an approved proposal (Plan 24 S4), inside its drawer. The
 * task graph, the timeline and the positions of the mould groups all show
 * one read of the run, so they agree on each task. A position that no
 * receipt proves shows as unknown. An operator or a higher role pauses,
 * resumes, settles, stops and checks the run here.
 *
 * A hold (S6) is the one disposition of an uncertain outcome. A person
 * settles it with what they saw; a failed task asks where the mould group is,
 * and the run then stops. Settling never sends a move again.
 *
 * A shadow run (S5) sends nothing: the drawer shows each move that the
 * controller made, the planned task that it matches and the difference of
 * the times. A person only stops watching it.
 */

const REFRESH_MS = 3_000;

const SEEN: readonly BakeRunSeen[] = ["source", "tool", "destination", "lost"];

type RunText = BakesText["run"];

export function BakeRunPanel(
  props: Readonly<{ organisationId: string; proposalId: string }>,
): React.ReactNode {
  const { organisationId, proposalId } = props;
  const language = useLanguage();
  const text = useMessages(BAKES_MESSAGES).run;
  const seenItems = SEEN.map((value) => ({ value, label: text.seen[value] }));
  const read = React.useCallback(
    (signal: AbortSignal) => readBakeRun(organisationId, proposalId, signal),
    [organisationId, proposalId],
  );
  const { read: loaded, reload } = useLatestRead(read, {
    everyMs: REFRESH_MS,
    pauseWhenHidden: true,
  });
  const act = useMutation(
    (input: BakeRunActionInput, idempotencyKey: string) =>
      actOnBakeRun(organisationId, proposalId, input, idempotencyKey),
    () => void reload(),
  );
  const [pieces, setPieces] = React.useState("");
  const [seen, setSeen] = React.useState<BakeRunSeen | null>(null);
  if (loaded.kind === "loading")
    return <p className="bake-run-note">{text.reading}</p>;
  if (loaded.kind === "failed")
    return <p className="bake-run-note">{text.failed}</p>;
  const { run, access } = loaded.value;
  const state = act.state("run");
  const busy = state.kind === "running";
  const send = (input: BakeRunActionInput) => void act.run("run", input);
  const shadow = run.mode === "shadow";
  // A failed task: the person says where the group is, and the run stops.
  const failed = run.view !== null && run.view.disposition !== null;
  return (
    <section className="bake-run" aria-label={text.bakeRun}>
      <div className="bake-run-head">
        <h3>{shadow ? text.shadowRun : text.bakeRun}</h3>
        <span className={`bake-run-state bake-run-state-${run.state}`}>
          {runStateWords(run, language)}
        </span>
      </div>
      {shadow ? <p className="bake-run-note">{text.shadowNote}</p> : null}
      {run.problem === null ? null : (
        <p className="bake-run-alert" role="status">
          {text.notStarted(BAKE_TEXTS.in(language, run.problem.message))}
        </p>
      )}
      {run.hold === null ? null : (
        <p className="bake-run-alert" role="status">
          {BAKE_TEXTS.in(language, run.hold.message)}
        </p>
      )}
      {run.unloadRisk === null ? null : (
        <p className="bake-run-alert" role="status">
          {text.overBake(
            run.unloadRisk.step,
            run.unloadRisk.graceSeconds,
            Math.round(run.unloadRisk.lateSeconds),
          )}
        </p>
      )}
      {run.settlements.length === 0 ? null : (
        <ul className="bake-run-groups" aria-label={text.settled}>
          {run.settlements.map((settled) => (
            <li key={settled.at}>
              <span>{text.hold[settled.holdCode]}</span>
              <span>
                {settled.decision === "stop" ? text.stopped : text.continued}
                {settled.seen === null
                  ? ""
                  : text.groupWas(text.seen[settled.seen])}
              </span>
            </li>
          ))}
        </ul>
      )}
      {access.mayOperate && shadow && run.state === "running" ? (
        <div className="bakes-actions">
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => send({ action: "stop" })}
          >
            {text.stopWatching}
          </Button>
        </div>
      ) : null}
      {access.mayOperate && !shadow ? (
        <div className="bakes-actions">
          {run.state === "not_started" ? (
            <Button disabled={busy} onClick={() => send({ action: "start" })}>
              {text.start}
            </Button>
          ) : null}
          {run.state === "running" || run.state === "held" ? (
            <Button disabled={busy} onClick={() => send({ action: "pause" })}>
              {text.pause}
            </Button>
          ) : null}
          {run.state === "paused" ? (
            <Button disabled={busy} onClick={() => send({ action: "resume" })}>
              {text.resume}
            </Button>
          ) : null}
          {run.state === "held" && !failed ? (
            <Button
              disabled={busy}
              onClick={() => send({ action: "settle", decision: "continue" })}
            >
              {text.continue}
            </Button>
          ) : null}
          {run.state === "held" && failed ? (
            <>
              <Select.Root
                items={seenItems}
                value={seen}
                onValueChange={(value) => {
                  setSeen(SEEN.find((entry) => entry === value) ?? null);
                }}
              >
                <Select.Trigger size="sm" aria-label={text.whereGroup}>
                  <Select.Value placeholder={text.whereGroup} />
                </Select.Trigger>
                <Select.Popup>
                  {seenItems.map((item) => (
                    <Select.Item key={item.value} value={item.value}>
                      {item.label}
                    </Select.Item>
                  ))}
                </Select.Popup>
              </Select.Root>
              <Button
                variant="danger"
                disabled={busy || seen === null}
                onClick={() => {
                  if (seen !== null)
                    send({ action: "settle", decision: "stop", seen });
                }}
              >
                {text.recordStop}
              </Button>
            </>
          ) : null}
          {run.state === "running" ||
          run.state === "paused" ||
          (run.state === "held" && !failed) ? (
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => send({ action: "stop" })}
            >
              {text.stop}
            </Button>
          ) : null}
        </div>
      ) : null}
      {run.state === "completed" && access.mayOperate && !shadow ? (
        <form
          className="bake-run-check"
          onSubmit={(event) => {
            event.preventDefault();
            send({ action: "check", goodPieces: Number(pieces) });
          }}
        >
          <label className="bakes-field">
            {text.goodPieces}
            <input
              inputMode="numeric"
              pattern="[0-9]*"
              required
              value={pieces}
              onChange={(event) => setPieces(event.target.value)}
            />
          </label>
          <Button variant="primary" type="submit" disabled={busy}>
            {text.addToCounter}
          </Button>
        </form>
      ) : null}
      {run.check === null ? null : (
        <p className="bake-run-note">
          {text.checked(run.check.goodPieces, run.check.receiptId)}
        </p>
      )}
      {state.kind === "failed" ? (
        <p className="bakes-refusal" role="alert">
          {refusalText(language, state.error)}
        </p>
      ) : null}
      {run.view === null ? null : (
        <>
          <TaskGraph view={run.view} text={text} />
          <RunTimeline run={run} view={run.view} text={text} />
          <Positions view={run.view} text={text} />
        </>
      )}
      {run.shadow === null ? null : (
        <ObservedMoves
          matches={run.shadow.matches}
          unobserved={run.shadow.unobserved}
          text={text}
        />
      )}
    </section>
  );
}

/** The canvas: the run's tasks in their order, with each task's state. */
function TaskGraph(
  props: Readonly<{ view: BakeRunView; text: RunText }>,
): React.ReactNode {
  const { text } = props;
  return (
    <div className="bake-run-block">
      <h4>{text.tasks}</h4>
      <ol className="bake-run-graph" aria-label={text.taskGraph}>
        {props.view.tasks.map((task) => (
          <li
            key={task.key}
            className={`bake-run-node bake-run-node-${task.state}`}
          >
            <span className="bake-run-node-title">{task.key}</span>
            <span className="bake-run-node-meta">
              {task.sourceKey} · {text.task[task.state]}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const TONE: Readonly<Record<BakeRunTaskView["state"], TimeLanesTone>> = {
  planned: "grey",
  ready: "grey",
  dispatched: "blue",
  accepted: "blue",
  running: "violet",
  completed: "green",
  rejected: "red",
  failed: "red",
};

/** The timeline: each device's planned and observed spans, in run time. */
function RunTimeline(
  props: Readonly<{ run: BakeRunRecord; view: BakeRunView; text: RunText }>,
): React.ReactNode {
  const { run, view, text } = props;
  const origin = run.startedAt ?? 0;
  const at = (seconds: number) => origin + Math.round(seconds * 1_000);
  const [range, setRange] = React.useState<TimeRange | null>(null);
  const sections: TimeLanesSection[] = run.devices.map((device) => ({
    key: device.sourceKey,
    name: device.name,
    emphasis: run.hold?.sourceKey === device.sourceKey,
  }));
  const items: TimeLanesItem[] = view.tasks.flatMap((task) => {
    const planned: TimeLanesItem = {
      id: `${task.key}:planned`,
      section: task.sourceKey,
      start: at(task.planned.startSeconds),
      end: at(task.planned.endSeconds),
      title: text.plannedTitle(task.key),
      untitled: false,
      suffix: null,
      suffixTone: null,
      tone: "grey",
      avatar: { tone: "grey", letter: "P" },
      waits: [],
      parent: null,
      muted: true,
      card: {
        meta: text.plannedSpan(
          task.planned.startSeconds.toFixed(1),
          task.planned.endSeconds.toFixed(1),
        ),
        steps: [],
        note: null,
        action: null,
      },
    };
    const start = task.observed.startSeconds;
    if (start === null) return [planned];
    const end = task.observed.endSeconds ?? view.logicalSeconds;
    return [
      planned,
      {
        id: `${task.key}:observed`,
        section: task.sourceKey,
        start: at(start),
        end: at(Math.max(end, start)),
        title: task.key,
        untitled: false,
        suffix: text.task[task.state],
        suffixTone: TONE[task.state],
        tone: TONE[task.state],
        avatar: { tone: TONE[task.state], letter: "O" },
        waits: [],
        parent: null,
        muted: task.state === "completed",
        card: {
          meta: text.observedSpan(
            start.toFixed(1),
            task.observed.endSeconds?.toFixed(1) ?? null,
          ),
          steps: [],
          note: task.reason,
          action: null,
        },
      },
    ];
  });
  const last = Math.max(
    view.logicalSeconds,
    ...view.tasks.map((task) => task.planned.endSeconds),
    ...view.tasks.map((task) => task.observed.endSeconds ?? 0),
  );
  return (
    <div className="bake-run-block">
      <h4>{text.timeline}</h4>
      <TimeLanes
        label={text.lanes}
        sections={sections}
        items={items}
        bounds={[origin, at(last + 60)]}
        now={null}
        range={range}
        onRange={setRange}
        legend={
          <TimeLanesKey
            owners={[
              { tone: "grey", letter: "P", name: text.planned },
              { tone: "green", letter: "O", name: text.observed },
            ]}
            link={null}
          />
        }
      />
    </div>
  );
}

function signed(value: number | null, text: RunText): string {
  if (value === null) return text.noTime;
  return text.seconds(`${value >= 0 ? "+" : ""}${value.toFixed(1)}`);
}

/** A shadow run's moves: each one's planned task and its time difference. */
function ObservedMoves(
  props: Readonly<{
    matches: readonly BakeShadowMatch[];
    unobserved: readonly string[];
    text: RunText;
  }>,
): React.ReactNode {
  const { text } = props;
  return (
    <div className="bake-run-block">
      <h4>{text.moves}</h4>
      {props.matches.length === 0 ? (
        <p className="bake-run-note">{text.noMove}</p>
      ) : (
        <ul className="bake-run-groups" aria-label={text.moves}>
          {props.matches.map((match) => (
            <li key={`${match.sourceKey}/${match.observationId}`}>
              <span>{text.moveOn(match.observationId, match.sourceKey)}</span>
              <span
                className={
                  match.planned === null ? "bake-run-unknown" : undefined
                }
              >
                {match.planned === null
                  ? text.notInPlan
                  : text.difference(
                      `${match.planned.key}${match.sameCobot === false ? text.plannedFor(match.planned.sourceKey) : ""}`,
                      signed(match.difference.startSeconds, text),
                      signed(match.difference.endSeconds, text),
                    )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {props.unobserved.length === 0 ? null : (
        <p className="bake-run-note">
          {text.notSeen(props.unobserved.join(", "))}
        </p>
      )}
    </div>
  );
}

/** Where each mould group is, from the receipts. */
function Positions(
  props: Readonly<{ view: BakeRunView; text: RunText }>,
): React.ReactNode {
  const { text } = props;
  return (
    <div className="bake-run-block">
      <h4>{text.groups}</h4>
      <ul className="bake-run-groups">
        {props.view.groups.map((group) => (
          <li key={group.mouldGroup}>
            <span>{text.group(group.mouldGroup)}</span>
            <span
              className={
                group.position.kind === "unknown"
                  ? "bake-run-unknown"
                  : undefined
              }
            >
              {group.position.kind === "place"
                ? text.shelf(
                    text.station[group.position.place.station] ??
                      group.position.place.station,
                    group.position.place.shelf,
                  )
                : group.position.kind === "tool"
                  ? text.onTool(group.position.sourceKey)
                  : text.unknownPlace}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
