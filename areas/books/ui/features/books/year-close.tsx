import React from "react";
import {
  booksYearCheckKey,
  type BooksYearCheckItem,
  type BooksYearCloseRequest,
  type BooksYearView,
} from "@kiji-kinetics/area-books-contract/ui/year-end";
import { ledgerLastDay } from "@kiji-kinetics/ledger-contracts";
import { controlRefusalCode } from "@kiji-kinetics/control/portal/control-client";
import {
  Button,
  ConfirmDialog,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";

import {
  accountLabel,
  dateWords,
  failureText,
  money,
  monthWords,
  type SetUpBooks,
} from "./books-format";
import { CheckRow } from "./close-sheet";
import { closeBooksYear, readBooksAssets } from "./requests";
import { RuleSource, useBooksYear, yearStateWords } from "./year-sheet";

const CLOSE = "close";

/** The sheets that an item of a check can show. */
export type YearSheetTarget = "journal" | "assets" | "close";

/**
 * The close of the business year, on the Close sheet under the close of the
 * month: the items of its checks, and **Close the year…** when each item
 * passes. The question is a dialog with the two figures that the close
 * proves, because a closed year never opens again.
 */
export function YearClose(
  props: Readonly<{
    organisationId: string;
    view: SetUpBooks;
    month: string;
    /** Whether the controls that write show (not in the demo). */
    live: boolean;
    /** Counts the changes of the books, from the room and from this page. */
    changes: number;
    /** The year closed: the workbook reads the books again. */
    onClosed: () => void;
    /** Shows another sheet, in a month of the year when the item names one. */
    show: (sheet: YearSheetTarget, month?: string) => void;
  }>,
): React.ReactNode {
  const { organisationId, view } = props;
  const { messages, text, year, read } = useBooksYear(props);
  /** The keys of the items that the person accepts. */
  const [accepted, setAccepted] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [asking, setAsking] = React.useState(false);
  /** The answer of the close, until the read shows the closed year. */
  const [closed, setClosed] = React.useState<BooksYearView | null>(null);
  const write = useMutation((request: BooksYearCloseRequest, key: string) =>
    closeBooksYear(organisationId, year, request, key),
  );
  React.useEffect(() => {
    setAccepted(new Set());
    setClosed(null);
    setAsking(false);
  }, [year]);
  const shown =
    closed?.year.year === year
      ? closed
      : read.read.kind === "ready"
        ? read.read.value
        : null;
  // An item of an asset shows the name of the asset.
  const namesAssets =
    shown?.checks.some((item) => item.check === "write_off_unposted") ?? false;
  const assets = useLatestRead(
    React.useCallback(
      async (signal: AbortSignal) =>
        namesAssets
          ? (await readBooksAssets(organisationId, year, signal)).assets
          : [],
      [organisationId, year, namesAssets],
    ),
  );

  // The close of the month above shows the wait of the page.
  if (shown === null)
    return read.read.kind === "failed" ? (
      <p className="error-text" role="alert">
        {failureText(read.read.error, messages)}
      </p>
    ) : null;
  const state = write.state(CLOSE);
  const busy = state.kind === "running";
  const { statements, checks } = shown;
  const yen = (amount: number) => money(view, amount);
  const label = text.label(
    monthWords(shown.year.firstMonth),
    monthWords(shown.year.lastMonth),
  );
  const yearEnd = ledgerLastDay(shown.year.lastMonth);
  const assetNames = assets.read.kind === "ready" ? assets.read.value : [];
  const nameOf = (item: BooksYearCheckItem): string => {
    // The item of a director's pay is a month of the year, with the
    // director when the books name one.
    if (item.check === "director_pay") {
      const director = item.key.slice(8);
      const month = monthWords(item.key.slice(0, 7));
      return director === "" ? month : `${month} · ${director}`;
    }
    if (item.accountCode !== null) return accountLabel(view, item.accountCode);
    const asset = assetNames.find((each) => each.assetId === item.key);
    if (asset !== undefined) return asset.name;
    return item.check === "write_off_unposted" ? text.anAsset : item.key;
  };
  const target = (
    item: BooksYearCheckItem,
  ): Readonly<{ sheet: YearSheetTarget; month?: string }> | null =>
    item.check === "drafts_waiting" || item.check === "tax_categories"
      ? { sheet: "journal" }
      : item.check === "write_off_unposted" || item.check === "asset_limits"
        ? { sheet: "assets" }
        : null;
  // A year in progress has an item for each month to come: one row names
  // them all, from the first one to close.
  const openMonths = checks
    .filter((item) => item.check === "months_open")
    .map((item) => item.key)
    .sort();
  const firstOpen = openMonths[0];
  const lastOpen = openMonths.at(-1);
  const open = checks.filter((item) => !item.blocking);
  const canClose =
    shown.year.state === "open" &&
    shown.year.ended &&
    open.length === checks.length &&
    open.every((item) => accepted.has(booksYearCheckKey(item)));
  // What is left: the months to close count as one, like their row.
  const left =
    (openMonths.length > 0 ? 1 : 0) +
    checks.filter(
      (item) =>
        item.check !== "months_open" &&
        (item.blocking || !accepted.has(booksYearCheckKey(item))),
    ).length;
  const close = () =>
    void write
      .run(CLOSE, {
        netIncome: statements.netIncome,
        totalAssets: statements.totalAssets,
        accepted: open
          .map(booksYearCheckKey)
          .filter((key) => accepted.has(key)),
      })
      .then((outcome) => {
        // The books changed since the read: show them again.
        if (
          outcome.kind === "failed" &&
          controlRefusalCode(outcome.error) === "close_proof_mismatch"
        )
          void read.reload();
        if (outcome.kind !== "done") return;
        setAsking(false);
        setClosed(outcome.value);
        props.onClosed();
      });

  return (
    <section
      className="books-sheet books-close books-year-close"
      aria-label={text.closeTitle(label)}
    >
      <h3 className="books-close-title books-year-close-title">
        {label}
        <span className="books-muted">
          {yearStateWords(messages, shown.year)}
        </span>
      </h3>
      {closed === null ? null : (
        <p className="books-notice" role="status">
          {text.closedNotice}
        </p>
      )}
      {checks.length === 0 ? null : (
        <ul className="books-checks" aria-label={text.checksTitle}>
          {firstOpen === undefined || lastOpen === undefined ? null : (
            <CheckRow
              state="fail"
              title={text.checks.months_open.title(
                firstOpen === lastOpen
                  ? monthWords(firstOpen)
                  : text.monthRange(
                      monthWords(firstOpen),
                      monthWords(lastOpen),
                    ),
              )}
              detail={text.checks.months_open.detail({
                count: openMonths.length,
                amount: null,
                limit: null,
              })}
              side={
                <Button
                  variant="link"
                  onClick={() => props.show("close", firstOpen)}
                >
                  {text.show}
                </Button>
              }
            />
          )}
          {checks.map((item) => {
            if (item.check === "months_open") return null;
            const key = booksYearCheckKey(item);
            const words = text.checks[item.check];
            const title = words.title(nameOf(item));
            const goes = target(item);
            return (
              <CheckRow
                key={key}
                state={
                  item.blocking ? "fail" : accepted.has(key) ? "ok" : "todo"
                }
                title={title}
                detail={
                  <>
                    {words.detail({
                      count: item.amount ?? 0,
                      amount: item.amount === null ? null : yen(item.amount),
                      limit: item.limit === null ? null : yen(item.limit),
                    })}
                    {item.incomeEffect === null
                      ? null
                      : ` ${text.incomeEffect(
                          yen(Math.abs(item.incomeEffect)),
                          item.incomeEffect > 0,
                        )}`}
                    {item.ruleKey === null ? null : (
                      <RuleSource ruleKey={item.ruleKey} date={yearEnd} />
                    )}
                  </>
                }
                side={
                  <>
                    {goes === null ? null : (
                      <Button
                        variant="link"
                        onClick={() => props.show(goes.sheet, goes.month)}
                      >
                        {text.show}
                      </Button>
                    )}
                    {item.blocking || !props.live ? null : (
                      <label className="books-accept">
                        <input
                          type="checkbox"
                          aria-label={text.acceptOf(title)}
                          checked={accepted.has(key)}
                          disabled={busy}
                          onChange={(event) => {
                            const next = new Set(accepted);
                            if (event.target.checked) next.add(key);
                            else next.delete(key);
                            setAccepted(next);
                          }}
                        />
                        {text.accept}
                      </label>
                    )}
                  </>
                }
              />
            );
          })}
        </ul>
      )}
      {shown.year.state === "open" ? (
        <div className="books-closebar">
          <span className="books-muted">{text.never}</span>
          {!props.live ? (
            <span className="books-muted">{text.demo}</span>
          ) : canClose ? (
            <Button variant="primary" onClick={() => setAsking(true)}>
              {text.closeLabel}
            </Button>
          ) : (
            <span className="books-muted">
              {shown.year.ended
                ? text.left(left)
                : text.afterEnd(dateWords(yearEnd))}
            </span>
          )}
        </div>
      ) : null}
      <ConfirmDialog
        open={asking}
        question={text.question(label)}
        consequence={text.consequence}
        facts={[
          [text.closeFacts.netIncome, yen(statements.netIncome)],
          [text.closeFacts.totalAssets, yen(statements.totalAssets)],
        ]}
        confirmLabel={busy ? text.closing : text.confirm}
        busy={busy}
        error={
          state.kind === "failed" ? failureText(state.error, messages) : null
        }
        onConfirm={close}
        close={() => {
          write.reset(CLOSE);
          setAsking(false);
        }}
      />
    </section>
  );
}
