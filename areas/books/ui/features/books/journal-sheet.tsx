import { useSurfacePlace } from "@kiji-kinetics/ui/features/surface-observation";
import React from "react";
import { FileText, ListFilter } from "lucide-react";
import {
  ledgerEntryStatus,
  type LedgerDraft,
  type LedgerEntry,
  type LedgerLine,
} from "@kiji-kinetics/ledger-contracts";
import {
  booksBillSubAccount,
  readBooksReason,
  readUnlinkedSender,
  type BooksMonthView,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  Button,
  SearchField,
  type CrmColumn,
  readonlySheetCell,
  SheetBar,
  SheetGrid,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES, type BooksText } from "./books-messages";
import { SheetTools } from "./sheet-tools";
import { useSupplierCheck } from "./supplier-check";
import {
  accountLabel,
  dayWords,
  money,
  monthWords,
  subAccountLabel,
  taxShown,
  type SetUpBooks,
} from "./books-format";
import {
  blankLine,
  draftTotals,
  readyEntry,
  typedRegistrationNumber,
  type DraftLine,
  type EntryDraft,
} from "./entry-draft";
import {
  LineAccountCell,
  LineAmountCell,
  LineTaxCell,
  RemoveLineCell,
  SheetDateCell,
  SheetInputCell,
} from "./line-cells";

/*
 * The Journal sheet of the Books workbook (仕訳帳): each line of each entry of
 * the month is a row, the newest entry on top. A new entry, an entry in edit
 * and the rows that wait for a person (such as a receipt that a person added)
 * are rows of the same grid with fields in their cells. The bar above the
 * grid shows the selected cell and the actions of its entry; the band above
 * the bar shows a document.
 */

type Status = ReturnType<typeof ledgerEntryStatus>;

/** A row that waits: its draft as the engine keeps it, and the person's edit. */
export type WaitingRow = Readonly<{ draft: LedgerDraft; current: EntryDraft }>;

type JournalRow =
  | Readonly<{
      kind: "draft";
      /** The typed entry of the row: a new entry, an edit or a row that waits. */
      entry: EntryDraft;
      waiting: LedgerDraft | null;
      line: DraftLine;
      index: number;
      last: boolean;
    }>
  | Readonly<{
      kind: "line";
      entry: LedgerEntry;
      line: LedgerLine;
      first: boolean;
      last: boolean;
      number: number;
      status: Status;
    }>;

/** A reversal that the person writes the reason of, under its entry. */
export type ReverseDraft = Readonly<{ entryId: string; reason: string }>;

type JournalProps = Readonly<{
  view: SetUpBooks;
  month: string;
  read: BooksMonthView;
  draft: EntryDraft | null;
  waiting: readonly WaitingRow[];
  reversing: ReverseDraft | null;
  /** The band above the sheet: a document or Add a receipt. */
  band: React.ReactNode;
  /** A post, a save, a reversal or a decision on a waiting row runs. */
  busy: boolean;
  /** The refusal of the last change, in words, and the row that it is about. */
  error: Readonly<{ at: string; text: string }> | null;
  notice: string | null;
  changeDraft: (next: EntryDraft, group?: string) => void;
  edit: (entry: LedgerEntry) => void;
  discard: () => void;
  submit: () => void;
  startReverse: (entry: LedgerEntry) => void;
  changeReverse: (next: ReverseDraft) => void;
  cancelReverse: () => void;
  confirmReverse: () => void;
  /** Confirms a waiting row, with the person's check of its supplier. */
  confirmWaiting: (row: WaitingRow, supplierChecked: boolean) => void;
  dismissWaiting: (row: WaitingRow) => void;
  showDocument: (documentId: string, draftId: string | null) => void;
}>;

/** The key of the error of a typed entry: the draft id of a waiting row. */
export function changeTarget(entry: EntryDraft): string {
  return entry.waiting?.draftId ?? "entry";
}

