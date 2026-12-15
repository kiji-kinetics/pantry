import React from "react";
import { JP_TAX_RULES_2026 } from "@kiji-kinetics/area-books-contract/ui/tax-rules-jp-2026";
import { taxRuleOn } from "@kiji-kinetics/area-books-contract/ui/tax-rules";
import {
  ledgerBusinessYear,
  type LedgerStatementLine,
  type LedgerStatements,
} from "@kiji-kinetics/ledger-contracts";
import type { BooksYearView } from "@kiji-kinetics/area-books-contract/ui/year-end";
import { SheetGrid, useLatestRead } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { PageSkeleton } from "@kiji-kinetics/ui/page-components";

import { BOOKS_MESSAGES } from "./books-messages";
import { SheetTools } from "./sheet-tools";
import {
  accountLabel,
  dateWords,
  failureText,
  money,
  type SetUpBooks,
} from "./books-format";
import { accountName } from "./entry-draft";
import { readBooksYear } from "./requests";
import { amountColumn, sheetColumn } from "./sheet-columns";

/*
 * The Year sheet of the Books workbook (Plan 113 phase 2): the statements of
 * the business year that the year switch shows, as the books are now. The
 * close of the year is on the Close sheet (year-close.tsx), and the next tax
 * dates are in the toolbar (tax-dates.tsx).
 */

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

type YearProps = Readonly<{
  organisationId: string;
  view: SetUpBooks;
  month: string;
  /** Counts the changes of the books, from the room and from this page. */
  changes: number;
}>;

/** The business year of the shown month, with its read and its words. */
export function useBooksYear(props: YearProps) {
  const { organisationId } = props;
  const messages = useMessages(BOOKS_MESSAGES);
  const year = ledgerBusinessYear(props.view.books, props.month).year;
  const reader = React.useCallback(
    (signal: AbortSignal) => readBooksYear(organisationId, year, signal),
    [organisationId, year],
  );
  const read = useLatestRead(reader, { reloadOn: props.changes });
  return { messages, text: messages.year, year, read };
}

type BooksMessages = ReturnType<typeof useBooksYear>["messages"];

/** "Open", or when and by whom the year closed. */
export function yearStateWords(
  messages: BooksMessages,
  year: BooksYearView["year"],
): string {
  const text = messages.year;
  return year.state !== "closed"
    ? text.state.open
    : year.closedAt === null || year.closedBy === null
      ? text.state.closed
      : text.closedOn(
          dateWords(year.closedAt.slice(0, 10)),
          messages.journal.addedBy[year.closedBy.kind],
        );
}

export function YearSheet(
  props: Readonly<{
    organisationId: string;
    view: SetUpBooks;
    month: string;
    /** Counts the changes of the books, from the room and from this page. */
    changes: number;
  }>,
): React.ReactNode {
  const { view } = props;
  const { messages, text, read } = useBooksYear(props);
  if (read.read.kind !== "ready")
    return read.read.kind === "failed" ? (
      <p className="error-text" role="alert">
        {failureText(read.read.error, messages)}
      </p>
    ) : (
      <PageSkeleton label={messages.loading} />
    );
  const shown = read.read.value;
  const { statements } = shown;
  return (
    <div className="books-sheet books-close books-year">
      <SheetTools>
        <span className="books-muted">
          {yearStateWords(messages, shown.year)}
          {shown.year.state === "open" && !shown.year.ended
            ? ` · ${text.notEnded}`
            : null}
        </span>
      </SheetTools>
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
      className="books-year-line"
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
