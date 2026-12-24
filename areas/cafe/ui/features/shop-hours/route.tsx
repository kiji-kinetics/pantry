import { useSurfacePlace } from "@kiji-kinetics/ui/features/surface-observation";
import React from "react";
import { ChevronLeft, ChevronRight, Redo2, Undo2 } from "lucide-react";
import {
  addShopDays,
  rosterMinutes,
  rosterWeekGaps,
  shopLocalTime,
  shopWeekStart,
  type RosterGap,
  type ShopHours,
  type ShopHoursView,
  type StaffRosterSave,
  type StaffRosterView,
} from "@kiji-kinetics/control-api";
import {
  ControlApiError,
  refusalMessage,
} from "@kiji-kinetics/control/portal/control-client";
import {
  Button,
  SegmentedChoice,
  useLatestRead,
  useMutation,
  useNow,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { LeaveGuard } from "@kiji-kinetics/ui/leave-guard";
import { DayView } from "./day-view";
import type { Editing, PageEdit } from "./editors";
import { amountText, weekRange, type Messages } from "./page-text";
import {
  readRoster,
  readShopHours,
  writeRoster,
  writeShopHours,
} from "./requests";
import {
  archivePerson,
  canCopyLastWeek,
  copyLastWeek,
  hasRosterChanges,
  NO_ROSTER_CHANGE,
  restorePerson,
  rosterDraftValid,
  rosterSaveOf,
  shownRoster,
  type RosterDraft,
  type ShownRoster,
} from "./roster-draft";
import { SHOP_HOURS_MESSAGES } from "./shop-hours-messages";
import { SpecialDays } from "./special-days";
import { timeLine } from "./time-line";
import {
  firstHours,
  sameHours,
  shopHoursOn,
  specialDaysFrom,
  weekDates,
} from "./week-draft";
import { WeekGrid } from "./week-grid";
import { OpenStatus } from "./open-status";
import "./shop-hours.css";

/**
 * The Hours & roster page (Plan 102): when the shop is open and who works,
 * one week at a time. The week is a grid, the people down and the days
 * across, with the shop hours as its first row and a dashed mark where the
 * shop is open and nobody works. A click on a cell opens its editor under
 * it. The Day view shows one day as time lines, with bars that a person
 * drags. A change of one date is a special day, such as a holiday; a change
 * of each weekday changes the week. Each change has an Undo, and one Save
 * saves the hours and the roster. A viewer sees the hours only (D5).
 */

const SAVE = "save";
/** The steps that Undo keeps. */
const UNDO_STEPS = 100;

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
    /** Where the shop is: a card of the Commerce area, which saves it. */
    location?: React.ReactNode;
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
      location={props.location}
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

/** The changes of the page before a save: the hours (null for none) and the roster. */
type Edits = Readonly<{ hours: ShopHours | null; roster: RosterDraft }>;

/** The changes now, and the steps before and after them for Undo and Redo. */
type History = Readonly<{
  now: Edits;
  past: readonly Edits[];
  future: readonly Edits[];
  /** The typed field of the last step; a next step of it joins that step. */
  tag: string | null;
}>;

const NO_EDIT: History = {
  now: { hours: null, roster: NO_ROSTER_CHANGE },
  past: [],
  future: [],
  tag: null,
};

function step(history: History, now: Edits, tag: string | null): History {
  return {
    now,
    past:
      tag !== null && tag === history.tag
        ? history.past
        : [...history.past, history.now].slice(-UNDO_STEPS),
    future: [],
    tag,
  };
}

function undo(history: History): History {
  const before = history.past.at(-1);
  if (before === undefined) return history;
  return {
    now: before,
    past: history.past.slice(0, -1),
    future: [...history.future, history.now],
    tag: null,
  };
}

function redo(history: History): History {
  const after = history.future.at(-1);
  if (after === undefined) return history;
  return {
    now: after,
    past: [...history.past, history.now],
    future: history.future.slice(0, -1),
    tag: null,
  };
}

/** A line under the bar; `undo` adds the way back. */
type Notice = Readonly<{ text: string; undo: boolean }>;

function typesText(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA")
  );
}

