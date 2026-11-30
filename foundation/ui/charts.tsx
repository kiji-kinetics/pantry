import { AxisBottom } from "@visx/axis";
import { curveMonotoneX } from "@visx/curve";
import { LinearGradient } from "@visx/gradient";
import { GridRows } from "@visx/grid";
import { Group } from "@visx/group";
import { ParentSize } from "@visx/responsive";
import { scaleLinear } from "@visx/scale";
import { Arc, AreaClosed, LinePath } from "@visx/shape";
import { Threshold } from "@visx/threshold";
import React from "react";

import "./charts.css";

/*
 * The charts of the Portal, drawn with visx. A chart takes numbers that the
 * page already calculated and draws them; it reads nothing. The page says the
 * facts of a chart in words beside it (`ChartCard`, `line`), at the size of
 * the text, so a person and a screen reader get the facts without the chart.
 */

const ACCENT = "var(--pantry-accent)";
const OK = "var(--pantry-chart-ok)";
const BAD = "var(--danger-text)";

/** One frame for a chart: its title, its facts in one line, and the chart. */
export function ChartCard(
  props: Readonly<{
    title: string;
    /** The facts of the chart in words. */
    line?: React.ReactNode;
    legend?: React.ReactNode;
    /** The card takes the full width of a board of cards. */
    wide?: boolean;
    children?: React.ReactNode;
  }>,
): React.ReactNode {
  const titleId = React.useId();
  return (
    <section
      className="pantry-chart-card"
      data-wide={props.wide === true}
      aria-labelledby={titleId}
    >
      <header>
        <div>
          <h3 id={titleId}>{props.title}</h3>
          {props.line === undefined ? null : <p>{props.line}</p>}
        </div>
        {props.legend}
      </header>
      {props.children}
    </section>
  );
}

/** A second fact inside a card, with its own chart below it. */
export function ChartLine(
  props: Readonly<{ children: React.ReactNode }>,
): React.ReactNode {
  return <p className="pantry-chart-line">{props.children}</p>;
}

type LegendMark = "line" | "dots" | "dash";

/** The names of the lines of a chart. */
export function ChartLegend(
  props: Readonly<{
    items: readonly Readonly<{ mark: LegendMark; label: string }>[];
  }>,
): React.ReactNode {
  return (
    <p className="pantry-chart-legend">
      {props.items.map((item) => (
        <span key={item.label}>
          <i data-mark={item.mark} aria-hidden="true" />
          {item.label}
        </span>
      ))}
    </p>
  );
}

/** Gives a chart its width in CSS pixels, so its text keeps one size. */
function Sized(
  props: Readonly<{
    height: number;
    children: (width: number) => React.ReactNode;
  }>,
): React.ReactNode {
  return (
    <div style={{ height: props.height }}>
      <ParentSize debounceTime={10}>
        {({ width }) => (width > 0 ? props.children(width) : null)}
      </ParentSize>
    </div>
  );
}

/** A total at one time. */
export type PacePoint = Readonly<{ at: number; value: number }>;

type PacePair = Readonly<{ at: number; now: number; before: number }>;

/** The total of `points` at `at`, on the straight line between two points. */
function valueAt(points: readonly PacePoint[], at: number): number {
  let before = points[0];
  if (before === undefined) return 0;
  for (const point of points) {
    if (point.at >= at) {
      const span = point.at - before.at;
      return span <= 0
        ? point.value
        : before.value +
            ((point.value - before.value) * (at - before.at)) / span;
    }
    before = point;
  }
  return before.value;
}

/**
 * How a total grows through a period, against an earlier period: sales of
 * today against the same weekday last week. The space between the two lines
 * is green where `current` is ahead and red where it is behind. `projection`
 * is a dashed line from now to the end of the period.
 *
 * Each list is in the order of time, and `current` ends at now.
 */
