import React from "react";
import type { BooksTaxDate } from "@kiji-kinetics/area-books-contract/ui/tax-dates";
import { JP_TAX_RULES_2026 } from "@kiji-kinetics/area-books-contract/ui/tax-rules-jp-2026";
import { taxRuleOn } from "@kiji-kinetics/area-books-contract/ui/tax-rules";
import {
  booksYearCheckKey,
  type BooksYearCheckItem,
  type BooksYearCloseRequest,
  type BooksYearView,
} from "@kiji-kinetics/area-books-contract/ui/year-end";
import {
  ledgerBusinessYear,
  ledgerLastDay,
  type LedgerStatementLine,
  type LedgerStatements,
} from "@kiji-kinetics/ledger-contracts";
import { controlRefusalCode } from "@kiji-kinetics/control/portal/control-client";
import {
  Button,
  ConfirmInPlace,
  SheetGrid,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { PageSkeleton } from "@kiji-kinetics/ui/page-components";

import { BOOKS_MESSAGES } from "./books-messages";
import { SheetTools } from "./sheet-tools";
import {
  accountLabel,
  dateWords,
  failureText,
  money,
  monthWords,
  type SetUpBooks,
} from "./books-format";
import { CheckRow } from "./close-sheet";
import { accountName } from "./entry-draft";
import {
  closeBooksYear,
  readBooksAssets,
  readBooksYear,
  readTaxDates,
} from "./requests";
import { amountColumn, sheetColumn } from "./sheet-columns";

/*
 * The Year sheet of the Books workbook (Plan 113 phase 2): the business year
 * of the month, the items of its checks, its statements and **Close the
 * year…** with its question in place. An item that blocks has no control;
 * the person accepts each other item, and the close keeps the answer. The
 * close sends the two figures of the statements on the screen, so a year
 * whose books changed since does not close. The next dates of the tax
 * choices and the returns are under it. The demo closes nothing.
 */

const CLOSE = "close";

/** The sheets that an item of a check can show. */
export type YearSheetTarget = "journal" | "assets" | "close";

type Equity = LedgerStatements["equity"][number];

/**
 * The row of the rule table on a date, with its name and its sources. A
 * date after the last row of the key shows the newest row.
 */
export function RuleSource(
  props: Readonly<{
    ruleKey: string;
    date: string;
    /** Only the sources: the box of a form already names what the row is. */
    sourcesOnly?: boolean;
  }>,
): React.ReactNode {
  const row =
    taxRuleOn(JP_TAX_RULES_2026, props.ruleKey, props.date) ??
    JP_TAX_RULES_2026.filter((each) => each.key === props.ruleKey).at(-1);
  if (row === undefined) return null;
  return (
    <span className="books-rule">
      {props.sourcesOnly === true ? null : accountName(row)}
      {row.sources.map((source) => (
        <a key={source.url} href={source.url} target="_blank" rel="noreferrer">
          {source.cite}
        </a>
      ))}
    </span>
  );
}

export function YearSheet(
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
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.year;
  const year = ledgerBusinessYear(view.books, props.month).year;
  const reader = React.useCallback(
    (signal: AbortSignal) => readBooksYear(organisationId, year, signal),
    [organisationId, year],
  );
  const read = useLatestRead(reader, { reloadOn: props.changes });
  /** The keys of the items that the person accepts. */
  const [accepted, setAccepted] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  /** The answer of the close, until the read shows the closed year. */
  const [closed, setClosed] = React.useState<BooksYearView | null>(null);
  const write = useMutation((request: BooksYearCloseRequest, key: string) =>
    closeBooksYear(organisationId, year, request, key),
  );
  React.useEffect(() => {
    setAccepted(new Set());
    setClosed(null);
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

  if (shown === null)
    return read.read.kind === "failed" ? (
      <p className="error-text" role="alert">
        {failureText(read.read.error, messages)}
      </p>
    ) : (
      <PageSkeleton label={messages.loading} />
    );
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

  return (
    <div className="books-sheet books-close books-year">
      <SheetTools>
        <b className="books-year-label">{label}</b>
        <span className="books-muted">
          {shown.year.state === "closed"
            ? shown.year.closedAt === null || shown.year.closedBy === null
              ? text.state.closed
              : text.closedOn(
                  dateWords(shown.year.closedAt.slice(0, 10)),
                  messages.journal.addedBy[shown.year.closedBy.kind],
                )
            : shown.year.ended
              ? text.state.open
              : `${text.state.open} · ${text.notEnded}`}
        </span>
      </SheetTools>
      {closed === null ? null : (
        <p className="books-notice" role="status">
          {text.closedNotice}
        </p>
      )}
      {checks.length === 0 ? null : (
        <section className="books-close-posts" aria-label={text.checksTitle}>
          <h3 className="books-close-title">{text.checksTitle}</h3>
          <ul className="books-checks">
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
        </section>
      )}
      {shown.year.state === "open" ? (
        <div className="books-closebar">
          <span className="books-muted">{text.never}</span>
          {props.live ? (
            <ConfirmInPlace
              label={text.closeLabel}
              question={text.question(label)}
              consequence={text.consequence}
              confirmLabel={busy ? text.closing : text.confirm}
              variant="primary"
              busy={busy || !canClose}
              onConfirm={() =>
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
                      controlRefusalCode(outcome.error) ===
                        "close_proof_mismatch"
                    )
                      void read.reload();
                    if (outcome.kind !== "done") return;
                    setClosed(outcome.value);
                    props.onClosed();
                  })
              }
            />
          ) : (
            <span className="books-muted">{text.demo}</span>
          )}
        </div>
      ) : null}
      {state.kind === "failed" ? (
        <p className="error-text" role="alert">
          {failureText(state.error, messages)}
        </p>
      ) : null}
      <TaxDates organisationId={organisationId} view={view} />
      {shown.year.state === "open" ? (
        <p className="books-muted">{text.asOfNow}</p>
      ) : null}
      <StatementGrid
        view={view}
        statement="balance-sheet"
        title={text.balanceSheet}
        lines={statements.balanceSheet}
      />
      <StatementGrid
        view={view}
        statement="income-statement"
        title={text.incomeStatement}
        lines={statements.incomeStatement}
      />
      {view.books.form === "company" ? (
        <EquityGrid view={view} rows={statements.equity} />
      ) : null}
    </div>
  );
}