function ShopHoursEditor(
  props: Readonly<{
    organisationId: string;
    canReadRoster: boolean;
    location: React.ReactNode;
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
  const [history, setHistory] = React.useState<History>(NO_EDIT);
  const { hours: draft, roster: rosterDraft } = history.now;
  const hours = draft ?? stored;
  const now = useNow(60_000);
  const { date: today, minute: nowMinute } = shopLocalTime(hours.timeZone, now);
  const thisWeek = shopWeekStart(today);
  const [weekStart, setWeekStart] = React.useState(thisWeek);
  // The day that is open alone; null shows the week.
  const [dayShown, setDayShown] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<Editing>(null);
  const [notice, setNotice] = React.useState<Notice | null>(null);
  // The hours saved, but the QR order page did not get them: a save again
  // sends them, also with no change.
  const [orderPageFailed, setOrderPageFailed] = React.useState(false);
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
  const reloadAll = (): Promise<void> =>
    Promise.all([props.reload(), reloadRoster()]).then(() => undefined);
  const save = useMutation(async (input: PageSave, idempotencyKey: string) => {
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
  }, reloadAll);
  const saving = save.state(SAVE);
  const dates = weekDates(weekStart);
  const gaps =
    roster === null ? [] : rosterWeekGaps(hours, dates, roster.shifts);
  const line = timeLine(hours, dates, roster?.shifts ?? []);
  const editHours = (next: ShopHours, tag?: string): void => {
    setNotice(null);
    setHistory((current) =>
      step(current, { ...current.now, hours: next }, tag ?? null),
    );
  };
  const editRoster: PageEdit["editRoster"] = (change, tag) => {
    if (rosterView === null) return;
    setNotice(null);
    setHistory((current) =>
      step(
        current,
        { ...current.now, roster: change(current.now.roster, rosterView) },
        tag ?? null,
      ),
    );
  };
  const travel = React.useCallback((move: (from: History) => History) => {
    setEditing(null);
    setNotice(null);
    setHistory(move);
  }, []);
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      if (event.key.toLowerCase() !== "z" || typesText(event.target)) return;
      event.preventDefault();
      travel(event.shiftKey ? redo : undo);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [travel]);
  const showDay = (date: string | null): void => {
    setDayShown(date);
    setEditing(null);
  };
  const showView = (next: "week" | "day"): void =>
    showDay(
      next === "week"
        ? null
        : (dayShown ?? (dates.includes(today) ? today : weekStart)),
    );
  const viewShown = dayShown === null ? "week" : "day";
  useSurfacePlace({
    page: "shop-hours",
    tab: { open: viewShown, show: showView },
  });
  const moveWeek = (start: string, day: string | null): void => {
    setWeekStart(start);
    showDay(day);
  };
  const moveWeekBy = (days: number): void =>
    moveWeek(
      addShopDays(weekStart, days),
      dayShown === null ? null : addShopDays(dayShown, days),
    );
  const browserZone = browserTimeZone();
  const rosterValid = rosterDraftValid(rosterDraft);
  const savable = (hoursChanged || rosterChanged) && rosterValid;
  // Leaving loses only what the person changed: suggested hours that nobody
  // edited are not a change.
  const unsaved =
    (draft !== null && !sameHours(draft, stored)) || rosterChanged;
  const page: PageEdit = {
    hours,
    roster,
    dates,
    today,
    editing,
    setEditing,
    editHours,
    editRoster,
    removePerson: (person) => {
      editRoster((current, read) =>
        archivePerson(current, read, person, today),
      );
      setNotice({ text: messages.personRemoved(person.name), undo: true });
    },
  };
  const shownGaps =
    dayShown === null ? gaps : gaps.filter((gap) => gap.date === dayShown);

  return (
    <div className="shop-hours">
      <div className="shop-hours-bar">
        <SegmentedChoice
          label={messages.view}
          value={viewShown}
          options={[
            { value: "week", label: messages.week },
            { value: "day", label: messages.day },
          ]}
          onChange={showView}
        />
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
          <button
            type="button"
            className="shop-hours-step"
            aria-label={messages.undo}
            title={messages.undo}
            disabled={history.past.length === 0}
            onClick={() => travel(undo)}
          >
            <Undo2 size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="shop-hours-step"
            aria-label={messages.redo}
            title={messages.redo}
            disabled={history.future.length === 0}
            onClick={() => travel(redo)}
          >
            <Redo2 size={18} aria-hidden="true" />
          </button>
          <Button
            variant="primary"
            disabled={!savable || saving.kind === "running"}
            onClick={() => {
              const input: PageSave = {
                hours: hoursChanged ? hours : null,
                roster: rosterChanged ? rosterSaveOf(rosterDraft) : null,
              };
              setEditing(null);
              void save.run(SAVE, input).then((outcome) => {
                if (outcome.kind !== "done") return;
                if (input.hours !== null)
                  setOrderPageFailed(outcome.value?.orderPage === "failed");
                // The saved changes are the read now: Undo has no step to them.
                setHistory(NO_EDIT);
                setNotice({ text: messages.saved, undo: false });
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
          <span>{saveRefusal(messages, saving.error)}</span>
          {saving.error instanceof ControlApiError &&
          saving.error.status === 409 ? (
            <Button
              variant="link"
              onClick={() => {
                travel(() => NO_EDIT);
                save.reset(SAVE);
                void reloadAll();
              }}
            >
              {messages.discard}
            </Button>
          ) : null}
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
          <span>{notice.text}</span>
          {notice.undo && history.past.length > 0 ? (
            <Button variant="link" onClick={() => travel(undo)}>
              {messages.undo}
            </Button>
          ) : null}
        </p>
      )}

      <section className="shop-hours-card" aria-label={messages.shopOpen}>
        {dayShown === null ? (
          <WeekGrid page={page} gaps={gaps} showDay={showDay} />
        ) : (
          <DayView
            page={page}
            line={line}
            date={dayShown}
            nowMinute={dayShown === today ? nowMinute : null}
            gaps={shownGaps}
            showDay={showDay}
          />
        )}
        {roster === null ? null : (
          <RosterFooter
            page={page}
            roster={roster}
            gaps={shownGaps}
            open={(dayShown === null ? dates : [dayShown]).some(
              (date) => !shopHoursOn(hours, date).closed,
            )}
          />
        )}
        <p className="shop-hours-hint">
          <span>{messages.timeZone(hours.timeZone)}</span>
          {browserZone !== hours.timeZone ? (
            <Button
              variant="link"
              onClick={() => editHours({ ...hours, timeZone: browserZone })}
            >
              {messages.useTimeZone(browserZone)}
            </Button>
          ) : null}
        </p>
      </section>

      <SpecialDays
        hours={hours}
        today={today}
        openDay={(date) => moveWeek(shopWeekStart(date), null)}
        edit={editHours}
        removed={() => setNotice({ text: messages.specialRemoved, undo: true })}
      />
      {props.location}
      <LeaveGuard
        page="shop-hours"
        unsaved={() => unsaved}
        title={messages.leaveTitle}
        detail={messages.leaveDetail}
      />
    </div>
  );
}

/**
 * Under the week: the hours of the roster, what the dashed marks mean,
 * **Copy last week** when the week before fills an empty cell, and the past
 * staff, each with a way back to the roster.
 */
function RosterFooter(
  props: Readonly<{
    page: PageEdit;
    roster: ShownRoster;
    /** The gaps of the days that show. */
    gaps: readonly RosterGap[];
    /** True when the shop is open on a day that shows. */
    open: boolean;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const { page, roster } = props;
  const past = roster.people.filter((person) => person.archived);
  return (
    <>
      <p className="shop-hours-foot">
        <span>
          {messages.weekTotal(
            amountText(messages, rosterMinutes(roster.shifts)),
          )}
        </span>
        {props.open ? (
          <span className="shop-hours-muted">
            {props.gaps.length > 0 ? messages.gapsShown : messages.noGap}
          </span>
        ) : null}
        {canCopyLastWeek(roster) ? (
          <Button
            className="shop-hours-foot-end"
            onClick={() => page.editRoster(copyLastWeek)}
          >
            {messages.copyLastWeek}
          </Button>
        ) : null}
      </p>
      {past.length === 0 ? null : (
        <p className="shop-hours-foot shop-hours-small">
          <span>{messages.pastStaff}</span>
          {past.map((person) => (
            <span key={person.personId} className="shop-hours-past">
              {person.name}
              <Button
                variant="link"
                aria-label={messages.restoreName(person.name)}
                onClick={() =>
                  page.editRoster((draft, read) =>
                    restorePerson(draft, read, person),
                  )
                }
              >
                {messages.restore}
              </Button>
            </span>
          ))}
        </p>
      )}
    </>
  );
}
