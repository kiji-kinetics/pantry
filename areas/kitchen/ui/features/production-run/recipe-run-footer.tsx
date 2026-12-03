import React from "react";
import { formatSeconds, stageName, type RecipeClock } from "./recipe-workflow";
import { LiveText, useLive, useLiveEffect } from "./shared/live";
import { sameItems, type LiveSource } from "./shared/live-value";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { RECIPE_MESSAGES } from "./recipe-messages";

type Stage = Readonly<{
  id: string;
  label: string;
  startS: number;
  endS: number;
}>;

type Props = Readonly<{
  clock: LiveSource<RecipeClock>;
  stages: readonly Stage[];
  /** The planned end of the run, in seconds, after the clock. */
  horizonS: number;
  completed: boolean;
  status: string;
  /** The run control: start, pause, resume or run again. */
  control: React.ReactNode;
  /** More actions at the end of the bar, for example a schedule handoff. */
  actions?: React.ReactNode;
  /** A note after the playback row. */
  after?: React.ReactNode;
  /** The result of the run, beside the status. It opens the results. */
  summary?: React.ReactNode;
  /** Follows the seconds, in place of the planned end, for a second clock. */
  clockNote?: React.ReactNode;
  seek(timeS: number): void;
}>;

/**
 * The run bar of a recipe workspace: the run control, the simulation clock
 * and the stage rail. The clock text, the fill of each stage and the playhead
 * follow the playback clock by DOM writes; a stage renders again only when
 * its phase changes.
 */
export function RecipeRunFooter(props: Props): React.ReactNode {
  const { clock, stages } = props;
  const messages = useMessages(RECIPE_MESSAGES).bar;
  const phases = useLive(
    clock,
    (value) => stages.map(stagePhase.bind(null, props.completed, value.timeS)),
    sameItems,
  );
  return (
    <footer className="factory-bottom">
      <div className="factory-playback">
        {props.control}
        <RunStatus
          time={
            <LiveText
              as="output"
              aria-label={messages.seconds}
              source={clock}
              text={committedText}
            />
          }
          status={props.status}
          note={
            props.clockNote === undefined ? (
              <span className="factory-clock-end">
                / {formatSeconds(props.horizonS)} s
              </span>
            ) : (
              props.clockNote
            )
          }
          summary={props.summary}
        />
        <RunRail
          clock={clock}
          stages={stages}
          phases={phases}
          completed={props.completed}
          seek={props.seek}
        />
        {props.actions !== undefined &&
          props.actions !== null &&
          props.actions !== false && (
            <div className="factory-playback-actions">{props.actions}</div>
          )}
      </div>
      {props.after}
    </footer>
  );
}

/**
 * The state of a run in the run bar: the status, the simulation seconds and
 * the result. A journey reads the two outputs by their labels, so the status
 * keeps the engine's word as its text; the bar shows its hyphens as spaces.
 */
export function RunStatus(
  props: Readonly<{
    /** The output with the label "Simulation seconds". */
    time: React.ReactNode;
    status: string;
    /** Follows the seconds, for a workspace that names its clock. */
    note?: React.ReactNode;
    summary?: React.ReactNode;
  }>,
): React.ReactNode {
  const messages = useMessages(RECIPE_MESSAGES);
  const english = useLanguage() === "en";
  return (
    <div className="factory-clock">
      <output aria-label={messages.bar.status}>
        {english
          ? props.status.split("-").map((word, index) => (
              <React.Fragment key={index}>
                {index > 0 && <span className="factory-status-join">-</span>}
                {word}
              </React.Fragment>
            ))
          : messages.status(props.status)}
      </output>
      <span>
        {props.time}
        {props.note}
        {props.summary}
      </span>
    </div>
  );
}

/**
 * The stage rail: one track for the whole run. A stage takes its share of
 * the run, fills as the clock moves through it, and a press seeks to its
 * start. The playhead stands at the clock.
 */
