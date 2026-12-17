import React from "react";
import { shopMinuteText, type ShopHours } from "@kiji-kinetics/control-api";
import { Select } from "@kiji-kinetics/ui/index";

import { weekAxis } from "./week-draft";

/**
 * The time line that the days of a week share, on the Hours & roster page:
 * where a minute is on it, a label on each even hour, and the count of hours
 * for the hour lines. The shop hours and the shifts of the week set its span.
 */

/** A time of the page is a step of 30 minutes. */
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
    /** The first and the last minute of the line. */
    from: axis.from,
    to: axis.to,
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

/**
 * A time of the day as a dropdown, in steps of 30 minutes from `min` to
 * `max`. A time between two steps stays in the list.
 */
export function TimeSelect(
  props: Readonly<{
    label: string;
    minute: number;
    min: number;
    max: number;
    set: (minute: number) => void;
  }>,
): React.ReactNode {
  const items = React.useMemo(() => {
    const minutes: number[] = [];
    for (
      let minute = Math.ceil(props.min / STEP_MINUTES) * STEP_MINUTES;
      minute <= props.max;
      minute += STEP_MINUTES
    )
      minutes.push(minute);
    if (!minutes.includes(props.minute)) minutes.push(props.minute);
    return minutes
      .sort((left, right) => left - right)
      .map((minute) => ({
        value: String(minute),
        label: shopMinuteText(minute),
      }));
  }, [props.min, props.max, props.minute]);
  return (
    <Select.Root
      items={items}
      value={String(props.minute)}
      onValueChange={(value) => {
        if (value !== null) props.set(Number(value));
      }}
    >
      <Select.Trigger
        size="sm"
        className="shop-hours-time-select"
        aria-label={props.label}
      >
        <Select.Value />
      </Select.Trigger>
      <Select.ItemsPopup items={items} />
    </Select.Root>
  );
}
