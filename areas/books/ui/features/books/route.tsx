import React from "react";
import {
  jpChartTemplate,
  type LedgerAccount,
  type LedgerBooksForm,
  type LedgerAccountLedger,
  type LedgerEntry,
  type LedgerPeriod,
  type LedgerTrialBalance,
  ledgerEntryStatus,
} from "@kiji-kinetics/ledger-contracts";
import { isRecord } from "@kiji-kinetics/std";
import type {
  BooksManualEntryRequest,
  BooksSetupRequest,
  BooksView,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  ControlApiError,
  refusalMessage,
} from "@kiji-kinetics/control/portal/control-client";
import {
  Button,
  CrmTable,
  type CrmColumn,
  EmptyState,
  SegmentedChoice,
  SelectField,
  SideDrawer,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { PageHeadingActions } from "@kiji-kinetics/ui/page-heading-actions";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";

import { BOOKS_MESSAGES, type BooksText } from "./books-messages";
import {
  LinesEditor,
  accountName,
  newLine,
  postableLines,
  type DraftLine,
  type LineAccount,
} from "./lines-editor";
import {
  postManualEntry,
  readAccountLedger,
  readBooks,
  readBooksMonth,
  reverseEntry,
  setUpBooks,
} from "./requests";
import "./books.css";

/*
 * The Books page (Plan 110): one list of the months of the books. A month
 * opens a drawer with its trial balance and its entries; an account of the
 * trial balance opens its ledger in the same drawer. Only an admin and the
 * owner read the books.
 */

type SetUpBooks = Extract<BooksView, { state: "set_up" }>;

function monthWords(month: string): string {
  const [year = 0, number = 1] = month.split("-").map(Number);
  return new Date(year, number - 1, 1).toLocaleDateString(portalLocale(), {
    year: "numeric",
    month: "long",
  });
}

function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** The months from a year before now to two months after it. */
function monthChoices(): readonly string[] {
  const now = new Date();
  return Array.from({ length: 15 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 12 + index, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  });
}

function failureText(error: unknown, messages: BooksText): string {
  if (error instanceof ControlApiError && error.status === 403)
    return messages.adminOnly;
  if (error instanceof ControlApiError && error.status === 503)
    return messages.unavailable;
  const code =
    error instanceof ControlApiError && isRecord(error.details)
      ? error.details.error
      : undefined;
  if (typeof code === "string" && Object.hasOwn(messages.refused, code))
    return messages.refused[code as keyof BooksText["refused"]];
  return refusalMessage(error) ?? messages.failed;
}

export function BooksRoute(props: {
  readonly organisationId: string;
  readonly canRead: boolean;
}): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  if (!props.canRead)
    return (
      <EmptyState title={messages.page} description={messages.adminOnly} />
    );
  return <BooksPage organisationId={props.organisationId} />;
}

function BooksPage(props: { readonly organisationId: string }) {
  const { organisationId } = props;
  const messages = useMessages(BOOKS_MESSAGES);
  const reader = React.useCallback(
    (signal: AbortSignal) => readBooks(organisationId, signal),
    [organisationId],
  );
  const books = useLatestRead(reader);
  const read = books.read;
  if (read.kind === "loading") return <PageSkeleton label={messages.loading} />;
  if (read.kind === "failed")
    return (
      <RecoverableError
        message={failureText(read.error, messages)}
        action={
          <Button onClick={() => void books.retry()}>{messages.retry}</Button>
        }
      />
    );
  return read.value.state === "not_set_up" ? (
    <SetupForm organisationId={organisationId} reload={books.reload} />
  ) : (
    <MonthList
      organisationId={organisationId}
      view={read.value}
      reload={books.reload}
    />
  );
}

