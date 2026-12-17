import React from "react";
import { Plus } from "lucide-react";
import {
  rosterMinutes,
  shopWeekday,
  type ShopHours,
  type StaffPerson,
  type StaffRosterView,
} from "@kiji-kinetics/control-api";
import { Button, Popover, SegmentedChoice } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { amountText, dateText, longDay, spanText } from "./page-text";
import {
  changePerson,
  changeShifts,
  copyShiftsToDates,
  dayShifts,
  secondShift,
  shiftRoom,
  usualShift,
  type RosterDraft,
  type ShownRoster,
} from "./roster-draft";
import { SHOP_HOURS_MESSAGES } from "./shop-hours-messages";
import { STEP_MINUTES, TimeSelect } from "./time-line";
import {
  ALL_WEEKDAYS,
  changeDay,
  clearPeriod,
  copyDayToWeekdays,
  moveChangeToDate,
  shopHoursOn,
  WEEKEND_WEEKDAYS,
  WORK_WEEKDAYS,
  type ChangeScope,
  type DayChange,
} from "./week-draft";

/**
 * The editors of the Hours & roster page (Plan 102): a shift, the shop hours
 * of a day and a person. Each opens as a popover under the cell or the bar
 * that a person selects, and each change waits for the one Save of the page.
 */

/** What the popover of the page edits; null when none is open. */
export type Editing =
  | Readonly<{ kind: "shift"; personId: string; date: string; index: number }>
  | Readonly<{ kind: "shop"; date: string }>
  | Readonly<{ kind: "person"; personId: string }>
  | null;

/** The page as its parts read and change it. */
export type PageEdit = Readonly<{
  hours: ShopHours;
  /** Null for a person who does not read the roster. */
  roster: ShownRoster | null;
  /** The seven dates of the week shown. */
  dates: readonly string[];
  today: string;
  editing: Editing;
  setEditing: (editing: Editing) => void;
  /** A tag joins the steps of one typed field into one step of Undo. */
  editHours: (next: ShopHours, tag?: string) => void;
  editRoster: (
    change: (draft: RosterDraft, view: StaffRosterView) => RosterDraft,
    tag?: string,
  ) => void;
  removePerson: (person: StaffPerson) => void;
}>;

export function editingShift(
  editing: Editing,
  personId: string,
  date: string,
  index: number,
): boolean {
  return (
    editing?.kind === "shift" &&
    editing.personId === personId &&
    editing.date === date &&
    editing.index === index
  );
}

/**
 * A cell or a bar that opens its editor under it. `hold` refuses one open:
 * the Day view sets it after a drag, so that the drag opens no editor.
 */
