import React from "react";
import { ChevronLeft, ChevronRight, UserRound } from "lucide-react";
import {
  addShopDays,
  rosterMinutes,
  rosterWeekGaps,
  shopLocalTime,
  shopMinuteText,
  shopOpenState,
  shopWeekStart,
  type RosterGap,
  type ShopDay,
  type ShopHours,
  type ShopHoursView,
  type StaffRosterSave,
  type StaffRosterView,
  type StaffShift,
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
import {
  amountText,
  dateText,
  hoursText,
  longDay,
  shortDay,
  specialDate,
  tagText,
  weekRange,
  type Messages,
} from "./page-text";
import {
  readRoster,
  readShopHours,
  writeRoster,
  writeShopHours,
} from "./requests";
import {
  GapMarks,
  GapNotes,
  RosterLanes,
  RosterLegend,
  ShiftEditor,
  StaffCard,
} from "./roster";
import {
  addPerson,
  archivePerson,
  changePerson,
  changeShift,
  copyLastWeek,
  hasRosterChanges,
  NO_ROSTER_CHANGE,
  rosterDraftValid,
  rosterSaveOf,
  shownRoster,
  type RosterDraft,
  type ShownRoster,
} from "./roster-draft";
import { SHOP_HOURS_MESSAGES } from "./shop-hours-messages";
import {
  STEP_MINUTES,
  Ticks,
  timeLine,
  TimeStepper,
  type TimeLine,
} from "./time-line";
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
  weekDates,
  WEEKEND_WEEKDAYS,
  WORK_WEEKDAYS,
  type ChangeScope,
  type DayChange,
} from "./week-draft";
import "./shop-hours.css";

/**
 * The Hours & roster page (Plan 102): when the shop is open and who works,
 * one week at a time. The week is seven time lines, one for each day, on one
 * axis, with a dashed mark where the shop is open and nobody works. A day
 * opens alone, with a lane for each person and its editor, and a button goes
 * back to the week. A change of one date is a special day, such as a
 * holiday; a change of each weekday changes the week. One Save saves the
 * hours and the roster. A viewer sees the hours only (D5).
 */

const SAVE = "save";
/** The shift that a click on an empty lane of a closed day adds. */
const CLOSED_DAY_SHIFT = { startsAtMinute: 9 * 60, endsAtMinute: 17 * 60 };

function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * Why a save failed. A person without the right gets the page's own text, and
 * a roster that changed after the read says so. Any other refusal (the
 * example shop, hours that the server refuses) gives the server's text,
 * because "try again" does not help there.
 */
function saveRefusal(messages: Messages, error: unknown): string {
  if (error instanceof ControlApiError && error.status === 409)
    return refusalMessage(error) ?? messages.rosterChanged;
  if (
    error instanceof ControlApiError &&
    (error.status === 403 || error.status === 404)
  )
    return messages.saveRefused;
  return refusalMessage(error) ?? messages.saveFailed;
}

export function ShopHoursRoute(
  props: Readonly<{
    organisationId: string;
    /** An operator, an admin or the owner: the person reads the roster. */
    canReadRoster: boolean;
  }>,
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
      canReadRoster={props.canReadRoster}
      view={saved.value}
      reload={reload}
    />
  );
}

/** What one Save sends: the hours, the roster, or both. */
type PageSave = Readonly<{
  hours: ShopHours | null;
  roster: StaffRosterSave | null;
}>;