function journalRowId(row: JournalRow): string {
  return row.kind === "draft"
    ? `draft:${row.line.key}`
    : `${row.entry.entryId}:${row.line.lineNo}`;
}

/**
 * The name of a journal row on each screen (Plan 111): its entry or its row
 * that waits, and its line. An entry in edit keeps the name of its posted
 * lines. A new entry has no id that a second page knows.
 */
function journalRowKey(row: JournalRow): string {
  if (row.kind === "line")
    return `entry:${row.entry.entryId}:${row.line.lineNo}`;
  if (row.waiting !== null)
    return `draft:${row.waiting.draftId}:${row.index + 1}`;
  if (row.entry.entryId !== null)
    return `entry:${row.entry.entryId}:${row.index + 1}`;
  return `new:${row.line.key}`;
}

/** The cell key of a journal cell, for the other people. */
function sheetKeyOf(row: JournalRow, column: string): string | undefined {
  const key = journalRowKey(row);
  return key.startsWith("new:") ? undefined : `${key}:${column}`;
}

function bookOrder(a: LedgerEntry, b: LedgerEntry): number {
  if (a.bookDate !== b.bookDate) return a.bookDate < b.bookDate ? -1 : 1;
  return a.postedAt < b.postedAt ? -1 : a.postedAt > b.postedAt ? 1 : 0;
}

function lineAccount(view: SetUpBooks, line: LedgerLine): string {
  const name = accountLabel(view, line.accountCode);
  return line.subAccountCode === null
    ? name
    : `${name} · ${subAccountLabel(view.accounts, line.accountCode, line.subAccountCode)}`;
}

function tagOf(text: BooksText["journal"], row: JournalRow): string | null {
  if (row.kind !== "line") return null;
  if (row.status === "reversal") return text.reversal;
  if (row.status !== "live") return text.reversed;
  return row.entry.replacesEntryId === null ? null : text.corrected;
}