export function PaceChart(
  props: Readonly<{
    height: number;
    /** The period on the time axis, as two times in milliseconds. */
    start: number;
    end: number;
    current: readonly PacePoint[];
    before: readonly PacePoint[];
    projection: readonly PacePoint[];
    /** The words of a total on the value axis: "¥50k". */
    formatValue: (value: number) => string;
    /** The words of a time on the time axis: "14:00". */
    formatTime: (at: number) => string;
    /** The times with a label on the time axis. */
    ticks: readonly number[];
    /** The label at the last point of `current`: "Now ¥60,800". */
    mark: string;
    /** What the chart shows, for a screen reader. */
    label: string;
  }>,
): React.ReactNode {
  const id = React.useId();
  const { current, before, projection, height } = props;
  const last = current[current.length - 1];
  const top = Math.max(
    1,
    ...current.map((point) => point.value),
    ...before.map((point) => point.value),
    ...projection.map((point) => point.value),
  );
  const pairs: readonly PacePair[] =
    before.length === 0
      ? []
      : current.map((point) => ({
          at: point.at,
          now: point.value,
          before: valueAt(before, point.at),
        }));
  return (
    <Sized height={height}>
      {(width) => {
        const gutter = 48;
        const base = height - 24;
        const x = scaleLinear({
          domain: [props.start, props.end],
          range: [0, width - gutter],
        });
        const y = scaleLinear({ domain: [0, top], range: [base, 14], nice: 4 });
        const rows = y.ticks(4).filter((value) => value > 0);
        // A label of the time axis needs about 72 pixels.
        const everyTick = Math.max(
          1,
          Math.ceil((props.ticks.length * 72) / (width - gutter)),
        );
        const end = projection[projection.length - 1];
        return (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={props.label}
          >
            <LinearGradient
              id={`${id}-fill`}
              from={ACCENT}
              to={ACCENT}
              fromOpacity={0.16}
              toOpacity={0}
            />
            <LinearGradient
              id={`${id}-ahead`}
              from={OK}
              to={OK}
              fromOpacity={0.5}
              toOpacity={0.3}
            />
            <LinearGradient
              id={`${id}-behind`}
              from={BAD}
              to={BAD}
              fromOpacity={0.5}
              toOpacity={0.3}
            />
            <GridRows
              scale={y}
              width={width - gutter}
              tickValues={rows}
              stroke="var(--border)"
              strokeDasharray="2 4"
            />
            {rows
              .filter((_, index) => index % 2 === 1 || rows.length < 3)
              .map((value) => (
                <text
                  key={value}
                  className="pantry-chart-tick"
                  x={width}
                  y={y(value) + 4}
                  textAnchor="end"
                >
                  {props.formatValue(value)}
                </text>
              ))}
            <AxisBottom
              scale={x}
              top={base}
              tickValues={props.ticks.filter(
                (_, index) => index % everyTick === 0,
              )}
              tickFormat={(value) => props.formatTime(Number(value))}
              hideTicks
              stroke="var(--border)"
              tickLabelProps={{
                className: "pantry-chart-tick",
                textAnchor: "middle",
                dy: 2,
              }}
            />
            <AreaClosed<PacePoint>
              data={[...current]}
              x={(point) => x(point.at)}
              y={(point) => y(point.value)}
              yScale={y}
              curve={curveMonotoneX}
              fill={`url(#${id}-fill)`}
            />
            {/* The y axis of a screen grows down, so "above" is behind. */}
            <Threshold<PacePair>
              id={id}
              data={[...pairs]}
              x={(pair) => x(pair.at)}
              y0={(pair) => y(pair.before)}
              y1={(pair) => y(pair.now)}
              clipAboveTo={0}
              clipBelowTo={height}
              curve={curveMonotoneX}
              belowAreaProps={{ fill: `url(#${id}-ahead)` }}
              aboveAreaProps={{ fill: `url(#${id}-behind)` }}
            />
            <LinePath<PacePoint>
              data={[...before]}
              x={(point) => x(point.at)}
              y={(point) => y(point.value)}
              curve={curveMonotoneX}
              stroke="var(--ink-3)"
              strokeWidth={1.5}
              strokeDasharray="1 5"
              strokeLinecap="round"
            />
            <LinePath<PacePoint>
              data={[...projection]}
              x={(point) => x(point.at)}
              y={(point) => y(point.value)}
              curve={curveMonotoneX}
              stroke={ACCENT}
              strokeWidth={1.5}
              strokeDasharray="4 5"
              strokeLinecap="round"
              opacity={0.7}
            />
            <LinePath<PacePoint>
              data={[...current]}
              x={(point) => x(point.at)}
              y={(point) => y(point.value)}
              curve={curveMonotoneX}
              stroke={ACCENT}
              strokeWidth={2.5}
              strokeLinecap="round"
            />
            {end === undefined ? null : (
              <circle
                cx={x(end.at)}
                cy={y(end.value)}
                r={3}
                fill="var(--paper)"
                stroke={ACCENT}
                strokeWidth={1.5}
              />
            )}
            {last === undefined ? null : (
              <>
                <circle
                  cx={x(last.at)}
                  cy={y(last.value)}
                  r={4.5}
                  fill={ACCENT}
                  stroke="var(--paper)"
                  strokeWidth={2}
                />
                <text
                  className="pantry-chart-mark"
                  x={Math.max(x(last.at) - 10, 0)}
                  y={Math.max(y(last.value) - 10, 12)}
                  textAnchor={x(last.at) > 120 ? "end" : "start"}
                >
                  {props.mark}
                </text>
              </>
            )}
          </svg>
        );
      }}
    </Sized>
  );
}

