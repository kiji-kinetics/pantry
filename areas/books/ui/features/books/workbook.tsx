import {
  PORTAL_PAGE_TABS,
  type PortalPageTab,
  type SurfaceRecord,
} from "@kiji-kinetics/control-api";
import {
  useSurfacePlace,
  useSurfaceRecord,
} from "@kiji-kinetics/ui/features/surface-observation";
import React from "react";
import { ChevronLeft, ChevronRight, Settings } from "lucide-react";
import {
  ledgerBusinessYear,
  type LedgerDraft,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import type {
  BooksCorrectionRequest,
  BooksDraftConfirmRequest,
  BooksManualEntryRequest,
  BooksNoReceiptRequest,
  BooksPayer,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import { booksBillSubAccount } from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  Button,
  ButtonLink,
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
import { AssetsSheet } from "./assets-sheet";
import { CloseSheet } from "./close-sheet";
import { BOOKS_MESSAGES } from "./books-messages";
import {
  accountLabel,
  booksToday,
  currentMonth,
  failureText,
  isStaleRefusal,
  monthWords,
  statementAccountLabel,
  type SetUpBooks,
} from "./books-format";
import {
  correctionDraft,
  defaultBookDate,
  newEntryDraft,
  readyEntry,
  waitingDraft,
  type EntryDraft,
} from "./entry-draft";
import {
  AddReceiptDialog,
  DocumentBand,
  type BandState,
} from "./document-band";
import { BillLotsChoice, billLotsOf, useBillSuppliers } from "./receipt-forms";
import { DocumentsSheet } from "./documents-sheet";
import {
  BooksPeople,
  BooksPresenceLayer,
  useBooksRoom,
  useChangedByText,
} from "./books-presence";
import {
  changeTarget,
  JournalSheet,
  type ReverseDraft,
  type WaitingRow,
} from "./journal-sheet";
import { ReturnsSheet } from "./returns-sheet";
import { SettingsDialog } from "./settings-sheet";
import { SheetToolsSlot } from "./sheet-tools";
import { useSupplierCheck } from "./supplier-check";
import { NextTaxDate } from "./tax-dates";
import { YearClose } from "./year-close";
import { YearSheet } from "./year-sheet";
import {
  addReceipt,
  monthPackPath,
  confirmDraft,
  correctEntry,
  dismissDraft,
  postManualEntry,
  type BooksPostedEntry,
  postMonthStock,
  postNoReceipt,
  postFixedEntries,
  postPayouts,
  readBooksMonth,
  reverseEntry,
  setReceiptPostLimit,
} from "./requests";

/*
 * The Books workbook (Plan 110): one full page for a month of the books, with
 * a month switch and seven sheets: the Journal, the Accounts, the Documents,
 * the Close (the close of the month of phase 7, then the close of its
 * business year), the Assets, and the Year and the Returns of the business
 * year (Plan 113). A gear beside the actions opens the Settings dialog. A new
 * entry, a correction and the rows that wait for a person are rows of the
 * journal; a document shows in a band above the sheet, and a new receipt is
 * a dialog. Undo, redo and "Back to default" cover the changes that are not
 * saved; a save clears the changes of its row.
 *
 * The sheet tabs, the gear and the two actions of every day (Add a receipt,
 * New entry) share the row of the page heading. One toolbar follows: the
 * month switch (a year switch on the Year and the Returns), the tools of
 * the sheet, the next tax date, and the people and the undo of the page.
 * The work of the month end (the payouts, the fixed entries, the stock and
 * the download of the month) is in the toolbar of the Close sheet.
 */

/** The sheets in the order of their tabs; each name is a key of the text. */
const SHEETS = PORTAL_PAGE_TABS.books;
type Sheet = PortalPageTab<"books">;

/** The open document, or the account whose ledger or statement shows. */
function openBooksRecord(
  place: Readonly<{
    sheet: Sheet;
    account: string | null;
    documentId: string | null;
  }>,
): SurfaceRecord | null {
  const { sheet, account, documentId } = place;
  if (documentId !== null)
    return { kind: "books_document", id: documentId, label: documentId };
  return account !== null && (sheet === "accounts" || sheet === "close")
    ? { kind: "books_account", id: account, label: account }
    : null;
}

function sheetOf(name: string): Sheet | undefined {
  return SHEETS.find((each) => each === name);
}

/**
 * The typed changes that are not saved: the new entry or the entry in edit,
 * and the edits of the rows that wait, by their draft. One history keeps
 * them, so undo walks back through each of them.
 */
type Typed = Readonly<{
  entry: EntryDraft | null;
  waiting: Readonly<Record<string, EntryDraft>>;
}>;

const NOTHING_TYPED: Typed = { entry: null, waiting: {} };

/** A change of the books that the workbook sends. */
type BooksChange =
  | Readonly<{ kind: "post"; request: BooksManualEntryRequest }>
  | Readonly<{
      kind: "correct";
      entryId: string;
      request: BooksCorrectionRequest;
    }>
  | Readonly<{ kind: "reverse"; entryId: string; memo: string }>
  | Readonly<{
      kind: "confirm";
      draftId: string;
      request: BooksDraftConfirmRequest;
    }>
  | Readonly<{
      kind: "dismiss";
      draftId: string;
      version: number;
      reason: string;
    }>
  | Readonly<{
      kind: "receipt";
      file: File;
      bookDate: string;
      payer: BooksPayer | null;
    }>
  | Readonly<{ kind: "noReceipt"; request: BooksNoReceiptRequest }>
  | Readonly<{ kind: "limit"; limit: number }>
  | Readonly<{ kind: "payouts"; month: string }>
  | Readonly<{ kind: "stock"; month: string }>
  | Readonly<{ kind: "fixed"; month: string }>;

/**
 * What a change answers: the month to show, a new row that waits, and the
 * words of the notice when the answer decides them.
 */
type Changed = Readonly<{
  month: string;
  draft: LedgerDraft | null;
  notice?: string;
}>;

const CHANGE = "change";

/** The row of a change as the room of the page names it (Plan 111). */
function roomRowOf(change: BooksChange): string | null {
  switch (change.kind) {
    case "correct":
    case "reverse":
      return `entry:${change.entryId}`;
    case "confirm":
    case "dismiss":
      return `draft:${change.draftId}`;
    default:
      return null;
  }
}

function without(waiting: Typed["waiting"], draftId: string): Typed["waiting"] {
  return Object.fromEntries(
    Object.entries(waiting).filter(([id]) => id !== draftId),
  );
}

/** The months of the books, the newest first, with the month of today. */
function monthsOf(view: SetUpBooks): string[] {
  const months = view.periods.map((period) => period.month);
  // The month of today, from its first day, when the books have begun.
  const today = currentMonth(view.timeZone);
  const begun = months.some((month) => month <= today);
  return [...new Set([...months, ...(begun ? [today] : [])])].sort().reverse();
}

export function Workbook(
  props: Readonly<{
    organisationId: string;
    /**
     * Whether the controls that need the server show: the download of the
     * month pack, the post of the payouts and the post of the month-end
     * stock (not in the demo).
     */
    live: boolean;
    view: SetUpBooks;
    reload: () => Promise<void>;
  }>,
): React.ReactNode {
  const { organisationId, view } = props;
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.workbook;
  const months = monthsOf(view);
  const [month, setMonth] = React.useState(() =>
    months.includes(currentMonth(view.timeZone))
      ? currentMonth(view.timeZone)
      : (months[0] ?? currentMonth(view.timeZone)),
  );
  const [sheet, setSheet] = React.useState<Sheet>("journal");
  // The Settings are a dialog over the sheet that shows.
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [account, setAccount] = React.useState<string | null>(null);
  /** The bank account or card whose statement lines show on the Close sheet. */
  const [statement, setStatement] = React.useState<string | null>(null);
  const history = useSheetHistory<Typed>(NOTHING_TYPED);
  const typed = history.value;
  const draft = typed.entry;
  const unsaved = draft !== null || Object.keys(typed.waiting).length > 0;
  const [reversing, setReversing] = React.useState<ReverseDraft | null>(null);
  const [band, setBand] = React.useState<BandState | null>(null);
  /** The part of the shown bill for each lot that it pays for. */
  const [lotParts, setLotParts] = React.useState<Record<string, string>>({});
  const bandDraft = band?.kind === "document" ? band.draftId : null;
  React.useEffect(() => setLotParts({}), [bandDraft]);
  const [notice, setNotice] = React.useState<string | null>(null);
  /** The middle of the toolbar, where the shown sheet puts its tools. */
  const [toolsSlot, setToolsSlot] = React.useState<HTMLElement | null>(null);
  const [changes, setChanges] = React.useState(0);
  /** The row that the last change was about, for its error. */
  const [changeAt, setChangeAt] = React.useState("entry");
  /** The same row as the room names it, for a save that came too late. */
  const [changeRow, setChangeRow] = React.useState<string | null>(null);
  const surface = React.useRef<HTMLElement>(null);
  // Plan 111: the other people in the books, and a read when they change it.
  const room = useBooksRoom({
    organisationId,
    surface,
    place: {
      month,
      sheet,
      account:
        sheet === "accounts" ? account : sheet === "close" ? statement : null,
    },
    editing:
      draft === null
        ? null
        : draft.entryId === null
          ? "new"
          : `entry:${draft.entryId}`,
    typedRows: new Set(
      Object.keys(typed.waiting).map((draftId) => `draft:${draftId}`),
    ),
    go: (place) => {
      if (months.includes(place.month)) setMonth(place.month);
      const next = sheetOf(place.sheet);
      if (next !== undefined) setSheet(next);
      // The ledger of an account opens on the Accounts sheet, and the
      // lines of a statement on the Close sheet.
      if (place.sheet === "accounts") setAccount(place.account);
      if (place.sheet === "close") setStatement(place.account);
    },
    read: (shown) => {
      if (shown) setChanges((count) => count + 1);
      void props.reload();
    },
  });
  const changedBy = useChangedByText();

  const reader = React.useCallback(
    (signal: AbortSignal) => readBooksMonth(organisationId, month, signal),
    [organisationId, month],
  );
  const monthRead = useLatestRead(reader, { reloadOn: changes });
  const write = useMutation(
    async (change: BooksChange, idempotencyKey: string): Promise<Changed> => {
      const entryMonth = (entry: BooksPostedEntry): Changed => ({
        month: entry.period,
        draft: null,
      });
      switch (change.kind) {
        case "post":
          return entryMonth(
            await postManualEntry(
              organisationId,
              change.request,
              idempotencyKey,
            ),
          );
        case "correct":
          return entryMonth(
            await correctEntry(
              organisationId,
              change.entryId,
              change.request,
              idempotencyKey,
            ),
          );
        case "reverse":
          return entryMonth(
            await reverseEntry(
              organisationId,
              change.entryId,
              change.memo,
              idempotencyKey,
            ),
          );
        case "confirm":
          await confirmDraft(
            organisationId,
            change.draftId,
            change.request,
            idempotencyKey,
          );
          return { month: change.request.bookDate.slice(0, 7), draft: null };
        case "dismiss":
          await dismissDraft(
            organisationId,
            change.draftId,
            { version: change.version, reason: change.reason },
            idempotencyKey,
          );
          return { month, draft: null };
        case "receipt": {
          const added = await addReceipt(
            organisationId,
            change.file,
            change.bookDate,
            change.payer,
            idempotencyKey,
          );
          return { month: added.bookDate.slice(0, 7), draft: added };
        }
        case "noReceipt":
          return entryMonth(
            await postNoReceipt(organisationId, change.request, idempotencyKey),
          );
        case "limit":
          await setReceiptPostLimit(
            organisationId,
            change.limit,
            idempotencyKey,
          );
          return { month, draft: null };
        case "payouts":
          return {
            month: change.month,
            draft: null,
            notice: text.payoutsPosted(
              await postPayouts(organisationId, change.month, idempotencyKey),
            ),
          };
        case "stock":
          return {
            month: await postMonthStock(
              organisationId,
              change.month,
              idempotencyKey,
            ),
            draft: null,
          };
        case "fixed":
          return {
            month: change.month,
            draft: null,
            notice: text.fixedPosted(
              await postFixedEntries(
                organisationId,
                change.month,
                idempotencyKey,
              ),
            ),
          };
      }
    },
  );
  const state = write.state(CHANGE);
  const busy = state.kind === "running";
  // A save that the engine refused because another person changed the row
  // first says who it was; the page then shows the row as it is now.
  const editor =
    state.kind === "failed" && isStaleRefusal(state.error) && changeRow !== null
      ? room.lastEditor(changeRow)
      : null;
  const error =
    state.kind === "failed"
      ? {
          at: changeAt,
          text:
            editor === null
              ? failureText(state.error, messages)
              : changedBy(editor),
        }
      : null;

  /**
   * Sends one change. On success the history starts again from what stays
   * typed: a decision on a waiting row keeps the other typed rows.
   */
  const send = (
    change: BooksChange,
    at: string,
    done: string | null,
    keep: (current: Typed) => Typed = () => NOTHING_TYPED,
    after?: () => void,
  ) => {
    setChangeAt(at);
    setChangeRow(roomRowOf(change));
    void write.run(CHANGE, change).then((outcome) => {
      if (outcome.kind === "failed" && isStaleRefusal(outcome.error)) {
        // Another person changed the row: read it again; the typed row stays.
        room.settle();
        setChanges((count) => count + 1);
      }
      if (outcome.kind !== "done") return;
      room.settle();
      after?.();
      history.start(keep(history.value));
      setReversing(null);
      setNotice(outcome.value.notice ?? done);
      setChanges((count) => count + 1);
      void props.reload();
      if (outcome.value.month !== month) setMonth(outcome.value.month);
      const added = outcome.value.draft;
      if (added !== null) {
        const documentId = added.documentIds[0];
        setSheet("journal");
        setBand(
          documentId === undefined
            ? null
            : { kind: "document", documentId, draftId: added.draftId },
        );
        // Sous Chef reads a photo; the room tells the page when it filled the
        // row (Plan 111).
        const photo =
          change.kind === "receipt" && change.file.type !== "application/pdf";
        setNotice(
          added.state !== "waiting"
            ? messages.band.inBooks
            : photo
              ? messages.band.addedRead
              : messages.band.added,
        );
      }
    });
  };
  const openDraft = (next: EntryDraft | null) => {
    write.reset(CHANGE);
    setNotice(null);
    setReversing(null);
    history.change({ ...history.value, entry: next });
  };
  const read = monthRead.read.kind === "ready" ? monthRead.read.value : null;
  const entries: readonly LedgerEntry[] = read?.entries ?? [];
  // A row's edit counts while the row keeps the version that it was typed on.
  const waiting: WaitingRow[] = (read?.drafts ?? []).map((each) => {
    const edited = typed.waiting[each.draftId];
    return {
      draft: each,
      current:
        edited !== undefined && edited.waiting?.version === each.version
          ? edited
          : waitingDraft(each),
    };
  });
  const changeTyped = (next: EntryDraft, group?: string) => {
    const draftId = next.waiting?.draftId;
    history.change(
      draftId === undefined
        ? { ...history.value, entry: next }
        : {
            ...history.value,
            waiting: { ...history.value.waiting, [draftId]: next },
          },
      group === undefined ? undefined : `${draftId ?? "entry"}:${group}`,
    );
  };
  const backToDefault = () => {
    const entry = entries.find((each) => each.entryId === draft?.entryId);
    history.change({
      entry:
        draft === null
          ? null
          : draft.entryId === null
            ? newEntryDraft(draft.bookDate)
            : entry === undefined
              ? null
              : correctionDraft(entry),
      waiting: {},
    });
  };
  const submit = () => {
    if (draft === null) return;
    const ready = readyEntry(draft);
    if (ready === null) return;
    const keep = (current: Typed): Typed => ({ ...current, entry: null });
    const { registrationNumber, ...entry } = ready;
    if (draft.entryId === null)
      send(
        {
          kind: "post",
          request: {
            ...entry,
            ...(registrationNumber === null ? {} : { registrationNumber }),
          },
        },
        "entry",
        messages.journal.posted,
        keep,
      );
    else
      send(
        {
          kind: "correct",
          entryId: draft.entryId,
          request: { ...ready, reason: draft.reason.trim() },
        },
        "entry",
        messages.journal.saved,
        keep,
      );
  };
  const decide = (
    row: WaitingRow,
    kind: "confirm" | "dismiss",
    supplierChecked = false,
  ) => {
    const { draftId, version } = row.draft;
    const keep = (current: Typed): Typed => ({
      ...current,
      waiting: without(current.waiting, draftId),
    });
    const closeBand = () =>
      setBand((shown) =>
        shown?.kind === "document" && shown.draftId === draftId ? null : shown,
      );
    if (kind === "dismiss") {
      send(
        {
          kind: "dismiss",
          draftId,
          version,
          reason: messages.journal.notForShopReason,
        },
        changeTarget(row.current),
        messages.journal.setAside,
        keep,
        closeBand,
      );
      return;
    }
    const ready = readyEntry(row.current);
    if (ready === null) return;
    // A supplier's bill takes the T-number of the Supplier Directory.
    const { registrationNumber: _typed, ...billEntry } = ready;
    const entry =
      booksBillSubAccount(row.draft.lines) === null ? ready : billEntry;
    const lots =
      band?.kind === "document" && band.draftId === draftId
        ? billLotsOf(lotParts)
        : undefined;
    send(
      {
        kind: "confirm",
        draftId,
        request: {
          version,
          ...entry,
          ...(lots === undefined ? {} : { lots }),
          ...(supplierChecked ? { supplierChecked } : {}),
        },
      },
      changeTarget(row.current),
      messages.journal.confirmed,
      keep,
      closeBand,
    );
  };
  const waitingOfBand =
    band?.kind === "document" && band.draftId !== null
      ? waiting.find((each) => each.draft.draftId === band.draftId)
      : undefined;
  // A supplier's bill can name the lots that it pays for.
  const billAccount =
    waitingOfBand === undefined
      ? null
      : booksBillSubAccount(waitingOfBand.draft.lines);
  const suppliers = useBillSuppliers(organisationId, billAccount !== null);
  const billLots =
    suppliers.kind === "ready"
      ? (suppliers.list.find((each) => each.subAccountCode === billAccount)
          ?.lots ?? [])
      : [];
  const bandNode =
    band === null || band.kind === "add" ? null : (
      <DocumentBand
        key={band.documentId}
        organisationId={organisationId}
        documentId={band.documentId}
        title={
          waitingOfBand === undefined
            ? null
            : waitingOfBand.current.memo ||
              waitingOfBand.draft.counterparty ||
              null
        }
        note={waitingOfBand === undefined ? null : messages.journal.fillIn}
        actions={
          waitingOfBand === undefined ? null : (
            <div className="books-band-actions">
              <BillLotsChoice
                lots={billLots}
                parts={lotParts}
                disabled={busy}
                onChange={(lotId, part) =>
                  setLotParts((parts) => ({ ...parts, [lotId]: part }))
                }
              />
              <BandConfirm
                key={waitingOfBand.draft.draftId}
                row={waitingOfBand}
                busy={busy}
                confirm={(checked) => decide(waitingOfBand, "confirm", checked)}
              />
              <Button
                variant="link"
                disabled={busy}
                onClick={() => decide(waitingOfBand, "dismiss")}
              >
                {messages.journal.notForShop}
              </Button>
            </div>
          )
        }
        onClose={() => setBand(null)}
      />
    );

  const receiptDialog = (
    <AddReceiptDialog
      open={band?.kind === "add"}
      organisationId={organisationId}
      view={view}
      bookDate={defaultBookDate(month, booksToday(view.timeZone))}
      busy={busy}
      error={error?.at === "receipt" ? error.text : null}
      choose={(file, payer) =>
        send(
          {
            kind: "receipt",
            file,
            bookDate: defaultBookDate(month, booksToday(view.timeZone)),
            payer,
          },
          "receipt",
          messages.band.added,
          (current) => current,
        )
      }
      postNoReceipt={(request) =>
        send(
          { kind: "noReceipt", request },
          "receipt",
          messages.receipt.posted,
          (current) => current,
          () => setBand(null),
        )
      }
      onClose={() => setBand(null)}
    />
  );

  /** Shows a document in the band, with the row that waits for it. */
  const showDocument = (documentId: string) =>
    setBand({
      kind: "document",
      documentId,
      draftId:
        waiting.find((row) => row.draft.documentIds.includes(documentId))?.draft
          .draftId ?? null,
    });

  /** A sheet changed the books by itself: each read runs again. */
  const booksChanged = () => {
    setChanges((count) => count + 1);
    void props.reload();
  };
  const index = months.indexOf(month);
  const today = currentMonth(view.timeZone);
  const period = view.periods.find((each) => each.month === month);
  const closed = period?.state === "closed";
  const stateWords = closed
    ? text.closed
    : period?.state === "closing"
      ? text.closing
      : month < currentMonth(view.timeZone)
        ? text.ended
        : text.open;
  // The Year and the Returns are of a business year: their switch steps a
  // year, to the newest month of the books in it.
  const byYear = sheet === "year" || sheet === "returns";
  const business = ledgerBusinessYear(view.books, month);
  const yearOf = (each: string) => ledgerBusinessYear(view.books, each).year;
  const years = [...new Set(months.map(yearOf))].sort();
  const newestMonthOf = (year: string | undefined): string | undefined =>
    year === undefined
      ? undefined
      : months.find((each) => yearOf(each) === year);
  const yearAt = years.indexOf(business.year);
  const yearBefore = newestMonthOf(years[yearAt - 1]);
  const yearAfter = newestMonthOf(years[yearAt + 1]);
  /**
   * Shows a sheet. The Close opens at the first month that can close, when
   * the shown month has not ended: its close is the next work there.
   */
  const showSheet = (next: Sheet) => {
    if (next === "close" && sheet !== "close" && month >= today) {
      const first = view.periods
        .filter((each) => each.state !== "closed" && each.month < today)
        .map((each) => each.month)
        .sort()[0];
      if (first !== undefined && months.includes(first)) setMonth(first);
    }
    setSheet(next);
  };
  useSurfacePlace({
    page: "books",
    tab: { open: sheet, show: showSheet },
    filter: {
      name: month,
      names: months,
      choose: (name) => name !== null && setMonth(name),
    },
    unsaved,
  });
  useSurfaceRecord(
    "books",
    openBooksRecord({
      sheet,
      account: sheet === "close" ? statement : account,
      documentId: band?.kind === "document" ? band.documentId : null,
    }),
  );

  return (
    <section
      ref={surface}
      className="books books-workbook"
      aria-label={messages.page}
      onKeyDown={sheetHistoryKeys(history, !busy)}
    >
      <BooksPresenceLayer room={room} />
      <PageHeadingActions>
        <div className="books-heading-tabs">
          <ViewTabs
            label={text.sheets}
            tabs={SHEETS.map((each) => ({
              id: each,
              label: text[each],
              selected: sheet === each,
              select: () => showSheet(each),
              ...(each === "journal" && waiting.length > 0
                ? {
                    attention: {
                      count: waiting.length,
                      label: messages.journal.waitingCount(waiting.length),
                    },
                  }
                : {}),
            }))}
          />
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label={text.settings}
          title={text.settings}
          aria-haspopup="dialog"
          onClick={() => setSettingsOpen(true)}
        >
          <Settings size={18} aria-hidden="true" />
        </button>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            write.reset(CHANGE);
            setNotice(null);
            setBand({ kind: "add" });
          }}
        >
          {text.addReceipt}
        </Button>
        <Button
          variant="primary"
          disabled={busy}
          onClick={() => {
            setSheet("journal");
            openDraft(
              newEntryDraft(defaultBookDate(month, booksToday(view.timeZone))),
            );
          }}
        >
          {text.newEntry}
        </Button>
      </PageHeadingActions>
      <div className="books-toolbar">
        {/* The documents are not of one month. */}
        {sheet === "documents" ? null : byYear ? (
          <div className="books-head">
            <div className="books-month">
              <button
                type="button"
                className="books-month-step"
                aria-label={text.yearBefore}
                disabled={yearBefore === undefined}
                onClick={() => setMonth(yearBefore ?? month)}
              >
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <b className="books-year-label">
                {messages.year.label(
                  monthWords(business.firstMonth),
                  monthWords(business.lastMonth),
                )}
              </b>
              <button
                type="button"
                className="books-month-step"
                aria-label={text.yearAfter}
                disabled={yearAfter === undefined}
                onClick={() => setMonth(yearAfter ?? month)}
              >
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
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
        )}
        {sheet === "close" && props.live ? (
          <>
            <Button
              variant="secondary"
              className="books-month-payouts"
              disabled={busy}
              title={text.postPayoutsTitle}
              onClick={() => send({ kind: "payouts", month }, "payouts", null)}
            >
              {busy && changeAt === "payouts"
                ? text.postingPayouts
                : text.postPayouts}
            </Button>
            {month < currentMonth(view.timeZone) && !closed ? (
              <Button
                variant="secondary"
                className="books-month-fixed"
                disabled={busy}
                title={text.postFixedTitle}
                onClick={() => send({ kind: "fixed", month }, "fixed", null)}
              >
                {busy && changeAt === "fixed"
                  ? text.postingPayouts
                  : text.postFixed}
              </Button>
            ) : null}
            {month < currentMonth(view.timeZone) && !closed ? (
              <Button
                variant="secondary"
                className="books-month-stock"
                disabled={busy}
                title={text.postStockTitle}
                onClick={() =>
                  send(
                    { kind: "stock", month },
                    "stock",
                    text.stockPosted(monthWords(month)),
                    (current) => current,
                    () => setSheet("journal"),
                  )
                }
              >
                {busy && changeAt === "stock"
                  ? text.postingStock
                  : text.postStock}
              </Button>
            ) : null}
            {closed ? null : (
              <ButtonLink
                variant="secondary"
                className="books-month-download"
                to={monthPackPath(organisationId, month)}
                reloadDocument
                download={`books-${month}.zip`}
                title={text.downloadTitle}
              >
                {text.download}
              </ButtonLink>
            )}
          </>
        ) : null}
        <span className="books-toolbar-sheet" ref={setToolsSlot} />
        <span className="books-toolbar-end">
          <NextTaxDate
            organisationId={organisationId}
            view={view}
            short={sheet === "close"}
          />
          <BooksPeople
            room={room}
            sheetLabel={(each) => text[sheetOf(each) ?? "journal"]}
            accountLabel={(code) => accountLabel(view, code)}
            statementLabel={(code) => statementAccountLabel(view, code)}
          />
          <SheetHistoryButtons
            canUndo={!busy && history.canUndo}
            canRedo={!busy && history.canRedo}
            onUndo={history.undo}
            onRedo={history.redo}
            canReset={!busy && unsaved}
            onReset={backToDefault}
          />
        </span>
        {error?.at === "payouts" ||
        error?.at === "fixed" ||
        error?.at === "stock" ? (
          <p className="error-text books-month-error" role="alert">
            {error.text}
          </p>
        ) : null}
      </div>
      {/* The words of a month-end action, on the sheet where it ran. */}
      {sheet === "journal" ||
      notice === null ||
      (changeAt !== "payouts" && changeAt !== "fixed") ? null : (
        <p className="books-notice" role="status">
          {notice}
        </p>
      )}
      <SheetToolsSlot value={toolsSlot}>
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
            waiting={waiting}
            reversing={reversing}
            band={bandNode}
            busy={busy}
            error={error}
            notice={notice}
            changeDraft={changeTyped}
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
                reversing.entryId,
                messages.journal.reversedNotice,
                (current) => current,
              );
            }}
            confirmWaiting={(row, checked) => decide(row, "confirm", checked)}
            dismissWaiting={(row) => decide(row, "dismiss")}
            showDocument={(documentId, draftId) =>
              setBand({ kind: "document", documentId, draftId })
            }
          />
        ) : sheet === "close" ? (
          <>
            <CloseSheet
              organisationId={organisationId}
              view={view}
              month={month}
              live={props.live}
              changes={changes}
              onClosed={booksChanged}
              showJournal={() => setSheet("journal")}
              statement={statement}
              showStatement={setStatement}
            />
            <YearClose
              organisationId={organisationId}
              view={view}
              month={month}
              live={props.live}
              changes={changes}
              onClosed={booksChanged}
              show={(next, nextMonth) => {
                if (nextMonth !== undefined && months.includes(nextMonth))
                  setMonth(nextMonth);
                setSheet(next);
              }}
            />
          </>
        ) : sheet === "assets" ? (
          <AssetsSheet
            organisationId={organisationId}
            view={view}
            month={month}
            live={props.live}
            changes={changes}
            onChanged={booksChanged}
          />
        ) : sheet === "year" ? (
          <YearSheet
            organisationId={organisationId}
            view={view}
            month={month}
            changes={changes}
          />
        ) : sheet === "returns" ? (
          <ReturnsSheet
            organisationId={organisationId}
            view={view}
            month={month}
            live={props.live}
            changes={changes}
            onChanged={booksChanged}
          />
        ) : sheet === "documents" ? (
          <DocumentsSheet
            organisationId={organisationId}
            view={view}
            changes={changes}
            band={band?.kind === "document" ? bandNode : null}
            shownDocumentId={band?.kind === "document" ? band.documentId : null}
            showDocument={showDocument}
            openSettings={() => setSettingsOpen(true)}
          />
        ) : (
          <AccountsSheet
            organisationId={organisationId}
            view={view}
            month={month}
            trialBalance={monthRead.read.value.trialBalance}
            account={account}
            openAccount={setAccount}
            live={props.live}
            changes={changes}
          />
        )}
      </SheetToolsSlot>
      {receiptDialog}
      <SettingsDialog
        open={settingsOpen}
        close={() => setSettingsOpen(false)}
        organisationId={organisationId}
        view={view}
        busy={busy}
        error={error?.at === "settings" ? error.text : null}
        changeLimit={(limit) =>
          send({ kind: "limit", limit }, "settings", null, (current) => current)
        }
        showDocument={(documentId) => {
          setSettingsOpen(false);
          setSheet("documents");
          showDocument(documentId);
        }}
        reload={props.reload}
      />
    </section>
  );
}

/**
 * The confirm of a row that waits, in the band of its document: with the
 * check of the supplier that a bill from a mail sender with no link needs,
 * as on the row's bar.
 */
function BandConfirm(
  props: Readonly<{
    row: WaitingRow;
    busy: boolean;
    confirm: (supplierChecked: boolean) => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).journal;
  const check = useSupplierCheck(props.row.draft);
  return (
    <>
      {check.view(props.busy)}
      <Button
        variant="primary"
        disabled={
          props.busy || readyEntry(props.row.current) === null || check.blocks
        }
        onClick={() => props.confirm(check.checked)}
      >
        {props.busy ? text.confirming : text.confirm}
      </Button>
    </>
  );
}
