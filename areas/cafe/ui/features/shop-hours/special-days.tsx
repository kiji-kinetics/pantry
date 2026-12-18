import React from "react";
import type { ShopHours } from "@kiji-kinetics/control-api";
import { Button, DateField, SegmentedChoice } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { hoursText, specialDate } from "./page-text";
import { SHOP_HOURS_MESSAGES } from "./shop-hours-messages";
import { STEP_MINUTES, TimeSelect } from "./time-line";
import {
  clearPeriod,
  periodDays,
  setPeriod,
  SPECIAL_PERIOD_DAYS,
  specialDayRuns,
  specialDaysFrom,
} from "./week-draft";

/**
 * The special days of the Hours & roster page (Plan 102), from today on.
 * Days in a row with the same hours and reason are one line. One form adds a
 * day or a period, closed or with other hours.
 */
export function SpecialDays(
  props: Readonly<{
    hours: ShopHours;
    today: string;
    /** Shows the week of a date. */
    openDay: (date: string) => void;
    edit: (next: ShopHours) => void;
    /** Says that a special day went, with a way back. */
    removed: () => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const { hours } = props;
  const runs = specialDayRuns(specialDaysFrom(hours, props.today));
  const headingId = React.useId();
  const [adding, setAdding] = React.useState(false);
  return (
    <section className="shop-hours-card" aria-labelledby={headingId}>
      <h2 id={headingId} className="shop-hours-heading">
        {messages.specialDays}
      </h2>
      {runs.length === 0 ? (
        <p className="shop-hours-note">{messages.noComingDays}</p>
      ) : (
        <div className="shop-hours-scroll">
          <table className="shop-hours-table">
            <thead>
              <tr>
                <th scope="col">{messages.dateColumn}</th>
                <th scope="col">{messages.hoursColumn}</th>
                <th scope="col">{messages.reasonColumn}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => {
                const dates =
                  run.from === run.to
                    ? specialDate(messages, run.from)
                    : messages.days(
                        specialDate(messages, run.from),
                        specialDate(messages, run.to),
                      );
                return (
                  <tr key={run.from}>
                    <td>
                      <Button
                        variant="link"
                        onClick={() => props.openDay(run.from)}
                      >
                        {dates}
                      </Button>
                    </td>
                    <td className="shop-hours-time">
                      {hoursText(messages, run.day)}
                    </td>
                    <td className="shop-hours-muted">
                      {run.day.reason.length > 0
                        ? run.day.reason
                        : messages.specialDay}
                    </td>
                    <td>
                      <Button
                        variant="link"
                        aria-label={messages.removeSpecial(dates)}
                        onClick={() => {
                          props.edit(clearPeriod(hours, run.from, run.to));
                          props.removed();
                        }}
                      >
                        {messages.remove}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {adding ? (
        <SpecialDayForm
          today={props.today}
          close={() => setAdding(false)}
          add={(from, to, change) => {
            props.edit(setPeriod(hours, from, to, change));
            setAdding(false);
          }}
        />
      ) : (
        <div>
          <Button onClick={() => setAdding(true)}>
            {messages.addSpecialDay}
          </Button>
        </div>
      )}
      <p className="shop-hours-small">{messages.usedBy}</p>
    </section>
  );
}

/** One day or a period, closed or with other hours, and its reason. */
function SpecialDayForm(
  props: Readonly<{
    today: string;
    close: () => void;
    add: (
      from: string,
      to: string,
      change: Parameters<typeof setPeriod>[3],
    ) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [closed, setClosed] = React.useState(true);
  const [opens, setOpens] = React.useState(9 * 60);
  const [closes, setCloses] = React.useState(17 * 60);
  const [reason, setReason] = React.useState("");
  const complete = from !== "" && to !== "" && from <= to;
  const tooLong = complete && periodDays(from, to) > SPECIAL_PERIOD_DAYS;
  return (
    <form
      className="shop-hours-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!complete || tooLong) return;
        props.add(from, to, {
          closed,
          opensAtMinute: opens,
          closesAtMinute: closes,
          reason: reason.trim(),
        });
      }}
    >
      <DateField
        label={messages.periodFrom}
        placeholder={messages.periodFrom}
        value={from}
        min={props.today}
        onChange={(value) => {
          setFrom(value);
          if (to === "" || to < value) setTo(value);
        }}
      />
      <DateField
        label={messages.periodTo}
        placeholder={messages.periodTo}
        value={to}
        min={from === "" ? props.today : from}
        onChange={setTo}
      />
      <SegmentedChoice
        label={messages.hoursChoice}
        value={closed ? "closed" : "open"}
        options={[
          { value: "closed", label: messages.closed },
          { value: "open", label: messages.otherHours },
        ]}
        onChange={(value) => setClosed(value === "closed")}
      />
      {closed ? null : (
        <>
          <TimeSelect
            label={messages.opens}
            minute={opens}
            min={0}
            max={closes - STEP_MINUTES}
            set={setOpens}
          />
          <TimeSelect
            label={messages.closes}
            minute={closes}
            min={opens + STEP_MINUTES}
            max={24 * 60}
            set={setCloses}
          />
        </>
      )}
      <input
        className="shop-hours-field shop-hours-form-reason"
        aria-label={messages.reason}
        value={reason}
        maxLength={80}
        placeholder={messages.reasonExample}
        onChange={(event) => setReason(event.target.value)}
      />
      <Button type="submit" variant="primary" disabled={!complete || tooLong}>
        {messages.add}
      </Button>
      <Button variant="link" onClick={props.close}>
        {messages.cancel}
      </Button>
      {tooLong ? (
        <span className="shop-hours-note" role="alert">
          {messages.periodTooLong}
        </span>
      ) : null}
    </form>
  );
}