function SetupForm(props: {
  readonly organisationId: string;
  readonly reload: () => Promise<void>;
}) {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.setUp;
  const [form, setForm] = React.useState<LedgerBooksForm>("company");
  const [yearStart, setYearStart] = React.useState("4");
  const [firstMonth, setFirstMonth] = React.useState(currentMonth());
  const [taxMethod, setTaxMethod] =
    React.useState<BooksSetupRequest["taxMethod"]>("standard");
  const chart = jpChartTemplate(form);
  const capital = form === "company" ? "capital_stock" : "owner_capital";
  const [lines, setLines] = React.useState<readonly DraftLine[]>([
    newLine("ordinary_deposits", "debit"),
    newLine(capital, "credit"),
  ]);
  const accounts: LineAccount[] = chart.accounts
    .filter(
      (account) =>
        account.kind === "asset" ||
        account.kind === "liability" ||
        account.kind === "equity",
    )
    .map((account) => ({
      code: account.code,
      nameJa: account.nameJa,
      nameEn: account.nameEn,
      subAccounts: chart.subAccounts.filter(
        (sub) => sub.accountCode === account.code,
      ),
    }));
  const setup = useMutation(
    (request: BooksSetupRequest, idempotencyKey: string) =>
      setUpBooks(props.organisationId, request, idempotencyKey),
    () => props.reload(),
  );
  const state = setup.state("setup");
  const busy = state.kind === "running";
  const posted = postableLines(lines);
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (posted === null) return;
    void setup.run("setup", {
      form,
      businessYearStartMonth: Number(yearStart),
      firstMonth,
      taxMethod,
      openingMemo: text.openingMemo,
      openingLines: posted,
    });
  };
  return (
    <form className="books books-setup" onSubmit={submit}>
      <h2>{text.title}</h2>
      <p className="books-muted">{text.detail}</p>
      <div className="books-fields">
        <SegmentedChoice
          label={text.form}
          options={[
            { value: "company", label: text.company },
            { value: "sole_proprietor", label: text.soleProprietor },
          ]}
          value={form}
          disabled={busy}
          onChange={(value) => {
            setForm(value);
            setLines((current) =>
              current.map((line) =>
                line.accountCode === "capital_stock" ||
                line.accountCode === "owner_capital"
                  ? {
                      ...line,
                      accountCode:
                        value === "company" ? "capital_stock" : "owner_capital",
                    }
                  : line,
              ),
            );
          }}
        />
        <SelectField
          label={text.yearStart}
          items={Array.from({ length: 12 }, (_, index) => ({
            value: String(index + 1),
            label: new Date(2026, index, 1).toLocaleDateString(portalLocale(), {
              month: "long",
            }),
          }))}
          value={yearStart}
          onChange={(value) => setYearStart(value ?? "4")}
        />
        <SelectField
          label={text.firstMonth}
          items={monthChoices().map((month) => ({
            value: month,
            label: monthWords(month),
          }))}
          value={firstMonth}
          onChange={(value) => setFirstMonth(value ?? currentMonth())}
        />
        <SelectField
          label={text.taxMethod}
          items={[
            { value: "standard", label: text.standard },
            { value: "simplified", label: text.simplified },
            { value: "exempt", label: text.exempt },
          ]}
          value={taxMethod}
          onChange={(value) =>
            setTaxMethod(
              value === "simplified" || value === "exempt" ? value : "standard",
            )
          }
        />
      </div>
      <h3>{text.opening}</h3>
      <LinesEditor
        accounts={accounts}
        lines={lines}
        currency="JPY"
        amountLabel={text.balance}
        disabled={busy}
        onChange={setLines}
      />
      {state.kind === "failed" ? (
        <p className="error-text" role="alert">
          {failureText(state.error, messages)}
        </p>
      ) : null}
      <div>
        <Button
          variant="primary"
          type="submit"
          disabled={busy || posted === null}
        >
          {busy ? text.submitting : text.submit}
        </Button>
      </div>
    </form>
  );
}

function MonthList(props: {
  readonly organisationId: string;
  readonly view: SetUpBooks;
  readonly reload: () => Promise<void>;
}) {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.months;
  const [openMonth, setOpenMonth] = React.useState<string | null>(null);
  const [writing, setWriting] = React.useState(false);
  const [changes, setChanges] = React.useState(0);
  const changed = () => {
    setChanges((count) => count + 1);
    void props.reload();
  };
  const stateWords: Record<LedgerPeriod["state"], string> = {
    open: text.open,
    closing: text.closing,
    closed: text.closed,
  };
  return (
    <section className="books" aria-label={messages.page}>
      <PageHeadingActions>
        <Button variant="primary" onClick={() => setWriting(true)}>
          {messages.manual.open}
        </Button>
      </PageHeadingActions>
      <CrmTable
        label={text.label}
        rows={props.view.periods}
        rowId={(period) => period.month}
        rowLabel={(period) => monthWords(period.month)}
        onRowClick={(period) => setOpenMonth(period.month)}
        hideCalculations
        columns={[
          {
            id: "month",
            label: text.month,
            kind: "text",
            value: (period) => period.month,
            render: (period) => monthWords(period.month),
          },
          {
            id: "state",
            label: text.state,
            kind: "text",
            value: (period) => stateWords[period.state],
            render: (period) => stateWords[period.state],
          },
          {
            id: "entries",
            label: text.entries,
            kind: "number",
            align: "end",
            value: (period) => period.entryCount,
            render: (period) => period.entryCount,
          },
        ]}
      />
      <MonthDrawer
        organisationId={props.organisationId}
        view={props.view}
        month={openMonth}
        changes={changes}
        changed={changed}
        close={() => setOpenMonth(null)}
      />
      <ManualEntryDrawer
        organisationId={props.organisationId}
        view={props.view}
        open={writing}
        close={() => setWriting(false)}
        posted={(entry) => {
          setWriting(false);
          changed();
          setOpenMonth(entry.period);
        }}
      />
    </section>
  );
}