function RunRail(
  props: Readonly<{
    clock: LiveSource<RecipeClock>;
    stages: readonly Stage[];
    phases: readonly string[];
    completed: boolean;
    seek(timeS: number): void;
  }>,
): React.ReactNode {
  const rail = React.useRef<HTMLDivElement>(null);
  const head = React.useRef<HTMLSpanElement>(null);
  const messages = useMessages(RECIPE_MESSAGES).bar;
  useLiveEffect(props.clock, (clock) => {
    const node = rail.current;
    if (node === null || node.offsetWidth === 0) return;
    const cells = node.querySelectorAll<HTMLElement>(":scope > button");
    // Read each box first, then write, so a frame measures the layout once.
    const boxes = Array.from(cells, (cell) => ({
      left: cell.offsetLeft,
      width: cell.offsetWidth,
    }));
    let headPx = 0;
    props.stages.forEach((stage, index) => {
      const cell = cells[index];
      const box = boxes[index];
      if (cell === undefined || box === undefined) return;
      const share = props.completed ? 1 : stageShare(stage, clock.timeS);
      cell.style.setProperty("--stage-fill", `${(share * 100).toFixed(2)}%`);
      if (share > 0) headPx = box.left + share * box.width;
    });
    if (head.current !== null)
      head.current.style.left = `${((headPx / node.offsetWidth) * 100).toFixed(3)}%`;
  });
  if (props.stages.length === 0) return <span className="factory-rail" />;
  return (
    <div
      ref={rail}
      className="factory-rail"
      role="group"
      aria-label={messages.stages}
    >
      {props.stages.map((stage, index) => {
        const [phase, active] = (props.phases[index] ?? "reserved:").split(":");
        const { number, name } = stageName(stage.label, index);
        return (
          <button
            key={stage.id}
            type="button"
            data-phase={phase}
            aria-current={active === "active" ? "step" : undefined}
            aria-label={`${number} · ${name}`}
            title={`${name} · ${formatSeconds(stage.startS)}–${formatSeconds(stage.endS)} s`}
            style={{ flexGrow: Math.max(0.01, stage.endS - stage.startS) }}
            onClick={props.seek.bind(null, stage.startS)}
          >
            <span className="factory-rail-label">
              <b>{number}</b>
              <span>{name}</span>
            </span>
          </button>
        );
      })}
      <span ref={head} className="factory-rail-head" aria-hidden="true" />
    </div>
  );
}

/** The share of a stage that the clock has passed, from 0 to 1. */
function stageShare(stage: Stage, timeS: number): number {
  const lengthS = stage.endS - stage.startS;
  if (lengthS <= 0) return timeS >= stage.endS ? 1 : 0;
  return Math.max(0, Math.min(1, (timeS - stage.startS) / lengthS));
}

function committedText(clock: RecipeClock): string {
  return clock.timeS.toFixed(2);
}

/** The span phase and the pressed state of a stage, as one comparable key. */
function stagePhase(completed: boolean, timeS: number, stage: Stage): string {
  const active = timeS >= stage.startS && timeS < stage.endS;
  const phase =
    completed || timeS >= stage.endS
      ? "completed"
      : active
        ? "active"
        : "reserved";
  return `${phase}:${active ? "active" : ""}`;
}

/**
 * A range input on the playback clock. The thumb and the reachable end follow
 * the clock by DOM writes; a person's input seeks.
 */
export function RecipeScrubber<T>(
  props: Readonly<{
    source: LiveSource<T>;
    label: string;
    value: (value: T) => number;
    max: (value: T) => number;
    step: string;
    seek(timeS: number): void;
  }>,
): React.ReactNode {
  const input = React.useRef<HTMLInputElement>(null);
  useLiveEffect(props.source, (value) => {
    const node = input.current;
    if (node === null) return;
    const max = String(props.max(value));
    if (node.max !== max) node.max = max;
    node.value = String(props.value(value));
  });
  return (
    <input
      ref={input}
      type="range"
      aria-label={props.label}
      min="0"
      step={props.step}
      onChange={(event) => props.seek(Number(event.currentTarget.value))}
    />
  );
}
