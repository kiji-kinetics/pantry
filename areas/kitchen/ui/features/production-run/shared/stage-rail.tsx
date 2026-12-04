import React from "react";
import { useLive, useLiveEffect } from "./live";
import { sameItems, type LiveSource } from "./live-value";
import "./stage-rail.css";

/** A stage of a run on the clock of its rail, in seconds. */
export type RailStage = Readonly<{
  id: string;
  number: string;
  name: string;
  startS: number;
  endS: number;
  /** The words under the pointer; the name when absent. */
  title?: string;
}>;

/**
 * The stage rail of a run bar: one track for the whole run. A stage takes its
 * share of the run, fills as the clock moves through it, and a press goes to
 * its start. The playhead stands at the clock. The fill of each stage and the
 * playhead follow the clock by DOM writes; a stage renders again only when
 * its phase changes.
 */
export function StageRail<T>(
  props: Readonly<{
    source: LiveSource<T>;
    /** The time of the rail's clock, from a value of the source. */
    seconds(value: T): number;
    stages: readonly RailStage[];
    /** The run is complete: each stage is full. */
    completed: boolean;
    /** Stages of equal width; without it a stage is as wide as its time. */
    even?: boolean;
    label: string;
    seek(timeS: number): void;
  }>,
): React.ReactNode {
  const { source, seconds, stages, completed } = props;
  const rail = React.useRef<HTMLDivElement>(null);
  const head = React.useRef<HTMLSpanElement>(null);
  const phases = useLive(
    source,
    (value) => stages.map(stagePhase.bind(null, completed, seconds(value))),
    sameItems,
  );
  useLiveEffect(source, (value) => {
    const node = rail.current;
    if (node === null || node.offsetWidth === 0) return;
    const timeS = seconds(value);
    const cells = node.querySelectorAll<HTMLElement>(":scope > button");
    // Read each box first, then write, so a frame measures the layout once.
    const boxes = Array.from(cells, (cell) => ({
      left: cell.offsetLeft,
      width: cell.offsetWidth,
    }));
    let headPx = 0;
    stages.forEach((stage, index) => {
      const cell = cells[index];
      const box = boxes[index];
      if (cell === undefined || box === undefined) return;
      const share = completed ? 1 : stageShare(stage, timeS);
      cell.style.setProperty("--stage-fill", `${(share * 100).toFixed(2)}%`);
      if (share > 0) headPx = box.left + share * box.width;
    });
    if (head.current !== null)
      head.current.style.left = `${((headPx / node.offsetWidth) * 100).toFixed(3)}%`;
  });
  if (stages.length === 0) return <span className="factory-rail" />;
  return (
    <div
      ref={rail}
      className="factory-rail"
      role="group"
      aria-label={props.label}
      style={{ "--stage-count": stages.length } as React.CSSProperties}
    >
      {stages.map((stage, index) => {
        const [phase, active] = (phases[index] ?? "reserved:").split(":");
        return (
          <button
            key={stage.id}
            type="button"
            data-phase={phase}
            aria-current={active === "active" ? "step" : undefined}
            aria-label={`${stage.number} · ${stage.name}`}
            title={stage.title ?? stage.name}
            style={{
              flexGrow: props.even
                ? 1
                : Math.max(0.01, stage.endS - stage.startS),
            }}
            onClick={props.seek.bind(null, stage.startS)}
          >
            <span className="factory-rail-label">
              <b>{stage.number}</b>
              <span>{stage.name}</span>
            </span>
          </button>
        );
      })}
      <span ref={head} className="factory-rail-head" aria-hidden="true" />
    </div>
  );
}

/** The share of a stage that the clock has passed, from 0 to 1. */
function stageShare(stage: RailStage, timeS: number): number {
  const lengthS = stage.endS - stage.startS;
  if (lengthS <= 0) return timeS >= stage.endS ? 1 : 0;
  return Math.max(0, Math.min(1, (timeS - stage.startS) / lengthS));
}

/** The span phase and the pressed state of a stage, as one comparable key. */
function stagePhase(
  completed: boolean,
  timeS: number,
  stage: RailStage,
): string {
  const active = timeS >= stage.startS && timeS < stage.endS;
  const phase =
    completed || timeS >= stage.endS
      ? "completed"
      : active
        ? "active"
        : "reserved";
  return `${phase}:${active ? "active" : ""}`;
}