function money(view: SetUpBooks, amount: number): string {
  return formatMoneyMinor(amount, view.books.currency);
}

type TrialRow = LedgerTrialBalance["rows"][number];
type LedgerRow = LedgerAccountLedger["rows"][number] & { index: number };

/** A column of amounts in the shared table; an empty cell has no amount. */
function moneyColumn<Row>(
  view: SetUpBooks,
  id: string,
  label: string,
  amount: (row: Row) => number | null,
  width = 138,
): CrmColumn<Row> {
  return {
    id,
    label,
    width,
    kind: "number",
    align: "end",
    value: amount,
    render: (row) => {
      const value = amount(row);
      return value === null ? "" : money(view, value);
    },
  };
}

function otherAccounts(view: SetUpBooks, codes: readonly string[]): string {
  return codes.map((code) => accountLabel(view, code)).join(", ");
}

function accountLabel(view: SetUpBooks, code: string): string {
  const account = view.accounts.find((each) => each.code === code);
  return account === undefined ? code : accountName(account);
}

function MonthDrawer(props: {
  readonly organisationId: string;
  readonly view: SetUpBooks;
  readonly month: string | null;
  readonly changes: number;
  readonly changed: () => void;
  readonly close: () => void;
}) {
  const messages = useMessages(BOOKS_MESSAGES);
  const [account, setAccount] = React.useState<string | null>(null);
  React.useEffect(() => setAccount(null), [props.month]);
  return (
    <SideDrawer
      open={props.month !== null}
      title={props.month === null ? messages.page : monthWords(props.month)}
      close={props.close}
      className="books-drawer"
    >
      {props.month === null ? null : account === null ? (
        <MonthDetail
          organisationId={props.organisationId}
          view={props.view}
          month={props.month}
          changes={props.changes}
          changed={props.changed}
          openAccount={setAccount}
        />
      ) : (
        <AccountLedger
          organisationId={props.organisationId}
          view={props.view}
          month={props.month}
          accountCode={account}
          back={() => setAccount(null)}
        />
      )}
    </SideDrawer>
  );
}

function MonthDetail(props: {
  readonly organisationId: string;
  readonly view: SetUpBooks;
  readonly month: string;
  readonly changes: number;
  readonly changed: () => void;
  readonly openAccount: (code: string) => void;
}) {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.month;
  const { organisationId, month, view } = props;
  const reader = React.useCallback(
    (signal: AbortSignal) => readBooksMonth(organisationId, month, signal),
    [organisationId, month],
  );
  const detail = useLatestRead(reader, { reloadOn: props.changes });
  const read = detail.read;
  if (read.kind === "loading") return <PageSkeleton label={messages.loading} />;
  if (read.kind === "failed")
    return (
      <RecoverableError
        message={failureText(read.error, messages)}
        action={
          <Button onClick={() => void detail.retry()}>{messages.retry}</Button>
        }
      />
    );
  const { trialBalance, entries } = read.value;
  return (
    <div className="side-drawer-body books-detail">
      <h3>{text.trialBalance}</h3>
      <CrmTable
        label={text.trialBalance}
        rows={trialBalance.rows}
        rowId={(row) => row.accountCode}
        rowLabel={(row) => text.openLedger(accountLabel(view, row.accountCode))}
        onRowClick={(row) => props.openAccount(row.accountCode)}
        hideCalculations
        columns={[
          {
            id: "account",
            label: text.account,
            width: 148,
            kind: "text",
            value: (row) => accountLabel(view, row.accountCode),
            render: (row) => accountLabel(view, row.accountCode),
          },
          moneyColumn<TrialRow>(
            view,
            "opening",
            text.opening,
            (row) => row.opening,
          ),
          moneyColumn<TrialRow>(view, "debit", text.debit, (row) => row.debit),
          moneyColumn<TrialRow>(
            view,
            "credit",
            text.credit,
            (row) => row.credit,
          ),
          moneyColumn<TrialRow>(
            view,
            "closing",
            text.closing,
            (row) => row.closing,
          ),
        ]}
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
      <h3>{text.entries}</h3>
      {entries.length === 0 ? (
        <p className="books-muted">{text.noEntries}</p>
      ) : (
        <ol className="books-entries">
          {[...entries].reverse().map((entry) => (
            <EntryRow
              key={entry.entryId}
              organisationId={organisationId}
              view={view}
              entry={entry}
              changed={props.changed}
            />
          ))}
        </ol>
      )}
    </div>
  );
}

