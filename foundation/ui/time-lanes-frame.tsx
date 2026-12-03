import React from "react";
import type { Variant } from "@kiji-kinetics/type-utils";
import { forgetWithControlReads } from "@kiji-kinetics/control/portal/control-client";

import { EmptyState, PageSkeleton, RecoverableError } from "./page-components";
import { Button } from "./button";
import { COMMON_MESSAGES } from "./common-messages";
import { useMessages } from "./language";
import {
  FitPeriod,
  PeriodPicker,
  useWiderWhenEmpty,
  type PeriodControl,
  type TimePeriod,
  type TimeRange,
} from "./time-lanes";
import { useLatestRead } from "./use-latest-read";

/**
 * What a page with a timeline shares: the toolbar stays in place while a period
 * loads, so a person can step through periods, and the loading, failed and empty
 * states sit under it. The view of the period before stays on screen while the
 * next one loads, so a change of period swaps the view one time. A list and its
 * timeline change places with one switch.
 */

/** How the read of the period in view stands. */
export type TimeLanesStatus =
  | Readonly<{ kind: "ready" }>
  | Readonly<{ kind: "loading"; label: string }>
  | Readonly<{ kind: "failed"; message: string; retry: () => void }>;

const READY: TimeLanesStatus = { kind: "ready" };

/** What the frame shows of a period that its page has read. */
type FrameView = Readonly<{
  /** The period holds something, so the toolbar has the way back to it all. */
  fits: boolean;
  summary: React.ReactNode;
  notices: React.ReactNode;
  content: React.ReactNode;
  notes: React.ReactNode;
}>;

/**
 * What the frame shows now. `waiting` is the label of the read that runs
 * while the view of the period before stays on screen.
 */
type FrameShown =
  | Variant<TimeLanesStatus, "failed">
  | Readonly<{ kind: "first"; label: string }>
  | Readonly<{ kind: "view"; view: FrameView; waiting: string | null }>;

type TimeLanesFrameProps = {
  /** A page's own class, for its place on that page. */
  readonly className?: string;
  readonly control: PeriodControl;
  /** The time now, if the period holds it. */
  readonly now: number | null;
  /** Lets the arrows pass today, for records that are still to come. */
  readonly future?: boolean;
  readonly status?: TimeLanesStatus;
  readonly range: TimeRange | null;
  readonly onFit: () => void;
  /** The figures at the end of the toolbar. */
  readonly summary: React.ReactNode;
  /** What needs attention, above the timeline. */
  readonly notices?: React.ReactNode;
  /** What explains the view, under the timeline. */
  readonly notes?: React.ReactNode;
  /** The words when the read holds nothing, and null when it holds something. */
  readonly empty: Readonly<{
    title: string;
    detail: string;
    action?: React.ReactNode;
  }> | null;
  readonly children: React.ReactNode;
};

function frameView(props: TimeLanesFrameProps): FrameView {
  const { empty } = props;
  return {
    fits: empty === null,
    summary: props.summary,
    notices: props.notices,
    content:
      empty === null ? (
        props.children
      ) : (
        <EmptyState
          title={empty.title}
          detail={empty.detail}
          {...(empty.action === undefined ? {} : { action: empty.action })}
        />
      ),
    notes: props.notes,
  };
}

