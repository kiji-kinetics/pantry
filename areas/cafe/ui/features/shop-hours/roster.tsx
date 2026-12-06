import React from "react";
import { Plus } from "lucide-react";
import {
  shopMinuteText,
  type RosterGap,
  type ShiftTime,
  type ShopDay,
  type StaffPerson,
  type StaffShift,
} from "@kiji-kinetics/control-api";
import { Button } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { amountText, longDay, spanText } from "./page-text";
import { SHOP_HOURS_MESSAGES } from "./shop-hours-messages";
import { STEP_MINUTES, TimeStepper, type TimeLine } from "./time-line";

/**
 * The roster parts of the Hours & roster page (Plan 102 phase 2): the lanes
 * of one day, the editor of one shift, the gap notes and the staff list.
 */

type MinuteSpan = Readonly<{ startsAtMinute: number; endsAtMinute: number }>;

/** A dashed mark on a band for each time when the shop is open and nobody works. */
export function GapMarks(
  props: Readonly<{ line: TimeLine; gaps: readonly MinuteSpan[] }>,
): React.ReactNode {
  return props.gaps.map((gap) => (
    <span
      key={gap.startsAtMinute}
      className="shop-hours-gap"
      style={props.line.place(gap)}
      aria-hidden="true"
    />
  ));
}

/**
 * One lane for each person of a day: the person's shift on the time line of
 * the week, over the open hours and the gaps of the day. An empty lane adds
 * a shift; an archived person has a lane only for a shift that stays.
 */
