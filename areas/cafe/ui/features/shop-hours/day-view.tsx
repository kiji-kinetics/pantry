import React from "react";
import { Plus } from "lucide-react";
import {
  rosterMinutes,
  type RosterGap,
  type ShiftTime,
} from "@kiji-kinetics/control-api";
import { useMessages } from "@kiji-kinetics/ui/language";

import {
  EditPopover,
  editingShift,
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
import { changeShifts, dayShifts, shiftRoom, usualShift } from "./roster-draft";
import { SHOP_HOURS_MESSAGES } from "./shop-hours-messages";
import { STEP_MINUTES, Ticks, type TimeLine } from "./time-line";
import { changeDay, shopHoursOn } from "./week-draft";
import { PersonName, rosterRows } from "./week-grid";

/**
 * One day of the Hours & roster page (Plan 102) as time lines on the axis of
 * the week: the open hours, then a lane for each person. A person drags a
 * bar, or one of its ends, to change the time in steps of 30 minutes; a
 * click with no move opens the editor of the bar. A shift stops at the other
 * shift of the day.
 */

/** The width at each end of a bar that changes that end only. */
const END_GRIP = 10;

type Drag = Readonly<{
  x: number;
  /** The minutes of one pixel of the track. */
  scale: number;
  mode: "start" | "end" | "move";
}>;

/**
 * A bar on a time line that a person drags. It is also the button that opens
 * its editor.
 */
function DragBar(
  props: Readonly<{
    line: TimeLine;
    span: ShiftTime;
    /** The earliest start and the latest end of the bar. */
    min: number;
    max: number;
    kind: "open" | "shift";
    label: string;
    open: boolean;
    setOpen: (open: boolean) => void;
    change: (span: ShiftTime) => void;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  const { span, min, max } = props;
  const [live, setLive] = React.useState<ShiftTime | null>(null);
  const drag = React.useRef<Drag | null>(null);
  /** True after a drag: the click that ends it opens no editor. */
  const hold = React.useRef(false);
  const shown = live ?? span;
  const moved = (event: React.PointerEvent): ShiftTime | null => {
    const from = drag.current;
    if (from === null) return null;
    const delta =
      Math.round(((event.clientX - from.x) * from.scale) / STEP_MINUTES) *
      STEP_MINUTES;
    if (from.mode === "start")
      return {
        startsAtMinute: Math.max(
          min,
          Math.min(
            span.endsAtMinute - STEP_MINUTES,
            span.startsAtMinute + delta,
          ),
        ),
        endsAtMinute: span.endsAtMinute,
      };
    if (from.mode === "end")
      return {
        startsAtMinute: span.startsAtMinute,
        endsAtMinute: Math.min(
          max,
          Math.max(
            span.startsAtMinute + STEP_MINUTES,
            span.endsAtMinute + delta,
          ),
        ),
      };
    const by = Math.max(
      min - span.startsAtMinute,
      Math.min(max - span.endsAtMinute, delta),
    );
    return {
      startsAtMinute: span.startsAtMinute + by,
      endsAtMinute: span.endsAtMinute + by,
    };
  };
  return (
    <EditPopover
      open={props.open}
      setOpen={props.setOpen}
      hold={hold}
      trigger={{
        className: "shop-hours-bar-item",
        "data-kind": props.kind,
        "data-dragging": live === null ? undefined : "true",
        "aria-label": props.label,
        style: props.line.place(shown),
        onPointerDown: (event) => {
          if (event.button !== 0) return;
          const track = event.currentTarget.parentElement;
          if (track === null) return;
          const bar = event.currentTarget.getBoundingClientRect();
          const width = track.getBoundingClientRect().width;
          if (width === 0) return;
          hold.current = false;
          drag.current = {
            x: event.clientX,
            scale: (props.line.to - props.line.from) / width,
            mode:
              event.clientX - bar.left < END_GRIP
                ? "start"
                : bar.right - event.clientX < END_GRIP
                  ? "end"
                  : "move",
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        },
        onPointerMove: (event) => {
          const next = moved(event);
          if (next === null) return;
          setLive(
            next.startsAtMinute === span.startsAtMinute &&
              next.endsAtMinute === span.endsAtMinute
              ? null
              : next,
          );
        },
        onPointerUp: (event) => {
          const next = moved(event);
          drag.current = null;
          setLive(null);
          if (
            next === null ||
            (next.startsAtMinute === span.startsAtMinute &&
              next.endsAtMinute === span.endsAtMinute)
          )
            return;
          hold.current = true;
          props.change(next);
        },
        onPointerCancel: () => {
          drag.current = null;
          setLive(null);
        },
        children: spanText(shown),
      }}
    >
      {props.children}
    </EditPopover>
  );
}

export function DayView(
  props: Readonly<{
    page: PageEdit;
    line: TimeLine;
    date: string;
    /** The minute of now, when the date is today. */
    nowMinute: number | null;
    /** The gaps of this date. */
    gaps: readonly RosterGap[];
    showDay: (date: string) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const { page, line, date } = props;
  const { hours, roster } = page;
  const day = shopHoursOn(hours, date);
  const dayName = longDay(messages, date);
  const tag = tagText(messages, day);
  const shopOpen = page.editing?.kind === "shop" && page.editing.date === date;
  const setShopOpen = (open: boolean): void =>
    page.setEditing(open ? { kind: "shop", date } : null);
  const under = (
    <>
      {day.closed ? null : (
        <span
          className="shop-hours-tint"
          style={line.place({
            startsAtMinute: day.opensAtMinute,
            endsAtMinute: day.closesAtMinute,
          })}
          aria-hidden="true"
        />
      )}
      {props.gaps.map((gap) => (
        <span
          key={gap.startsAtMinute}
          className="shop-hours-hatch"
          style={line.place(gap)}
          aria-hidden="true"
        />
      ))}
    </>
  );
  return (
    <>
      <div className="shop-hours-days" role="group" aria-label={messages.day}>
        {page.dates.map((each) => (
          <button
            key={each}
            type="button"
            aria-pressed={each === date}
            aria-label={messages.showDay(longDay(messages, each))}
            onClick={() => props.showDay(each)}
          >
            <span>{shortDay(messages, each)}</span>
            <span className="shop-hours-small">
              {hoursText(messages, shopHoursOn(hours, each))}
            </span>
          </button>
        ))}
      </div>
      <div className="shop-hours-scroll">
        <div className="shop-hours-lanes">
          <span className="shop-hours-line" data-ticks="true">
            <span />
            <Ticks line={line} />
            <span className="shop-hours-sum">
              {roster === null ? null : messages.workHours}
            </span>
          </span>
          <span className="shop-hours-line">
            <span className="shop-hours-who">
              <strong>{messages.shopOpen}</strong>
              {tag === null ? null : (
                <span className="shop-hours-tag">{tag}</span>
              )}
            </span>
            <span className="shop-hours-track" style={line.hourLines}>
              {day.closed ? (
                <EditPopover
                  open={shopOpen}
                  setOpen={setShopOpen}
                  trigger={{
                    className: "shop-hours-lane-add",
                    "data-kind": "closed",
                    "aria-label": messages.hoursOf(dayName, messages.closed),
                    children: messages.closed,
                  }}
                >
                  <ShopHoursEditor page={page} date={date} />
                </EditPopover>
              ) : (
                <DragBar
                  line={line}
                  span={{
                    startsAtMinute: day.opensAtMinute,
                    endsAtMinute: day.closesAtMinute,
                  }}
                  min={0}
                  max={24 * 60}
                  kind="open"
                  label={messages.hoursOf(dayName, hoursText(messages, day))}
                  open={shopOpen}
                  setOpen={setShopOpen}
                  change={(span) =>
                    page.editHours(
                      changeDay(hours, date, day.special ? "date" : "weekday", {
                        closed: false,
                        opensAtMinute: span.startsAtMinute,
                        closesAtMinute: span.endsAtMinute,
                        reason: day.reason,
                      }),
                    )
                  }
                >
                  <ShopHoursEditor page={page} date={date} />
                </DragBar>
              )}
              {props.nowMinute !== null && line.shows(props.nowMinute) ? (
                <span
                  className="shop-hours-now"
                  title={messages.now}
                  style={{ left: line.share(props.nowMinute) }}
                />
              ) : null}
            </span>
            <span />
          </span>
          {roster === null
            ? null
            : rosterRows(roster, [date]).map((person) => {
                const { personId } = person;
                const shifts = dayShifts(roster.shifts, personId, date);
                return (
                  <span key={personId} className="shop-hours-line">
                    <PersonName page={page} person={person} />
                    <span className="shop-hours-track" style={line.hourLines}>
                      {under}
                      {shifts.map((shift, index) => {
                        const room = shiftRoom(shifts, index);
                        const label = messages.shiftOf(
                          person.name,
                          dayName,
                          spanText(shift),
                        );
                        return person.archived ? (
                          <span
                            key={shift.startsAtMinute}
                            className="shop-hours-bar-item"
                            data-kind="shift"
                            style={line.place(shift)}
                          >
                            {spanText(shift)}
                          </span>
                        ) : (
                          <DragBar
                            key={index}
                            line={line}
                            span={shift}
                            min={room.min}
                            max={room.max}
                            kind="shift"
                            label={label}
                            open={editingShift(
                              page.editing,
                              personId,
                              date,
                              index,
                            )}
                            setOpen={(open) =>
                              page.setEditing(
                                open
                                  ? { kind: "shift", personId, date, index }
                                  : null,
                              )
                            }
                            change={(span) =>
                              page.editRoster((draft, view) =>
                                changeShifts(
                                  draft,
                                  view,
                                  personId,
                                  date,
                                  shifts.map((each, at) =>
                                    at === index ? span : each,
                                  ),
                                ),
                              )
                            }
                          >
                            <ShiftEditor
                              page={page}
                              roster={roster}
                              person={person}
                              date={date}
                              index={index}
                            />
                          </DragBar>
                        );
                      })}
                      {shifts.length > 0 || person.archived ? null : (
                        <button
                          type="button"
                          className="shop-hours-lane-add"
                          aria-label={messages.addShiftFor(
                            person.name,
                            dayName,
                          )}
                          onClick={() => {
                            const shift = usualShift(roster, personId, day);
                            page.editRoster((draft, view) =>
                              changeShifts(draft, view, personId, date, [
                                shift,
                              ]),
                            );
                            page.setEditing({
                              kind: "shift",
                              personId,
                              date,
                              index: 0,
                            });
                          }}
                        >
                          <Plus size={14} aria-hidden="true" />
                          {messages.addShift}
                        </button>
                      )}
                    </span>
                    <span className="shop-hours-sum">
                      {shifts.length === 0
                        ? null
                        : amountText(messages, rosterMinutes(shifts))}
                    </span>
                  </span>
                );
              })}
        </div>
      </div>
      {roster === null ? null : (
        <p className="shop-hours-small">{messages.dayHint}</p>
      )}
    </>
  );
}