export function JournalSheet(props: JournalProps): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.journal;
  const { view, draft, reversing } = props;
  const [showAll, setShowAll] = React.useState(false);
  const [query, setQuery] = React.useState("");
  useSurfacePlace({ page: "books", search: { words: query, write: setQuery } });
  // The selected cell by the name of its row: a read of the month can put
  // new rows above it, as when another person posts (Plan 111).
  const [selected, setSelected] = React.useState<{
    rowId: string;
    column: string;
  } | null>(null);

  const ordered = [...props.read.entries].sort(bookOrder);
  const numbers = new Map(
    ordered.map((entry, index) => [entry.entryId, index + 1]),
  );
  const needle = query.trim().toLowerCase();
  const matches = (entry: LedgerEntry) =>
    needle === "" ||
    [
      entry.memo,
      entry.bookDate,
      dayWords(entry.bookDate),
      ...entry.lines.map((line) => lineAccount(view, line)),
    ]
      .join(" ")
      .toLowerCase()
      .includes(needle);
  const shown = ordered
    .slice()
    .reverse()
    .filter(
      (entry) =>
        entry.entryId === draft?.entryId ||
        entry.entryId === reversing?.entryId ||
        ((showAll || ledgerEntryStatus(entry) === "live") && matches(entry)),
    );

  const draftRows = (
    current: EntryDraft,
    waiting: LedgerDraft | null = null,
  ): JournalRow[] =>
    current.lines.map((line, index) => ({
      kind: "draft",
      entry: current,
      waiting,
      line,
      index,
      last: index === current.lines.length - 1,
    }));
  const rows: JournalRow[] = [];
  if (
    draft !== null &&
    (draft.entryId === null ||
      !shown.some((entry) => entry.entryId === draft.entryId))
  )
    rows.push(...draftRows(draft));
  // What waits for a person is on top of the entries, while no search runs.
  if (needle === "")
    for (const row of props.waiting)
      rows.push(...draftRows(row.current, row.draft));
  for (const entry of shown) {
    if (entry.entryId === draft?.entryId) {
      rows.push(...draftRows(draft));
      continue;
    }
    const status = ledgerEntryStatus(entry);
    entry.lines.forEach((line, index) =>
      rows.push({
        kind: "line",
        entry,
        line,
        first: index === 0,
        last: index === entry.lines.length - 1,
        number: numbers.get(entry.entryId) ?? 0,
        status,
      }),
    );
  }

  const busy = props.busy;
  const changeLine = (
    current: EntryDraft,
    key: string,
    patch: Partial<DraftLine>,
    group?: string,
  ) =>
    props.changeDraft(
      {
        ...current,
        lines: current.lines.map((line) =>
          line.key === key ? { ...line, ...patch } : line,
        ),
      },
      group === undefined ? undefined : `${key}:${group}`,
    );
  const errorOf = (current: EntryDraft): string | null =>
    props.error !== null && props.error.at === changeTarget(current)
      ? props.error.text
      : null;
  const clip = (documentId: string, draftId: string | null, what: string) => (
    <button
      type="button"
      className="books-clip"
      aria-label={text.documentOf(what)}
      title={text.showDocument}
      onClick={() => props.showDocument(documentId, draftId)}
    >
      <FileText size={14} aria-hidden="true" />
    </button>
  );
  const editedNumber =
    draft?.entryId === null || draft === null
      ? null
      : (numbers.get(draft.entryId) ?? null);

  const cellClass = (row: JournalRow): string =>
    row.kind === "draft"
      ? `books-cell${row.waiting === null ? " is-draft" : ""}${row.index === 0 ? " is-first" : ""}`
      : `books-cell${row.first ? " is-first" : ""}${row.status === "live" ? "" : " is-dim"}`;
  const column = (
    id: string,
    label: string,
    render: (row: JournalRow, index: number) => React.ReactNode,
    options: Partial<
      Pick<CrmColumn<JournalRow>, "width" | "minWidth" | "align">
    > = {},
  ): CrmColumn<JournalRow> => ({
    id,
    label,
    kind: "display",
    ...options,
    cellProps: (row) => ({
      className: cellClass(row),
      sheetKey: sheetKeyOf(row, id),
    }),
    render,
  });
  const readonly = (
    index: number,
    id: string,
    label: string,
    content: React.ReactNode,
    align: "start" | "end" = "start",
  ) =>
    readonlySheetCell(
      index,
      id,
      label,
      // Words that are longer than their cell end in an ellipsis.
      typeof content === "string" && content !== "" ? (
        <span className="books-cell-text">{content}</span>
      ) : (
        content
      ),
      align,
    );

  const columns: CrmColumn<JournalRow>[] = [
    column(
      "date",
      text.date,
      (row, index) =>
        row.kind === "draft" ? (
          row.index === 0 ? (
            <SheetDateCell
              row={index}
              column="date"
              label={text.date}
              value={row.entry.bookDate}
              disabled={busy}
              onChange={(bookDate) =>
                props.changeDraft({ ...row.entry, bookDate }, "date")
              }
            />
          ) : null
        ) : (
          readonly(
            index,
            "date",
            text.date,
            row.first ? dayWords(row.entry.bookDate) : "",
          )
        ),
      { width: 104, minWidth: 96 },
    ),
    column(
      "number",
      text.number,
      (row, index) =>
        row.kind === "draft"
          ? row.index !== 0
            ? null
            : row.waiting !== null
              ? readonly(
                  index,
                  "number",
                  text.number,
                  <span className="books-tag is-waiting">{text.waits}</span>,
                )
              : row.entry.entryId !== null && editedNumber !== null
                ? readonly(index, "number", text.number, `#${editedNumber}`)
                : null
          : readonly(
              index,
              "number",
              text.number,
              row.first ? `#${row.number}` : "",
            ),
      { width: 88, minWidth: 56 },
    ),
    column(
      "memo",
      text.memo,
      (row, index) => {
        if (row.kind === "draft") {
          if (row.index !== 0) return null;
          const current = row.entry;
          const field = (
            <SheetInputCell
              row={index}
              column="memo"
              label={text.memo}
              placeholder={
                current.entryId === null && current.waiting === null
                  ? text.newRow
                  : text.memo
              }
              maxLength={200}
              value={current.memo}
              disabled={busy}
              onChange={(memo) =>
                props.changeDraft({ ...current, memo }, "memo")
              }
            />
          );
          const documentId = row.waiting?.documentIds[0];
          return documentId === undefined ? (
            field
          ) : (
            <div className="books-with-clip">
              {field}
              {clip(documentId, row.waiting!.draftId, current.memo)}
            </div>
          );
        }
        const tag = tagOf(text, row);
        const documentId = row.first ? row.entry.documentIds[0] : undefined;
        return (
          <div className="books-with-clip">
            {readonly(
              index,
              "memo",
              text.memo,
              row.first ? (
                <span className="books-memo">
                  <span className="books-memo-text">{row.entry.memo}</span>
                  {tag === null ? null : (
                    <span className="books-tag">{tag}</span>
                  )}
                </span>
              ) : (
                ""
              ),
            )}
            {documentId === undefined
              ? null
              : clip(documentId, null, row.entry.memo)}
          </div>
        );
      },
      { width: 190, minWidth: 160 },
    ),
    column(
      "account",
      text.account,
      (row, index) =>
        row.kind === "draft" ? (
          <LineAccountCell
            row={index}
            accounts={view.accounts}
            line={row.line}
            disabled={busy}
            onChange={(patch) => changeLine(row.entry, row.line.key, patch)}
          />
        ) : (
          readonly(index, "account", text.account, lineAccount(view, row.line))
        ),
      { width: 240 },
    ),
    column(
      "tax",
      text.tax,
      (row, index) =>
        row.kind === "line" ? (
          readonly(index, "tax", text.tax, taxShown(view, row.line.taxCategory))
        ) : (
          <LineTaxCell
            row={index}
            view={view}
            line={row.line}
            disabled={busy}
            onChange={(patch) => changeLine(row.entry, row.line.key, patch)}
          />
        ),
      { width: 236 },
    ),
    ...(["debit", "credit"] as const).map((side) =>
      column(
        side,
        text[side],
        (row, index) =>
          row.kind === "draft" ? (
            <LineAmountCell
              row={index}
              side={side}
              label={text[side]}
              line={row.line}
              disabled={busy}
              onChange={(patch) =>
                changeLine(row.entry, row.line.key, patch, side)
              }
            />
          ) : (
            readonly(
              index,
              side,
              text[side],
              row.line.side === side ? money(view, row.line.amount) : "",
              "end",
            )
          ),
        { width: 112, align: "end" },
      ),
    ),
    // The last column removes a typed line; it shows while typed rows show.
    ...(rows.every((row) => row.kind !== "draft")
      ? []
      : [
          column(
            "remove",
            "",
            (row) =>
              row.kind === "draft" && row.entry.lines.length > 2 ? (
                <RemoveLineCell
                  disabled={busy}
                  onRemove={() =>
                    props.changeDraft({
                      ...row.entry,
                      lines: row.entry.lines.filter(
                        (line) => line.key !== row.line.key,
                      ),
                    })
                  }
                />
              ) : null,
            { width: 44, minWidth: 40 },
          ),
        ]),
  ];

  const expanded = (row: JournalRow): React.ReactNode => {
    if (row.kind === "draft" && row.last) {
      const current = row.entry;
      const addLine = () =>
        props.changeDraft({
          ...current,
          lines: [...current.lines, blankLine()],
        });
      const waiting = props.waiting.find(
        (each) => each.draft.draftId === row.waiting?.draftId,
      );
      if (waiting !== undefined)
        return (
          <WaitingBar
            // The check of the supplier belongs to one row.
            key={waiting.draft.draftId}
            view={view}
            row={waiting}
            busy={busy}
            error={errorOf(current)}
            addLine={addLine}
            changeRegistration={(registrationNumber) =>
              props.changeDraft(
                { ...current, registrationNumber },
                "registration",
              )
            }
            confirm={(checked) => props.confirmWaiting(waiting, checked)}
            dismiss={() => props.dismissWaiting(waiting)}
          />
        );
      return (
        <DraftBar
          view={view}
          draft={current}
          busy={busy}
          error={errorOf(current)}
          addLine={addLine}
          changeReason={(reason) =>
            props.changeDraft({ ...current, reason }, "reason")
          }
          changeRegistration={(registrationNumber) =>
            props.changeDraft(
              { ...current, registrationNumber },
              "registration",
            )
          }
          discard={props.discard}
          submit={props.submit}
        />
      );
    }
    if (
      row.kind === "line" &&
      row.last &&
      reversing !== null &&
      reversing.entryId === row.entry.entryId
    )
      return (
        <ReverseBar
          reversing={reversing}
          busy={busy}
          error={
            props.error?.at === reversing.entryId ? props.error.text : null
          }
          change={props.changeReverse}
          cancel={props.cancelReverse}
          confirm={props.confirmReverse}
        />
      );
    return null;
  };

  const chosen =
    selected === null
      ? undefined
      : rows.find((row) => journalRowKey(row) === selected.rowId);
  const chosenColumn = columns.find((each) => each.id === selected?.column);
  const bar = barOf(text, view, chosen, selected?.column ?? "", editedNumber);
  const chosenDocument =
    chosen?.kind === "draft"
      ? chosen.waiting?.documentIds[0]
      : chosen?.entry.documentIds[0];
  const live = chosen?.kind === "line" && chosen.status === "live";

  return (
    <div className="books-sheet books-journal">
      <SheetTools>
        <SearchField
          className="books-search"
          label={text.search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {/* One filter: an icon that stays pressed while it is on. */}
        <button
          type="button"
          className="icon-button books-filter"
          aria-pressed={showAll}
          aria-label={text.showReversed}
          title={text.showReversed}
          onClick={() => setShowAll(!showAll)}
        >
          <ListFilter size={16} aria-hidden="true" />
        </button>
      </SheetTools>
      <div
        className="books-grid-frame"
        onFocus={(event) => {
          const cell = (event.target as HTMLElement).closest<HTMLElement>(
            "[data-sheet-row][data-sheet-col]",
          );
          if (cell === null) return;
          const row = rows[Number(cell.dataset.sheetRow)];
          if (row === undefined) return;
          setSelected({
            rowId: journalRowKey(row),
            column: cell.dataset.sheetCol ?? "",
          });
        }}
        onDoubleClick={(event) => {
          const cell = (event.target as HTMLElement).closest<HTMLElement>(
            "[data-sheet-row]",
          );
          const row =
            cell === null ? undefined : rows[Number(cell.dataset.sheetRow)];
          if (row?.kind === "line" && row.status === "live" && !busy)
            props.edit(row.entry);
        }}
      >
        {props.band}
        <SheetGrid
          label={text.label(monthWords(props.month))}
          className="books-grid"
          rows={rows}
          columns={columns}
          rowId={journalRowId}
          rowLabel={(row) =>
            row.kind === "draft"
              ? row.waiting === null
                ? text.newRow
                : text.waitingRow(row.entry.memo)
              : `#${row.number} ${row.entry.memo}`
          }
          renderExpandedRow={expanded}
          hideCalculations
          emptyTitle={needle === "" ? text.empty : text.noMatch}
        />
        {/* The bar of the selected cell, with the actions of its entry. It
            shows under the grid, so no row moves when a cell is selected. */}
        {chosen === undefined ? null : (
          <SheetBar
            label={messages.workbook.bar}
            row={bar.row}
            column={chosenColumn?.label ?? ""}
            fieldLabel={chosenColumn?.label ?? messages.workbook.bar}
            value={bar.value}
            canEdit={false}
            {...(bar.note === undefined ? {} : { note: bar.note })}
            actions={
              chosen?.kind === "draft" && chosenDocument !== undefined ? (
                <button
                  type="button"
                  className="sheet-bar-button"
                  onClick={() =>
                    props.showDocument(
                      chosenDocument,
                      chosen.waiting?.draftId ?? null,
                    )
                  }
                >
                  {text.showDocument}
                </button>
              ) : chosen?.kind === "line" && live && draft === null ? (
                <>
                  {chosenDocument === undefined ? null : (
                    <button
                      type="button"
                      className="sheet-bar-button"
                      onClick={() => props.showDocument(chosenDocument, null)}
                    >
                      {text.showDocument}
                    </button>
                  )}
                  <button
                    type="button"
                    className="sheet-bar-button"
                    disabled={busy}
                    onClick={() => props.edit(chosen.entry)}
                  >
                    {text.edit}
                  </button>
                  <button
                    type="button"
                    className="sheet-bar-button"
                    disabled={busy}
                    onClick={() => props.startReverse(chosen.entry)}
                  >
                    {text.reverse}
                  </button>
                </>
              ) : undefined
            }
          />
        )}
      </div>
      <p className="books-sheet-status">
        <span>
          {text.entries(shown.length)}
          {props.waiting.length === 0
            ? null
            : ` · ${text.waitingCount(props.waiting.length)}`}{" "}
          · {text.hint}
          {props.read.entriesTruncated ? ` · ${text.truncated}` : null}
        </span>
        {props.notice === null ? null : (
          <span role="status" className="books-notice">
            {props.notice}
          </span>
        )}
      </p>
    </div>
  );
}