export function RosterLanes(
  props: Readonly<{
    line: TimeLine;
    date: string;
    day: ShopDay;
    people: readonly StaffPerson[];
    shifts: readonly StaffShift[];
    gaps: readonly MinuteSpan[];
    selected: string | null;
    select: (personId: string) => void;
    add: (personId: string) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const { line, day } = props;
  const dayName = longDay(messages, props.date);
  const open: MinuteSpan | null = day.closed
    ? null
    : { startsAtMinute: day.opensAtMinute, endsAtMinute: day.closesAtMinute };
  return props.people.map((person) => {
    const shift = props.shifts.find(
      (each) => each.personId === person.personId,
    );
    return (
      <span key={person.personId} className="shop-hours-line shop-hours-lane">
        <span className="shop-hours-person">
          <span>{person.name}</span>
          <span className="shop-hours-small">
            {person.archived ? messages.archivedPerson : person.role}
          </span>
        </span>
        <span className="shop-hours-track" style={line.hourLines}>
          {open === null ? null : (
            <span
              className="shop-hours-open"
              style={line.place(open)}
              aria-hidden="true"
            />
          )}
          {props.gaps.map((gap) => (
            <span
              key={gap.startsAtMinute}
              className="shop-hours-gap-fill"
              style={line.place(gap)}
              aria-hidden="true"
            />
          ))}
          {shift !== undefined ? (
            <button
              type="button"
              className="shop-hours-shift"
              aria-pressed={props.selected === person.personId}
              aria-label={messages.shiftOf(
                person.name,
                dayName,
                spanText(shift),
              )}
              style={line.place(shift)}
              onClick={() => props.select(person.personId)}
            >
              {spanText(shift)}
            </button>
          ) : person.archived ? null : (
            <button
              type="button"
              className="shop-hours-add"
              aria-label={messages.addShiftFor(person.name, dayName)}
              onClick={() => props.add(person.personId)}
            >
              <Plus size={14} aria-hidden="true" />
              {messages.addShift}
            </button>
          )}
        </span>
        <span className="shop-hours-amount">
          {shift === undefined
            ? null
            : amountText(messages, shift.endsAtMinute - shift.startsAtMinute)}
        </span>
      </span>
    );
  });
}

/** The start and the end of one shift, in steps of 30 minutes, and its removal. */
export function ShiftEditor(
  props: Readonly<{
    person: StaffPerson;
    date: string;
    shift: ShiftTime;
    change: (shift: ShiftTime) => void;
    remove: () => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const { shift } = props;
  return (
    <>
      <strong className="shop-hours-edit-title">
        {messages.shiftTitle(props.person.name, longDay(messages, props.date))}
      </strong>
      <TimeStepper
        label={messages.starts}
        minute={shift.startsAtMinute}
        min={0}
        max={shift.endsAtMinute - STEP_MINUTES}
        set={(minute) => props.change({ ...shift, startsAtMinute: minute })}
      />
      <TimeStepper
        label={messages.ends}
        minute={shift.endsAtMinute}
        min={shift.startsAtMinute + STEP_MINUTES}
        max={24 * 60}
        set={(minute) => props.change({ ...shift, endsAtMinute: minute })}
      />
      <Button variant="secondary" onClick={props.remove}>
        {messages.removeShift}
      </Button>
    </>
  );
}

/**
 * What the colours mean. The week shows no shift bar, so its legend has no
 * key for one.
 */
export function RosterLegend(
  props: Readonly<{ shifts: boolean }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  return (
    <p className="shop-hours-legend">
      <span data-swatch="open">{messages.legendOpen}</span>
      {props.shifts ? (
        <span data-swatch="shift">{messages.legendShift}</span>
      ) : null}
      <span data-swatch="gap">{messages.legendGap}</span>
    </p>
  );
}

/** One line for each time when the shop is open and nobody works. */
export function GapNotes(
  props: Readonly<{ gaps: readonly RosterGap[]; open: boolean }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  if (props.gaps.length === 0)
    return props.open ? (
      <p className="shop-hours-note">{messages.noGap}</p>
    ) : null;
  return (
    <ul className="shop-hours-gaps">
      {props.gaps.map((gap) => (
        <li key={`${gap.date}-${gap.startsAtMinute}`}>
          {messages.gapNote(
            longDay(messages, gap.date),
            shopMinuteText(gap.startsAtMinute),
            shopMinuteText(gap.endsAtMinute),
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * The people of the roster: a change of a name or a role, an archive, and a
 * new person. A change waits for the one Save of the page.
 */
export function StaffCard(
  props: Readonly<{
    people: readonly StaffPerson[];
    change: (person: StaffPerson, name: string, role: string) => void;
    archive: (person: StaffPerson) => void;
    add: (name: string, role: string) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const headingId = React.useId();
  const [name, setName] = React.useState("");
  const [role, setRole] = React.useState("");
  return (
    <section className="shop-hours-card" aria-labelledby={headingId}>
      <h2 id={headingId} className="shop-hours-heading">
        {messages.staff}
      </h2>
      {props.people.length === 0 ? (
        <p className="shop-hours-note">{messages.noStaff}</p>
      ) : (
        <ul className="shop-hours-staff">
          {props.people.map((person) => (
            <li key={person.personId}>
              <input
                aria-label={messages.nameOf(person.name)}
                value={person.name}
                maxLength={60}
                onChange={(event) =>
                  props.change(person, event.target.value, person.role)
                }
              />
              <input
                aria-label={messages.roleOf(person.name)}
                value={person.role}
                maxLength={40}
                placeholder={messages.roleExample}
                onChange={(event) =>
                  props.change(person, person.name, event.target.value)
                }
              />
              <Button
                variant="link"
                aria-label={messages.archiveName(person.name)}
                onClick={() => props.archive(person)}
              >
                {messages.archive}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="shop-hours-period"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim().length === 0) return;
          props.add(name.trim(), role.trim());
          setName("");
          setRole("");
        }}
      >
        <label className="shop-hours-reason">
          {messages.name}
          <input
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="shop-hours-reason">
          {messages.role}
          <input
            value={role}
            maxLength={40}
            placeholder={messages.roleExample}
            onChange={(event) => setRole(event.target.value)}
          />
        </label>
        <Button
          type="submit"
          variant="secondary"
          disabled={name.trim().length === 0}
        >
          {messages.addPerson}
        </Button>
      </form>
      <p className="shop-hours-small">{messages.staffHint}</p>
    </section>
  );
}
