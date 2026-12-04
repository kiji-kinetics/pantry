import React from "react";
import {
  addShopDays,
  shopLocalTime,
  shopMinuteText,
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
  Button,
  SegmentedChoice,
  useLatestRead,
  useMutation,
  ViewSwitch,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { readShopHours, writeShopHours } from "./requests";
import { SHOP_HOURS_MESSAGES } from "./shop-hours-messages";
import {
  changeDay,
  firstHours,
  sameHours,
  shopHoursOn,
  specialDaysFrom,
  weekDates,
  type ChangeScope,
  type DayChange,
} from "./week-draft";
import "./shop-hours.css";

/**
 * The Shop hours page (Plan 102): when the shop is open, one week at a time.
 * The Week view is a table with one column for each day; the Day view puts
 * the hours of one date on a time line. A change of one date is a special
 * day, such as a holiday; a change of each weekday changes the week.
 */

type Messages = (typeof SHOP_HOURS_MESSAGES)["en"];
type View = "week" | "day";

const SAVE = "save";
/** The time line of the Day view: 05:00 to 24:00. */
const AXIS_FROM = 5 * 60;
const AXIS_TO = 24 * 60;

function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function dateText(
  messages: Messages,
  date: string,
  options: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(messages.locale, {
    ...options,
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

function longDay(messages: Messages, date: string): string {
  return dateText(messages, date, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

function hoursText(messages: Messages, day: ShopDay): string {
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
  const today = shopLocalTime(hours.timeZone, Date.now()).date;
  const [weekStart, setWeekStart] = React.useState(() => shopWeekStart(today));
  const [mode, setMode] = React.useState<View>("week");
  const [selected, setSelected] = React.useState<string | null>(null);
  const [dayShown, setDayShown] = React.useState(today);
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
  const browserZone = browserTimeZone();

  return (
    <div className="shop-hours">
      <div className="shop-hours-bar">
        <ViewSwitch
          label={messages.views}
          value={mode}
          views={[
            { view: "week", name: messages.week },
            { view: "day", name: messages.day },
          ]}
          onChange={(next) => {
            setMode(next);
            if (selected !== null) setDayShown(selected);
            else if (!dates.includes(dayShown)) setDayShown(weekStart);
          }}
        />
        <span className="shop-hours-range">
          {dateText(messages, weekStart, { day: "numeric", month: "long" })}
          {" – "}
          {dateText(messages, addShopDays(weekStart, 6), {
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
        </span>
        <span className="shop-hours-weeks">
          <Button
            variant="secondary"
            onClick={() => {
              setWeekStart(addShopDays(weekStart, -7));
              setDayShown(addShopDays(dayShown, -7));
            }}
          >
            {messages.previousWeek}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setWeekStart(shopWeekStart(today));
              setDayShown(today);
            }}
          >
            {messages.thisWeek}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setWeekStart(addShopDays(weekStart, 7));
              setDayShown(addShopDays(dayShown, 7));
            }}
          >
            {messages.nextWeek}
          </Button>
        </span>
      </div>

      {view.hours === null ? (
        <p className="shop-hours-note">{messages.notSaved}</p>
      ) : null}

      <section className="shop-hours-card" aria-label={messages.shopOpen}>
        {mode === "week" ? (
          <WeekTable
            hours={hours}
            dates={dates}
            today={today}
            selected={selected}
            select={setSelected}
            showDay={(date) => {
              setDayShown(date);
              setSelected(null);
              setMode("day");
            }}
          />
        ) : (
          <DayLine
            hours={hours}
            dates={dates}
            date={dayShown}
            selected={selected}
            showDay={(date) => {
              setDayShown(date);
              setSelected(null);
            }}
            select={setSelected}
          />
        )}
        {selected === null ? (
          <p className="shop-hours-note">{messages.pickHint}</p>
        ) : (
          <DayEditor
            key={selected}
            hours={hours}
            date={selected}
            change={(scope, change) =>
              edit(changeDay(hours, selected, scope, change))
            }
          />
        )}
      </section>

      <div className="shop-hours-foot">
        <span className="shop-hours-note">
          {messages.timeZone(hours.timeZone)}
        </span>
        {browserZone !== hours.timeZone ? (
          <Button
            variant="link"
            onClick={() => edit({ ...hours, timeZone: browserZone })}
          >
            {messages.useTimeZone(browserZone)}
          </Button>
        ) : null}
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
        <p className="shop-hours-note" role="status">
          {notice}
        </p>
      )}

      <ComingDays hours={hours} today={today} />
      <p className="shop-hours-note">{messages.usedBy}</p>
    </div>
  );
}

function WeekTable(
  props: Readonly<{
    hours: ShopHours;
    dates: readonly string[];
    today: string;
    selected: string | null;
    select: (date: string) => void;
    showDay: (date: string) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  return (
    <div className="shop-hours-scroll">
      <div className="shop-hours-week" role="group" aria-label={messages.week}>
        <span />
        {props.dates.map((date) => (
          <button
            key={date}
            type="button"
            className="shop-hours-head"
            data-today={date === props.today ? "true" : undefined}
            aria-label={messages.showDay(longDay(messages, date))}
            onClick={() => props.showDay(date)}
          >
            {dateText(messages, date, { weekday: "short", day: "numeric" })}
          </button>
        ))}
        <span className="shop-hours-row-name">{messages.shopOpen}</span>
        {props.dates.map((date) => {
          const day = shopHoursOn(props.hours, date);
          const tag = tagText(messages, day);
          return (
            <button
              key={date}
              type="button"
              className="shop-hours-cell"
              data-closed={day.closed ? "true" : undefined}
              aria-pressed={props.selected === date}
              aria-label={messages.hoursOf(
                longDay(messages, date),
                hoursText(messages, day),
              )}
              onClick={() => props.select(date)}
            >
              <span>{hoursText(messages, day)}</span>
              {tag === null ? null : (
                <span className="shop-hours-tag">{tag}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function axisShare(minute: number): string {
  const clamped = Math.min(AXIS_TO, Math.max(AXIS_FROM, minute));
  return `${((clamped - AXIS_FROM) / (AXIS_TO - AXIS_FROM)) * 100}%`;
}

function DayLine(
  props: Readonly<{
    hours: ShopHours;
    dates: readonly string[];
    date: string;
    selected: string | null;
    showDay: (date: string) => void;
    select: (date: string) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const day = shopHoursOn(props.hours, props.date);
  const tag = tagText(messages, day);
  const ticks: number[] = [];
  for (let minute = AXIS_FROM + 60; minute < AXIS_TO; minute += 120)
    ticks.push(minute);
  return (
    <>
      <div className="shop-hours-days" role="group" aria-label={messages.day}>
        {props.dates.map((date) => {
          const each = shopHoursOn(props.hours, date);
          return (
            <button
              key={date}
              type="button"
              aria-pressed={date === props.date}
              onClick={() => props.showDay(date)}
            >
              <span>
                {dateText(messages, date, { weekday: "short", day: "numeric" })}
              </span>
              <span className="shop-hours-note">
                {hoursText(messages, each)}
              </span>
            </button>
          );
        })}
      </div>
      <div className="shop-hours-scroll">
        <div className="shop-hours-line">
          <span />
          <div className="shop-hours-ticks" aria-hidden="true">
            {ticks.map((minute) => (
              <span key={minute} style={{ left: axisShare(minute) }}>
                {shopMinuteText(minute)}
              </span>
            ))}
          </div>
          <span className="shop-hours-row-name">{messages.shopOpen}</span>
          <div className="shop-hours-track">
            <button
              type="button"
              className="shop-hours-band"
              data-closed={day.closed ? "true" : undefined}
              aria-pressed={props.selected === props.date}
              aria-label={messages.hoursOf(
                longDay(messages, props.date),
                hoursText(messages, day),
              )}
              style={
                day.closed
                  ? undefined
                  : {
                      left: axisShare(day.opensAtMinute),
                      right: `calc(100% - ${axisShare(day.closesAtMinute)})`,
                    }
              }
              onClick={() => props.select(props.date)}
            >
              <span>{hoursText(messages, day)}</span>
              {tag === null ? null : (
                <span className="shop-hours-tag">{tag}</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

/** "HH:MM" of a time input. A closing at midnight is 24:00. */
function inputMinute(text: string, closing: boolean): number | null {
  const match = /^(\d{2}):(\d{2})$/u.exec(text);
  if (match === null) return null;
  const minute = Number(match[1]) * 60 + Number(match[2]);
  return closing && minute === 0 ? 24 * 60 : minute;
}

function inputText(minute: number): string {
  return shopMinuteText(minute === 24 * 60 ? 0 : minute);
}

function DayEditor(
  props: Readonly<{
    hours: ShopHours;
    date: string;
    change: (scope: ChangeScope, change: DayChange) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const day = shopHoursOn(props.hours, props.date);
  const [scope, setScope] = React.useState<ChangeScope>(
    day.special ? "date" : "weekday",
  );
  const [opens, setOpens] = React.useState(inputText(day.opensAtMinute));
  const [closes, setCloses] = React.useState(inputText(day.closesAtMinute));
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
  const setTime = (text: string, closing: boolean): void => {
    if (closing) setCloses(text);
    else setOpens(text);
    const opensAt = inputMinute(closing ? opens : text, false);
    const closesAt = inputMinute(closing ? text : closes, true);
    if (opensAt === null || closesAt === null || opensAt >= closesAt) return;
    apply({ opensAtMinute: opensAt, closesAtMinute: closesAt });
  };
  const opensAt = inputMinute(opens, false);
  const closesAt = inputMinute(closes, true);
  const invalid =
    !day.closed &&
    (opensAt === null || closesAt === null || opensAt >= closesAt);
  const weekday = dateText(messages, props.date, { weekday: "long" });
  const shortDate = dateText(messages, props.date, {
    day: "numeric",
    month: "long",
  });
  return (
    <div className="shop-hours-editor">
      <strong>{messages.editTitle(longDay(messages, props.date))}</strong>
      {day.closed ? null : (
        <>
          <label className="shop-hours-field">
            {messages.opens}
            <input
              type="time"
              step={300}
              value={opens}
              onChange={(event) => setTime(event.target.value, false)}
            />
          </label>
          <label className="shop-hours-field">
            {messages.closes}
            <input
              type="time"
              step={300}
              value={closes}
              onChange={(event) => setTime(event.target.value, true)}
            />
          </label>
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
      {scope === "date" ? (
        <label className="shop-hours-field">
          {messages.reason}
          <input
            value={day.reason}
            maxLength={80}
            onChange={(event) => apply({ reason: event.target.value })}
          />
        </label>
      ) : null}
      {invalid ? (
        <p className="shop-hours-refusal" role="alert">
          {messages.opensBeforeCloses}
        </p>
      ) : null}
    </div>
  );
}

function ComingDays(
  props: Readonly<{ hours: ShopHours; today: string }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const days = specialDaysFrom(props.hours, props.today);
  return (
    <section className="shop-hours-coming" aria-label={messages.comingDays}>
      <h2>{messages.comingDays}</h2>
      {days.length === 0 ? (
        <p className="shop-hours-note">{messages.noComingDays}</p>
      ) : (
        <ul>
          {days.map((special) => {
            const day = shopHoursOn(props.hours, special.date);
            return (
              <li key={special.date}>
                <span>{longDay(messages, special.date)}</span>
                <span className="shop-hours-time">
                  {hoursText(messages, day)}
                </span>
                <span className="shop-hours-note">
                  {tagText(messages, day)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
