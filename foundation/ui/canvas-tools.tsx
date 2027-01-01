import React from "react";
import {
  HANDLES,
  type CanvasRect,
  type Handle,
  type Guide,
  type CanvasSize,
} from "./canvas-geometry";
import "./canvas-tools.css";

export function CanvasHandles({
  rect,
  scale,
  begin,
}: Readonly<{
  rect: CanvasRect;
  scale: number;
  begin: (event: React.PointerEvent<HTMLDivElement>, handle: Handle) => void;
}>): React.ReactNode {
  return HANDLES.map((handle) => (
    <div
      key={handle}
      className="pantry-canvas-handle"
      data-handle={handle}
      style={handleStyle(rect, handle, scale)}
      onPointerDown={(event) => begin(event, handle)}
    />
  ));
}
export function CanvasGuides({
  guides,
  size,
  scale,
}: Readonly<{
  guides: readonly Guide[];
  size: CanvasSize;
  scale: number;
}>): React.ReactNode {
  return guides.map((guide, index) => (
    <div
      key={index}
      className="pantry-canvas-guide"
      data-axis={guide.axis}
      style={
        guide.axis === "x"
          ? {
              left: guide.at,
              top: 0,
              height: size.height,
              width: Math.max(1, 1 / scale),
            }
          : {
              top: guide.at,
              left: 0,
              width: size.width,
              height: Math.max(1, 1 / scale),
            }
      }
    />
  ));
}
function handleStyle(
  rect: CanvasRect,
  handle: Handle,
  scale: number,
): React.CSSProperties {
  const size = 10 / (scale === 0 ? 1 : scale);
  const x = handle.includes("w")
    ? rect.x
    : handle.includes("e")
      ? rect.x + rect.width
      : rect.x + rect.width / 2;
  const y = handle.includes("n")
    ? rect.y
    : handle.includes("s")
      ? rect.y + rect.height
      : rect.y + rect.height / 2;
  return { left: x - size / 2, top: y - size / 2, width: size, height: size };
}
export type RulerRange = Readonly<{
  key: string;
  who: string;
  rect: CanvasRect;
  color: string | null;
  agentColor: string | null;
}>;

const RULER_PX = 18;
const TICK_STEPS = [10, 20, 25, 50, 100, 200, 250, 500, 1000] as const;
const LABEL_PX = 44;

export function CanvasRulers(
  props: Readonly<{
    width: number;
    design: CanvasSize;
    ranges: readonly RulerRange[];
  }>,
): React.ReactNode {
  if (props.width <= 0) return null;
  const scale = props.width / props.design.width;
  const step =
    TICK_STEPS.find((candidate) => candidate * scale >= LABEL_PX) ?? 1000;
  return (
    <>
      <Ruler
        axis="x"
        length={props.design.width}
        scale={scale}
        step={step}
        ranges={props.ranges}
      />
      <Ruler
        axis="y"
        length={props.design.height}
        scale={scale}
        step={step}
        ranges={props.ranges}
      />
    </>
  );
}

function Ruler(
  props: Readonly<{
    axis: "x" | "y";
    length: number;
    scale: number;
    step: number;
    ranges: readonly RulerRange[];
  }>,
): React.ReactNode {
  const { axis, scale, step } = props;
  const ticks: number[] = [];
  for (let at = 0; at <= props.length; at += step) ticks.push(at);
  const extent = props.length * scale;
  return (
    <div
      className="pantry-canvas-ruler"
      data-axis={axis}
      aria-hidden="true"
      style={
        axis === "x"
          ? { width: extent, height: RULER_PX }
          : { height: extent, width: RULER_PX }
      }
    >
      {props.ranges.map((range) => {
        const start = axis === "x" ? range.rect.x : range.rect.y;
        const size = axis === "x" ? range.rect.width : range.rect.height;
        const from = Math.max(0, start) * scale;
        const to = Math.min(props.length, start + size) * scale;
        if (to <= from) return null;
        return (
          <span
            key={range.key}
            className="pantry-canvas-ruler-range"
            data-who={range.who}
            data-agent-color={range.agentColor ?? undefined}
            data-start={Math.round(start)}
            data-end={Math.round(start + size)}
            style={
              {
                ...(axis === "x"
                  ? { left: from, width: to - from }
                  : { top: from, height: to - from }),
                ...(range.color === null ? {} : { "--range": range.color }),
              } as React.CSSProperties
            }
          />
        );
      })}
      {ticks.map((at) => (
        <span
          key={at}
          className="pantry-canvas-ruler-tick"
          style={axis === "x" ? { left: at * scale } : { top: at * scale }}
        >
          <span className="pantry-canvas-ruler-label">{at}</span>
        </span>
      ))}
    </div>
  );
}
