import React from "react";
import type { BooksTaxDate } from "@kiji-kinetics/area-books-contract/ui/tax-dates";
import { Button, CenterDialog, useLatestRead } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES } from "./books-messages";
import { dateWords, dayWords, money, type SetUpBooks } from "./books-format";
import { readTaxDates } from "./requests";
import { RuleSource } from "./year-sheet";

/**
 * The next date of the tax choices and the returns, in the toolbar of each
 * sheet; a press shows each date, the next one first, in a dialog. The dates
 * are extra: when their read fails, the toolbar shows nothing for them.
 */
export function NextTaxDate(
  props: Readonly<{
    organisationId: string;
    view: SetUpBooks;
    /** Only the day, where the toolbar holds the work of a sheet. */
    short: boolean;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).year;
  const { organisationId } = props;
  const [open, setOpen] = React.useState(false);
  const dates = useLatestRead(
    React.useCallback(
      (signal: AbortSignal) => readTaxDates(organisationId, signal),
      [organisationId],
    ),
  );
  const list = dates.read.kind === "ready" ? dates.read.value.dates : [];
  const next = list[0];
  if (next === undefined) return null;
  return (
    <>
      <Button
        variant="link"
        className="books-next-date"
        title={text.dates[next.code]}
        onClick={() => setOpen(true)}
      >
        {text.nextDate(dayWords(next.date))}
        {props.short ? null : (
          <span className="books-next-date-name">{text.dates[next.code]}</span>
        )}
      </Button>
      <CenterDialog
        open={open}
        title={text.datesTitle}
        close={() => setOpen(false)}
        className="books-dates-dialog"
      >
        <div className="side-drawer-body">
          <ul className="books-dates">
            {list.map((each) => (
              <TaxDateRow
                key={`${each.code}:${each.date}`}
                view={props.view}
                date={each}
              />
            ))}
          </ul>
        </div>
      </CenterDialog>
    </>
  );
}

/** One date: its day, what is due, the rule with its source, and the yen. */
function TaxDateRow(
  props: Readonly<{ view: SetUpBooks; date: BooksTaxDate }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).year;
  const { date } = props;
  return (
    <li className="books-date-row">
      <span>{dateWords(date.date)}</span>
      <div className="books-check-words">
        <b>{text.dates[date.code]}</b>
        <small>
          <RuleSource ruleKey={date.ruleKey} date={date.date} />
        </small>
      </div>
      {date.effect === null ? null : (
        <span>
          {text.taxEffect(
            money(props.view, Math.abs(date.effect)),
            date.effect < 0,
          )}
        </span>
      )}
    </li>
  );
}
