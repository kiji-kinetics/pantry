import React from "react";
import { formatSeconds, stageName, type RecipeClock } from "./recipe-workflow";
import { LiveText } from "./shared/live";
import type { LiveSource } from "./shared/live-value";
import { StageRail, type RailStage } from "./shared/stage-rail";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { RECIPE_MESSAGES } from "./recipe-messages";
import type { HostView } from "@kiji-kinetics/production-simulation";
import type { RecipeRunStatus } from "./shared/recipe-run";
import type { RunSession } from "./run-session";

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
  horizonS: number;
  completed: boolean;
  status: RunStatusWord;
  control: React.ReactNode;
  actions?: React.ReactNode;
  after?: React.ReactNode;
  summary?: React.ReactNode;
  clockNote?: React.ReactNode;
  seek(timeS: number): void;
}>;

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

export function RunStatus(
  props: Readonly<{
    time: React.ReactNode;
    status: RunStatusWord;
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
