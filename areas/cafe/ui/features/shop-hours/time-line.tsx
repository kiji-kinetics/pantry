import React from "react";
import { Minus, Plus } from "lucide-react";
import { shopMinuteText, type ShopHours } from "@kiji-kinetics/control-api";
import { useMessages } from "@kiji-kinetics/ui/language";

import { SHOP_HOURS_MESSAGES } from "./shop-hours-messages";
import { weekAxis } from "./week-draft";

/**
 * The time line that the days of a week share, on the Hours & roster page:
 * where a minute is on it, a label on each even hour, and the count of hours
 * for the hour lines. The shop hours and the shifts of the week set its span.
 */

/** One press of a time stepper moves the time by 30 minutes. */
export const STEP_MINUTES = 30;

type MinuteSpan = Readonly<{ startsAtMinute: number; endsAtMinute: number }>;

export function timeLine(
  hours: ShopHours,
  dates: readonly string[],
  shifts: readonly MinuteSpan[],
) {
  const axis = weekAxis(hours, dates, shifts);
  const share = (minute: number): string =>
    `${((Math.min(axis.to, Math.max(axis.from, minute)) - axis.from) / (axis.to - axis.from)) * 100}%`;
  const ticks: number[] = [];
  for (let minute = axis.from + 60; minute < axis.to; minute += 60)
    if (minute % 120 === 0) ticks.push(minute);
  return {
    share,
    /** The place of a span on the line, as CSS insets. */
    place: (span: MinuteSpan): React.CSSProperties => ({
      left: share(span.startsAtMinute),
      right: `calc(100% - ${share(span.endsAtMinute)})`,
    }),
    /** True for a minute that the line shows. */
    shows: (minute: number): boolean =>
      minute >= axis.from && minute <= axis.to,
    ticks,
    hourLines: {
      "--shop-hours-lines": (axis.to - axis.from) / 60,
    } as React.CSSProperties,
  };
}

export type TimeLine = ReturnType<typeof timeLine>;

export function Ticks(props: Readonly<{ line: TimeLine }>): React.ReactNode {
  return (
    <span className="shop-hours-ticks" aria-hidden="true">
      {props.line.ticks.map((minute) => (
        <span key={minute} style={{ left: props.line.share(minute) }}>
          {shopMinuteText(minute)}
        </span>
      ))}
    </span>
  );
}

/** A time with a button for 30 minutes earlier and one for 30 minutes later. */
export function TimeStepper(
  props: Readonly<{
    label: string;
    minute: number;
    min: number;
    max: number;
    set: (minute: number) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const earlier = props.minute - STEP_MINUTES;
  const later = props.minute + STEP_MINUTES;
  return (
    <span className="shop-hours-stepper" role="group" aria-label={props.label}>
      <span className="shop-hours-note">{props.label}</span>
      <button
        type="button"
        aria-label={messages.earlier(props.label)}
        disabled={earlier < props.min}
        onClick={() => props.set(earlier)}
      >
        <Minus size={16} aria-hidden="true" />
      </button>
      <output aria-live="polite">{shopMinuteText(props.minute)}</output>
      <button
        type="button"
        aria-label={messages.later(props.label)}
        disabled={later > props.max}
        onClick={() => props.set(later)}
      >
        <Plus size={16} aria-hidden="true" />
      </button>
    </span>
  );
}
