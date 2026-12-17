import React from "react";
import { Plus } from "lucide-react";
import {
  rosterMinutes,
  type RosterGap,
  type StaffPerson,
} from "@kiji-kinetics/control-api";
import { Button } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import {
  EditPopover,
  editingShift,
  PersonEditor,
  ShiftEditor,
  ShopHoursEditor,
  type PageEdit,
} from "./editors";
import {
  amountText,
  hoursText,
  longDay,
  shortDay,
  spanText,
  tagText,
} from "./page-text";
import {
  addPerson,
  changeShifts,
  dayShifts,
  usualShift,
  type ShownRoster,
} from "./roster-draft";
import { SHOP_HOURS_MESSAGES } from "./shop-hours-messages";
import { shopHoursOn } from "./week-draft";

/**
 * The week of the Hours & roster page (Plan 102): the people down and the
 * days across. The first row is the shop hours of each day, with a dashed
 * mark for each time when the shop is open and nobody works. A cell of a
 * person shows the shifts of the day; an empty cell adds the usual shift of
 * the person with one click.
 */

/** The people with a row: the active people, and a past person with a shift. */
export function rosterRows(
  roster: ShownRoster,
  dates: readonly string[],
): readonly StaffPerson[] {
  return roster.people.filter(
    (person) =>
      !person.archived ||
      roster.shifts.some(
        (shift) =>
          shift.personId === person.personId && dates.includes(shift.date),
      ),
  );
}

/** The name and the role of a person; a click opens the editor of the person. */
export function PersonName(
  props: Readonly<{ page: PageEdit; person: StaffPerson }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const { page, person } = props;
  const name = (
    <>
      <span>{person.name}</span>
      <span className="shop-hours-small">
        {person.archived ? messages.leftPerson : person.role}
      </span>
    </>
  );
  if (person.archived) return <span className="shop-hours-who">{name}</span>;
  return (
    <EditPopover
      open={
        page.editing?.kind === "person" &&
        page.editing.personId === person.personId
      }
      setOpen={(open) =>
        page.setEditing(
          open ? { kind: "person", personId: person.personId } : null,
        )
      }
      trigger={{
        className: "shop-hours-who",
        "aria-label": messages.editPerson(person.name),
        children: name,
      }}
    >
      <PersonEditor page={page} person={person} />
    </EditPopover>
  );
}