/**
 * Why a row waits, in the person's language: the mail sender that is not
 * linked to the supplier of a bill, then each check of a receipt that Sous
 * Chef read (with the T-number of the row), of a closed day or of a payout,
 * else the reason that its maker wrote.
 */
function waitingReason(
  text: BooksText["journal"],
  draft: Readonly<{ reason: string; registrationNumber: string | null }>,
): string {
  const { registrationNumber } = draft;
  const unlinked = readUnlinkedSender(draft.reason);
  if (unlinked === null)
    return reasonSentences(text, draft.reason, registrationNumber);
  return [
    text.unlinkedSender(unlinked.sender),
    reasonSentences(text, unlinked.rest, registrationNumber),
  ].join(text.sentenceGap);
}

function reasonSentences(
  text: BooksText["journal"],
  reason: string,
  registrationNumber: string | null,
): string {
  const read = readBooksReason(reason);
  if (read === null) return reason === "" ? text.fillIn : reason;
  const number = registrationNumber ?? "";
  const sentences =
    read.kind === "receipt"
      ? [
          text.readReceipt,
          ...read.checks.map((each) => text.readChecks[each](number)),
        ]
      : read.kind === "payout"
        ? [text.payout, ...read.checks.map((each) => text.payoutChecks[each])]
        : read.kind === "statement"
          ? [
              text.statementLine,
              ...read.checks.map((each) => text.statementChecks[each]),
            ]
          : [
              text.closedDay,
              ...read.checks.map((each) => text.dayChecks[each]),
            ];
  return sentences.join(text.sentenceGap);
}

