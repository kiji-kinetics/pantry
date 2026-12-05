import React from "react";
import { formatSeconds, stageName, type RecipeClock } from "./recipe-workflow";
import { LiveText, useLiveEffect } from "./shared/live";
import type { LiveSource } from "./shared/live-value";
import { StageRail, type RailStage } from "./shared/stage-rail";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { RECIPE_MESSAGES } from "./recipe-messages";
import type { HostView } from "@kiji-kinetics/production-simulation";
import type { RecipeRunStatus } from "./shared/recipe-run";
import type { RunSession } from "./run-session";

/** The status in a run bar: of a recipe run, of the engine or of a run session. */
export type RunStatusWord =
  RecipeRunStatus | HostView["status"]["kind"] | RunSession["kind"];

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
  status: RunStatusWord;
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
 * and the stage rail. The clock text follows the playback clock by DOM
 * writes.
 */
export function RecipeRunFooter(props: Props): React.ReactNode {
  const { clock, stages } = props;
  const messages = useMessages(RECIPE_MESSAGES).bar;
  const rail = React.useMemo(() => stages.map(railStage), [stages]);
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
        <StageRail
          source={clock}
          seconds={clockSeconds}
          stages={rail}
          completed={props.completed}
          label={messages.stages}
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
    status: RunStatusWord;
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

function clockSeconds(clock: RecipeClock): number {
  return clock.timeS;
}

/** A stage of the recipe on the rail, with its time span under the pointer. */
function railStage(stage: Stage, index: number): RailStage {
  const { number, name } = stageName(stage.label, index);
  return {
    id: stage.id,
    number,
    name,
    startS: stage.startS,
    endS: stage.endS,
    title: `${name} · ${formatSeconds(stage.startS)}–${formatSeconds(stage.endS)} s`,
  };
}

function committedText(clock: RecipeClock): string {
  return clock.timeS.toFixed(2);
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
