import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type {
  LedgerEntry,
  LedgerPeriod,
} from "@kiji-kinetics/ledger-contracts";
import type {
  BooksCorrectionRequest,
  BooksManualEntryRequest,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  Button,
  Select,
  SheetHistoryButtons,
  sheetHistoryKeys,
  useLatestRead,
  useMutation,
  useSheetHistory,
  ViewTabs,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { PageHeadingActions } from "@kiji-kinetics/ui/page-heading-actions";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";

import { AccountsSheet } from "./accounts-sheet";
import { BOOKS_MESSAGES } from "./books-messages";
import {
  currentMonth,
  failureText,
  monthWords,
  type SetUpBooks,
} from "./books-format";
import {
  correctionDraft,
  defaultBookDate,
  newEntryDraft,
  readyEntry,
  type EntryDraft,
} from "./entry-draft";
import { JournalSheet, type ReverseDraft } from "./journal-sheet";
import {
  correctEntry,
  postManualEntry,
  readBooksMonth,
  reverseEntry,
} from "./requests";

/*
 * The Books workbook (Plan 110): one full page for a month of the books, with
 * a month switch and two sheets, the Journal and the Accounts. A new entry
 * and a correction are rows of the journal. Undo, redo and "Back to default"
 * cover the changes that are not saved; a save clears them.
 */

type Sheet = "journal" | "accounts";

/** A change of the books that the workbook sends. */
type BooksChange =
  | Readonly<{ kind: "post"; request: BooksManualEntryRequest }>
  | Readonly<{
      kind: "correct";
      entryId: string;
      request: BooksCorrectionRequest;
    }>
  | Readonly<{ kind: "reverse"; entryId: string; memo: string }>;

const CHANGE = "change";

/** The months of the books, the newest first, with the month of today. */
function monthsOf(periods: readonly LedgerPeriod[]): string[] {
  return [...new Set([...periods.map((period) => period.month)])]
    .sort()
    .reverse();
}

export function Workbook(
  props: Readonly<{
    organisationId: string;
    view: SetUpBooks;
    reload: () => Promise<void>;
  }>,
): React.ReactNode {
  const { organisationId, view } = props;
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.workbook;
  const months = monthsOf(view.periods);
  const [month, setMonth] = React.useState(() =>
    months.includes(currentMonth())
      ? currentMonth()
      : (months[0] ?? currentMonth()),
  );
  const [sheet, setSheet] = React.useState<Sheet>("journal");
  const [account, setAccount] = React.useState<string | null>(null);
  const history = useSheetHistory<EntryDraft | null>(null);
  const draft = history.value;
  const [reversing, setReversing] = React.useState<ReverseDraft | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [changes, setChanges] = React.useState(0);

  const reader = React.useCallback(
    (signal: AbortSignal) => readBooksMonth(organisationId, month, signal),
    [organisationId, month],
  );
  const monthRead = useLatestRead(reader, { reloadOn: changes });
  const write = useMutation((change: BooksChange, idempotencyKey: string) => {
    switch (change.kind) {
      case "post":
        return postManualEntry(organisationId, change.request, idempotencyKey);
      case "correct":
        return correctEntry(
          organisationId,
          change.entryId,
          change.request,
          idempotencyKey,
        );
      case "reverse":
        return reverseEntry(
          organisationId,
          change.entryId,
          change.memo,
          idempotencyKey,
        );
    }
  });
  const state = write.state(CHANGE);
  const busy = state.kind === "running";
  const error =
    state.kind === "failed" ? failureText(state.error, messages) : null;

  const send = (change: BooksChange, done: string) => {
    void write.run(CHANGE, change).then((outcome) => {
      if (outcome.kind !== "done") return;
      history.start(null);
      setReversing(null);
      setNotice(done);
      setChanges((count) => count + 1);
      void props.reload();
      if (outcome.value.period !== month) setMonth(outcome.value.period);
    });
  };
  const openDraft = (next: EntryDraft | null) => {
    write.reset(CHANGE);
    setNotice(null);
    setReversing(null);
    history.change(next);
  };
  const entries: readonly LedgerEntry[] =
    monthRead.read.kind === "ready" ? monthRead.read.value.entries : [];
  const backToDefault = () => {
    if (draft === null) return;
    const entry = entries.find((each) => each.entryId === draft.entryId);
    history.change(
      draft.entryId === null
        ? newEntryDraft(draft.bookDate)
        : entry === undefined
          ? null
          : correctionDraft(entry),
    );
  };
  const submit = () => {
    if (draft === null) return;
    const ready = readyEntry(draft);
    if (ready === null) return;
    if (draft.entryId === null)
      send({ kind: "post", request: ready }, messages.journal.posted);
    else
      send(
        {
          kind: "correct",
          entryId: draft.entryId,
          request: { ...ready, reason: draft.reason.trim() },
        },
        messages.journal.saved,
      );
  };

  const index = months.indexOf(month);
  const period = view.periods.find((each) => each.month === month);
  const stateWords =
    period?.state === "closed"
      ? text.closed
      : period?.state === "closing"
        ? text.closing
        : month < currentMonth()
          ? text.ended
          : text.open;

  return (
    <section
      className="books books-workbook"
      aria-label={messages.page}
      onKeyDown={sheetHistoryKeys(history, !busy)}
    >
      <PageHeadingActions>
        <SheetHistoryButtons
          canUndo={!busy && history.canUndo}
          canRedo={!busy && history.canRedo}
          onUndo={history.undo}
          onRedo={history.redo}
          canReset={!busy && draft !== null}
          onReset={backToDefault}
        />
        <Button
          variant="primary"
          disabled={busy}
          onClick={() => {
            setSheet("journal");
            openDraft(newEntryDraft(defaultBookDate(month, new Date())));
          }}
        >
          {text.newEntry}
        </Button>
      </PageHeadingActions>
      <div className="books-head">
        <div className="books-month">
          <button
            type="button"
            className="books-month-step"
            aria-label={text.before}
            disabled={index < 0 || index >= months.length - 1}
            onClick={() => setMonth(months[index + 1] ?? month)}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <Select.Root
            items={months.map((each) => ({
              value: each,
              label: monthWords(each),
            }))}
            value={month}
            onValueChange={(next) => {
              if (typeof next === "string") setMonth(next);
            }}
          >
            <Select.Trigger
              variant="ghost"
              className="books-month-select"
              aria-label={text.month}
            >
              <Select.Value />
            </Select.Trigger>
            <Select.ItemsPopup
              items={months.map((each) => ({
                value: each,
                label: monthWords(each),
              }))}
            />
          </Select.Root>
          <button
            type="button"
            className="books-month-step"
            aria-label={text.after}
            disabled={index <= 0}
            onClick={() => setMonth(months[index - 1] ?? month)}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
        <span className="books-month-state">{stateWords}</span>
      </div>
      <ViewTabs
        label={text.sheets}
        tabs={[
          {
            id: "journal",
            label: text.journal,
            selected: sheet === "journal",
            select: () => setSheet("journal"),
          },
          {
            id: "accounts",
            label: text.accounts,
            selected: sheet === "accounts",
            select: () => setSheet("accounts"),
          },
        ]}
      />
      {monthRead.read.kind === "loading" ? (
        <PageSkeleton label={messages.loading} />
      ) : monthRead.read.kind === "failed" ? (
        <RecoverableError
          message={failureText(monthRead.read.error, messages)}
          action={
            <Button onClick={() => void monthRead.retry()}>
              {messages.retry}
            </Button>
          }
        />
      ) : sheet === "journal" ? (
        <JournalSheet
          view={view}
          month={month}
          read={monthRead.read.value}
          draft={draft}
          reversing={reversing}
          busy={busy}
          error={error}
          notice={notice}
          changeDraft={(next, group) => history.change(next, group)}
          edit={(entry) => openDraft(correctionDraft(entry))}
          discard={() => openDraft(null)}
          submit={submit}
          startReverse={(entry) => {
            openDraft(null);
            setReversing({ entryId: entry.entryId, reason: "" });
          }}
          changeReverse={setReversing}
          cancelReverse={() => {
            write.reset(CHANGE);
            setReversing(null);
          }}
          confirmReverse={() => {
            if (reversing === null || reversing.reason.trim() === "") return;
            send(
              {
                kind: "reverse",
                entryId: reversing.entryId,
                memo: reversing.reason.trim(),
              },
              messages.journal.reversedNotice,
            );
          }}
        />
      ) : (
        <AccountsSheet
          organisationId={organisationId}
          view={view}
          month={month}
          trialBalance={monthRead.read.value.trialBalance}
          account={account}
          openAccount={setAccount}
        />
      )}
    </section>
  );
}