/** What the bar shows for the selected cell of the journal. */
function barOf(
  text: BooksText["journal"],
  view: SetUpBooks,
  row: JournalRow | undefined,
  column: string,
  editedNumber: number | null,
): Readonly<{ row: string; value: string; note?: string }> {
  if (row === undefined) return { row: "", value: "" };
  if (row.kind === "draft") {
    const value =
      column === "account"
        ? row.line.accountCode === ""
          ? ""
          : accountLabel(view, row.line.accountCode)
        : column === "debit" || column === "credit"
          ? row.line[column]
          : column === "memo"
            ? row.entry.memo
            : column === "date"
              ? row.entry.bookDate
              : "";
    if (row.waiting !== null)
      return {
        row: text.waitingRow(row.entry.memo),
        value,
        note: text.waitingNote(
          text.sources[row.waiting.source.kind] ?? text.otherSource,
          text.addedBy[row.waiting.actor.kind],
        ),
      };
    return {
      row:
        row.entry.entryId === null || editedNumber === null
          ? text.newRow
          : `#${editedNumber} · ${text.edited}`,
      value,
    };
  }
  const { entry, line } = row;
  const value =
    column === "date"
      ? entry.bookDate
      : column === "number"
        ? `#${row.number}`
        : column === "memo"
          ? entry.memo
          : column === "account"
            ? lineAccount(view, line)
            : column === "tax"
              ? taxShown(view, line.taxCategory)
              : column === line.side
                ? String(line.amount)
                : "";
  const source = text.sources[entry.source.kind] ?? text.otherSource;
  return {
    row: `#${row.number} ${entry.memo}`,
    value,
    note: `${source}, ${text.by[entry.actor.kind]}`,
  };
}

