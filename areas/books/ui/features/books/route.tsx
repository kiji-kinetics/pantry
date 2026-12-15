import React from "react";
import {
  jpChartTemplate,
  ledgerBusinessYear,
  ledgerPreviousMonth,
  type LedgerBooksForm,
} from "@kiji-kinetics/ledger-contracts";
import type { BooksSetupRequest } from "@kiji-kinetics/area-books-contract/ui/books-view";
import { BOOKS_STATEMENT_ACCOUNT } from "@kiji-kinetics/area-books-contract/ui/statements";
import {
  Button,
  type CrmColumn,
  EmptyState,
  SegmentedChoice,
  SelectField,
  SheetGrid,
  SheetHistoryButtons,
  sheetHistoryKeys,
  useLatestRead,
  useMutation,
  useSheetHistory,
} from "@kiji-kinetics/ui/index";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { PageHeadingActions } from "@kiji-kinetics/ui/page-heading-actions";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";

import { BOOKS_MESSAGES } from "./books-messages";
import { currentMonth, failureText, monthWords } from "./books-format";
import {
  blankLine,
  draftTotals,
  openingBanks,
  postableLines,
  type DraftLine,
  type LineAccount,
} from "./entry-draft";
import { LineAccountCell, LineAmountCell, RemoveLineCell } from "./line-cells";
import { readBooks, setUpBooks } from "./requests";
import { Workbook } from "./workbook";
import "./books.css";

/*
 * The Books page (Plan 110): the setup of the books, then the workbook of
 * their months. Only an admin and the owner read the books.
 */

/** The months from a year before now to two months after it. */
function monthChoices(): readonly string[] {
  const now = new Date();
  return Array.from({ length: 15 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 12 + index, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  });
}

export function BooksRoute(props: {
  readonly organisationId: string;
  readonly canRead: boolean;
  /**
   * Whether the controls that need the server show: the download of the
   * month pack (a link of the browser to the server), the post of the
   * payouts and the post of the month-end stock, which read the shop's
   * providers and stock. The demo, whose data live in the tab, has none.
   */
  readonly live: boolean;
}): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  if (!props.canRead)
    return (
      <EmptyState title={messages.page} description={messages.adminOnly} />
    );
  return <BooksPage organisationId={props.organisationId} live={props.live} />;
}

function BooksPage(props: {
  readonly organisationId: string;
  readonly live: boolean;
}) {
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
    <Workbook
      organisationId={organisationId}
      live={props.live}
      view={read.value}
      reload={books.reload}
    />
  );
}

function capitalOf(form: LedgerBooksForm): string {
  return form === "company" ? "capital_stock" : "owner_capital";
}

function openingLines(form: LedgerBooksForm): readonly DraftLine[] {
  return [blankLine(BOOKS_STATEMENT_ACCOUNT.bank), blankLine(capitalOf(form))];
}

/** The choices of the month that the business began, from the books back. */
function businessStartChoices(yearStartMonth: number, firstMonth: string) {
  const { year } = ledgerBusinessYear(
    { businessYearStartMonth: yearStartMonth, firstMonth },
    firstMonth,
  );
  // The months of the business year before the books, the latest first.
  const months: string[] = [];
  for (
    let month = ledgerPreviousMonth(firstMonth);
    month >= year;
    month = ledgerPreviousMonth(month)
  )
    months.push(month);
  return { year, months };
}