export function EditPopover(
  props: Readonly<{
    open: boolean;
    setOpen: (open: boolean) => void;
    hold?: React.RefObject<boolean>;
    trigger: React.ComponentProps<typeof Popover.Trigger> &
      Readonly<Record<`data-${string}`, string | undefined>>;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  return (
    <Popover.Root
      open={props.open}
      onOpenChange={(next) => {
        if (next && props.hold?.current === true) {
          props.hold.current = false;
          return;
        }
        props.setOpen(next);
      }}
    >
      <Popover.Trigger
        {...props.trigger}
        data-on={props.open ? "true" : undefined}
      />
      <Popover.Popup align="start" className="shop-hours-pop">
        {props.children}
      </Popover.Popup>
    </Popover.Root>
  );
}

/**
 * One shift of a person on a date: its start and its end, the usual choices,
 * a copy to the open days of the week, a second shift and its removal. A
 * shift stops at the other shift of the day.
 */
export function ShiftEditor(
  props: Readonly<{
    page: PageEdit;
    roster: ShownRoster;
    person: StaffPerson;
    date: string;
    index: number;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const { page, roster, person, date, index } = props;
  const { personId } = person;
  const shifts = dayShifts(roster.shifts, personId, date);
  const shift = shifts[index];
  if (shift === undefined) return null;
  const day = shopHoursOn(page.hours, date);
  const one = shifts.length === 1;
  const room = shiftRoom(shifts, index);
  const usual = usualShift(roster, personId, day);
  const second = secondShift(shifts, day);
  const set = (next: typeof shifts): void =>
    page.editRoster((draft, view) =>
      changeShifts(draft, view, personId, date, next),
    );
  const setOne = (next: (typeof shifts)[number]): void =>
    set(shifts.map((each, at) => (at === index ? next : each)));
  const title = messages.shiftTitle(person.name, longDay(messages, date));
  const openDates = page.dates.filter(
    (each) => each !== date && !shopHoursOn(page.hours, each).closed,
  );
  return (
    <>
      <Popover.Title className="shop-hours-pop-title">
        {one
          ? title
          : index === 0
            ? messages.firstShift(title)
            : messages.secondShift(title)}
      </Popover.Title>
      <div className="shop-hours-pop-row">
        <span className="shop-hours-note">{messages.starts}</span>
        <TimeSelect
          label={messages.starts}
          minute={shift.startsAtMinute}
          min={room.min}
          max={shift.endsAtMinute - STEP_MINUTES}
          set={(minute) => setOne({ ...shift, startsAtMinute: minute })}
        />
        <span className="shop-hours-note">{messages.ends}</span>
        <TimeSelect
          label={messages.ends}
          minute={shift.endsAtMinute}
          min={shift.startsAtMinute + STEP_MINUTES}
          max={room.max}
          set={(minute) => setOne({ ...shift, endsAtMinute: minute })}
        />
        <span className="shop-hours-pop-end shop-hours-note">
          {amountText(messages, rosterMinutes([shift]))}
        </span>
      </div>
      {one ? (
        <div className="shop-hours-pop-row">
          {day.closed ? null : (
            <Button
              className="shop-hours-chip"
              onClick={() =>
                set([
                  {
                    startsAtMinute: day.opensAtMinute,
                    endsAtMinute: day.closesAtMinute,
                  },
                ])
              }
            >
              {messages.openToClose}
            </Button>
          )}
          <Button className="shop-hours-chip" onClick={() => set([usual])}>
            {messages.usual(spanText(usual))}
          </Button>
        </div>
      ) : null}
      {openDates.length === 0 ? null : (
        <div className="shop-hours-pop-row">
          <span className="shop-hours-note">{messages.copyTo}</span>
          <Button
            className="shop-hours-chip"
            onClick={() =>
              page.editRoster((draft, view) =>
                copyShiftsToDates(draft, view, personId, date, openDates),
              )
            }
          >
            {messages.copyShiftWeek}
          </Button>
        </div>
      )}
      <div className="shop-hours-pop-row shop-hours-pop-apart">
        {one ? (
          <Button
            variant="link"
            disabled={second === null}
            onClick={() => {
              if (second === null) return;
              const next = [...shifts, second].sort(
                (left, right) => left.startsAtMinute - right.startsAtMinute,
              );
              set(next);
              page.setEditing({
                kind: "shift",
                personId,
                date,
                index: next.indexOf(second),
              });
            }}
          >
            <Plus size={14} aria-hidden="true" />
            {messages.addSecondShift}
          </Button>
        ) : (
          <span className="shop-hours-small">
            {messages.bothShifts(
              spanText(shifts[0] ?? shift),
              spanText(shifts[1] ?? shift),
            )}
          </span>
        )}
        <Button
          variant="link"
          className="shop-hours-bad"
          onClick={() => {
            page.setEditing(null);
            set(shifts.filter((_, at) => at !== index));
          }}
        >
          {one ? messages.removeShift : messages.removeThisShift}
        </Button>
      </div>
    </>
  );
}

/**
 * The shop hours of a day. A change applies to each such weekday, or to the
 * date only: then the date is a special day, with a reason. The weekday gets
 * back the hours that it had when the editor opened.
 */
export function ShopHoursEditor(
  props: Readonly<{ page: PageEdit; date: string }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const { page, date } = props;
  const { hours } = page;
  const day = shopHoursOn(hours, date);
  const [scope, setScope] = React.useState<ChangeScope>(
    day.special ? "date" : "weekday",
  );
  /** The weekday as it was when the editor opened. */
  const [base] = React.useState(() => hours.week[shopWeekday(date)]);
  const current: DayChange = {
    closed: day.closed,
    opensAtMinute: day.opensAtMinute,
    closesAtMinute: day.closesAtMinute,
    reason: scope === "date" ? day.reason : "",
  };
  const apply = (next: Partial<DayChange>, tag?: string): void =>
    page.editHours(changeDay(hours, date, scope, { ...current, ...next }), tag);
  const weekday = dateText(messages, date, { weekday: "long" });
  const shortDate = dateText(messages, date, {
    day: "numeric",
    month: "long",
  });
  return (
    <>
      <Popover.Title className="shop-hours-pop-title">
        {messages.editTitle(longDay(messages, date))}
      </Popover.Title>
      <SegmentedChoice
        label={messages.appliesTo}
        size="sm"
        value={scope}
        options={[
          { value: "weekday", label: messages.eachWeekday(weekday) },
          { value: "date", label: messages.onlyDate(shortDate) },
        ]}
        onChange={(next) => {
          setScope(next);
          if (next === "weekday")
            page.editHours(clearPeriod(hours, date, date));
          else if (base !== undefined)
            page.editHours(moveChangeToDate(hours, date, base));
        }}
      />
      <div className="shop-hours-pop-row">
        {day.closed ? (
          <span className="shop-hours-note">{messages.shopClosed}</span>
        ) : (
          <>
            <span className="shop-hours-note">{messages.opens}</span>
            <TimeSelect
              label={messages.opens}
              minute={day.opensAtMinute}
              min={0}
              max={day.closesAtMinute - STEP_MINUTES}
              set={(minute) => apply({ opensAtMinute: minute })}
            />
            <span className="shop-hours-note">{messages.closes}</span>
            <TimeSelect
              label={messages.closes}
              minute={day.closesAtMinute}
              min={day.opensAtMinute + STEP_MINUTES}
              max={24 * 60}
              set={(minute) => apply({ closesAtMinute: minute })}
            />
          </>
        )}
      </div>
      <div className="shop-hours-pop-row">
        <Button
          className="shop-hours-chip"
          onClick={() => apply({ closed: !day.closed })}
        >
          {day.closed ? messages.openShop : messages.closeShop}
        </Button>
      </div>
      {scope === "date" ? (
        <input
          className="shop-hours-field"
          aria-label={messages.reason}
          value={day.reason}
          maxLength={80}
          placeholder={messages.reasonExample}
          onChange={(event) =>
            apply({ reason: event.target.value }, `reason:${date}`)
          }
        />
      ) : (
        <div className="shop-hours-pop-row">
          <span className="shop-hours-note">{messages.copyTo}</span>
          {(
            [
              [messages.copyWorkWeek, WORK_WEEKDAYS],
              [messages.copyWeekend, WEEKEND_WEEKDAYS],
              [messages.copyAll, ALL_WEEKDAYS],
            ] as const
          ).map(([label, weekdays]) => (
            <Button
              key={label}
              className="shop-hours-chip"
              onClick={() =>
                page.editHours(copyDayToWeekdays(hours, date, weekdays))
              }
            >
              {label}
            </Button>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * The name and the role of a person, and the removal from the roster. A
 * person of the roster is not a member: most staff have no Portal account.
 */
export function PersonEditor(
  props: Readonly<{ page: PageEdit; person: StaffPerson }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const { page, person } = props;
  const change = (name: string, role: string): void =>
    page.editRoster(
      (draft, view) =>
        changePerson(draft, view, person.personId, {
          name,
          role,
          archived: false,
        }),
      `person:${person.personId}`,
    );
  return (
    <>
      <Popover.Title className="shop-hours-pop-title">
        {messages.staff}
      </Popover.Title>
      <input
        className="shop-hours-field"
        aria-label={messages.name}
        value={person.name}
        maxLength={60}
        placeholder={messages.name}
        onChange={(event) => change(event.target.value, person.role)}
      />
      <input
        className="shop-hours-field"
        aria-label={messages.role}
        value={person.role}
        maxLength={40}
        placeholder={messages.roleExample}
        onChange={(event) => change(person.name, event.target.value)}
      />
      <div>
        <Button
          variant="link"
          className="shop-hours-bad"
          onClick={() => {
            page.setEditing(null);
            page.removePerson(person);
          }}
        >
          {messages.removePerson}
        </Button>
        <p className="shop-hours-small">{messages.removePersonHint}</p>
      </div>
    </>
  );
}