/** "Add a line" and the totals of typed lines, at the start of their bar. */
function LineTotals(
  props: Readonly<{
    view: SetUpBooks;
    lines: readonly DraftLine[];
    busy: boolean;
    addLine: () => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).journal;
  const totals = draftTotals(props.lines);
  const sum = (amount: number) => money(props.view, amount);
  return (
    <>
      <Button variant="link" disabled={props.busy} onClick={props.addLine}>
        {text.addLine}
      </Button>
      <span className="books-muted" aria-live="polite">
        {text.totals(sum(totals.debit), sum(totals.credit))}{" "}
        {totals.debit === totals.credit
          ? totals.debit > 0
            ? text.balanced
            : null
          : text.unbalanced(sum(Math.abs(totals.debit - totals.credit)))}
      </span>
      <span className="books-spacer" />
    </>
  );
}

function DraftBar(
  props: Readonly<{
    view: SetUpBooks;
    draft: EntryDraft;
    busy: boolean;
    error: string | null;
    addLine: () => void;
    changeReason: (reason: string) => void;
    changeRegistration: (registrationNumber: string) => void;
    discard: () => void;
    submit: () => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).journal;
  const { draft, busy } = props;
  const correction = draft.entryId !== null;
  return (
    <div className="books-draft">
      <div className="books-draft-bar">
        {correction ? (
          <input
            className="books-field books-reason"
            aria-label={text.correctionReason}
            placeholder={text.correctionReason}
            maxLength={200}
            value={draft.reason}
            disabled={busy}
            onChange={(event) => props.changeReason(event.target.value)}
          />
        ) : null}
        <RegistrationField
          draft={draft}
          busy={busy}
          change={props.changeRegistration}
        />
        <LineTotals
          view={props.view}
          lines={draft.lines}
          busy={busy}
          addLine={props.addLine}
        />
        <Button variant="secondary" disabled={busy} onClick={props.discard}>
          {text.discard}
        </Button>
        <Button
          variant="primary"
          disabled={busy || readyEntry(draft) === null}
          onClick={props.submit}
        >
          {correction
            ? busy
              ? text.saving
              : text.save
            : busy
              ? text.posting
              : text.post}
        </Button>
      </div>
      {correction ? <p className="books-muted">{text.correctionNote}</p> : null}
      {props.error === null ? null : (
        <p className="error-text" role="alert">
          {props.error}
        </p>
      )}
    </div>
  );
}