function EntryRow(props: {
  readonly organisationId: string;
  readonly view: SetUpBooks;
  readonly entry: LedgerEntry;
  readonly changed: () => void;
}) {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.entry;
  const { entry, view } = props;
  const [asking, setAsking] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const reverse = useMutation(
    (memo: string, idempotencyKey: string) =>
      reverseEntry(props.organisationId, entry.entryId, memo, idempotencyKey),
    () => props.changed(),
  );
  const state = reverse.state("reverse");
  const busy = state.kind === "running";
  const status = ledgerEntryStatus(entry);
  const tag =
    status === "reversal"
      ? text.reversal
      : status !== "live"
        ? text.reversed
        : entry.replacesEntryId !== null
          ? text.replacement
          : null;
  const mayReverse = status === "live";
  return (
    <li className="books-entry">
      <div className="books-entry-head">
        <span>{entry.bookDate}</span>
        <span className="books-entry-memo">{entry.memo}</span>
        {tag === null ? null : <span className="books-tag">{tag}</span>}
        {mayReverse && !asking ? (
          <Button variant="link" onClick={() => setAsking(true)}>
            {text.reverse}
          </Button>
        ) : null}
      </div>
      <table className="books-table books-lines-table">
        <tbody>
          {entry.lines.map((line) => (
            <tr key={line.lineNo}>
              <td>
                {accountLabel(view, line.accountCode)}
                {line.subAccountCode === null
                  ? ""
                  : ` · ${subAccountLabel(view.accounts, line.accountCode, line.subAccountCode)}`}
              </td>
              <td className="books-number">
                {line.side === "debit" ? money(view, line.amount) : ""}
              </td>
              <td className="books-number">
                {line.side === "credit" ? money(view, line.amount) : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {asking ? (
        <form
          className="books-reverse"
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim() === "") return;
            void reverse.run("reverse", reason.trim()).then((outcome) => {
              if (outcome.kind === "done") setAsking(false);
            });
          }}
        >
          <label>
            {text.reason}
            <input
              value={reason}
              maxLength={200}
              disabled={busy}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <p className="books-muted">{text.consequence}</p>
          {state.kind === "failed" ? (
            <p className="error-text" role="alert">
              {failureText(state.error, messages)}
            </p>
          ) : null}
          <div className="books-actions">
            <Button
              variant="danger"
              type="submit"
              disabled={busy || reason.trim() === ""}
            >
              {busy ? text.reversing : text.confirm}
            </Button>
            <Button disabled={busy} onClick={() => setAsking(false)}>
              {text.cancel}
            </Button>
          </div>
        </form>
      ) : null}
    </li>
  );
}

function subAccountLabel(
  accounts: readonly LedgerAccount[],
  accountCode: string,
  code: string,
): string {
  const sub = accounts
    .find((each) => each.code === accountCode)
    ?.subAccounts.find((each) => each.code === code);
  return sub === undefined ? code : accountName(sub);
}

function AccountLedger(props: {
  readonly organisationId: string;
  readonly view: SetUpBooks;
  readonly month: string;
  readonly accountCode: string;
  readonly back: () => void;
}) {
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
  const name = accountLabel(view, accountCode);
  return (
    <div className="side-drawer-body books-detail">
      <div>
        <Button variant="link" onClick={props.back}>
          {text.back}
        </Button>
      </div>
      <h3>{text.title(name)}</h3>
      {read.kind === "loading" ? (
        <PageSkeleton label={messages.loading} />
      ) : read.kind === "failed" ? (
        <RecoverableError
          message={failureText(read.error, messages)}
          action={
            <Button onClick={() => void ledger.retry()}>
              {messages.retry}
            </Button>
          }
        />
      ) : (
        <CrmTable
          label={text.title(name)}
          rows={read.value.rows.map((row, index) => ({ ...row, index }))}
          rowId={(row) => `${row.entryId}:${row.index}`}
          rowLabel={(row) => `${row.bookDate} ${row.memo}`}
          hideCalculations
          columns={[
            {
              id: "date",
              label: text.date,
              width: 116,
              kind: "text",
              value: (row) => row.bookDate,
              render: (row) => row.bookDate,
            },
            {
              id: "memo",
              label: text.memo,
              width: 160,
              kind: "text",
              value: (row) => row.memo,
              // The other accounts of the entry go under its memo.
              render: (row) => (
                <span className="books-ledger-memo">
                  <span>{row.memo}</span>
                  <span className="books-muted">
                    {otherAccounts(view, row.counterAccountCodes)}
                  </span>
                </span>
              ),
            },
            moneyColumn<LedgerRow>(
              view,
              "debit",
              messages.month.debit,
              (row) => (row.side === "debit" ? row.amount : null),
            ),
            moneyColumn<LedgerRow>(
              view,
              "credit",
              messages.month.credit,
              (row) => (row.side === "credit" ? row.amount : null),
            ),
            moneyColumn<LedgerRow>(
              view,
              "balance",
              text.balance,
              (row) => row.balance,
            ),
          ]}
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
      )}
    </div>
  );
}

function ManualEntryDrawer(props: {
  readonly organisationId: string;
  readonly view: SetUpBooks;
  readonly open: boolean;
  readonly close: () => void;
  readonly posted: (entry: LedgerEntry) => void;
}) {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.manual;
  const formId = React.useId();
  const today = new Date();
  const [bookDate, setBookDate] = React.useState(
    `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`,
  );
  const [memo, setMemo] = React.useState("");
  const [lines, setLines] = React.useState<readonly DraftLine[]>(() => [
    newLine("", "debit"),
    newLine("", "credit"),
  ]);
  const post = useMutation(
    (request: BooksManualEntryRequest, idempotencyKey: string) =>
      postManualEntry(props.organisationId, request, idempotencyKey),
  );
  const state = post.state("entry");
  const busy = state.kind === "running";
  const postable = postableLines(lines);
  const ready = postable !== null && memo.trim() !== "";
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (postable === null || memo.trim() === "") return;
    void post
      .run("entry", { bookDate, memo: memo.trim(), lines: postable })
      .then((outcome) => {
        if (outcome.kind !== "done") return;
        setMemo("");
        setLines([newLine("", "debit"), newLine("", "credit")]);
        props.posted(outcome.value);
      });
  };
  const accounts: LineAccount[] = props.view.accounts.map((account) => ({
    code: account.code,
    nameJa: account.nameJa,
    nameEn: account.nameEn,
    subAccounts: account.subAccounts,
  }));
  return (
    <SideDrawer
      open={props.open}
      title={text.title}
      close={props.close}
      className="books-drawer"
      footer={
        <Button
          variant="primary"
          type="submit"
          form={formId}
          disabled={busy || !ready}
        >
          {busy ? text.posting : text.submit}
        </Button>
      }
    >
      <form
        id={formId}
        className="side-drawer-body books-detail"
        onSubmit={submit}
      >
        <div className="books-fields">
          <label>
            {text.date}
            <input
              type="date"
              value={bookDate}
              disabled={busy}
              onChange={(event) => setBookDate(event.target.value)}
            />
          </label>
          <label className="books-memo">
            {text.memo}
            <input
              value={memo}
              maxLength={200}
              disabled={busy}
              onChange={(event) => setMemo(event.target.value)}
            />
          </label>
        </div>
        <LinesEditor
          accounts={accounts}
          lines={lines}
          currency={props.view.books.currency}
          disabled={busy}
          onChange={setLines}
        />
        {state.kind === "failed" ? (
          <p className="error-text" role="alert">
            {failureText(state.error, messages)}
          </p>
        ) : null}
      </form>
    </SideDrawer>
  );
}
