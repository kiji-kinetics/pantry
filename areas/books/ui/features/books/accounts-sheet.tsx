import React from "react";
import type {
  LedgerAccountLedger,
  LedgerTrialBalance,
} from "@kiji-kinetics/ledger-contracts";
import {
  Button,
  type CrmColumn,
  readonlySheetCell,
  SheetBar,
  SheetGrid,
  useLatestRead,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";

import { BOOKS_MESSAGES } from "./books-messages";
import {
  accountLabel,
  dayWords,
  failureText,
  money,
  monthWords,
  type SetUpBooks,
} from "./books-format";
import { FixedEntries } from "./fixed-entries";
import { readAccountLedger } from "./requests";

/*
 * The Accounts sheet of the Books workbook: the trial balance of the month
 * (残高試算表) with the fixed entries under it, and the ledger of one account
 * (総勘定元帳) when the person opens an account. Nobody types in the grids:
 * an entry changes in the journal.
 */

type TrialRow = LedgerTrialBalance["rows"][number];
type LedgerRow = LedgerAccountLedger["rows"][number] & { index: number };
type Selected = Readonly<{ row: number; column: string }> | null;

/** Reads the selected cell when a cell of the frame takes the focus. */
function trackSelection(
  set: (selected: Selected) => void,
): React.FocusEventHandler<HTMLDivElement> {
  return (event) => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-sheet-row][data-sheet-col]",
    );
    if (cell !== null)
      set({
        row: Number(cell.dataset.sheetRow),
        column: cell.dataset.sheetCol ?? "",
      });
  };
}

/**
 * A column of amounts. An empty cell has no amount; a zero shows only in a
 * balance column.
 */
function amountColumn<Row>(
  view: SetUpBooks,
  id: string,
  label: string,
  amount: (row: Row) => number | null,
  balance = false,
): CrmColumn<Row> {
  return {
    id,
    label,
    width: 140,
    kind: "display",
    align: "end",
    render: (row, index) => {
      const value = amount(row);
      return readonlySheetCell(
        index,
        id,
        label,
        value === null || (value === 0 && !balance) ? "" : money(view, value),
        "end",
      );
    },
  };
}

export function AccountsSheet(
  props: Readonly<{
    organisationId: string;
    view: SetUpBooks;
    month: string;
    trialBalance: LedgerTrialBalance;
    account: string | null;
    openAccount: (code: string | null) => void;
    /** Whether the controls that write show (not in the demo). */
    live: boolean;
    /** A count that grows with each change of the books. */
    changes: number;
  }>,
): React.ReactNode {
  return props.account === null ? (
    <>
      <TrialBalanceSheet {...props} />
      <FixedEntries
        organisationId={props.organisationId}
        view={props.view}
        live={props.live}
        changes={props.changes}
      />
    </>
  ) : (
    <AccountLedgerSheet
      organisationId={props.organisationId}
      view={props.view}
      month={props.month}
      accountCode={props.account}
      back={() => props.openAccount(null)}
    />
  );
}

function TrialBalanceSheet(
  props: Readonly<{
    view: SetUpBooks;
    month: string;
    trialBalance: LedgerTrialBalance;
    openAccount: (code: string) => void;
  }>,
): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.accounts;
  const { view, trialBalance } = props;
  const [selected, setSelected] = React.useState<Selected>(null);
  const columns: CrmColumn<TrialRow>[] = [
    {
      id: "account",
      label: text.account,
      minWidth: 220,
      kind: "display",
      render: (row, index) => {
        const name = accountLabel(view, row.accountCode);
        return readonlySheetCell(
          index,
          "account",
          text.account,
          <button
            type="button"
            className="books-row-link"
            tabIndex={-1}
            aria-label={text.openLedgerOf(name)}
            onClick={() => props.openAccount(row.accountCode)}
          >
            {name}
          </button>,
        );
      },
    },
    amountColumn<TrialRow>(view, "opening", text.opening, (row) => row.opening),
    amountColumn<TrialRow>(view, "debit", text.debit, (row) => row.debit),
    amountColumn<TrialRow>(view, "credit", text.credit, (row) => row.credit),
    amountColumn<TrialRow>(
      view,
      "closing",
      text.closing,
      (row) => row.closing,
      true,
    ),
  ];
  const chosen =
    selected === null ? undefined : trialBalance.rows[selected.row];
  const chosenColumn = columns.find((each) => each.id === selected?.column);
  const name =
    chosen === undefined ? "" : accountLabel(view, chosen.accountCode);
  const value =
    chosen === undefined
      ? ""
      : selected?.column === "account"
        ? name
        : selected?.column === "closing"
          ? closingFormula(view, chosen)
          : String(
              chosen[
                (selected?.column ?? "opening") as
                  "opening" | "debit" | "credit"
              ] ?? "",
            );
  const agree = trialBalance.debitTotal === trialBalance.creditTotal;
  return (
    <div className="books-sheet">
      <div className="books-sheet-tools">
        <span className="books-sheet-name">
          {text.label(monthWords(props.month))}
        </span>
      </div>
      <div className="books-grid-frame" onFocus={trackSelection(setSelected)}>
        <SheetBar
          label={messages.workbook.bar}
          row={name}
          column={chosenColumn?.label ?? ""}
          fieldLabel={chosenColumn?.label ?? messages.workbook.bar}
          value={value}
          canEdit={false}
          {...(chosen !== undefined && selected?.column === "opening"
            ? { note: text.before(monthWords(props.month)) }
            : {})}
          actions={
            chosen === undefined ? undefined : (
              <button
                type="button"
                className="sheet-bar-button"
                onClick={() => props.openAccount(chosen.accountCode)}
              >
                {text.openLedger}
              </button>
            )
          }
        />
        <SheetGrid
          label={text.label(monthWords(props.month))}
          className="books-grid"
          rows={trialBalance.rows}
          rowId={(row) => row.accountCode}
          rowLabel={(row) => accountLabel(view, row.accountCode)}
          columns={columns}
          hideCalculations
          emptyTitle={text.empty}
          summaryRows={[
            {
              id: "total",
              cell: (column) =>
                column === "account"
                  ? text.total
                  : column === "debit"
                    ? money(view, trialBalance.debitTotal)
                    : column === "credit"
                      ? money(view, trialBalance.creditTotal)
                      : "",
            },
          ]}
        />
      </div>
      <p className="books-sheet-status">
        <span>
          {text.count(trialBalance.rows.length)} ·{" "}
          {agree ? text.agree : text.differ}
        </span>
      </p>
    </div>
  );
}

