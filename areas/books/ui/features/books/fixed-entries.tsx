import React from "react";
import type { LedgerFixedEntry } from "@kiji-kinetics/ledger-contracts";
import {
  BOOKS_FIXED_ENTRY_ACCOUNT,
  BOOKS_FIXED_ENTRY_KINDS,
  parseScheduleCsv,
  type BooksFixedEntryKind,
  type BooksFixedEntryRequest,
} from "@kiji-kinetics/area-books-contract/ui/fixed-entries";
import {
  Button,
  type CrmColumn,
  readonlySheetCell,
  SegmentedChoice,
  SelectField,
  SheetGrid,
  CenterDialog,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES } from "./books-messages";
import {
  accountLabel,
  bankAccounts,
  currentMonth,
  failureText,
  money,
  monthWords,
  type SetUpBooks,
} from "./books-format";
import { addFixedEntry, endFixedEntry, readFixedEntries } from "./requests";
import { accountName } from "./entry-draft";
import { SectionBody } from "./section-body";

/*
 * The fixed entries of the books (Plan 110 phase 6), under the trial balance
 * of the Accounts sheet: the contracts that the books post each month. An
 * admin adds one in a dialog (rent, insurance, a subscription, or a loan with
 * the CSV of its repayment schedule) and ends one from a month on. "Post the
 * fixed entries" in the month view puts a month that has ended in the books.
 * The demo shows the list with no control that writes.
 */

const ADD = "add";
const END = "end";

type Form = Readonly<{
  kind: BooksFixedEntryKind;
  memo: string;
  counterparty: string;
  registrationNumber: string;
  amount: string;
  day: string;
  firstMonth: string;
  endMonth: string;
  contract: File | null;
  scheduleCsv: string | null;
  /** The sub-account of the bank account that pays; "" for none. */
  bank: string;
}>;

function emptyForm(timeZone: string): Form {
  return {
    kind: "rent",
    memo: "",
    counterparty: "",
    registrationNumber: "",
    amount: "",
    day: "25",
    firstMonth: currentMonth(timeZone),
    endMonth: "",
    contract: null,
    scheduleCsv: null,
    bank: "",
  };
}

const WHOLE = /^[0-9]{1,12}$/u;
const T_NUMBER = /^T[0-9]{13}$/u;

/**
 * The request of the form, or null while a field is missing or wrong. A
 * shop with two or more bank accounts names the one that pays.
 */
function requestOf(form: Form, banks: number): BooksFixedEntryRequest | null {
  const loan = form.kind === "loan";
  const amount = form.amount.replaceAll(",", "").trim();
  const day = Number(form.day);
  const registration = form.registrationNumber.trim();
  if (form.memo.trim() === "" || form.firstMonth === "") return null;
  if (registration !== "" && !T_NUMBER.test(registration)) return null;
  if (form.endMonth !== "" && form.endMonth < form.firstMonth) return null;
  if (
    loan ? form.scheduleCsv === null : !WHOLE.test(amount) || Number(amount) < 1
  )
    return null;
  if (!loan && !(Number.isInteger(day) && day >= 1 && day <= 31)) return null;
  if (banks > 1 && form.bank === "") return null;
  return {
    kind: form.kind,
    memo: form.memo.trim(),
    firstMonth: form.firstMonth,
    ...(form.counterparty.trim() === ""
      ? {}
      : { counterparty: form.counterparty.trim() }),
    ...(registration === "" ? {} : { registrationNumber: registration }),
    ...(form.endMonth === "" ? {} : { endMonth: form.endMonth }),
    ...(form.bank === "" ? {} : { bankSubAccountCode: form.bank }),
    ...(loan
      ? { scheduleCsv: form.scheduleCsv! }
      : { amount: Number(amount), dayOfMonth: day }),
  };
}