function ShopHoursEditor(
  props: Readonly<{
    organisationId: string;
    canReadRoster: boolean;
    view: ShopHoursView;
    reload: () => Promise<void>;
  }>,
): React.ReactNode {
  const { organisationId, view, canReadRoster } = props;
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
  // The person whose shift of the day shown is in the editor.
  const [selected, setSelected] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  // The hours saved, but the QR order page did not get them: a save again
  // sends them, also with no change.
  const [orderPageFailed, setOrderPageFailed] = React.useState(false);
  const [rosterDraft, setRosterDraft] =
    React.useState<RosterDraft>(NO_ROSTER_CHANGE);
  const readWeek = React.useCallback(
    (signal: AbortSignal): Promise<StaffRosterView | null> =>
      canReadRoster
        ? readRoster(organisationId, weekStart, signal)
        : Promise.resolve(null),
    [organisationId, weekStart, canReadRoster],
  );
  const { read: rosterRead, reload: reloadRoster } = useLatestRead(readWeek);
  const rosterView = rosterRead.kind === "ready" ? rosterRead.value : null;
  const roster =
    rosterView === null ? null : shownRoster(rosterView, rosterDraft);
  const hoursChanged =
    view.hours === null || !sameHours(hours, stored) || orderPageFailed;
  const rosterChanged = hasRosterChanges(rosterDraft);
  const save = useMutation(
    async (input: PageSave, idempotencyKey: string) => {
      // The roster first: when it changed after the read, nothing saves.
      if (input.roster !== null)
        await writeRoster(
          organisationId,
          input.roster,
          `${idempotencyKey}-roster`,
        );
      return input.hours === null
        ? null
        : writeShopHours(
            organisationId,
            {
              hours: {
                ...input.hours,
                specialDays: specialDaysFrom(
                  input.hours,
                  view.specialDaysFrom,
                ).slice(),
              },
              specialDaysFrom: view.specialDaysFrom,
            },
            idempotencyKey,
          );
    },
    () => Promise.all([props.reload(), reloadRoster()]).then(() => undefined),
  );
  const saving = save.state(SAVE);
  const dates = weekDates(weekStart);
  const gaps =
    roster === null ? [] : rosterWeekGaps(hours, dates, roster.shifts);
  const line = timeLine(hours, dates, roster?.shifts ?? []);
  const edit = (next: ShopHours): void => {
    setNotice(null);
    setDraft(next);
  };
  const editRoster = (
    change: (draft: RosterDraft, view: StaffRosterView) => RosterDraft,
  ): void => {
    if (rosterView === null) return;
    setNotice(null);
    setRosterDraft(change(rosterDraft, rosterView));
  };
  const showDay = (date: string | null): void => {
    setDayShown(date);
    setSelected(null);
  };
  const moveWeek = (start: string, day: string | null): void => {
    setWeekStart(start);
    showDay(day);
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
  const discard = (): void => {
    setDraft(null);
    setRosterDraft(NO_ROSTER_CHANGE);
    setSelected(null);
  };
  const browserZone = browserTimeZone();
  const rosterValid = rosterDraftValid(rosterDraft);
  const savable = (hoursChanged || rosterChanged) && rosterValid;
  const dayShift =
    dayShown === null || selected === null || roster === null
      ? null
      : (roster.shifts.find(
          (shift) => shift.personId === selected && shift.date === dayShown,
        ) ?? null);
  const shiftPerson =
    dayShift === null
      ? null
      : (roster?.people.find((person) => person.personId === selected) ?? null);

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
              showDay(null);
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
          {draft !== null || rosterChanged ? (
            <Button variant="link" onClick={discard}>
              {messages.discard}
            </Button>
          ) : null}
          <Button
            variant="primary"
            disabled={!savable || saving.kind === "running"}
            onClick={() => {
              const input: PageSave = {
                hours: hoursChanged ? hours : null,
                roster: rosterChanged ? rosterSaveOf(rosterDraft) : null,
              };
              void save.run(SAVE, input).then((outcome) => {
                if (outcome.kind !== "done") return;
                if (input.hours !== null) {
                  setDraft(null);
                  setOrderPageFailed(outcome.value?.orderPage === "failed");
                }
                if (input.roster !== null) setRosterDraft(NO_ROSTER_CHANGE);
                setNotice(messages.saved);
              });
            }}
          >
            {saving.kind === "running" ? messages.saving : messages.save}
          </Button>
        </span>
      </div>

      {view.hours === null ? (
        <p className="shop-hours-note">{messages.notSaved}</p>
      ) : null}
      {rosterValid ? null : (
        <p className="shop-hours-note">{messages.nameMissing}</p>
      )}
      {saving.kind === "failed" ? (
        <p className="shop-hours-refusal" role="alert">
          {saveRefusal(messages, saving.error)}
        </p>
      ) : null}
      {rosterRead.kind === "failed" ? (
        <p className="shop-hours-refusal" role="alert">
          {messages.rosterReadFailed}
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
            line={line}
            dates={dates}
            today={today}
            nowMinute={nowMinute}
            roster={roster}
            gaps={gaps}
            focusDate={cameFrom}
            showDay={showDay}
          />
        ) : (
          <DayLine
            hours={hours}
            line={line}
            dates={dates}
            date={dayShown}
            nowMinute={dayShown === today ? nowMinute : null}
            roster={roster}
            gaps={gaps.filter((gap) => gap.date === dayShown)}
            selected={dayShift === null ? null : selected}
            showDay={showDay}
            select={setSelected}
            add={(personId) => {
              const day = shopHoursOn(hours, dayShown);
              editRoster((current, read) =>
                changeShift(
                  current,
                  read,
                  personId,
                  dayShown,
                  day.closed
                    ? CLOSED_DAY_SHIFT
                    : {
                        startsAtMinute: day.opensAtMinute,
                        endsAtMinute: day.closesAtMinute,
                      },
                ),
              );
              setSelected(personId);
            }}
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
            {dayShift !== null && shiftPerson !== null ? (
              <ShiftEditor
                key={`${dayShown}-${shiftPerson.personId}`}
                person={shiftPerson}
                date={dayShown}
                shift={dayShift}
                change={(shift) =>
                  editRoster((current, read) =>
                    changeShift(
                      current,
                      read,
                      shiftPerson.personId,
                      dayShown,
                      shift,
                    ),
                  )
                }
                remove={() => {
                  editRoster((current, read) =>
                    changeShift(
                      current,
                      read,
                      shiftPerson.personId,
                      dayShown,
                      null,
                    ),
                  );
                  setSelected(null);
                }}
              />
            ) : (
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
            )}
          </div>
        )}
        {roster === null ? null : (
          <RosterSummary
            roster={roster}
            gaps={
              dayShown === null
                ? gaps
                : gaps.filter((gap) => gap.date === dayShown)
            }
            open={(dayShown === null ? dates : [dayShown]).some(
              (date) => !shopHoursOn(hours, date).closed,
            )}
            copyLastWeek={() => editRoster(copyLastWeek)}
            lanes={dayShown !== null}
          />
        )}
      </section>

      {roster === null ? null : (
        <StaffCard
          people={roster.people.filter((person) => !person.archived)}
          change={(person, name, role) =>
            editRoster((current, read) =>
              changePerson(current, read, person.personId, {
                name,
                role,
                archived: false,
              }),
            )
          }
          archive={(person) => {
            editRoster((current, read) =>
              archivePerson(current, read, person, today),
            );
            if (person.personId === selected) setSelected(null);
          }}
          add={(name, role) =>
            editRoster((current) => addPerson(current, name, role))
          }
        />
      )}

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
 * The hours of the roster in the week, **Copy last week** when the week has
 * no shift and the week before has one, the gap notes and the legend.
 */
function RosterSummary(
  props: Readonly<{
    roster: ShownRoster;
    gaps: readonly RosterGap[];
    open: boolean;
    copyLastWeek: () => void;
    /** True in the Day view, which shows a lane for each person. */
    lanes: boolean;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const { roster } = props;
  const active = new Set(
    roster.people
      .filter((person) => !person.archived)
      .map((person) => person.personId),
  );
  const canCopy =
    roster.shifts.length === 0 &&
    roster.previousWeek.some((shift) => active.has(shift.personId));
  return (
    <>
      <p className="shop-hours-summary">
        <span>
          {messages.weekTotal(
            amountText(messages, rosterMinutes(roster.shifts)),
          )}
        </span>
        {canCopy ? (
          <Button variant="secondary" onClick={props.copyLastWeek}>
            {messages.copyLastWeek}
          </Button>
        ) : null}
      </p>
      <GapNotes gaps={props.gaps} open={props.open} />
      <RosterLegend shifts={props.lanes} />
    </>
  );
}

/** The open hours of one day as a band on the time line. */
function Band(
  props: Readonly<{
    line: TimeLine;
    day: ShopDay;
    /** The minute of now, on the line of today; null on each other line. */
    nowMinute: number | null;
    /** The times of the day when the shop is open and nobody works. */
    gaps: readonly RosterGap[];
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
            : line.place({
                startsAtMinute: day.opensAtMinute,
                endsAtMinute: day.closesAtMinute,
              })
        }
      >
        <span>{hoursText(messages, day)}</span>
        {tag === null ? null : <span className="shop-hours-tag">{tag}</span>}
      </span>
      <GapMarks line={line} gaps={props.gaps} />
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
    line: TimeLine;
    dates: readonly string[];
    today: string;
    nowMinute: number;
    /** Null for a person who does not read the roster. */
    roster: ShownRoster | null;
    gaps: readonly RosterGap[];
    /** The line that takes the focus when the week shows again. */
    focusDate: string | null;
    showDay: (date: string) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const { line, roster } = props;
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
          const people =
            roster === null
              ? null
              : roster.shifts.filter((shift) => shift.date === date).length;
          return (
            <button
              key={date}
              type="button"
              className="shop-hours-line shop-hours-day"
              data-today={date === props.today ? "true" : undefined}
              autoFocus={date === props.focusDate}
              aria-label={
                people === null
                  ? messages.hoursOf(
                      longDay(messages, date),
                      hoursText(messages, day),
                    )
                  : messages.dayLine(
                      longDay(messages, date),
                      hoursText(messages, day),
                      messages.people(people),
                    )
              }
              onClick={() => props.showDay(date)}
            >
              <span className="shop-hours-day-name">
                {shortDay(messages, date)}
              </span>
              <Band
                line={line}
                day={day}
                nowMinute={date === props.today ? props.nowMinute : null}
                gaps={props.gaps.filter((gap) => gap.date === date)}
              />
              <span className="shop-hours-count">
                {people === null ? null : (
                  <>
                    <UserRound size={14} aria-hidden="true" />
                    {messages.peopleShort(people)}
                  </>
                )}
                <ChevronRight size={16} aria-hidden="true" />
              </span>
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
    line: TimeLine;
    dates: readonly string[];
    date: string;
    nowMinute: number | null;
    roster: ShownRoster | null;
    /** The gaps of this date. */
    gaps: readonly RosterGap[];
    /** The person whose shift is in the editor; null for the shop hours. */
    selected: string | null;
    showDay: (date: string) => void;
    select: (personId: string | null) => void;
    add: (personId: string) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const { line, roster, date } = props;
  const day = shopHoursOn(props.hours, date);
  const shifts: readonly StaffShift[] =
    roster === null ? [] : roster.shifts.filter((shift) => shift.date === date);
  return (
    <>
      <div className="shop-hours-days" role="group" aria-label={messages.day}>
        {props.dates.map((each) => (
          <button
            key={each}
            type="button"
            aria-pressed={each === date}
            aria-label={messages.showDay(longDay(messages, each))}
            onClick={() => props.showDay(each)}
          >
            <span>{shortDay(messages, each)}</span>
            <span className="shop-hours-small">
              {hoursText(messages, shopHoursOn(props.hours, each))}
            </span>
          </button>
        ))}
      </div>
      <div className="shop-hours-scroll">
        <div className="shop-hours-week">
          <span className="shop-hours-line" aria-hidden="true">
            <span />
            <Ticks line={line} />
            <span className="shop-hours-amount">
              {roster === null ? null : messages.workHours}
            </span>
          </span>
          <button
            type="button"
            className="shop-hours-line shop-hours-one-day"
            aria-pressed={props.selected === null}
            aria-label={messages.editTitle(longDay(messages, date))}
            onClick={() => props.select(null)}
          >
            <span className="shop-hours-day-name">{messages.shopOpen}</span>
            <Band
              line={line}
              day={day}
              nowMinute={props.nowMinute}
              gaps={props.gaps}
            />
            <span />
          </button>
          {roster === null ? null : (
            <RosterLanes
              line={line}
              date={date}
              day={day}
              people={roster.people.filter(
                (person) =>
                  !person.archived ||
                  shifts.some((shift) => shift.personId === person.personId),
              )}
              shifts={shifts}
              gaps={props.gaps}
              selected={props.selected}
              select={props.select}
              add={props.add}
            />
          )}
        </div>
      </div>
    </>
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
