import React from "react";
import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import {
  addShopDays,
  shopLocalTime,
  shopMinuteText,
  shopOpenState,
  shopWeekStart,
  type ShopDay,
  type ShopHours,
  type ShopHoursView,
} from "@kiji-kinetics/control-api";
import {
  ControlApiError,
  refusalMessage,
} from "@kiji-kinetics/control/portal/control-client";
import {
  ActionMenu,
  Button,
  SegmentedChoice,
  useLatestRead,
  useMutation,
  useNow,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { readShopHours, writeShopHours } from "./requests";
import { SHOP_HOURS_MESSAGES } from "./shop-hours-messages";
import {
  ALL_WEEKDAYS,
  changeDay,
  CLOSED_PERIOD_DAYS,
  closePeriod,
  copyDayToWeekdays,
  firstHours,
  periodDays,
  sameHours,
  shopHoursOn,
  specialDayRuns,
  specialDaysFrom,
  weekAxis,
  weekDates,
  WEEKEND_WEEKDAYS,
  WORK_WEEKDAYS,
  type ChangeScope,
  type DayChange,
} from "./week-draft";
import "./shop-hours.css";

/**
 * The Shop hours page (Plan 102): when the shop is open, one week at a time.
 * The week is seven time lines, one for each day, on one axis. A day opens
 * alone, with its editor, and a button goes back to the week. A change of
 * one date is a special day, such as a holiday; a change of each weekday
 * changes the week.
 */

type Messages = (typeof SHOP_HOURS_MESSAGES)["en"];
type DayHours = Pick<ShopDay, "closed" | "opensAtMinute" | "closesAtMinute">;

const SAVE = "save";
/** One press of a time stepper moves the time by 30 minutes. */
const STEP_MINUTES = 30;

function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function utcDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

function dateFormat(
  messages: Messages,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(messages.locale, {
    ...options,
    timeZone: "UTC",
  });
}

function dateText(
  messages: Messages,
  date: string,
  options: Intl.DateTimeFormatOptions,
): string {
  return dateFormat(messages, options).format(utcDate(date));
}

/** The first and last day of a week, as one range in the words of the language. */
function weekRange(messages: Messages, weekStart: string): string {
  return dateFormat(messages, {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).formatRange(utcDate(weekStart), utcDate(addShopDays(weekStart, 6)));
}

/** A date of the special days: "Thu 24 December". */
function specialDate(messages: Messages, date: string): string {
  return dateText(messages, date, {
    weekday: "short",
    day: "numeric",
    month: "long",
  });
}

function longDay(messages: Messages, date: string): string {
  return dateText(messages, date, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

function hoursText(messages: Messages, day: DayHours): string {
  return day.closed
    ? messages.closed
    : `${shopMinuteText(day.opensAtMinute)}–${shopMinuteText(day.closesAtMinute)}`;
}

function tagText(messages: Messages, day: ShopDay): string | null {
  if (!day.special) return null;
  return day.reason.length > 0 ? day.reason : messages.specialDay;
}

/**
 * Why a save failed. A person without the right gets the page's own text; any
 * other refusal (the example shop, hours that the server refuses) gives the
 * server's text, because "try again" does not help there.
 */
function saveRefusal(messages: Messages, error: unknown): string {
  if (
    error instanceof ControlApiError &&
    (error.status === 403 || error.status === 404)
  )
    return messages.saveRefused;
  return refusalMessage(error) ?? messages.saveFailed;
}

export function ShopHoursRoute(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const read = React.useCallback(
    (signal: AbortSignal) => readShopHours(organisationId, signal),
    [organisationId],
  );
  const { read: saved, reload } = useLatestRead(read);
  if (saved.kind === "failed")
    return (
      <p className="shop-hours-refusal" role="alert">
        {messages.readFailed}
      </p>
    );
  if (saved.kind !== "ready")
    return <p className="shop-hours-note">{messages.loading}</p>;
  return (
    <ShopHoursEditor
      organisationId={organisationId}
      view={saved.value}
      reload={reload}
    />
  );
}

function ShopHoursEditor(
  props: Readonly<{
    organisationId: string;
    view: ShopHoursView;
    reload: () => void;
  }>,
): React.ReactNode {
  const { organisationId, view } = props;
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const stored = React.useMemo(
    () => view.hours ?? firstHours(browserTimeZone()),
    [view.hours],
  );
  const [draft, setDraft] = React.useState<ShopHours | null>(null);
  const hours = draft ?? stored;
  const now = useNow(60_000);
  const { date: today, minute: nowMinute } = shopLocalTime(hours.timeZone, now);
  const thisWeek = shopWeekStart(today);
  const bar = React.useRef<HTMLDivElement>(null);
  const [weekStart, setWeekStart] = React.useState(thisWeek);
  // The day that is open alone; null shows the week.
  const [dayShown, setDayShown] = React.useState<string | null>(null);
  // The day that the person came back from: its line takes the focus.
  const [cameFrom, setCameFrom] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  // The hours saved, but the QR order page did not get them: a save again
  // sends them, also with no change.
  const [orderPageFailed, setOrderPageFailed] = React.useState(false);
  const savable =
    view.hours === null || !sameHours(hours, stored) || orderPageFailed;
  const save = useMutation(
    (next: ShopHours, idempotencyKey: string) =>
      writeShopHours(
        organisationId,
        {
          hours: {
            ...next,
            specialDays: specialDaysFrom(next, view.specialDaysFrom).slice(),
          },
          specialDaysFrom: view.specialDaysFrom,
        },
        idempotencyKey,
      ),
    props.reload,
  );
  const saving = save.state(SAVE);
  const dates = weekDates(weekStart);
  const edit = (next: ShopHours): void => {
    setNotice(null);
    setDraft(next);
  };
  const moveWeek = (start: string, day: string | null): void => {
    setWeekStart(start);
    setDayShown(day);
    setCameFrom(null);
  };
  const moveWeekBy = (days: number): void =>
    moveWeek(
      addShopDays(weekStart, days),
      dayShown === null ? null : addShopDays(dayShown, days),
    );
  const openDay = (date: string): void => {
    moveWeek(shopWeekStart(date), date);
    bar.current?.scrollIntoView({ block: "nearest" });
  };
  const browserZone = browserTimeZone();

  return (
    <div className="shop-hours">
      <div className="shop-hours-bar" ref={bar}>
        {dayShown === null ? null : (
          <Button
            variant="secondary"
            autoFocus
            aria-label={messages.backToWeek}
            onClick={() => {
              setCameFrom(dayShown);
              setDayShown(null);
            }}
          >
            <ChevronLeft size={16} aria-hidden="true" />
            {messages.week}
          </Button>
        )}
        <span className="shop-hours-weeks">
          <button
            type="button"
            className="shop-hours-step"
            aria-label={messages.previousWeek}
            onClick={() => moveWeekBy(-7)}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <span className="shop-hours-range">
            {weekRange(messages, weekStart)}
          </span>
          <button
            type="button"
            className="shop-hours-step"
            aria-label={messages.nextWeek}
            onClick={() => moveWeekBy(7)}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
          {weekStart === thisWeek ? null : (
            <Button
              variant="link"
              onClick={() =>
                moveWeek(thisWeek, dayShown === null ? null : today)
              }
            >
              {messages.thisWeek}
            </Button>
          )}
        </span>
        {view.hours === null ? null : (
          <OpenStatus hours={view.hours} now={now} />
        )}
        <span className="shop-hours-actions">
          {draft !== null ? (
            <Button variant="link" onClick={() => setDraft(null)}>
              {messages.discard}
            </Button>
          ) : null}
          <Button
            variant="primary"
            disabled={!savable || saving.kind === "running"}
            onClick={() =>
              void save.run(SAVE, hours).then((outcome) => {
                if (outcome.kind !== "done") return;
                setDraft(null);
                setNotice(messages.saved);
                setOrderPageFailed(outcome.value.orderPage === "failed");
              })
            }
          >
            {saving.kind === "running" ? messages.saving : messages.save}
          </Button>
        </span>
      </div>

      {view.hours === null ? (
        <p className="shop-hours-note">{messages.notSaved}</p>
      ) : null}
      {saving.kind === "failed" ? (
        <p className="shop-hours-refusal" role="alert">
          {saveRefusal(messages, saving.error)}
        </p>
      ) : null}
      {orderPageFailed ? (
        <p className="shop-hours-refusal" role="alert">
          {messages.orderPageFailed}
        </p>
      ) : notice === null ? null : (
        <p className="shop-hours-saved" role="status">
          {notice}
        </p>
      )}

      <section className="shop-hours-card" aria-label={messages.shopOpen}>
        {dayShown === null ? (
          <WeekLines
            hours={hours}
            dates={dates}
            today={today}
            nowMinute={nowMinute}
            focusDate={cameFrom}
            showDay={setDayShown}
          />
        ) : (
          <DayLine
            hours={hours}
            dates={dates}
            date={dayShown}
            nowMinute={dayShown === today ? nowMinute : null}
            showDay={setDayShown}
          />
        )}
        <p className="shop-hours-hint">
          {dayShown === null ? <span>{messages.weekHint}</span> : null}
          <span>{messages.timeZone(hours.timeZone)}</span>
          {browserZone !== hours.timeZone ? (
            <Button
              variant="link"
              onClick={() => edit({ ...hours, timeZone: browserZone })}
            >
              {messages.useTimeZone(browserZone)}
            </Button>
          ) : null}
        </p>
        {dayShown === null ? null : (
          <div className="shop-hours-editor">
            <DayEditor
              key={dayShown}
              hours={hours}
              date={dayShown}
              change={(scope, change) =>
                edit(changeDay(hours, dayShown, scope, change))
              }
              copy={(weekdays) =>
                edit(copyDayToWeekdays(hours, dayShown, weekdays))
              }
            />
          </div>
        )}
      </section>

      <SpecialDays
        hours={hours}
        today={today}
        openDay={openDay}
        closePeriod={(from, to, reason) =>
          edit(closePeriod(hours, from, to, reason))
        }
      />
    </div>
  );
}

/** If the shop is open now, by the saved hours, and when that changes. */
function OpenStatus(
  props: Readonly<{ hours: ShopHours; now: number }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const state = shopOpenState(props.hours, props.now);
  const next = state.nextOpening;
  return (
    <span
      className="shop-hours-status"
      data-open={state.open ? "true" : undefined}
    >
      {state.open
        ? messages.openNow(shopMinuteText(state.today.closesAtMinute))
        : next === null
          ? messages.closedNow
          : next.date === state.today.date
            ? messages.opensToday(shopMinuteText(next.minute))
            : messages.opensOn(
                dateText(messages, next.date, { weekday: "long" }),
                shopMinuteText(next.minute),
              )}
    </span>
  );
}

/**
 * The time line that the days of a week share: where a minute is on it, a
 * label on each even hour, and the count of hours for the hour lines.
 */
function timeLine(hours: ShopHours, dates: readonly string[]) {
  const axis = weekAxis(hours, dates);
  const share = (minute: number): string =>
    `${((Math.min(axis.to, Math.max(axis.from, minute)) - axis.from) / (axis.to - axis.from)) * 100}%`;
  const ticks: number[] = [];
  for (let minute = axis.from + 60; minute < axis.to; minute += 60)
    if (minute % 120 === 0) ticks.push(minute);
  return {
    share,
    /** True for a minute that the line shows. */
    shows: (minute: number): boolean =>
      minute >= axis.from && minute <= axis.to,
    ticks,
    hourLines: {
      "--shop-hours-lines": (axis.to - axis.from) / 60,
    } as React.CSSProperties,
  };
}

type TimeLine = ReturnType<typeof timeLine>;

function Ticks(props: Readonly<{ line: TimeLine }>): React.ReactNode {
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

/** The open hours of one day as a band on the time line. */
function Band(
  props: Readonly<{
    line: TimeLine;
    day: ShopDay;
    /** The minute of now, on the line of today; null on each other line. */
    nowMinute: number | null;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const { day, line, nowMinute } = props;
  const tag = tagText(messages, day);
  return (
    <span className="shop-hours-track" style={line.hourLines}>
      <span
        className="shop-hours-band"
        data-closed={day.closed ? "true" : undefined}
        style={
          day.closed
            ? undefined
            : {
                left: line.share(day.opensAtMinute),
                right: `calc(100% - ${line.share(day.closesAtMinute)})`,
              }
        }
      >
        <span>{hoursText(messages, day)}</span>
        {tag === null ? null : <span className="shop-hours-tag">{tag}</span>}
      </span>
      {nowMinute !== null && line.shows(nowMinute) ? (
        <span
          className="shop-hours-now"
          title={messages.now}
          style={{ left: line.share(nowMinute) }}
        />
      ) : null}
    </span>
  );
}

function WeekLines(
  props: Readonly<{
    hours: ShopHours;
    dates: readonly string[];
    today: string;
    nowMinute: number;
    /** The line that takes the focus when the week shows again. */
    focusDate: string | null;
    showDay: (date: string) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const line = timeLine(props.hours, props.dates);
  return (
    <div className="shop-hours-scroll">
      <div className="shop-hours-week" role="group" aria-label={messages.week}>
        <span className="shop-hours-line" aria-hidden="true">
          <span />
          <Ticks line={line} />
          <span />
        </span>
        {props.dates.map((date) => {
          const day = shopHoursOn(props.hours, date);
          return (
            <button
              key={date}
              type="button"
              className="shop-hours-line shop-hours-day"
              data-today={date === props.today ? "true" : undefined}
              autoFocus={date === props.focusDate}
              aria-label={messages.hoursOf(
                longDay(messages, date),
                hoursText(messages, day),
              )}
              onClick={() => props.showDay(date)}
            >
              <span className="shop-hours-day-name">
                {dateText(messages, date, { weekday: "short", day: "numeric" })}
              </span>
              <Band
                line={line}
                day={day}
                nowMinute={date === props.today ? props.nowMinute : null}
              />
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function DayLine(
  props: Readonly<{
    hours: ShopHours;
    dates: readonly string[];
    date: string;
    nowMinute: number | null;
    showDay: (date: string) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const line = timeLine(props.hours, props.dates);
  return (
    <>
      <div className="shop-hours-days" role="group" aria-label={messages.day}>
        {props.dates.map((date) => (
          <button
            key={date}
            type="button"
            aria-pressed={date === props.date}
            aria-label={messages.showDay(longDay(messages, date))}
            onClick={() => props.showDay(date)}
          >
            <span>
              {dateText(messages, date, { weekday: "short", day: "numeric" })}
            </span>
            <span className="shop-hours-small">
              {hoursText(messages, shopHoursOn(props.hours, date))}
            </span>
          </button>
        ))}
      </div>
      <div className="shop-hours-scroll">
        <div className="shop-hours-week">
          <span className="shop-hours-line" aria-hidden="true">
            <span />
            <Ticks line={line} />
            <span />
          </span>
          <span className="shop-hours-line shop-hours-one-day">
            <span className="shop-hours-day-name">{messages.shopOpen}</span>
            <Band
              line={line}
              day={shopHoursOn(props.hours, props.date)}
              nowMinute={props.nowMinute}
            />
            <span />
          </span>
        </div>
      </div>
    </>
  );
}

/** A time with a button for 30 minutes earlier and one for 30 minutes later. */
function TimeStepper(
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

function DayEditor(
  props: Readonly<{
    hours: ShopHours;
    date: string;
    change: (scope: ChangeScope, change: DayChange) => void;
    /** Gives the hours of this day to the weekdays. */
    copy: (weekdays: readonly number[]) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const day = shopHoursOn(props.hours, props.date);
  const [scope, setScope] = React.useState<ChangeScope>(
    day.special ? "date" : "weekday",
  );
  const current: DayChange = {
    closed: day.closed,
    opensAtMinute: day.opensAtMinute,
    closesAtMinute: day.closesAtMinute,
    reason: day.reason,
  };
  const apply = (next: Partial<DayChange>, nextScope = scope): void =>
    props.change(nextScope, {
      ...current,
      ...next,
      reason: nextScope === "date" ? (next.reason ?? current.reason) : "",
    });
  const weekday = dateText(messages, props.date, { weekday: "long" });
  const shortDate = dateText(messages, props.date, {
    day: "numeric",
    month: "long",
  });
  return (
    <>
      <strong className="shop-hours-edit-title">
        {messages.editTitle(longDay(messages, props.date))}
      </strong>
      {day.closed ? null : (
        <>
          <TimeStepper
            label={messages.opens}
            minute={day.opensAtMinute}
            min={0}
            max={day.closesAtMinute - STEP_MINUTES}
            set={(minute) => apply({ opensAtMinute: minute })}
          />
          <TimeStepper
            label={messages.closes}
            minute={day.closesAtMinute}
            min={day.opensAtMinute + STEP_MINUTES}
            max={24 * 60}
            set={(minute) => apply({ closesAtMinute: minute })}
          />
        </>
      )}
      <Button
        variant="secondary"
        onClick={() => apply({ closed: !day.closed })}
      >
        {day.closed ? messages.openShop : messages.closeShop}
      </Button>
      <SegmentedChoice
        label={messages.appliesTo}
        value={scope}
        options={[
          { value: "date", label: messages.onlyDate(shortDate) },
          { value: "weekday", label: messages.eachWeekday(weekday) },
        ]}
        onChange={(next) => {
          setScope(next);
          apply({}, next);
        }}
      />
      {scope === "weekday" ? (
        <ActionMenu
          label={messages.copyLabel}
          trigger={
            <Button variant="secondary" aria-label={messages.copyLabel}>
              {messages.copyTo}
            </Button>
          }
          sections={[
            {
              id: "days",
              items: [
                {
                  id: "work-week",
                  label: messages.copyWorkWeek,
                  onSelect: () => props.copy(WORK_WEEKDAYS),
                },
                {
                  id: "weekend",
                  label: messages.copyWeekend,
                  onSelect: () => props.copy(WEEKEND_WEEKDAYS),
                },
                {
                  id: "all",
                  label: messages.copyAll,
                  onSelect: () => props.copy(ALL_WEEKDAYS),
                },
              ],
            },
          ]}
        />
      ) : null}
      {scope === "date" ? (
        <label className="shop-hours-reason">
          {messages.reason}
          <input
            value={day.reason}
            maxLength={80}
            placeholder={messages.reasonExample}
            onChange={(event) => apply({ reason: event.target.value })}
          />
        </label>
      ) : null}
    </>
  );
}

/** The special days from today on; days in a row with the same hours are one line. */
function SpecialDays(
  props: Readonly<{
    hours: ShopHours;
    today: string;
    openDay: (date: string) => void;
    closePeriod: (from: string, to: string, reason: string) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const runs = specialDayRuns(specialDaysFrom(props.hours, props.today));
  const headingId = React.useId();
  return (
    <section className="shop-hours-card" aria-labelledby={headingId}>
      <h2 id={headingId} className="shop-hours-heading">
        {messages.specialDays}
      </h2>
      {runs.length === 0 ? (
        <p className="shop-hours-note">{messages.noComingDays}</p>
      ) : (
        <table className="shop-hours-table">
          <thead>
            <tr>
              <th scope="col">{messages.dateColumn}</th>
              <th scope="col">{messages.hoursColumn}</th>
              <th scope="col">{messages.reasonColumn}</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.from}>
                <td>
                  <button
                    type="button"
                    className="shop-hours-date"
                    onClick={() => props.openDay(run.from)}
                  >
                    {run.from === run.to
                      ? specialDate(messages, run.from)
                      : messages.days(
                          specialDate(messages, run.from),
                          specialDate(messages, run.to),
                        )}
                  </button>
                </td>
                <td className="shop-hours-time">
                  {hoursText(messages, run.day)}
                </td>
                <td className="shop-hours-muted">
                  {run.day.reason.length > 0
                    ? run.day.reason
                    : messages.specialDay}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <ClosedPeriodForm today={props.today} close={props.closePeriod} />
      <p className="shop-hours-small">{messages.usedBy}</p>
    </section>
  );
}

/** Closes each day of a period in one step, such as a New Year break. */
function ClosedPeriodForm(
  props: Readonly<{
    today: string;
    close: (from: string, to: string, reason: string) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [reason, setReason] = React.useState("");
  const complete = from !== "" && to !== "" && from <= to;
  const tooLong = complete && periodDays(from, to) > CLOSED_PERIOD_DAYS;
  return (
    <form
      className="shop-hours-period"
      onSubmit={(event) => {
        event.preventDefault();
        if (!complete || tooLong) return;
        props.close(from, to, reason.trim());
        setFrom("");
        setTo("");
        setReason("");
      }}
    >
      <strong className="shop-hours-edit-title">{messages.closedPeriod}</strong>
      <label className="shop-hours-reason">
        {messages.periodFrom}
        <input
          type="date"
          min={props.today}
          value={from}
          onChange={(event) => {
            setFrom(event.target.value);
            if (to === "" || to < event.target.value) setTo(event.target.value);
          }}
        />
      </label>
      <label className="shop-hours-reason">
        {messages.periodTo}
        <input
          type="date"
          min={from === "" ? props.today : from}
          value={to}
          onChange={(event) => setTo(event.target.value)}
        />
      </label>
      <label className="shop-hours-reason">
        {messages.reason}
        <input
          value={reason}
          maxLength={80}
          placeholder={messages.reasonExample}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <Button type="submit" variant="secondary" disabled={!complete || tooLong}>
        {messages.periodAdd}
      </Button>
      {tooLong ? (
        <span className="shop-hours-note" role="alert">
          {messages.periodTooLong}
        </span>
      ) : null}
    </form>
  );
}