export function FixedEntries(
  props: Readonly<{
    organisationId: string;
    view: SetUpBooks;
    /** Whether the controls that write show (not in the demo). */
    live: boolean;
    /** A count that grows with each change of the books: read again. */
    changes: number;
  }>,
): React.ReactNode {
  const { organisationId, view } = props;
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.fixed;
  const [added, setAdded] = React.useState(0);
  const reader = React.useCallback(
    (signal: AbortSignal) => readFixedEntries(organisationId, signal),
    [organisationId],
  );
  const list = useLatestRead(reader, { reloadOn: props.changes + added });
  const [open, setOpen] = React.useState(false);
  const [form, setForm] = React.useState<Form>(() => emptyForm(view.timeZone));
  const [ending, setEnding] = React.useState<Readonly<{
    fixedEntryId: string;
    fromMonth: string;
  }> | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const write = useMutation(
    async (
      change:
        | Readonly<{
            kind: "add";
            request: BooksFixedEntryRequest;
            contract: File | null;
          }>
        | Readonly<{ kind: "end"; fixedEntryId: string; fromMonth: string }>,
      key: string,
    ) =>
      change.kind === "add"
        ? addFixedEntry(organisationId, change.request, change.contract, key)
        : endFixedEntry(
            organisationId,
            change.fixedEntryId,
            change.fromMonth,
            key,
          ),
  );
  const addState = write.state(ADD);
  const endState = write.state(END);
  const busy = addState.kind === "running" || endState.kind === "running";
  const banks = bankAccounts(view);
  const request = requestOf(form, banks.length);
  const schedule =
    form.scheduleCsv === null ? null : parseScheduleCsv(form.scheduleCsv);
  const change = (next: Partial<Form>) =>
    setForm((current) => ({ ...current, ...next }));

  const entries =
    list.read.kind === "ready" ? list.read.value.fixedEntries : [];
  // Each cell has the key of its fixed entry and column, the same on each
  // screen, for the other people (Plan 111).
  const fixedCell = (
    row: LedgerFixedEntry,
    index: number,
    column: string,
    label: string,
    content: React.ReactNode,
    align: "start" | "end" = "start",
  ) =>
    readonlySheetCell(
      index,
      column,
      label,
      content,
      align,
      `fixed:${row.fixedEntryId}:${column}`,
    );
  const columns: CrmColumn<LedgerFixedEntry>[] = [
    {
      id: "name",
      label: text.columns.name,
      minWidth: 200,
      kind: "display",
      render: (row, index) =>
        fixedCell(row, index, "name", text.columns.name, row.memo),
    },
    {
      id: "account",
      label: text.columns.account,
      minWidth: 160,
      kind: "display",
      render: (row, index) =>
        fixedCell(
          row,
          index,
          "account",
          text.columns.account,
          accountLabel(view, row.debit.accountCode),
        ),
    },
    {
      id: "amount",
      label: text.columns.amount,
      width: 140,
      kind: "display",
      align: "end",
      render: (row, index) =>
        fixedCell(
          row,
          index,
          "amount",
          text.columns.amount,
          row.amount === null
            ? text.schedulePayments(row.schedule.length)
            : money(view, row.amount),
          "end",
        ),
    },
    {
      id: "day",
      label: text.columns.day,
      width: 70,
      kind: "display",
      align: "end",
      render: (row, index) =>
        fixedCell(
          row,
          index,
          "day",
          text.columns.day,
          String(row.dayOfMonth),
          "end",
        ),
    },
    {
      id: "months",
      label: text.columns.months,
      minWidth: 200,
      kind: "display",
      render: (row, index) =>
        fixedCell(
          row,
          index,
          "months",
          text.columns.months,
          text.fromTo(
            monthWords(row.firstMonth),
            row.endMonth === null ? null : monthWords(row.endMonth),
          ),
        ),
    },
    {
      id: "state",
      label: text.columns.state,
      width: 150,
      kind: "display",
      render: (row, index) =>
        fixedCell(
          row,
          index,
          "state",
          text.columns.state,
          row.state === "ended" || !props.live ? (
            row.state === "ended" ? (
              text.ended
            ) : (
              text.active
            )
          ) : (
            <span className="books-fixed-state">
              {text.active}
              <Button
                variant="link"
                disabled={busy}
                onClick={() => {
                  write.reset(END);
                  setNotice(null);
                  setEnding({
                    fixedEntryId: row.fixedEntryId,
                    fromMonth: currentMonth(view.timeZone),
                  });
                }}
              >
                {text.end}
              </Button>
            </span>
          ),
        ),
    },
  ];
  const endRow = entries.find(
    (each) => each.fixedEntryId === ending?.fixedEntryId,
  );

  return (
    <section className="books-sheet books-subsection" aria-label={text.title}>
      <div className="books-sheet-tools">
        <span className="books-sheet-name">{text.title}</span>
        <p className="books-muted">{text.detail}</p>
        {props.live ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              write.reset(ADD);
              setForm(emptyForm(view.timeZone));
              setOpen(true);
            }}
          >
            {text.add}
          </Button>
        ) : null}
      </div>
      <SectionBody
        notice={notice}
        failure={
          list.read.kind === "failed"
            ? failureText(list.read.error, messages)
            : null
        }
      >
        <div className="books-grid-frame">
          <SheetGrid
            label={text.title}
            className="books-grid"
            rows={entries}
            rowId={(row) => row.fixedEntryId}
            rowLabel={(row) => row.memo}
            columns={columns}
            hideCalculations
            emptyTitle={text.empty}
          />
        </div>
      </SectionBody>
      {ending === null || endRow === undefined ? null : (
        <div className="books-sheet-tools books-fixed-end">
          <b>{endRow.memo}</b>
          <label className="books-labelled">
            <span className="books-field-label">{text.endFrom}</span>
            <input
              className="books-field"
              type="month"
              value={ending.fromMonth}
              disabled={busy}
              onChange={(event) =>
                setEnding({ ...ending, fromMonth: event.target.value })
              }
            />
          </label>
          <Button
            variant="primary"
            disabled={busy || ending.fromMonth === ""}
            onClick={() =>
              void write
                .run(END, { kind: "end", ...ending })
                .then((outcome) => {
                  if (outcome.kind !== "done") return;
                  setEnding(null);
                  setNotice(text.endedNotice);
                  setAdded((count) => count + 1);
                })
            }
          >
            {endState.kind === "running" ? text.ending : text.confirmEnd}
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => setEnding(null)}
          >
            {text.cancel}
          </Button>
          {endState.kind === "failed" ? (
            <span className="error-text" role="alert">
              {failureText(endState.error, messages)}
            </span>
          ) : null}
        </div>
      )}
      <CenterDialog
        open={open}
        title={text.drawerTitle}
        close={() => setOpen(false)}
        footer={
          <div className="books-band-actions">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {text.cancel}
            </Button>
            <Button
              variant="primary"
              disabled={request === null || busy || schedule?.ok === false}
              onClick={() => {
                if (request === null) return;
                void write
                  .run(ADD, {
                    kind: "add",
                    request,
                    contract: form.contract,
                  })
                  .then((outcome) => {
                    if (outcome.kind !== "done") return;
                    setOpen(false);
                    setNotice(text.added);
                    setAdded((count) => count + 1);
                  });
              }}
            >
              {addState.kind === "running" ? text.saving : text.save}
            </Button>
          </div>
        }
      >
        <div className="side-drawer-body books-fixed-form">
          <SegmentedChoice
            label={text.kind}
            options={BOOKS_FIXED_ENTRY_KINDS.map((kind) => ({
              value: kind,
              label: text.kinds[kind],
            }))}
            value={form.kind}
            disabled={busy}
            onChange={(kind) => change({ kind })}
          />
          <p className="books-muted">
            {text.kindDetail[form.kind]} ·{" "}
            {accountLabel(view, BOOKS_FIXED_ENTRY_ACCOUNT[form.kind])}
          </p>
          <label className="books-labelled">
            <span className="books-field-label">{text.memo}</span>
            <input
              className="books-field"
              value={form.memo}
              maxLength={200}
              placeholder={text.memoHint}
              disabled={busy}
              onChange={(event) => change({ memo: event.target.value })}
            />
          </label>
          <label className="books-labelled">
            <span className="books-field-label">{text.counterparty}</span>
            <input
              className="books-field"
              value={form.counterparty}
              maxLength={120}
              placeholder={text.counterpartyHint}
              disabled={busy}
              onChange={(event) => change({ counterparty: event.target.value })}
            />
          </label>
          <label className="books-labelled">
            <span className="books-field-label">{text.registrationNumber}</span>
            <input
              className="books-field"
              value={form.registrationNumber}
              maxLength={14}
              placeholder="T1234567890123"
              disabled={busy}
              onChange={(event) =>
                change({ registrationNumber: event.target.value })
              }
            />
          </label>
          {form.kind === "loan" ? (
            <label className="books-labelled">
              <span className="books-field-label">{text.schedule}</span>
              <input
                className="books-file"
                type="file"
                accept=".csv,text/csv"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file === undefined) change({ scheduleCsv: null });
                  else
                    void file
                      .text()
                      .then((scheduleCsv) => change({ scheduleCsv }));
                }}
              />
              <span className="books-muted">
                {schedule === null
                  ? text.scheduleHint
                  : schedule.ok
                    ? text.scheduleRows(schedule.rows.length)
                    : messages.refused.books_schedule_invalid}
              </span>
            </label>
          ) : (
            <div className="books-pair">
              <label className="books-labelled">
                <span className="books-field-label">{text.amount}</span>
                <input
                  className="books-field"
                  inputMode="numeric"
                  value={form.amount}
                  disabled={busy}
                  onChange={(event) => change({ amount: event.target.value })}
                />
              </label>
              <label className="books-labelled">
                <span className="books-field-label">{text.day}</span>
                <input
                  className="books-field"
                  type="number"
                  min={1}
                  max={31}
                  value={form.day}
                  disabled={busy}
                  onChange={(event) => change({ day: event.target.value })}
                />
              </label>
            </div>
          )}
          {banks.length > 1 ? (
            <SelectField
              className="books-labelled"
              label={text.bank}
              items={[
                { value: "", label: text.bankChoose },
                ...banks.map((bank) => ({
                  value: bank.code,
                  label: accountName(bank),
                })),
              ]}
              value={form.bank}
              onChange={(value) => change({ bank: value ?? "" })}
            />
          ) : null}
          <div className="books-pair">
            <label className="books-labelled">
              <span className="books-field-label">{text.firstMonth}</span>
              <input
                className="books-field"
                type="month"
                value={form.firstMonth}
                disabled={busy}
                onChange={(event) => change({ firstMonth: event.target.value })}
              />
            </label>
            <label className="books-labelled">
              <span className="books-field-label">{text.endMonth}</span>
              <input
                className="books-field"
                type="month"
                value={form.endMonth}
                placeholder={text.noEnd}
                disabled={busy}
                onChange={(event) => change({ endMonth: event.target.value })}
              />
            </label>
          </div>
          <label className="books-labelled">
            <span className="books-field-label">{text.contract}</span>
            <input
              className="books-file"
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={(event) =>
                change({ contract: event.target.files?.[0] ?? null })
              }
            />
          </label>
          {addState.kind === "failed" ? (
            <p className="error-text" role="alert">
              {failureText(addState.error, messages)}
            </p>
          ) : null}
        </div>
      </CenterDialog>
    </section>
  );
}