type ChartTone = "accent" | "ok" | "bad";

function toneColor(tone: ChartTone): string {
  return tone === "ok" ? OK : tone === "bad" ? BAD : ACCENT;
}

/**
 * A ring that fills with a share, around a picture: the stock of a product
 * against its level. The picture is decoration; the page says the numbers.
 */
export function Ring(
  props: Readonly<{
    size: number;
    /** From 0 to 1; a larger share is a full ring. */
    share: number;
    tone: ChartTone;
    children?: React.ReactNode;
  }>,
): React.ReactNode {
  const { size } = props;
  const outer = size / 2;
  const thickness = Math.max(3, size * 0.075);
  const share = Math.max(0, Math.min(1, props.share));
  return (
    <span className="pantry-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden="true">
        <Group top={outer} left={outer}>
          <Arc
            innerRadius={outer - thickness}
            outerRadius={outer}
            startAngle={0}
            endAngle={Math.PI * 2}
            fill="var(--pantry-chart-track)"
          />
          {share === 0 ? null : (
            <Arc
              innerRadius={outer - thickness}
              outerRadius={outer}
              startAngle={0}
              endAngle={Math.PI * 2 * share}
              cornerRadius={thickness / 2}
              fill={toneColor(props.tone)}
            />
          )}
        </Group>
      </svg>
      <span className="pantry-ring-inside" style={{ inset: thickness + 3 }}>
        {props.children}
      </span>
    </span>
  );
}

/**
 * A level against a target, with a mark: the stock that is left against the
 * target stock, and the reorder point. The page says the numbers beside it.
 */
export function LevelBar(
  props: Readonly<{
    /** From 0 to 1. */
    share: number;
    /** Where the mark stands, from 0 to 1; null for no mark. */
    mark: number | null;
    tone: ChartTone;
  }>,
): React.ReactNode {
  const clamp = (value: number): string =>
    `${Math.max(0, Math.min(1, value)) * 100}%`;
  return (
    <span
      className="pantry-level-bar"
      data-tone={props.tone}
      data-empty={props.share <= 0}
      aria-hidden="true"
    >
      <span style={{ width: clamp(props.share) }} />
      {props.mark === null ? null : <i style={{ left: clamp(props.mark) }} />}
    </span>
  );
}

/** One part of a whole. `accent` marks the part that the bar is about. */
export type SharePart = Readonly<{
  label: string;
  value: number;
  text: string;
  accent?: boolean;
}>;

/**
 * The parts of one whole as one bar, with the names below: where each ¥100
 * of sales goes. A part with no value has no segment.
 */
export function ShareBar(
  props: Readonly<{ parts: readonly SharePart[]; label: string }>,
): React.ReactNode {
  const parts = props.parts.filter((part) => part.value > 0);
  const shade = (index: number): number =>
    parts[index]?.accent === true ? 0 : (index % 3) + 1;
  return (
    <div className="pantry-share-bar" role="img" aria-label={props.label}>
      <div>
        {parts.map((part, index) => (
          <span
            key={part.label}
            data-shade={shade(index)}
            style={{ flexGrow: part.value }}
          />
        ))}
      </div>
      <p aria-hidden="true">
        {parts.map((part, index) => (
          <span key={part.label}>
            <i data-shade={shade(index)} />
            {part.label} <strong>{part.text}</strong>
          </span>
        ))}
      </p>
    </div>
  );
}

/** One day of a `DayBars` strip. */
export type DayBar = Readonly<{
  /** The short name of the day: "Wed". */
  day: string;
  value: number;
  /** The words of the value above its bar; null for a day with nothing. */
  text: string | null;
  today: boolean;
}>;

/** One bar for each day of a week: the payouts that arrive on each day. */
export function DayBars(
  props: Readonly<{ days: readonly DayBar[]; label: string }>,
): React.ReactNode {
  const top = Math.max(1, ...props.days.map((day) => day.value));
  return (
    <ol className="pantry-day-bars" aria-label={props.label}>
      {props.days.map((day) => (
        <li key={day.day} data-today={day.today}>
          <span className="pantry-day-bars-text">{day.text}</span>
          <span
            className="pantry-day-bars-bar"
            data-empty={day.value <= 0}
            style={{ height: day.value <= 0 ? 3 : 8 + (day.value / top) * 36 }}
            aria-hidden="true"
          />
          <span className="pantry-day-bars-day">{day.day}</span>
        </li>
      ))}
    </ol>
  );
}
