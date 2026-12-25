import { AxisBottom } from "@visx/axis";
import { curveMonotoneX } from "@visx/curve";
import { LinearGradient } from "@visx/gradient";
import { GridRows } from "@visx/grid";
import { Group } from "@visx/group";
import { Treemap, hierarchy, treemapSquarify } from "@visx/hierarchy";
import { ParentSize } from "@visx/responsive";
import { scaleBand, scaleLinear } from "@visx/scale";
import { Arc, AreaClosed, LinePath } from "@visx/shape";
import { Threshold } from "@visx/threshold";
import React from "react";
import { Link } from "react-router";

import { defineMessages } from "@kiji-kinetics/std/language";
import { formatSince } from "./formatting";
import { useMessages } from "./language";
import { ProductThumb } from "./product-thumb";
import "./charts.css";

/*
 * The charts of the Portal, drawn with visx. A chart takes numbers that the
 * page already calculated and draws them; it reads nothing. The page says the
 * facts of a chart in words beside it (`ChartCard`, `line`), at the size of
 * the text, so a person and a screen reader get the facts without the chart.
 */

/** A filled area of a chart, and its stronger step for a line or a point. */
const ACCENT = "var(--pantry-chart-accent)";
const ACCENT_LINE = "var(--pantry-chart-accent-line)";
const OK = "var(--pantry-chart-ok)";
const BAD = "var(--pantry-state-bad-line)";

const MESSAGES = defineMessages({
  en: { lastUpdate: (at: string) => `Last update ${at}` },
  ja: { lastUpdate: (at) => `最終更新 ${at}` },
});

/** The line of a chart or a tile whose numbers are old. */
function OldNote(props: Readonly<{ since: number }>): React.ReactNode {
  return (
    <span data-tone="old">
      {useMessages(MESSAGES).lastUpdate(formatSince(props.since))}
    </span>
  );
}