export function WeekGrid(
  props: Readonly<{
    page: PageEdit;
    gaps: readonly RosterGap[];
    showDay: (date: string) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const { page } = props;
  const { roster, dates, hours } = page;
  return (
    <div className="shop-hours-scroll">
      <div className="shop-hours-grid" role="group" aria-label={messages.week}>
        <span className="shop-hours-head" />
        {dates.map((date) => (
          <span key={date} className="shop-hours-head">
            <button
              type="button"
              className="shop-hours-dayhead"
              data-today={date === page.today ? "true" : undefined}
              aria-label={messages.showDay(longDay(messages, date))}
              onClick={() => props.showDay(date)}
            >
              {shortDay(messages, date)}
            </button>
          </span>
        ))}
        <span className="shop-hours-head shop-hours-sum">
          {roster === null ? null : messages.workHours}
        </span>

        <span className="shop-hours-who">
          <strong>{messages.shopOpen}</strong>
        </span>
        {dates.map((date) => {
          const day = shopHoursOn(hours, date);
          const tag = tagText(messages, day);
          return (
            <span key={date} className="shop-hours-cell">
              <EditPopover
                open={
                  page.editing?.kind === "shop" && page.editing.date === date
                }
                setOpen={(open) =>
                  page.setEditing(open ? { kind: "shop", date } : null)
                }
                trigger={{
                  className: "shop-hours-pill",
                  "data-kind": day.closed ? "closed" : "open",
                  "aria-label": messages.hoursOf(
                    longDay(messages, date),
                    hoursText(messages, day),
                  ),
                  children: hoursText(messages, day),
                }}
              >
                <ShopHoursEditor page={page} date={date} />
              </EditPopover>
              {tag === null ? null : (
                <span className="shop-hours-tag">{tag}</span>
              )}
              {props.gaps
                .filter((gap) => gap.date === date)
                .map((gap) => (
                  <span
                    key={gap.startsAtMinute}
                    className="shop-hours-gap"
                    title={messages.gapTitle}
                  >
                    {messages.gapChip(spanText(gap))}
                  </span>
                ))}
            </span>
          );
        })}
        <span className="shop-hours-sum" />

        {roster === null
          ? null
          : rosterRows(roster, dates).map((person) => (
              <PersonRow
                key={person.personId}
                page={page}
                roster={roster}
                person={person}
              />
            ))}
        {roster === null ? null : <AddPersonRow page={page} />}
      </div>
    </div>
  );
}

function PersonRow(
  props: Readonly<{
    page: PageEdit;
    roster: ShownRoster;
    person: StaffPerson;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const { page, roster, person } = props;
  const { personId } = person;
  const minutes = rosterMinutes(
    roster.shifts.filter((shift) => shift.personId === personId),
  );
  return (
    <>
      <span className="shop-hours-name">
        <PersonName page={page} person={person} />
      </span>
      {page.dates.map((date) => {
        const shifts = dayShifts(roster.shifts, personId, date);
        const dayName = longDay(messages, date);
        return (
          <span
            key={date}
            className="shop-hours-cell"
            data-two={shifts.length > 1 ? "true" : undefined}
          >
            {shifts.map((shift, index) =>
              person.archived ? (
                <span
                  key={shift.startsAtMinute}
                  className="shop-hours-pill"
                  data-kind="shift"
                >
                  {spanText(shift)}
                </span>
              ) : (
                <EditPopover
                  key={shift.startsAtMinute}
                  open={editingShift(page.editing, personId, date, index)}
                  setOpen={(open) =>
                    page.setEditing(
                      open ? { kind: "shift", personId, date, index } : null,
                    )
                  }
                  trigger={{
                    className: "shop-hours-pill",
                    "data-kind": "shift",
                    "aria-label": messages.shiftOf(
                      person.name,
                      dayName,
                      spanText(shift),
                    ),
                    children: spanText(shift),
                  }}
                >
                  <ShiftEditor
                    page={page}
                    roster={roster}
                    person={person}
                    date={date}
                    index={index}
                  />
                </EditPopover>
              ),
            )}
            {shifts.length > 0 || person.archived ? null : (
              <button
                type="button"
                className="shop-hours-pill"
                data-kind="add"
                aria-label={messages.addShiftFor(person.name, dayName)}
                onClick={() => {
                  const shift = usualShift(
                    roster,
                    personId,
                    shopHoursOn(page.hours, date),
                  );
                  page.editRoster((draft, view) =>
                    changeShifts(draft, view, personId, date, [shift]),
                  );
                  page.setEditing({ kind: "shift", personId, date, index: 0 });
                }}
              >
                <Plus size={14} aria-hidden="true" />
              </button>
            )}
          </span>
        );
      })}
      <span className="shop-hours-sum">
        {minutes === 0 ? null : amountText(messages, minutes)}
      </span>
    </>
  );
}

/** The last row of the week: a link, then the name and the role of a new person. */
function AddPersonRow(props: Readonly<{ page: PageEdit }>): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const [adding, setAdding] = React.useState(false);
  const [name, setName] = React.useState("");
  const [role, setRole] = React.useState("");
  const close = (): void => {
    setAdding(false);
    setName("");
    setRole("");
  };
  if (!adding)
    return (
      <span className="shop-hours-add-row">
        <Button variant="link" onClick={() => setAdding(true)}>
          <Plus size={14} aria-hidden="true" />
          {messages.addPerson}
        </Button>
      </span>
    );
  return (
    <form
      className="shop-hours-add-row"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim().length === 0) return;
        props.page.editRoster((draft) =>
          addPerson(draft, name.trim(), role.trim()),
        );
        close();
      }}
    >
      <input
        className="shop-hours-field"
        aria-label={messages.name}
        placeholder={messages.name}
        value={name}
        maxLength={60}
        autoFocus
        onChange={(event) => setName(event.target.value)}
      />
      <input
        className="shop-hours-field"
        aria-label={messages.role}
        placeholder={messages.roleExample}
        value={role}
        maxLength={40}
        onChange={(event) => setRole(event.target.value)}
      />
      <Button
        type="submit"
        variant="primary"
        disabled={name.trim().length === 0}
      >
        {messages.add}
      </Button>
      <Button variant="link" onClick={close}>
        {messages.cancel}
      </Button>
    </form>
  );
}