function SetupForm(props: {
  readonly organisationId: string;
  readonly reload: () => Promise<void>;
}) {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.setUp;
  const words = messages.journal;
  const [form, setForm] = React.useState<LedgerBooksForm>("company");
  const [yearStart, setYearStart] = React.useState("4");
  const [firstMonth, setFirstMonth] = React.useState(currentMonth(null));
  // Books that start inside a business year ask when the business began:
  // before the year, in a month of it, or with the books.
  const [businessStart, setBusinessStart] = React.useState("before");
  const began = businessStartChoices(Number(yearStart), firstMonth);
  const businessStartMonth =
    began.months.length === 0 || businessStart === "books"
      ? undefined
      : businessStart === "before"
        ? ledgerPreviousMonth(began.year)
        : began.months.includes(businessStart)
          ? businessStart
          : ledgerPreviousMonth(began.year);
  const [taxMethod, setTaxMethod] =
    React.useState<BooksSetupRequest["taxMethod"]>("standard");
  const history = useSheetHistory<readonly DraftLine[]>(
    openingLines("company"),
  );
  const lines = history.value;
  const chart = jpChartTemplate(form);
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
  const totals = draftTotals(lines);
  const change = (key: string, patch: Partial<DraftLine>, group?: string) =>
    history.change(
      lines.map((line) => (line.key === key ? { ...line, ...patch } : line)),
      group === undefined ? undefined : `${key}:${group}`,
    );
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (posted === null) return;
    const opening = openingBanks(posted);
    void setup.run("setup", {
      form,
      businessYearStartMonth: Number(yearStart),
      firstMonth,
      ...(businessStartMonth === undefined ? {} : { businessStartMonth }),
      taxMethod,
      openingMemo: text.openingMemo,
      ...(opening.banks.length === 0 ? {} : { banks: opening.banks }),
      openingLines: opening.lines,
    });
  };
  const columns: CrmColumn<DraftLine>[] = [
    {
      id: "account",
      label: messages.lines.account,
      // The account and the name of its bank share the cell.
      minWidth: 400,
      kind: "display",
      render: (line, index) => (
        <LineAccountCell
          row={index}
          accounts={accounts}
          line={line}
          disabled={busy}
          // A bank balance names its bank, which becomes a bank account.
          {...(line.accountCode === BOOKS_STATEMENT_ACCOUNT.bank
            ? {
                subAccountName: {
                  label: text.bank,
                  placeholder: text.bankPlaceholder,
                },
              }
            : {})}
          onChange={(patch) => change(line.key, patch)}
        />
      ),
    },
    ...(["debit", "credit"] as const).map((side): CrmColumn<DraftLine> => ({
      id: side,
      label: words[side],
      width: 160,
      align: "end",
      kind: "display",
      render: (line, index) => (
        <LineAmountCell
          row={index}
          side={side}
          label={words[side]}
          line={line}
          disabled={busy}
          onChange={(patch) => change(line.key, patch, side)}
        />
      ),
    })),
    {
      id: "remove",
      label: "",
      width: 44,
      kind: "display",
      render: (line) =>
        lines.length <= 2 ? null : (
          <RemoveLineCell
            disabled={busy}
            onRemove={() =>
              history.change(lines.filter((each) => each.key !== line.key))
            }
          />
        ),
    },
  ];
  const money = (amount: number) => formatMoneyMinor(amount, "JPY");
  return (
    <form
      className="books books-setup"
      onSubmit={submit}
      onKeyDown={sheetHistoryKeys(history, !busy)}
    >
      <PageHeadingActions>
        <SheetHistoryButtons
          canUndo={!busy && history.canUndo}
          canRedo={!busy && history.canRedo}
          onUndo={history.undo}
          onRedo={history.redo}
          canReset={!busy}
          onReset={() => history.change(openingLines(form))}
        />
      </PageHeadingActions>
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
            // The capital account of the form replaces the other one.
            history.change(
              lines.map((line) =>
                line.accountCode === capitalOf(form)
                  ? { ...line, accountCode: capitalOf(value) }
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
          onChange={(value) => setFirstMonth(value ?? currentMonth(null))}
        />
        {began.months.length === 0 ? null : (
          <SelectField
            label={text.businessStart}
            items={[
              {
                value: "before",
                label: text.businessBefore(monthWords(began.year)),
              },
              ...[...began.months].reverse().map((month) => ({
                value: month,
                label: monthWords(month),
              })),
              {
                value: "books",
                label: text.businessWithBooks(monthWords(firstMonth)),
              },
            ]}
            value={
              businessStart === "before" ||
              businessStart === "books" ||
              began.months.includes(businessStart)
                ? businessStart
                : "before"
            }
            onChange={(value) => setBusinessStart(value ?? "before")}
          />
        )}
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
      <SheetGrid
        label={text.opening}
        className="books-grid"
        rows={lines}
        rowId={(line) => line.key}
        rowLabel={(line) => line.accountCode}
        columns={columns}
        hideCalculations
      />
      <div className="books-draft-bar">
        <Button
          variant="link"
          disabled={busy}
          onClick={() => history.change([...lines, blankLine()])}
        >
          {words.addLine}
        </Button>
        <span className="books-muted" aria-live="polite">
          {words.totals(money(totals.debit), money(totals.credit))}{" "}
          {totals.debit === totals.credit
            ? totals.debit > 0
              ? words.balanced
              : null
            : words.unbalanced(money(Math.abs(totals.debit - totals.credit)))}
        </span>
      </div>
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
