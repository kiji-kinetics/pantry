import React from "react";
import {
  ledgerEntryStatus,
  type LedgerEntry,
  type LedgerLine,
} from "@kiji-kinetics/ledger-contracts";
import type { BooksMonthView } from "@kiji-kinetics/area-books-contract/ui/books-view";
import {
  Button,
  type CrmColumn,
  readonlySheetCell,
  SheetBar,
  SheetGrid,
  Switch,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES, type BooksText } from "./books-messages";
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
  type DraftLine,
  type EntryDraft,
} from "./entry-draft";
import {
  LineAccountCell,
  LineAmountCell,
  RemoveLineCell,
  SheetInputCell,
} from "./line-cells";

/*
 * The Journal sheet of the Books workbook (仕訳帳): each line of each entry of
 * the month is a row, the newest entry on top. A new entry and an entry in
 * edit are rows of the same grid with fields in their cells. The bar above
 * the grid shows the selected cell and the actions of its entry.
 */

type Status = ReturnType<typeof ledgerEntryStatus>;

type JournalRow =
  | Readonly<{ kind: "draft"; line: DraftLine; index: number; last: boolean }>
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
  reversing: ReverseDraft | null;
  /** A post, a save or a reversal runs. */
  busy: boolean;
  /** The refusal of the last change, in words. */
  error: string | null;
  notice: string | null;
  changeDraft: (next: EntryDraft, group?: string) => void;
  edit: (entry: LedgerEntry) => void;
  discard: () => void;
  submit: () => void;
  startReverse: (entry: LedgerEntry) => void;
  changeReverse: (next: ReverseDraft) => void;
  cancelReverse: () => void;
  confirmReverse: () => void;
}>;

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
  const [selected, setSelected] = React.useState<{
    row: number;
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

  const draftRows = (current: EntryDraft): JournalRow[] =>
    current.lines.map((line, index) => ({
      kind: "draft",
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
    key: string,
    patch: Partial<DraftLine>,
    group?: string,
  ) => {
    if (draft === null) return;
    props.changeDraft(
      {
        ...draft,
        lines: draft.lines.map((line) =>
          line.key === key ? { ...line, ...patch } : line,
        ),
      },
      group === undefined ? undefined : `${key}:${group}`,
    );
  };
  const editedNumber =
    draft?.entryId === null || draft === null
      ? null
      : (numbers.get(draft.entryId) ?? null);

  const cellClass = (row: JournalRow): string =>
    row.kind === "draft"
      ? `books-cell is-draft${row.index === 0 ? " is-first" : ""}`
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
    cellProps: (row) => ({ className: cellClass(row) }),
    render,
  });
  const readonly = (
    index: number,
    id: string,
    label: string,
    content: React.ReactNode,
    align: "start" | "end" = "start",
  ) => readonlySheetCell(index, id, label, content, align);

  const columns: CrmColumn<JournalRow>[] = [
    column(
      "date",
      text.date,
      (row, index) =>
        row.kind === "draft" ? (
          row.index === 0 && draft !== null ? (
            <SheetInputCell
              row={index}
              column="date"
              type="date"
              label={text.date}
              value={draft.bookDate}
              disabled={busy}
              onChange={(bookDate) =>
                props.changeDraft({ ...draft, bookDate }, "date")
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
      { width: 124 },
    ),
    column(
      "number",
      text.number,
      (row, index) =>
        row.kind === "draft"
          ? row.index === 0 && editedNumber !== null
            ? readonly(index, "number", text.number, `#${editedNumber}`)
            : null
          : readonly(
              index,
              "number",
              text.number,
              row.first ? `#${row.number}` : "",
            ),
      { width: 64 },
    ),
    column(
      "memo",
      text.memo,
      (row, index) => {
        if (row.kind === "draft")
          return row.index === 0 && draft !== null ? (
            <SheetInputCell
              row={index}
              column="memo"
              label={text.memo}
              placeholder={draft.entryId === null ? text.newRow : text.memo}
              maxLength={200}
              value={draft.memo}
              disabled={busy}
              onChange={(memo) => props.changeDraft({ ...draft, memo }, "memo")}
            />
          ) : null;
        const tag = tagOf(text, row);
        return readonly(
          index,
          "memo",
          text.memo,
          row.first ? (
            <span className="books-memo">
              <span className="books-memo-text">{row.entry.memo}</span>
              {tag === null ? null : <span className="books-tag">{tag}</span>}
            </span>
          ) : (
            ""
          ),
        );
      },
      { minWidth: 180 },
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
            onChange={(patch) => changeLine(row.line.key, patch)}
          />
        ) : (
          readonly(index, "account", text.account, lineAccount(view, row.line))
        ),
      { width: 240 },
    ),
    column(
      "tax",
      text.tax,
      (row, index) => {
        if (row.kind === "line")
          return readonly(
            index,
            "tax",
            text.tax,
            taxShown(view, row.line.taxCategory),
          );
        const account = view.accounts.find(
          (each) => each.code === row.line.accountCode,
        );
        const sub = account?.subAccounts.find(
          (each) => each.code === row.line.subAccountCode,
        );
        const code = sub?.defaultTaxCategory ?? account?.defaultTaxCategory;
        return readonly(
          index,
          "tax",
          text.tax,
          code === undefined ? (
            ""
          ) : (
            <span className="books-muted">{taxShown(view, code)}</span>
          ),
        );
      },
      { width: 150 },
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
              onChange={(patch) => changeLine(row.line.key, patch, side)}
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
    // The last column removes a typed line; it shows while a draft is open.
    ...(draft === null
      ? []
      : [
          column(
            "remove",
            "",
            (row) =>
              row.kind === "draft" &&
              draft !== null &&
              draft.lines.length > 2 ? (
                <RemoveLineCell
                  disabled={busy}
                  onRemove={() =>
                    props.changeDraft({
                      ...draft,
                      lines: draft.lines.filter(
                        (line) => line.key !== row.line.key,
                      ),
                    })
                  }
                />
              ) : null,
            { width: 44 },
          ),
        ]),
  ];

  const expanded = (row: JournalRow): React.ReactNode => {
    if (row.kind === "draft" && row.last && draft !== null)
      return (
        <DraftBar
          view={view}
          draft={draft}
          busy={busy}
          error={props.error}
          addLine={() =>
            props.changeDraft({
              ...draft,
              lines: [...draft.lines, blankLine()],
            })
          }
          changeReason={(reason) =>
            props.changeDraft({ ...draft, reason }, "reason")
          }
          discard={props.discard}
          submit={props.submit}
        />
      );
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
          error={props.error}
          change={props.changeReverse}
          cancel={props.cancelReverse}
          confirm={props.confirmReverse}
        />
      );
    return null;
  };

  const chosen = selected === null ? undefined : rows[selected.row];
  const chosenColumn = columns.find((each) => each.id === selected?.column);
  const bar = barOf(text, view, chosen, selected?.column ?? "", editedNumber);
  const live = chosen?.kind === "line" && chosen.status === "live";

  return (
    <div className="books-sheet">
      <div className="books-sheet-tools">
        <input
          type="search"
          className="books-search"
          placeholder={text.search}
          aria-label={text.search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <label className="books-switch">
          <Switch checked={showAll} onCheckedChange={setShowAll} />
          {text.showReversed}
        </label>
        <span className="books-sheet-name">
          {text.label(monthWords(props.month))}
        </span>
      </div>
      <div
        className="books-grid-frame"
        onFocus={(event) => {
          const cell = (event.target as HTMLElement).closest<HTMLElement>(
            "[data-sheet-row][data-sheet-col]",
          );
          if (cell === null) return;
          setSelected({
            row: Number(cell.dataset.sheetRow),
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
        <SheetBar
          label={messages.workbook.bar}
          row={bar.row}
          column={chosenColumn?.label ?? ""}
          fieldLabel={chosenColumn?.label ?? messages.workbook.bar}
          value={bar.value}
          canEdit={false}
          {...(bar.note === undefined ? {} : { note: bar.note })}
          actions={
            chosen?.kind === "line" && live && draft === null ? (
              <>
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
        <SheetGrid
          label={text.label(monthWords(props.month))}
          className="books-grid"
          rows={rows}
          columns={columns}
          rowId={(row) =>
            row.kind === "draft"
              ? `draft:${row.line.key}`
              : `${row.entry.entryId}:${row.line.lineNo}`
          }
          rowLabel={(row) =>
            row.kind === "draft"
              ? text.newRow
              : `#${row.number} ${row.entry.memo}`
          }
          renderExpandedRow={expanded}
          hideCalculations
          emptyTitle={needle === "" ? text.empty : text.noMatch}
        />
      </div>
      <p className="books-sheet-status">
        <span>
          {text.entries(shown.length)} · {text.hint}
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

/** What the bar shows for the selected cell of the journal. */
function barOf(
  text: BooksText["journal"],
  view: SetUpBooks,
  row: JournalRow | undefined,
  column: string,
  editedNumber: number | null,
): Readonly<{ row: string; value: string; note?: string }> {
  if (row === undefined) return { row: "", value: "" };
  if (row.kind === "draft")
    return {
      row:
        editedNumber === null
          ? text.newRow
          : `#${editedNumber} · ${text.edited}`,
      value:
        column === "account"
          ? row.line.accountCode === ""
            ? ""
            : accountLabel(view, row.line.accountCode)
          : column === "debit" || column === "credit"
            ? row.line[column]
            : "",
    };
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

function DraftBar(
  props: Readonly<{
    view: SetUpBooks;
    draft: EntryDraft;
    busy: boolean;
    error: string | null;
    addLine: () => void;
    changeReason: (reason: string) => void;
    discard: () => void;
    submit: () => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).journal;
  const { draft, busy } = props;
  const totals = draftTotals(draft.lines);
  const sum = (amount: number) => money(props.view, amount);
  const correction = draft.entryId !== null;
  return (
    <div className="books-draft">
      <div className="books-draft-bar">
        {correction ? (
          <input
            className="books-reason"
            aria-label={text.correctionReason}
            placeholder={text.correctionReason}
            maxLength={200}
            value={draft.reason}
            disabled={busy}
            onChange={(event) => props.changeReason(event.target.value)}
          />
        ) : null}
        <Button variant="link" disabled={busy} onClick={props.addLine}>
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
          className="books-reason"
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