/** One frame for a chart: its title, its facts in one line, and the chart. */
export function ChartCard(
  props: Readonly<{
    title: string;
    /** The facts of the chart in words. */
    line?: React.ReactNode;
    legend?: React.ReactNode;
    /**
     * When the numbers came, once they are old (`oldSince` of
     * `useLatestRead`): the card says so below its facts.
     */
    oldSince?: number | null;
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
          {props.oldSince == null ? null : (
            <p>
              <OldNote since={props.oldSince} />
            </p>
          )}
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

/** A line, a dotted or a dashed line, a bar, a light bar, or a level mark. */
type LegendMark = "line" | "dots" | "dash" | "fill" | "faint" | "tick";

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

/**
 * The row of tiles at the top of a board: each part of the shop as one
 * figure and one picture, for a person who looks from across the room.
 */
export function GlanceStrip(
  props: Readonly<{ label: string; children: React.ReactNode }>,
): React.ReactNode {
  return (
    <div className="pantry-glance-frame">
      <ul className="pantry-glance" aria-label={props.label}>
        {props.children}
      </ul>
    </div>
  );
}

/**
 * One tile of a `GlanceStrip`: a name, one large figure, a small picture and
 * one short line. The tile is a link to the page of its part. The figure is
 * the one place of the Portal with a large number: a person reads it from a
 * distance. `value` is null while the read runs and after it failed; the
 * line then says which.
 *
 * `tone` "bad" turns the whole tile red, for a thing that is late now. A tile
 * with old numbers (`oldSince` of `useLatestRead`) is pale, never red, and
 * its line says when they came.
 */
export function GlanceTile(
  props: Readonly<{
    title: string;
    to: string;
    value: string | null;
    /** The word after the figure: "open", "to bake". */
    unit?: string;
    /** The facts of the picture in a few words. */
    note: React.ReactNode;
    tone?: "bad";
    oldSince?: number | null;
    /** The picture. It is decoration: the figure and the line say the facts. */
    children?: React.ReactNode;
  }>,
): React.ReactNode {
  const oldSince = props.oldSince ?? null;
  return (
    <li
      className="pantry-glance-tile"
      data-tone={oldSince === null ? props.tone : "old"}
    >
      <Link to={props.to}>
        <span className="pantry-glance-title">{props.title}</span>
        <span className="pantry-glance-figure">
          <strong>{props.value ?? "–"}</strong>
          {props.unit === undefined || props.value === null ? null : (
            <span>{props.unit}</span>
          )}
        </span>
        <div className="pantry-glance-picture" aria-hidden="true">
          {props.children}
        </div>
        <span className="pantry-glance-note">
          {oldSince === null ? props.note : <OldNote since={oldSince} />}
        </span>
      </Link>
    </li>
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
              stroke={ACCENT_LINE}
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
              stroke={ACCENT_LINE}
              strokeWidth={2.5}
              strokeLinecap="round"
            />
            {end === undefined ? null : (
              <circle
                cx={x(end.at)}
                cy={y(end.value)}
                r={3}
                fill="var(--paper)"
                stroke={ACCENT_LINE}
                strokeWidth={1.5}
              />
            )}
            {last === undefined ? null : (
              <>
                <circle
                  cx={x(last.at)}
                  cy={y(last.value)}
                  r={4.5}
                  fill={ACCENT_LINE}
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

/** The state of a thing, as the color of its mark. */
/** `none` is a part with no fact, such as the time before a device existed. */
export type StateTone = "ok" | "busy" | "warn" | "bad" | "muted" | "none";

/**
 * One part of a whole. `accent` marks the part that the bar is about. A part
 * with a `tone` has the color of that state, in place of a shade. A `free`
 * part is the empty rest of the whole: it has the color of the track.
 */
export type SharePart = Readonly<{
  label: string;
  value: number;
  text: string;
  accent?: boolean;
  tone?: StateTone;
  free?: boolean;
}>;

/**
 * The parts of one whole as one bar, with the names below: where each ¥100
 * of sales goes. A part with no value has no segment. With `rows`, each name
 * has its own row and its figure at the end, as in a narrow menu.
 */
export function ShareBar(
  props: Readonly<{
    parts: readonly SharePart[];
    label: string;
    legend?: "inline" | "rows";
  }>,
): React.ReactNode {
  const parts = props.parts.filter((part) => part.value > 0);
  const shade = (index: number): number | undefined => {
    const part = parts[index];
    if (part?.tone !== undefined || part?.free === true) return undefined;
    return part?.accent === true ? 0 : (index % 3) + 1;
  };
  return (
    <div
      className="pantry-share-bar"
      data-legend={props.legend ?? "inline"}
      role="img"
      aria-label={props.label}
    >
      <div>
        {parts.map((part, index) => (
          <span
            key={part.label}
            data-shade={shade(index)}
            data-tone={part.tone}
            data-free={part.free === true ? "" : undefined}
            style={{ flexGrow: part.value }}
          />
        ))}
      </div>
      <p aria-hidden="true">
        {parts.map((part, index) => (
          <span key={part.label}>
            <i
              data-shade={shade(index)}
              data-tone={part.tone}
              data-free={part.free === true ? "" : undefined}
            />
            {part.label} <strong>{part.text}</strong>
          </span>
        ))}
      </p>
    </div>
  );
}

/** One span of a `StateStrip`. */
type StateSpan = Readonly<{ from: number; to: number; tone: StateTone }>;

/**
 * The states of one thing through a period, as one strip: what a device did
 * in the last 24 hours. The page says the facts in `label`.
 */
export function StateStrip(
  props: Readonly<{
    /** In the order of time. */
    spans: readonly StateSpan[];
    label: string;
  }>,
): React.ReactNode {
  return (
    <span className="pantry-state-strip" role="img" aria-label={props.label}>
      {props.spans.map((span) => (
        <span
          key={span.from}
          data-tone={span.tone}
          style={{ flexGrow: Math.max(0, span.to - span.from) }}
        />
      ))}
    </span>
  );
}

/** The height of the picture of a tile, in CSS pixels. */
const PICTURE_HEIGHT = 38;

/** The two sizes of the dots: a few things are large, many are small. */
const DOTS = [
  { size: 16, gap: 5, rows: 2 },
  { size: 10, gap: 4, rows: 3 },
] as const;

/**
 * One dot for each thing, in the color of its state: the open orders, the
 * ingredients, the products on the counter. The dots are large while two rows
 * hold them, and small in three rows after that; a list with still more
 * things ends in the number of the rest. With no thing, `empty` dots of the
 * track color keep the shape of the picture.
 */
export function StateDots(
  props: Readonly<{ marks: readonly StateTone[]; empty?: number }>,
): React.ReactNode {
  const marks =
    props.marks.length === 0
      ? Array.from({ length: props.empty ?? 0 }, (): StateTone => "none")
      : props.marks;
  return (
    <Sized height={PICTURE_HEIGHT}>
      {(width) => {
        const roomOf = ({ size, gap, rows }: (typeof DOTS)[number]): number =>
          Math.max(3, Math.floor((width + gap) / (size + gap))) * rows;
        const dots = marks.length <= roomOf(DOTS[0]) ? DOTS[0] : DOTS[1];
        const room = roomOf(dots);
        // The number of the rest takes the room of two dots.
        const shown = marks.length > room ? marks.slice(0, room - 2) : marks;
        return (
          <span
            className="pantry-state-dots"
            data-large={dots === DOTS[0]}
            style={{ gap: dots.gap }}
          >
            {shown.map((tone, index) => (
              // The dots have no identity: the place is the key.
              <i key={index} data-tone={tone} />
            ))}
            {shown.length < marks.length ? (
              <b>+{marks.length - shown.length}</b>
            ) : null}
          </span>
        );
      }}
    </Sized>
  );
}

/** One product of a `StatePhotos`: its picture, in a frame of its state. */
type StatePhoto = Readonly<{
  id: string;
  title: string;
  imageUrl: string | undefined;
  tone: StateTone;
}>;

const PHOTO_SIZE = 36;
const PHOTO_GAP = 6;
/** The room of the number of the rest. */
const PHOTO_REST = 26;

/**
 * The photos of the products that a tile is about: what to bake now. The
 * photos take one row, and the number of the rest stands at its end.
 */
export function StatePhotos(
  props: Readonly<{ photos: readonly StatePhoto[] }>,
): React.ReactNode {
  const { photos } = props;
  const fits = (width: number): number =>
    Math.max(1, Math.floor((width + PHOTO_GAP) / (PHOTO_SIZE + PHOTO_GAP)));
  return (
    <Sized height={PICTURE_HEIGHT}>
      {(width) => {
        const shown =
          photos.length <= fits(width)
            ? photos
            : photos.slice(0, fits(width - PHOTO_REST));
        return (
          <span className="pantry-state-photos">
            {shown.map((photo) => (
              <span key={photo.id} data-tone={photo.tone}>
                <ProductThumb title={photo.title} imageUrl={photo.imageUrl} />
              </span>
            ))}
            {shown.length < photos.length ? (
              <b>+{photos.length - shown.length}</b>
            ) : null}
          </span>
        );
      }}
    </Sized>
  );
}

/**
 * The lines of a `PaceChart` with no axis, for a tile: the total of today as
 * it grows, and the earlier period as dots. With no point it is the empty
 * base line of the period.
 */
export function PaceSpark(
  props: Readonly<{
    start: number;
    end: number;
    current: readonly PacePoint[];
    before: readonly PacePoint[];
  }>,
): React.ReactNode {
  const { current, before } = props;
  const height = PICTURE_HEIGHT;
  const top = Math.max(
    1,
    ...current.map((point) => point.value),
    ...before.map((point) => point.value),
  );
  const last = current[current.length - 1];
  return (
    <Sized height={height}>
      {(width) => {
        const x = scaleLinear({
          domain: [props.start, props.end],
          range: [2, width - 6],
        });
        const y = scaleLinear({ domain: [0, top], range: [height - 3, 5] });
        return (
          <svg width={width} height={height} aria-hidden="true">
            <line
              x1={0}
              x2={width}
              y1={height - 1}
              y2={height - 1}
              stroke="var(--pantry-chart-track)"
              strokeWidth={2}
              strokeLinecap="round"
            />
            <LinePath<PacePoint>
              data={[...before]}
              x={(point) => x(point.at)}
              y={(point) => y(point.value)}
              curve={curveMonotoneX}
              stroke="var(--ink-3)"
              strokeWidth={1.5}
              strokeDasharray="1 4"
              strokeLinecap="round"
            />
            <LinePath<PacePoint>
              data={[...current]}
              x={(point) => x(point.at)}
              y={(point) => y(point.value)}
              curve={curveMonotoneX}
              stroke={ACCENT_LINE}
              strokeWidth={2.5}
              strokeLinecap="round"
            />
            {last === undefined ? null : (
              <circle
                cx={x(last.at)}
                cy={y(last.value)}
                r={4}
                fill={ACCENT_LINE}
              />
            )}
          </svg>
        );
      }}
    </Sized>
  );
}

/** A value at one time. */
type TrendPoint = Readonly<{ at: number; value: number }>;

/** The lowest and the highest value, with room, so a flat line stays level. */
function trendDomain(points: readonly TrendPoint[]): [number, number] {
  const values = points.map((point) => point.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const room = Math.max((high - low) * 0.15, Math.abs(high) * 0.02, 1);
  return [low - room, high + room];
}

/**
 * A small line with no axis, for a row of a list: the last hour of a
 * measure. It is decoration; the row says the latest value beside it.
 */
export function Sparkline(
  props: Readonly<{
    width: number;
    height: number;
    /** In the order of time. */
    points: readonly TrendPoint[];
    tone: StateTone;
  }>,
): React.ReactNode {
  const { width, height, points } = props;
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined || points.length < 2)
    return null;
  const x = scaleLinear({
    domain: [first.at, last.at],
    range: [2, width - 5],
  });
  const y = scaleLinear({
    domain: trendDomain(points),
    range: [height - 3, 3],
  });
  return (
    <svg
      className="pantry-sparkline"
      data-tone={props.tone}
      width={width}
      height={height}
      aria-hidden="true"
    >
      <LinePath<TrendPoint>
        data={[...points]}
        x={(point) => x(point.at)}
        y={(point) => y(point.value)}
        curve={curveMonotoneX}
        strokeWidth={1.75}
        strokeLinecap="round"
      />
      <circle cx={x(last.at)} cy={y(last.value)} r={2.5} />
    </svg>
  );
}

/** A time with a name on a `TrendChart`: when a fault began. */
type TrendMark = Readonly<{ at: number; label: string }>;

/**
 * One measure through a period, with its events: the temperature of an oven
 * and the time of its fault. A mark is a dashed line at its time, and the
 * newest mark has its name.
 */
export function TrendChart(
  props: Readonly<{
    height: number;
    /** In the order of time. */
    points: readonly TrendPoint[];
    marks: readonly TrendMark[];
    /** The words of a value on the value axis: "220 °C". */
    formatValue: (value: number) => string;
    /** The words of a time on the time axis: "14:00". */
    formatTime: (at: number) => string;
    /** What the chart shows, for a screen reader. */
    label: string;
  }>,
): React.ReactNode {
  const id = React.useId();
  const { points, height } = props;
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined || points.length < 2)
    return null;
  const marks = props.marks.filter(
    (mark) => mark.at >= first.at && mark.at <= last.at,
  );
  const named = marks[marks.length - 1];
  return (
    <Sized height={height}>
      {(width) => {
        const gutter = 52;
        const base = height - 22;
        const x = scaleLinear({
          domain: [first.at, last.at],
          range: [0, width - gutter],
        });
        const y = scaleLinear({
          domain: trendDomain(points),
          range: [base, 18],
        });
        const rows = y.ticks(3);
        const times = [first.at, (first.at + last.at) / 2, last.at];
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
              fromOpacity={0.14}
              toOpacity={0}
            />
            <GridRows
              scale={y}
              width={width - gutter}
              tickValues={rows}
              stroke="var(--border)"
              strokeDasharray="2 4"
            />
            {rows.map((value) => (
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
            <line
              x1={0}
              x2={width - gutter}
              y1={base}
              y2={base}
              stroke="var(--border)"
            />
            {times.map((at, index) => (
              <text
                key={at}
                className="pantry-chart-tick"
                x={x(at)}
                y={height - 4}
                textAnchor={
                  index === 0 ? "start" : index === 1 ? "middle" : "end"
                }
              >
                {props.formatTime(at)}
              </text>
            ))}
            <AreaClosed<TrendPoint>
              data={[...points]}
              x={(point) => x(point.at)}
              y={(point) => y(point.value)}
              yScale={y}
              curve={curveMonotoneX}
              fill={`url(#${id}-fill)`}
            />
            <LinePath<TrendPoint>
              data={[...points]}
              x={(point) => x(point.at)}
              y={(point) => y(point.value)}
              curve={curveMonotoneX}
              stroke={ACCENT_LINE}
              strokeWidth={2}
              strokeLinecap="round"
            />
            {marks.map((mark) => (
              <line
                key={mark.at}
                x1={x(mark.at)}
                x2={x(mark.at)}
                y1={16}
                y2={base}
                stroke={BAD}
                strokeDasharray="3 3"
              />
            ))}
            {named === undefined ? null : (
              <text
                className="pantry-chart-mark"
                data-tone="bad"
                x={x(named.at)}
                y={11}
                textAnchor={
                  x(named.at) > (width - gutter) / 2 ? "end" : "start"
                }
              >
                {named.label}
              </text>
            )}
            <circle
              cx={x(last.at)}
              cy={y(last.value)}
              r={4}
              fill={ACCENT_LINE}
              stroke="var(--paper)"
              strokeWidth={2}
            />
          </svg>
        );
      }}
    </Sized>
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

/** One day of a `DemandBars` chart. */
type DemandDay = Readonly<{
  /** The short name of the day: "30 Nov". */
  label: string;
  sold: number;
  /** The pieces that customers still wanted after a sell-out. */
  lost: number;
  /** The level of that day. */
  level: number;
}>;

/**
 * The pieces sold on some days against the level of each day: the bars of
 * the bake plan. A bar is the pieces sold, and its lighter top the pieces
 * lost after a sell-out, so the whole bar is the demand. A short line marks
 * the level of each day, and a dashed line the level of `target`. Each bar
 * sits on whole pixels.
 */
export function DemandBars(
  props: Readonly<{
    height: number;
    /** In the order of time. */
    days: readonly DemandDay[];
    /** A level across all days, such as a suggested one; null for none. */
    target: Readonly<{ value: number; label: string }> | null;
    /** What the chart shows, for a screen reader. */
    label: string;
  }>,
): React.ReactNode {
  const { days, height, target } = props;
  const top = Math.max(
    1,
    target?.value ?? 0,
    ...days.map((day) => Math.max(day.sold + day.lost, day.level)),
  );
  return (
    <Sized height={height}>
      {(width) => {
        const gutter = 32;
        const base = Math.round(height - 22);
        const plot = width - gutter;
        const y = scaleLinear({ domain: [0, top], range: [base, 16], nice: 4 });
        const x = scaleBand({
          domain: days.map((_, index) => index),
          range: [0, plot],
          padding: 0.4,
        });
        const rows = y.ticks(3).filter((value) => value > 0);
        const at = (value: number): number => Math.round(y(value));
        const bar = Math.max(2, Math.round(x.bandwidth()));
        const targetAt = target === null ? null : at(target.value);
        return (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={props.label}
          >
            <GridRows
              scale={y}
              width={plot}
              tickValues={rows}
              stroke="var(--border)"
              strokeDasharray="2 4"
            />
            {rows.map((value) => (
              <text
                key={value}
                className="pantry-chart-tick"
                x={width}
                y={y(value) + 4}
                textAnchor="end"
              >
                {value}
              </text>
            ))}
            <line x1={0} x2={plot} y1={base} y2={base} stroke="var(--border)" />
            {days.map((day, index) => {
              const left = Math.round(x(index) ?? 0);
              const sold = at(day.sold);
              const demand = at(day.sold + day.lost);
              const level = at(day.level);
              return (
                <Group key={day.label}>
                  {day.lost > 0 && sold - demand > 2 ? (
                    // A dashed edge of one pixel: inset by half a pixel, so
                    // that it stays sharp.
                    <rect
                      className="pantry-demand-lost"
                      x={left + 0.5}
                      y={demand + 0.5}
                      width={bar - 1}
                      height={sold - demand - 2}
                      rx={3}
                    />
                  ) : null}
                  {base - sold > 0 ? (
                    <rect
                      className="pantry-demand-sold"
                      x={left}
                      y={sold}
                      width={bar}
                      height={base - sold}
                      rx={3}
                    />
                  ) : null}
                  <line
                    className="pantry-demand-level"
                    x1={left - 5}
                    x2={left + bar + 5}
                    y1={level}
                    y2={level}
                  />
                  <text
                    className="pantry-chart-tick"
                    x={left + bar / 2}
                    y={height - 4}
                    textAnchor="middle"
                  >
                    {day.label}
                  </text>
                </Group>
              );
            })}
            {target === null || targetAt === null ? null : (
              <>
                <line
                  x1={0}
                  x2={plot}
                  y1={targetAt}
                  y2={targetAt}
                  stroke={ACCENT_LINE}
                  strokeWidth={2}
                  strokeDasharray="5 4"
                />
                <text
                  className="pantry-chart-mark"
                  x={plot}
                  y={Math.max(12, targetAt - 6)}
                  textAnchor="end"
                >
                  {target.label}
                </text>
              </>
            )}
          </svg>
        );
      }}
    </Sized>
  );
}

/**
 * A grid of shares, one cell for each row and column: how busy each hour of
 * each weekday is. A darker cell is a larger share. `mark` frames one cell,
 * for example the hour of now.
 */
export function HeatGrid(
  props: Readonly<{
    height: number;
    rows: readonly Readonly<{ label: string; strong: boolean }>[];
    columns: readonly string[];
    /** One list for each row, with a share from 0 to 1 for each column. */
    shares: readonly (readonly number[])[];
    mark: Readonly<{ row: number; column: number }> | null;
    /** What the grid shows, for a screen reader. */
    label: string;
  }>,
): React.ReactNode {
  const { rows, columns, shares, height } = props;
  return (
    <Sized height={height}>
      {(width) => {
        const gutter = 36;
        const x = scaleBand({
          domain: columns.map((_, index) => index),
          range: [gutter, width],
          padding: 0.1,
        });
        const y = scaleBand({
          domain: rows.map((_, index) => index),
          range: [0, height - 18],
          padding: 0.14,
        });
        // A label of a column needs about 44 pixels.
        const every = Math.max(1, Math.ceil(44 / Math.max(1, x.step())));
        const marked =
          props.mark === null
            ? null
            : { x: x(props.mark.column), y: y(props.mark.row) };
        return (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={props.label}
          >
            {rows.map((row, rowIndex) => (
              <Group key={row.label}>
                <text
                  className={
                    row.strong
                      ? "pantry-chart-tick pantry-chart-tick-strong"
                      : "pantry-chart-tick"
                  }
                  x={0}
                  y={(y(rowIndex) ?? 0) + y.bandwidth() / 2 + 4}
                >
                  {row.label}
                </text>
                {columns.map((column, columnIndex) => (
                  <rect
                    key={column}
                    x={x(columnIndex)}
                    y={y(rowIndex)}
                    width={x.bandwidth()}
                    height={y.bandwidth()}
                    rx={4}
                    style={{
                      fill: `color-mix(in oklab, var(--pantry-chart-accent) ${Math.round(
                        Math.max(
                          0,
                          Math.min(1, shares[rowIndex]?.[columnIndex] ?? 0),
                        ) **
                          1.2 *
                          100,
                      )}%, var(--pantry-chart-track))`,
                    }}
                  />
                ))}
              </Group>
            ))}
            {marked === null ||
            marked.x === undefined ||
            marked.y === undefined ? null : (
              <rect
                x={marked.x - 2}
                y={marked.y - 2}
                width={x.bandwidth() + 4}
                height={y.bandwidth() + 4}
                rx={6}
                fill="none"
                stroke="var(--ink)"
                strokeWidth={1.5}
              />
            )}
            {columns.map((column, index) =>
              index % every === 0 ? (
                <text
                  key={column}
                  className="pantry-chart-tick"
                  x={(x(index) ?? 0) + x.bandwidth() / 2}
                  y={height - 3}
                  textAnchor="middle"
                >
                  {column}
                </text>
              ) : null,
            )}
          </svg>
        );
      }}
    </Sized>
  );
}

/** One tile of a `MixChart`. */
export type MixPart = Readonly<{
  label: string;
  value: number;
  /** The words of the value below the label: "31 sold". */
  text: string;
}>;

type MixNode = Readonly<{
  part: MixPart | null;
  rank: number;
  children: readonly MixNode[];
}>;

/** A kana, a kanji, a hangul or a full-width form is about two units wide. */
const WIDE_CHARACTER =
  /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}　-〿＀-｠￠-￦]/u;

/**
 * The label in `room` units: a Latin letter is one unit, a wide character
 * two. A label that is too long ends in an ellipsis.
 */
function fitLabel(label: string, room: number): string {
  const characters = [...label];
  const unit = (character: string): number =>
    WIDE_CHARACTER.test(character) ? 2 : 1;
  if (characters.reduce((sum, character) => sum + unit(character), 0) <= room)
    return label;
  let used = 0;
  let end = 0;
  for (const character of characters) {
    used += unit(character);
    if (used > room - 1) break;
    end += 1;
  }
  return `${characters.slice(0, end).join("").trimEnd()}…`;
}

/** The sizes of the tiles of a `MixChart` with no part. */
const GHOST_MIX: readonly MixPart[] = [9, 6, 4, 3, 2, 2].map(
  (value, index) => ({
    label: String(index),
    value,
    text: "",
  }),
);

/**
 * The parts of one whole as tiles, each with the size of its value: what the
 * shop sold, by product. With no part, the tiles are empty and have no words. The largest parts have the accent color. A tile
 * that is too small for its words shows none; the page says the facts.
 */
export function MixChart(
  props: Readonly<{
    height: number;
    /** The parts, the largest first. */
    parts: readonly MixPart[];
    label: string;
  }>,
): React.ReactNode {
  const height = props.height;
  // With nothing to show, the chart keeps its shape: tiles with no value.
  const ghost = props.parts.length === 0;
  const parts = ghost ? GHOST_MIX : props.parts;
  const root = React.useMemo(
    () =>
      hierarchy<MixNode>(
        {
          part: null,
          rank: 0,
          children: parts.map((part, rank) => ({ part, rank, children: [] })),
        },
        (node) => [...node.children],
      ).sum((node) => node.part?.value ?? 0),
    [parts],
  );
  return (
    <Sized height={height}>
      {(width) => (
        <svg width={width} height={height} role="img" aria-label={props.label}>
          <Treemap<MixNode>
            root={root}
            size={[width, height]}
            tile={treemapSquarify}
            round
            paddingInner={3}
          >
            {(tree) =>
              tree.leaves().map((leaf) => {
                const { part, rank } = leaf.data;
                if (part === null) return null;
                const tileWidth = leaf.x1 - leaf.x0;
                const tileHeight = leaf.y1 - leaf.y0;
                const shade = rank < 2 ? 0 : rank < 5 ? 1 : 2;
                // A unit of the label needs about 6.5 pixels; a label that is
                // too long ends in an ellipsis.
                const room = Math.floor((tileWidth - 20) / 6.5);
                const fits = tileHeight > 40 && room >= 5;
                const name = fitLabel(part.label, room);
                return (
                  <Group key={part.label} left={leaf.x0} top={leaf.y0}>
                    <rect
                      className="pantry-mix-tile"
                      data-shade={ghost ? "ghost" : shade}
                      width={tileWidth}
                      height={tileHeight}
                      rx={7}
                    />
                    {fits && !ghost ? (
                      <>
                        <text
                          className="pantry-mix-label"
                          data-shade={shade}
                          x={10}
                          y={20}
                        >
                          {name}
                        </text>
                        <text
                          className="pantry-mix-value"
                          data-shade={shade}
                          x={10}
                          y={36}
                        >
                          {part.text}
                        </text>
                      </>
                    ) : null}
                  </Group>
                );
              })
            }
          </Treemap>
        </svg>
      )}
    </Sized>
  );
}

/** One tested price of a `PriceResponseChart`. */
type PriceResponsePoint = Readonly<{
  price: number;
  units: number;
  /** The units of the low and the high sensitivity at this price. */
  unitsLow: number;
  unitsHigh: number;
  profit: number;
}>;

/**
 * How the units sold a day and the profit a day follow a price (Costs &
 * margins, Plan 109). The upper panel is the units, with a light band where
 * the units can land; the lower panel is the profit. A dashed line marks the
 * planned price and a solid line the tested one.
 */
export function PriceResponseChart(
  props: Readonly<{
    height: number;
    /** From the lowest price. */
    points: readonly PriceResponsePoint[];
    plannedPrice: number;
    testPrice: number;
    plannedLabel: string;
    formatPrice: (price: number) => string;
    formatUnits: (units: number) => string;
    formatProfit: (profit: number) => string;
    unitsTitle: string;
    profitTitle: string;
    /** What the chart shows, for a screen reader. */
    label: string;
  }>,
): React.ReactNode {
  const { points, height } = props;
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined || points.length < 2)
    return null;
  const nearest = (price: number): PriceResponsePoint =>
    points.reduce((best, point) =>
      Math.abs(point.price - price) < Math.abs(best.price - price)
        ? point
        : best,
    );
  const tested = nearest(props.testPrice);
  return (
    <Sized height={height}>
      {(width) => {
        const gutter = 64;
        const plot = Math.max(40, width - gutter);
        const gap = 26;
        const unitsTop = 24;
        const panel = (height - 22 - gap - unitsTop) / 2;
        const unitsBase = unitsTop + panel;
        const profitTop = unitsBase + gap;
        const profitBase = profitTop + panel;
        const x = scaleLinear({
          domain: [first.price, last.price],
          range: [0, plot],
        });
        const unitsMax = Math.max(1, ...points.map((point) => point.unitsHigh));
        const yUnits = scaleLinear({
          domain: [0, unitsMax],
          range: [unitsBase, unitsTop],
          nice: true,
        });
        const profits = points.map((point) => point.profit);
        const yProfit = scaleLinear({
          domain: [Math.min(0, ...profits), Math.max(1, ...profits)],
          range: [profitBase, profitTop],
          nice: true,
        });
        const band = [
          ...points.map(
            (point) =>
              `${x(point.price)},${yUnits(Math.max(point.unitsLow, point.unitsHigh))}`,
          ),
          ...[...points]
            .reverse()
            .map(
              (point) =>
                `${x(point.price)},${yUnits(Math.min(point.unitsLow, point.unitsHigh))}`,
            ),
        ].join(" ");
        const prices = x.ticks(5);
        const marker = (price: number, dashed: boolean): React.ReactNode => (
          <line
            x1={x(price)}
            x2={x(price)}
            y1={unitsTop - 4}
            y2={profitBase}
            stroke={dashed ? "var(--ink-3)" : "var(--ink)"}
            strokeWidth={dashed ? 1.2 : 1.5}
            strokeDasharray={dashed ? "4 4" : undefined}
          />
        );
        return (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={props.label}
          >
            <text className="pantry-chart-mark" x={0} y={12}>
              {props.unitsTitle}
            </text>
            <text className="pantry-chart-mark" x={0} y={profitTop - 6}>
              {props.profitTitle}
            </text>
            {yUnits.ticks(2).map((value) => (
              <g key={`u${value}`}>
                <line
                  x1={0}
                  x2={plot}
                  y1={yUnits(value)}
                  y2={yUnits(value)}
                  stroke="var(--border)"
                  strokeDasharray="2 4"
                />
                <text
                  className="pantry-chart-tick"
                  x={width}
                  y={yUnits(value) + 4}
                  textAnchor="end"
                >
                  {props.formatUnits(value)}
                </text>
              </g>
            ))}
            {yProfit.ticks(2).map((value) => (
              <g key={`p${value}`}>
                <line
                  x1={0}
                  x2={plot}
                  y1={yProfit(value)}
                  y2={yProfit(value)}
                  stroke="var(--border)"
                  strokeDasharray="2 4"
                />
                <text
                  className="pantry-chart-tick"
                  x={width}
                  y={yProfit(value) + 4}
                  textAnchor="end"
                >
                  {props.formatProfit(value)}
                </text>
              </g>
            ))}
            <polygon points={band} fill="var(--pantry-surface)" />
            <LinePath<PriceResponsePoint>
              data={[...points]}
              x={(point) => x(point.price)}
              y={(point) => yUnits(point.units)}
              stroke="var(--ink)"
              strokeWidth={2}
              strokeLinejoin="round"
            />
            <AreaClosed<PriceResponsePoint>
              data={[...points]}
              x={(point) => x(point.price)}
              y={(point) => yProfit(point.profit)}
              y0={() => yProfit(Math.max(0, yProfit.domain()[0] ?? 0))}
              yScale={yProfit}
              fill={ACCENT}
              fillOpacity={0.45}
            />
            <LinePath<PriceResponsePoint>
              data={[...points]}
              x={(point) => x(point.price)}
              y={(point) => yProfit(point.profit)}
              stroke={ACCENT_LINE}
              strokeWidth={2}
              strokeLinejoin="round"
            />
            {marker(props.plannedPrice, true)}
            <text
              className="pantry-chart-mark"
              x={x(props.plannedPrice)}
              y={unitsTop - 8}
              textAnchor="middle"
            >
              {props.plannedLabel}
            </text>
            {marker(tested.price, false)}
            <circle
              cx={x(tested.price)}
              cy={yUnits(tested.units)}
              r={4.5}
              fill="var(--ink)"
              stroke="var(--paper)"
              strokeWidth={2}
            />
            <circle
              cx={x(tested.price)}
              cy={yProfit(tested.profit)}
              r={4.5}
              fill={ACCENT_LINE}
              stroke="var(--paper)"
              strokeWidth={2}
            />
            <line
              x1={0}
              x2={plot}
              y1={profitBase}
              y2={profitBase}
              stroke="var(--border)"
            />
            {prices.map((price, index) => (
              <text
                key={price}
                className="pantry-chart-tick"
                x={x(price)}
                y={height - 4}
                textAnchor={index === 0 ? "start" : "middle"}
              >
                {props.formatPrice(price)}
              </text>
            ))}
          </svg>
        );
      }}
    </Sized>
  );
}
