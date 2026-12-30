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

export type TimeLanesStatus =
  | Readonly<{ kind: "ready" }>
  | Readonly<{ kind: "loading"; label: string }>
  | Readonly<{ kind: "failed"; message: string; retry: () => void }>;

const READY: TimeLanesStatus = { kind: "ready" };

type FrameView = Readonly<{
  fits: boolean;
  summary: React.ReactNode;
  notices: React.ReactNode;
  content: React.ReactNode;
  notes: React.ReactNode;
}>;

type FrameShown =
  | Variant<TimeLanesStatus, "failed">
  | Readonly<{ kind: "first"; label: string }>
  | Readonly<{ kind: "view"; view: FrameView; waiting: string | null }>;

type TimeLanesFrameProps = {
  readonly className?: string;
  readonly control: PeriodControl;
  readonly now: number | null;
  readonly future?: boolean;
  readonly status?: TimeLanesStatus;
  readonly range: TimeRange | null;
  readonly onFit: () => void;
  readonly summary: React.ReactNode;
  readonly notices?: React.ReactNode;
  readonly notes?: React.ReactNode;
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

export function TimeLanesNote(props: {
  readonly children: React.ReactNode;
}): React.ReactNode {
  return <p className="time-lanes-note">{props.children}</p>;
}

export type PeriodWindow = Readonly<{ from: number; to: number }>;

type KeptAnswer<Value> = Readonly<{
  window: PeriodWindow;
  value: Value;
  readAt: number;
}>;

const keptAnswers = new Map<string, Map<string, KeptAnswer<unknown>>>();
forgetWithControlReads(keptAnswers.clear.bind(keptAnswers));

const KEPT_FRESH_MS = 2_000;
const KEPT_LIFETIME_MS = 5 * 60_000;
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
      const kept = keptAnswer(record, window) as KeptAnswer<Value> | null;
      if (kept !== null && Date.now() - kept.readAt < KEPT_FRESH_MS)
        return kept;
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
        if (!signal.aborted) keptAnswers.get(record)?.delete(windowKey(window));
        throw error;
      }
    },
    [record, from, to, read],
  );
  const { read: latest, retry } = useLatestRead(readWindow);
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

export function ViewSwitch<View extends string>(props: {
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