/**
 * The bar under a row that waits: what to check first, then the checks at
 * the start of one line and the two decisions at its end. The document opens
 * from the clip of the row's memo.
 */
function WaitingBar(
  props: Readonly<{
    view: SetUpBooks;
    row: WaitingRow;
    busy: boolean;
    error: string | null;
    addLine: () => void;
    changeRegistration: (registrationNumber: string) => void;
    confirm: (supplierChecked: boolean) => void;
    dismiss: () => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).journal;
  const { row, busy } = props;
  // A bill from a mail sender with no link posts after the person's check.
  const check = useSupplierCheck(row.draft);
  // A supplier's bill takes the T-number of the Supplier Directory.
  const bill = booksBillSubAccount(row.draft.lines) !== null;
  return (
    <div className="books-draft books-waiting-bar">
      <p className="books-waiting-reason">{waitingReason(text, row.draft)}</p>
      <div className="books-draft-bar">
        {bill ? null : (
          <RegistrationField
            draft={row.current}
            busy={busy}
            change={props.changeRegistration}
          />
        )}
        <LineTotals
          view={props.view}
          lines={row.current.lines}
          busy={busy}
          addLine={props.addLine}
        />
        <span className="books-decisions">
          <Button variant="secondary" disabled={busy} onClick={props.dismiss}>
            {text.notForShop}
          </Button>
          <Button
            variant="primary"
            disabled={busy || readyEntry(row.current) === null || check.blocks}
            onClick={() => props.confirm(check.checked)}
          >
            {busy ? text.confirming : text.confirm}
          </Button>
        </span>
      </div>
      {check.view(busy)}
      {props.error === null ? null : (
        <p className="error-text" role="alert">
          {props.error}
        </p>
      )}
    </div>
  );
}

