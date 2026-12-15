import React from "react";
import type { LedgerOpenItem } from "@kiji-kinetics/ledger-contracts";
import {
  BOOKS_BILL_PAY_LIMIT,
  BOOKS_TRANSFER_FEE_LIMIT,
  type BooksBillPayRequest,
  type BooksPaidFrom,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  Button,
  type CrmColumn,
  readonlySheetCell,
  SegmentedChoice,
  SheetGrid,
  CenterDialog,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { Select } from "@kiji-kinetics/ui/select";

import { BOOKS_MESSAGES } from "./books-messages";
import {
  bankAccounts,
  booksToday,
  dayWords,
  failureText,
  money,
  subAccountLabel,
  type SetUpBooks,
} from "./books-format";
import { accountName } from "./entry-draft";
import { payBills, readOpenBills } from "./requests";
import { SectionBody } from "./section-body";

/*
 * The bills to pay (Plan 110 phase 3), under the trial balance of the
 * Accounts sheet: the open amount of 買掛金 of each supplier, from the open
 * items of the books, and each open bill with its date and amount. **Pay**
 * on a bill, or **Pay all** on a supplier, opens a dialog with the date,
 * where the money came from and a transfer fee from a bank; it posts one
 * entry that clears each bill. The demo shows the lists with no control
 * that writes.
 */

const PAY = "pay";
const SOURCES = ["drawer", "safe", "bank"] as const;
type Source = (typeof SOURCES)[number];

type Supplier = Readonly<{
  subAccountCode: string;
  name: string;
  bills: readonly LedgerOpenItem[];
  open: number;
}>;

/**
 * The keys of the cells for the other people (Plan 111): a supplier by its
 * sub-account of 買掛金, a bill by its entry and line. A key carries no
 * name, memo or amount.
 */
const supplierKey = (row: Supplier) => `bill-supplier:${row.subAccountCode}`;
const billKey = (row: Readonly<{ bill: LedgerOpenItem }>) =>
  `bill:${row.bill.entryId}:${row.bill.lineNo}`;

/** A cell whose key names its row and its column. */
type KeyedCell<Row> = (
  row: Row,
  index: number,
  column: string,
  label: string,
  content: React.ReactNode,
  align?: "start" | "end",
) => React.ReactNode;

const keyedCell =
  <Row,>(keyOf: (row: Row) => string): KeyedCell<Row> =>
  (row, index, column, label, content, align) =>
    readonlySheetCell(
      index,
      column,
      label,
      content,
      align,
      `${keyOf(row)}:${column}`,
    );
const supplierCell = keyedCell(supplierKey);
const billCell = keyedCell(billKey);

type Paying = Readonly<{
  supplier: Supplier;
  bills: readonly LedgerOpenItem[];
}>;

type Form = Readonly<{
  bookDate: string;
  source: Source;
  bankCode: string | null;
  fee: string;
}>;

const WHOLE = /^[0-9]{1,5}$/u;

/** The open bills of each supplier, the oldest first; a supplier by name. */
function suppliersOf(
  view: SetUpBooks,
  items: readonly LedgerOpenItem[],
): Supplier[] {
  const groups = new Map<string, LedgerOpenItem[]>();
  for (const item of items)
    if (item.side === "credit" && item.subAccountCode !== null)
      groups.set(item.subAccountCode, [
        ...(groups.get(item.subAccountCode) ?? []),
        item,
      ]);
  return [...groups]
    .map(([subAccountCode, bills]) => ({
      subAccountCode,
      name:
        bills.find((bill) => bill.counterparty !== "")?.counterparty ??
        subAccountLabel(view.accounts, "accounts_payable", subAccountCode),
      bills,
      open: bills.reduce((sum, bill) => sum + bill.openAmount, 0),
    }))
    .sort((first, second) => first.name.localeCompare(second.name));
}

/** The request of the form, or null while a field is missing or wrong. */
function requestOf(
  paying: Paying,
  form: Form,
  banks: readonly string[],
): BooksBillPayRequest | null {
  const fee = form.source === "bank" ? form.fee.trim() || "0" : "0";
  if (form.bookDate === "" || !WHOLE.test(fee)) return null;
  if (Number(fee) > BOOKS_TRANSFER_FEE_LIMIT) return null;
  if (form.source === "bank" && banks.length > 1 && form.bankCode === null)
    return null;
  const paidFrom: BooksPaidFrom =
    form.source === "bank"
      ? form.bankCode === null
        ? { kind: "bank" }
        : { kind: "bank", subAccountCode: form.bankCode }
      : { kind: form.source };
  return {
    bookDate: form.bookDate,
    subAccountCode: paying.supplier.subAccountCode,
    bills: paying.bills.map((bill) => ({
      entryId: bill.entryId,
      lineNo: bill.lineNo,
    })),
    paidFrom,
    fee: Number(fee),
  };
}

export function OpenBills(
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
  const text = messages.openBills;
  const [paidCount, setPaidCount] = React.useState(0);
  const reader = React.useCallback(
    (signal: AbortSignal) => readOpenBills(organisationId, signal),
    [organisationId],
  );
  const list = useLatestRead(reader, { reloadOn: props.changes + paidCount });
  const [paying, setPaying] = React.useState<Paying | null>(null);
  const [form, setForm] = React.useState<Form>({
    bookDate: booksToday(view.timeZone),
    source: "bank",
    bankCode: null,
    fee: "",
  });
  const [notice, setNotice] = React.useState<string | null>(null);
  const write = useMutation((request: BooksBillPayRequest, key: string) =>
    payBills(organisationId, request, key),
  );
  const payState = write.state(PAY);
  const busy = payState.kind === "running";
  const banks = bankAccounts(view);
  const bankItems = banks.map((bank) => ({
    value: bank.code,
    label: accountName(bank),
  }));
  const suppliers =
    list.read.kind === "ready" ? suppliersOf(view, list.read.value.items) : [];
  const bills = suppliers.flatMap((supplier) =>
    supplier.bills.map((bill) => ({ supplier, bill })),
  );
  const request =
    paying === null
      ? null
      : requestOf(
          paying,
          form,
          banks.map((bank) => bank.code),
        );
  const open = (next: Paying) => {
    write.reset(PAY);
    setNotice(null);
    setForm({
      bookDate: booksToday(view.timeZone),
      source: banks.length > 0 ? "bank" : "drawer",
      bankCode: banks.length === 1 ? banks[0]!.code : null,
      fee: "",
    });
    setPaying(next);
  };
  const payButton = (label: string, aria: string, next: Paying) => (
    <Button
      variant="link"
      disabled={busy}
      aria-label={aria}
      onClick={() => open(next)}
    >
      {label}
    </Button>
  );
  // The column of Pay shows only with the controls that write (not in the
  // demo), so a page with no control has no empty column.
  const payColumn = <Row,>(
    cell: KeyedCell<Row>,
    width: number,
    label: string,
    button: (row: Row) => React.ReactNode,
  ): CrmColumn<Row>[] =>
    props.live
      ? [
          {
            id: "pay",
            label: "",
            width,
            kind: "display",
            render: (row, index) => cell(row, index, "pay", label, button(row)),
          },
        ]
      : [];

  const supplierColumns: CrmColumn<Supplier>[] = [
    {
      id: "supplier",
      label: text.supplier,
      minWidth: 220,
      kind: "display",
      render: (row, index) =>
        supplierCell(row, index, "supplier", text.supplier, row.name),
    },
    {
      id: "bills",
      label: text.bills,
      width: 110,
      kind: "display",
      align: "end",
      render: (row, index) =>
        supplierCell(
          row,
          index,
          "bills",
          text.bills,
          text.billCount(row.bills.length),
          "end",
        ),
    },
    {
      id: "open",
      label: text.open,
      width: 150,
      kind: "display",
      align: "end",
      render: (row, index) =>
        supplierCell(
          row,
          index,
          "open",
          text.open,
          money(view, row.open),
          "end",
        ),
    },
    // One payment pays at most BOOKS_BILL_PAY_LIMIT bills, the oldest; the
    // dialog counts and sums only those.
    ...payColumn<Supplier>(supplierCell, 130, text.payAll, (row) =>
      payButton(text.payAll, text.payOf(row.name), {
        supplier: row,
        bills: row.bills.slice(0, BOOKS_BILL_PAY_LIMIT),
      }),
    ),
  ];
  type BillRow = (typeof bills)[number];
  const billColumns: CrmColumn<BillRow>[] = [
    {
      id: "date",
      label: text.date,
      width: 110,
      kind: "display",
      render: (row, index) =>
        billCell(row, index, "date", text.date, dayWords(row.bill.bookDate)),
    },
    {
      id: "supplier",
      label: text.supplier,
      minWidth: 180,
      kind: "display",
      render: (row, index) =>
        billCell(row, index, "supplier", text.supplier, row.supplier.name),
    },
    {
      id: "memo",
      label: text.memo,
      minWidth: 160,
      kind: "display",
      render: (row, index) =>
        billCell(row, index, "memo", text.memo, row.bill.memo),
    },
    {
      id: "amount",
      label: text.amount,
      width: 140,
      kind: "display",
      align: "end",
      render: (row, index) =>
        billCell(
          row,
          index,
          "amount",
          text.amount,
          money(view, row.bill.amount),
          "end",
        ),
    },
    {
      id: "open",
      label: text.open,
      width: 140,
      kind: "display",
      align: "end",
      render: (row, index) =>
        billCell(
          row,
          index,
          "open",
          text.open,
          money(view, row.bill.openAmount),
          "end",
        ),
    },
    ...payColumn<BillRow>(billCell, 100, text.pay, (row) =>
      payButton(text.pay, text.payOf(row.supplier.name), {
        supplier: row.supplier,
        bills: [row.bill],
      }),
    ),
  ];
  const total =
    paying === null
      ? 0
      : paying.bills.reduce((sum, bill) => sum + bill.openAmount, 0);

  return (
    <section className="books-sheet books-subsection" aria-label={text.title}>
      <div className="books-sheet-tools">
        <span className="books-sheet-name">{text.title}</span>
        <p className="books-muted">{text.detail}</p>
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
            rows={suppliers}
            rowId={supplierKey}
            rowLabel={(row) => row.name}
            columns={supplierColumns}
            hideCalculations
            emptyTitle={text.empty}
          />
        </div>
        {bills.length === 0 ? null : (
          <div className="books-grid-frame">
            <SheetGrid
              label={text.bills}
              className="books-grid"
              rows={bills}
              rowId={billKey}
              rowLabel={(row) =>
                `${row.supplier.name} ${dayWords(row.bill.bookDate)}`
              }
              columns={billColumns}
              hideCalculations
            />
          </div>
        )}
        {list.read.kind === "ready" && list.read.value.truncated ? (
          <p className="books-muted">{text.truncated}</p>
        ) : null}
      </SectionBody>
      <CenterDialog
        open={paying !== null}
        title={text.drawerTitle}
        close={() => setPaying(null)}
        footer={
          <div className="books-band-actions">
            <Button variant="secondary" onClick={() => setPaying(null)}>
              {text.cancel}
            </Button>
            <Button
              variant="primary"
              disabled={request === null || busy}
              onClick={() => {
                if (request === null) return;
                void write.run(PAY, request).then((outcome) => {
                  if (outcome.kind !== "done") return;
                  setPaying(null);
                  setNotice(text.paid);
                  setPaidCount((count) => count + 1);
                });
              }}
            >
              {busy ? text.saving : text.confirm}
            </Button>
          </div>
        }
      >
        {paying === null ? null : (
          <div className="side-drawer-body books-fixed-form">
            <p>
              <b>{paying.supplier.name}</b> ·{" "}
              {text.paying(paying.bills.length, money(view, total))}
            </p>
            {paying.supplier.bills.length > paying.bills.length &&
            paying.bills.length === BOOKS_BILL_PAY_LIMIT ? (
              <p className="books-muted">
                {text.payingOldest(
                  BOOKS_BILL_PAY_LIMIT,
                  paying.supplier.bills.length - paying.bills.length,
                )}
              </p>
            ) : null}
            <label className="books-labelled">
              <span className="books-field-label">{text.paidOn}</span>
              <input
                className="books-field"
                type="date"
                value={form.bookDate}
                disabled={busy}
                onChange={(event) =>
                  setForm({ ...form, bookDate: event.target.value })
                }
              />
            </label>
            <SegmentedChoice
              label={text.paidFrom}
              options={SOURCES.filter(
                (source) => source !== "bank" || banks.length > 0,
              ).map((source) => ({ value: source, label: text.from[source] }))}
              value={form.source}
              disabled={busy}
              onChange={(source) => setForm({ ...form, source })}
            />
            {form.source === "bank" && banks.length > 1 ? (
              <label className="books-labelled">
                <span className="books-field-label">{text.bank}</span>
                <Select.Root
                  items={bankItems}
                  value={form.bankCode}
                  onValueChange={(bankCode) => setForm({ ...form, bankCode })}
                >
                  <Select.Trigger aria-label={text.bank}>
                    <Select.Value />
                  </Select.Trigger>
                  <Select.ItemsPopup items={bankItems} />
                </Select.Root>
              </label>
            ) : null}
            {form.source === "bank" ? (
              <label className="books-labelled">
                <span className="books-field-label">{text.fee}</span>
                <input
                  className="books-field"
                  inputMode="numeric"
                  value={form.fee}
                  placeholder="0"
                  disabled={busy}
                  onChange={(event) =>
                    setForm({ ...form, fee: event.target.value })
                  }
                />
                <span className="books-muted">{text.feeHint}</span>
              </label>
            ) : null}
            <p className="books-muted">
              {text.total(
                money(view, total + (request === null ? 0 : request.fee)),
              )}
            </p>
            {payState.kind === "failed" ? (
              <p className="error-text" role="alert">
                {failureText(payState.error, messages)}
              </p>
            ) : null}
          </div>
        )}
      </CenterDialog>
    </section>
  );
}
