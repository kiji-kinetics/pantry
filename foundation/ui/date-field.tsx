import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { withClass } from "./class-name";
import { useMessages } from "./language";
import { portalLocale } from "./language-state";
import { Popover } from "./popover";
import "./date-field.css";

/*
 * The Portal date field: a button that shows a date in words and opens a
 * calendar of one month, in place of the date picker of the system. The
 * value is a calendar date as `YYYY-MM-DD`, with no time and no time zone.
 */

const MESSAGES = defineMessages({
  en: {
    previousMonth: "Month before",
    nextMonth: "Next month",
    today: "Today",
  },
  ja: {
    previousMonth: "前の月",
    nextMonth: "次の月",
    today: "今日",
  },
});

type Day = Readonly<{ year: number; month: number; day: number }>;

function dayOf(value: string): Day | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (match === null) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]) - 1,
    day: Number(match[3]),
  };
}

function isoOf(date: Date): string {
  const two = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

function dateOf(value: string): Date {
  const day = dayOf(value);
  return day === null ? new Date() : new Date(day.year, day.month, day.day, 12);
}

/** The date in words, such as "Dec 11, 2026". */
function mediumDate(value: string): string {
  return dateOf(value).toLocaleDateString(portalLocale(), {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** The same day of another month, or the last day when the month is short. */
function shiftMonth(value: string, by: number): string {
  const from = dateOf(value);
  const last = new Date(
    from.getFullYear(),
    from.getMonth() + by + 1,
    0,
  ).getDate();
  return isoOf(
    new Date(
      from.getFullYear(),
      from.getMonth() + by,
      Math.min(from.getDate(), last),
      12,
    ),
  );
}

function shiftDay(value: string, by: number): string {
  const from = dateOf(value);
  from.setDate(from.getDate() + by);
  return isoOf(from);
}

/** The six weeks that show the month of a day, from a Sunday. */
function weeksOf(value: string): string[] {
  const shown = dateOf(value);
  const first = new Date(shown.getFullYear(), shown.getMonth(), 1, 12);
  return Array.from({ length: 42 }, (_, index) =>
    isoOf(
      new Date(
        first.getFullYear(),
        first.getMonth(),
        1 - first.getDay() + index,
        12,
      ),
    ),
  );
}

const DAY_KEYS: Readonly<Record<string, number>> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

export function DateField(
  props: Readonly<{
    /** The date as `YYYY-MM-DD`; nothing chosen is the empty text. */
    value: string;
    onChange: (value: string) => void;
    /** The name of the field for a screen reader. */
    label: string;
    disabled?: boolean;
    /** The first and the last date that a person can choose. */
    min?: string;
    max?: string;
    placeholder?: string;
    /** The words of the date on the button; a date with its year by default. */
    format?: (value: string) => string;
    className?: string;
    /** More props of the button, such as the cell of a sheet and its keys. */
    trigger?: Omit<
      React.ComponentProps<typeof Popover.Trigger>,
      "className" | "disabled" | "children"
    > &
      Readonly<Record<`data-${string}`, string | number>>;
  }>,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  const [open, setOpen] = React.useState(false);
  const today = isoOf(new Date());
  const chosen = dayOf(props.value) === null ? "" : props.value;
  /** The day that the keys are on; its month is the month in view. */
  const [active, setActive] = React.useState(chosen === "" ? today : chosen);
  const activeDay = React.useRef<HTMLButtonElement | null>(null);
  const moved = React.useRef(false);

  React.useEffect(() => {
    if (!open || !moved.current) return;
    moved.current = false;
    activeDay.current?.focus();
  }, [active, open]);

  const allowed = (day: string) =>
    (props.min === undefined || day >= props.min) &&
    (props.max === undefined || day <= props.max);
  const move = (next: string) => {
    moved.current = true;
    setActive(next);
  };
  const choose = (day: string) => {
    if (!allowed(day)) return;
    setOpen(false);
    if (day !== props.value) props.onChange(day);
  };
  const shown = dateOf(active);
  const locale = portalLocale();
  const weekdays = Array.from({ length: 7 }, (_, index) =>
    new Date(2023, 0, 1 + index, 12).toLocaleDateString(locale, {
      weekday: "narrow",
    }),
  );

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next) setActive(chosen === "" ? today : chosen);
        setOpen(next);
      }}
    >
      <Popover.Trigger
        {...props.trigger}
        type="button"
        className={withClass("pantry-date-trigger", props.className)}
        aria-label={
          chosen === "" ? props.label : `${props.label}: ${mediumDate(chosen)}`
        }
        disabled={props.disabled}
      >
        <span
          className={
            chosen === "" ? "pantry-date-value is-empty" : "pantry-date-value"
          }
        >
          {chosen === ""
            ? (props.placeholder ?? props.label)
            : (props.format ?? mediumDate)(chosen)}
        </span>
        <CalendarDays size={14} aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Popup
        className="pantry-date-popup"
        align="start"
        sideOffset={4}
        aria-label={props.label}
        initialFocus={activeDay}
      >
        <div className="pantry-date-head">
          <button
            type="button"
            className="pantry-date-step"
            aria-label={text.previousMonth}
            onClick={() => setActive(shiftMonth(active, -1))}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <span className="pantry-date-title" aria-live="polite">
            {shown.toLocaleDateString(locale, {
              year: "numeric",
              month: "long",
            })}
          </span>
          <button
            type="button"
            className="pantry-date-step"
            aria-label={text.nextMonth}
            onClick={() => setActive(shiftMonth(active, 1))}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="pantry-date-grid" aria-hidden="true">
          {weekdays.map((weekday, index) => (
            <span key={index} className="pantry-date-weekday">
              {weekday}
            </span>
          ))}
        </div>
        <div
          className="pantry-date-grid"
          onKeyDown={(event) => {
            const days =
              DAY_KEYS[event.key] ??
              (event.key === "Home"
                ? -shown.getDay()
                : event.key === "End"
                  ? 6 - shown.getDay()
                  : undefined);
            if (days !== undefined) move(shiftDay(active, days));
            else if (event.key === "PageUp") move(shiftMonth(active, -1));
            else if (event.key === "PageDown") move(shiftMonth(active, 1));
            else return;
            event.preventDefault();
          }}
        >
          {weeksOf(active).map((day) => {
            const date = dateOf(day);
            return (
              <button
                key={day}
                type="button"
                ref={day === active ? activeDay : undefined}
                className="pantry-date-day"
                tabIndex={day === active ? 0 : -1}
                aria-label={date.toLocaleDateString(locale, {
                  dateStyle: "full",
                })}
                aria-pressed={day === chosen}
                aria-current={day === today ? "date" : undefined}
                data-outside={
                  date.getMonth() === shown.getMonth() ? undefined : ""
                }
                disabled={!allowed(day)}
                onClick={() => choose(day)}
              >
                {date.getDate()}
              </button>
            );
          })}
        </div>
        <div className="pantry-date-foot">
          <button
            type="button"
            className="pantry-date-today"
            disabled={!allowed(today)}
            onClick={() => choose(today)}
          >
            {text.today}
          </button>
        </div>
      </Popover.Popup>
    </Popover.Root>
  );
}