/**
 * One statement as a read-only grid. A row sits at its depth, a total is
 * bold, and a line of zero does not show; a heading always shows.
 */
function StatementGrid(
  props: Readonly<{
    view: SetUpBooks;
    /** The statement of the grid, in the keys of its cells. */
    statement: "balance-sheet" | "income-statement";
    title: string;
    lines: readonly LedgerStatementLine[];
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).year;
  const rows = props.lines.filter(
    (line) => !(line.kind === "line" && line.amount === 0),
  );
  const cell = (row: LedgerStatementLine, content: string) => (
    <span
      className="books-statement-line"
      data-kind={row.kind}
      data-depth={row.depth}
    >
      {content}
    </span>
  );
  const keyOf = (row: LedgerStatementLine) =>
    `year:${props.statement}:${row.code}`;
  const columns = [
    sheetColumn<LedgerStatementLine>(
      "line",
      text.columns.line,
      (row) => cell(row, accountName(row)),
      { keyOf, minWidth: 320 },
    ),
    sheetColumn<LedgerStatementLine>(
      "amount",
      text.columns.amount,
      (row) =>
        row.amount === null
          ? ""
          : cell({ ...row, depth: 0 }, money(props.view, row.amount)),
      { keyOf, width: 180, align: "end" },
    ),
  ];
  return (
    <section className="books-close-posts" aria-label={props.title}>
      <h3 className="books-close-title">{props.title}</h3>
      <SheetGrid
        label={props.title}
        className="books-grid"
        rows={rows}
        rowId={keyOf}
        rowLabel={accountName}
        columns={columns}
        hideCalculations
      />
    </section>
  );
}

/** The changes of each equity account of a company in the year. */
function EquityGrid(
  props: Readonly<{ view: SetUpBooks; rows: readonly Equity[] }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).year;
  const { view } = props;
  const names = text.columns;
  const keyOf = (row: Equity) => `year:equity:${row.accountCode}`;
  const columns = [
    sheetColumn<Equity>(
      "account",
      names.account,
      (row) => accountLabel(view, row.accountCode),
      { keyOf, minWidth: 220 },
    ),
    amountColumn<Equity>(view, "opening", names.opening, (row) => row.opening, {
      keyOf,
      balance: true,
    }),
    amountColumn<Equity>(view, "change", names.change, (row) => row.change, {
      keyOf,
    }),
    amountColumn<Equity>(
      view,
      "netIncome",
      names.netIncome,
      (row) => row.netIncome,
      { keyOf },
    ),
    amountColumn<Equity>(view, "closing", names.closing, (row) => row.closing, {
      keyOf,
      balance: true,
    }),
  ];
  return (
    <section className="books-close-posts" aria-label={text.equity}>
      <h3 className="books-close-title">{text.equity}</h3>
      <SheetGrid
        label={text.equity}
        className="books-grid"
        rows={[...props.rows]}
        rowId={keyOf}
        rowLabel={(row) => accountLabel(view, row.accountCode)}
        columns={columns}
        hideCalculations
      />
    </section>
  );
}

/**
 * The next dates of the tax choices and the returns, the next one first.
 * The list is extra: when its read fails, the sheet shows nothing for it.
 */
function TaxDates(
  props: Readonly<{ organisationId: string; view: SetUpBooks }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).year;
  const { organisationId } = props;
  const dates = useLatestRead(
    React.useCallback(
      (signal: AbortSignal) => readTaxDates(organisationId, signal),
      [organisationId],
    ),
  );
  if (dates.read.kind !== "ready" || dates.read.value.dates.length === 0)
    return null;
  return (
    <section className="books-close-posts" aria-label={text.datesTitle}>
      <h3 className="books-close-title">{text.datesTitle}</h3>
      <ul className="books-dates">
        {dates.read.value.dates.map((each) => (
          <TaxDateRow
            key={`${each.code}:${each.date}`}
            view={props.view}
            date={each}
          />
        ))}
      </ul>
    </section>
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