export function TimeLanesFrame(props: TimeLanesFrameProps): React.ReactNode {
  const { control } = props;
  const common = useMessages(COMMON_MESSAGES);
  const status = props.status ?? READY;
  // The view of the last period that was read. While the next period loads,
  // the frame shows these same elements again, so React leaves them as they
  // are: no part of the timeline renders again and the page keeps its height.
  // A failed read ends it: "Try again" then loads as a first read does.
  const last = React.useRef<FrameView | null>(null);
  const shown: FrameShown =
    status.kind === "failed"
      ? status
      : status.kind === "ready"
        ? { kind: "view", view: frameView(props), waiting: null }
        : last.current === null
          ? { kind: "first", label: status.label }
          : { kind: "view", view: last.current, waiting: status.label };
  React.useLayoutEffect(() => {
    if (shown.kind === "failed") last.current = null;
    else if (shown.kind === "view" && shown.waiting === null)
      last.current = shown.view;
  });
  const waiting = shown.kind === "view" && shown.waiting !== null;
  return (
    <div
      className={`time-lanes-frame${props.className === undefined ? "" : ` ${props.className}`}`}
    >
      <div className="time-lanes-toolbar">
        <PeriodPicker
          control={control}
          now={props.now}
          {...(props.future === true ? { future: true } : {})}
        />
        {shown.kind === "view" ? (
          <>
            {shown.view.fits ? (
              <FitPeriod
                span={control.period.span}
                fitted={waiting || props.range === null}
                onFit={props.onFit}
              />
            ) : null}
            <span
              className="time-lanes-summary"
              data-waiting={waiting ? "" : undefined}
            >
              {shown.view.summary}
            </span>
          </>
        ) : null}
      </div>
      {shown.kind === "failed" ? (
        <RecoverableError
          message={shown.message}
          action={<Button onClick={shown.retry}>{common.tryAgain}</Button>}
        />
      ) : shown.kind === "first" ? (
        <PageSkeleton label={shown.label} />
      ) : (
        <>
          <div
            className="time-lanes-view"
            aria-busy={waiting}
            data-waiting={waiting ? "" : undefined}
            inert={waiting}
          >
            {shown.view.notices}
            {shown.view.content}
            {shown.view.notes}
          </div>
          {shown.waiting === null ? null : (
            <p className="visually-hidden" role="status">
              {shown.waiting}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** A note beside a timeline: why a figure is missing, or what is cut off. */
export function TimeLanesNote(props: {
  readonly children: React.ReactNode;
}): React.ReactNode {
  return <p className="time-lanes-note">{props.children}</p>;
}

/** The start and the end of a period, in milliseconds. */
export type PeriodWindow = Readonly<{ from: number; to: number }>;

/** The answer of one read of a window, and when it arrived. */
type KeptAnswer<Value> = Readonly<{
  window: PeriodWindow;
  value: Value;
  readAt: number;
}>;

/**
 * The answers that this tab keeps, for each record and each window. A page
 * that comes back to a window shows its answer at once and reads again behind
 * it. The answers go when the signed-in person changes.
 */
const keptAnswers = new Map<string, Map<string, KeptAnswer<unknown>>>();
forgetWithControlReads(keptAnswers.clear.bind(keptAnswers));

/** An answer this young is shown with no new read. */
const KEPT_FRESH_MS = 2_000;
/** An older answer is not shown again: the page loads the window. */
const KEPT_LIFETIME_MS = 5 * 60_000;
/** The windows that one record keeps; the oldest goes first. */
const KEPT_WINDOWS = 24;

function windowKey(window: PeriodWindow): string {
  return `${String(window.from)}:${String(window.to)}`;
}

function keptAnswer(
  record: string,
  window: PeriodWindow,
): KeptAnswer<unknown> | null {
  const kept = keptAnswers.get(record)?.get(windowKey(window));
  return kept !== undefined && Date.now() - kept.readAt < KEPT_LIFETIME_MS
    ? kept
    : null;
}

function keepAnswer(record: string, answer: KeptAnswer<unknown>): void {
  const windows = keptAnswers.get(record) ?? new Map();
  keptAnswers.set(record, windows);
  const key = windowKey(answer.window);
  windows.delete(key);
  windows.set(key, answer);
  const oldest = windows.keys().next();
  if (windows.size > KEPT_WINDOWS && oldest.done !== true)
    windows.delete(oldest.value);
}

/**
 * Reads the period in view when it opens and on each change. An earlier answer
 * never replaces a later one. `read` keeps its identity while its inputs do.
 *
 * The tab keeps each answer under `record`, which names what the reads answer
 * and for whom: `payments:<organisation>`. A period that was read before shows
 * its answer at once, also after the page closed and opened again, and the hook
 * reads it again when the answer is older than two seconds. A failed read
 * drops the kept answer and shows the failure.
 *
 * With `empty`, an empty period opens the next longer span, as
 * `useWiderWhenEmpty` says. The status stays `loading` until the span holds
 * something or is the month, so the page never shows an empty shorter period.
 */
export function usePeriodRead<Value>(
  control: PeriodControl,
  read: (window: PeriodWindow, signal: AbortSignal) => Promise<Value>,
  options: Readonly<{
    record: string;
    loading: string;
    failed: string | ((cause: unknown) => string);
    empty?: (value: Value, period: TimePeriod) => boolean;
  }>,
): Readonly<{ value: Value | null; status: TimeLanesStatus }> {
  const { period } = control;
  const { from, to } = period;
  const { record } = options;
  const readWindow = React.useCallback(
    async (signal: AbortSignal): Promise<KeptAnswer<Value>> => {
      const window = { from, to };
      // `record` names one `read`, so its kept answers have this type.
      const kept = keptAnswer(record, window) as KeptAnswer<Value> | null;
      if (kept !== null && Date.now() - kept.readAt < KEPT_FRESH_MS)
        return kept;
      // A page can change its period again in the same turn, as an empty
      // period that opens a longer span does. That cancels this read here,
      // before it sends a request.
      await Promise.resolve();
      signal.throwIfAborted();
      try {
        const answer = {
          window,
          value: await read(window, signal),
          readAt: Date.now(),
        };
        keepAnswer(record, answer);
        return answer;
      } catch (error) {
        // A read that the page cancelled says nothing about the window.
        if (!signal.aborted) keptAnswers.get(record)?.delete(windowKey(window));
        throw error;
      }
    },
    [record, from, to, read],
  );
  const { read: latest, retry } = useLatestRead(readWindow);
  // The answer of this period: the one that just arrived, or the kept one
  // while the read of this period runs. An answer of another period is not it.
  const answer =
    latest.kind === "ready" &&
    latest.value.window.from === from &&
    latest.value.window.to === to
      ? latest.value
      : (keptAnswer(record, { from, to }) as KeptAnswer<Value> | null);
  const widens = useWiderWhenEmpty(
    control,
    answer?.window ?? null,
    answer !== null && options.empty?.(answer.value, period) === true,
  );
  if (answer !== null && !widens) return { value: answer.value, status: READY };
  if (answer === null && latest.kind === "failed")
    return {
      value: null,
      status: {
        kind: "failed",
        message:
          typeof options.failed === "string"
            ? options.failed
            : options.failed(latest.error),
        retry: () => void retry(),
      },
    };
  return { value: null, status: { kind: "loading", label: options.loading } };
}

/** Two ways to see one set of records, such as a list and its timeline. */
export function ViewSwitch<View extends string>(props: {
  /** What the group chooses: "Show stock as". */
  readonly label: string;
  readonly className?: string;
  readonly value: View;
  readonly views: readonly Readonly<{ view: View; name: string }>[];
  readonly onChange: (view: View) => void;
}): React.ReactNode {
  return (
    <span
      className={`time-lanes-spans${props.className === undefined ? "" : ` ${props.className}`}`}
      role="group"
      aria-label={props.label}
    >
      {props.views.map(({ view, name }) => (
        <button
          key={view}
          type="button"
          aria-pressed={props.value === view}
          onClick={() => props.onChange(view)}
        >
          {name}
        </button>
      ))}
    </span>
  );
}