function AccountLedgerSheet(
  props: Readonly<{
    organisationId: string;
    view: SetUpBooks;
    month: string;
    accountCode: string;
    back: () => void;
  }>,
): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.ledger;
  const { organisationId, month, accountCode, view } = props;
  const reader = React.useCallback(
    (signal: AbortSignal) =>
      readAccountLedger(organisationId, accountCode, month, signal),
    [organisationId, accountCode, month],
  );
  const ledger = useLatestRead(reader);
  const read = ledger.read;
  const [selected, setSelected] = React.useState<Selected>(null);
  const name = accountLabel(view, accountCode);
  const title = text.title(name, monthWords(month));
  const head = (
    <div className="books-sheet-tools">
      <Button variant="link" onClick={props.back}>
        {text.back}
      </Button>
      <span className="books-sheet-name">{title}</span>
    </div>
  );
  if (read.kind === "loading")
    return (
      <div className="books-sheet">
        {head}
        <PageSkeleton label={messages.loading} />
      </div>
    );
  if (read.kind === "failed")
    return (
      <div className="books-sheet">
        {head}
        <RecoverableError
          message={failureText(read.error, messages)}
          action={
            <Button onClick={() => void ledger.retry()}>
              {messages.retry}
            </Button>
          }
        />
      </div>
    );
  const rows = read.value.rows.map((row, index) => ({ ...row, index }));
  const columns: CrmColumn<LedgerRow>[] = [
    {
      id: "date",
      label: text.date,
      width: 116,
      kind: "display",
      render: (row, index) =>
        readonlySheetCell(index, "date", text.date, dayWords(row.bookDate)),
    },
    {
      id: "memo",
      label: text.memo,
      minWidth: 220,
      kind: "display",
      // The other accounts of the entry go after its memo.
      render: (row, index) =>
        readonlySheetCell(
          index,
          "memo",
          text.memo,
          <span className="books-memo">
            <span className="books-memo-text">{row.memo}</span>
            <span className="books-muted">
              {row.counterAccountCodes
                .map((code) => accountLabel(view, code))
                .join(", ")}
            </span>
          </span>,
        ),
    },
    amountColumn<LedgerRow>(view, "debit", messages.accounts.debit, (row) =>
      row.side === "debit" ? row.amount : null,
    ),
    amountColumn<LedgerRow>(view, "credit", messages.accounts.credit, (row) =>
      row.side === "credit" ? row.amount : null,
    ),
    amountColumn<LedgerRow>(
      view,
      "balance",
      text.balance,
      (row) => row.balance,
      true,
    ),
  ];
  const chosen = selected === null ? undefined : rows[selected.row];
  const chosenColumn = columns.find((each) => each.id === selected?.column);
  return (
    <div className="books-sheet">
      {head}
      <div className="books-grid-frame" onFocus={trackSelection(setSelected)}>
        <SheetBar
          label={messages.workbook.bar}
          row={
            chosen === undefined ? name : `${chosen.bookDate} ${chosen.memo}`
          }
          column={chosenColumn?.label ?? ""}
          fieldLabel={chosenColumn?.label ?? messages.workbook.bar}
          value={
            chosen === undefined
              ? ""
              : selected?.column === "memo"
                ? chosen.memo
                : selected?.column === "date"
                  ? chosen.bookDate
                  : selected?.column === "balance"
                    ? String(chosen.balance)
                    : selected?.column === chosen.side
                      ? String(chosen.amount)
                      : ""
          }
          canEdit={false}
        />
        <SheetGrid
          label={title}
          className="books-grid"
          rows={rows}
          rowId={(row) => `${row.entryId}:${row.index}`}
          rowLabel={(row) => `${row.bookDate} ${row.memo}`}
          columns={columns}
          hideCalculations
          emptyTitle={text.noRows}
          summaryRows={[
            {
              id: "opening",
              cell: (column) =>
                column === "memo"
                  ? text.openingRow
                  : column === "balance"
                    ? money(view, read.value.opening)
                    : "",
            },
            {
              id: "closing",
              cell: (column) =>
                column === "memo"
                  ? text.closingRow
                  : column === "balance"
                    ? money(view, read.value.closing)
                    : "",
            },
          ]}
        />
      </div>
    </div>
  );
}

/**
 * The formula of a closing balance on the normal side of its account: a
 * debit-normal account adds its debits, a credit-normal account its credits.
 */
function closingFormula(
  view: SetUpBooks,
  row: Readonly<{
    accountCode: string;
    opening: number;
    debit: number;
    credit: number;
  }>,
): string {
  const account = view.accounts.find((each) => each.code === row.accountCode);
  return account?.normalSide === "credit"
    ? `= ${row.opening} + ${row.credit} − ${row.debit}`
    : `= ${row.opening} + ${row.debit} − ${row.credit}`;
}