/**
 * The T-number of the seller of a purchase, from its paper: a person types
 * it, corrects a misread one or clears it. A value that is not `T` and 13
 * digits keeps the post or the confirm off and says so.
 */
function RegistrationField(
  props: Readonly<{
    draft: EntryDraft;
    busy: boolean;
    change: (registrationNumber: string) => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).journal;
  const invalid = typedRegistrationNumber(props.draft) === undefined;
  const hintId = React.useId();
  return (
    <>
      <input
        className="books-field books-registration"
        aria-label={text.registrationNumber}
        aria-invalid={invalid}
        aria-describedby={invalid ? hintId : undefined}
        placeholder={text.registrationNumber}
        maxLength={20}
        value={props.draft.registrationNumber}
        disabled={props.busy}
        onChange={(event) => props.change(event.target.value)}
      />
      {invalid ? (
        <span id={hintId} className="error-text">
          {text.registrationNumberHint}
        </span>
      ) : null}
    </>
  );
}

function ReverseBar(
  props: Readonly<{
    reversing: ReverseDraft;
    busy: boolean;
    error: string | null;
    change: (next: ReverseDraft) => void;
    cancel: () => void;
    confirm: () => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).journal;
  const { reversing, busy } = props;
  return (
    <div className="books-draft">
      <div className="books-draft-bar">
        <input
          // The reason is the one field of a reversal.
          autoFocus
          className="books-field books-reason"
          aria-label={text.reverseReason}
          placeholder={text.reverseReason}
          maxLength={200}
          value={reversing.reason}
          disabled={busy}
          onChange={(event) =>
            props.change({ ...reversing, reason: event.target.value })
          }
        />
        <span className="books-spacer" />
        <Button variant="secondary" disabled={busy} onClick={props.cancel}>
          {text.cancel}
        </Button>
        <Button
          variant="danger"
          disabled={busy || reversing.reason.trim() === ""}
          onClick={props.confirm}
        >
          {busy ? text.reversing : text.confirmReverse}
        </Button>
      </div>
      <p className="books-muted">{text.reverseNote}</p>
      {props.error === null ? null : (
        <p className="error-text" role="alert">
          {props.error}
        </p>
      )}
    </div>
  );
}
