import { useSurfacePlace } from "@kiji-kinetics/ui/features/surface-observation";
import React from "react";
import type {
  LedgerDocumentFound,
  LedgerDocumentQuery,
} from "@kiji-kinetics/ledger-contracts";
import {
  Button,
  SearchField,
  DateField,
  readonlySheetCell,
  SheetGrid,
  useLatestRead,
  type CrmColumn,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";

import { BOOKS_MESSAGES } from "./books-messages";
import { OfficeRuleNote } from "./office-rule";
import { SheetTools } from "./sheet-tools";
import { dayWords, failureText, money, type SetUpBooks } from "./books-format";
import { searchDocuments } from "./requests";

/*
 * The Documents sheet (Plan 110, phase 5): each bill and receipt of the books,
 * with the date, the amount and the counterparty of the entry that it proves.
 * A search by a date range, an amount range and part of the counterparty
 * works with each part alone or with them together (電子帳簿保存法). A row
 * shows its document in the band above the sheet. Each cell has the key of
 * its document and column, the same on each screen.
 */

type Search = Readonly<{
  from: string;
  to: string;
  minAmount: string;
  maxAmount: string;
  counterparty: string;
}>;

const NO_SEARCH: Search = {
  from: "",
  to: "",
  minAmount: "",
  maxAmount: "",
  counterparty: "",
};

/** A search waits this long after the last key before it reads. */
const SEARCH_DELAY_MS = 300;

type DocumentRow = LedgerDocumentFound & Readonly<{ index: number }>;

function wholeYen(typed: string): number | undefined {
  const digits = typed.replace(/[^0-9]/gu, "");
  return digits === "" ? undefined : Number(digits);
}

/** The query of the engine for what the person typed. */
function queryOf(search: Search): LedgerDocumentQuery {
  const minAmount = wholeYen(search.minAmount);
  const maxAmount = wholeYen(search.maxAmount);
  const counterparty = search.counterparty.trim();
  return {
    ...(search.from === "" ? {} : { from: search.from }),
    ...(search.to === "" ? {} : { to: search.to }),
    ...(minAmount === undefined ? {} : { minAmount }),
    ...(maxAmount === undefined ? {} : { maxAmount }),
    ...(counterparty === "" ? {} : { counterparty }),
  };
}

export function DocumentsSheet(
  props: Readonly<{
    organisationId: string;
    view: SetUpBooks;
    /** Grows with each change of the books, so the list reads again. */
    changes: number;
    band: React.ReactNode;
    shownDocumentId: string | null;
    showDocument: (documentId: string) => void;
    /** Opens the Settings dialog, where the office rule is adopted. */
    openSettings: () => void;
  }>,
): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.documents;
  const { organisationId, view } = props;
  const [search, setSearch] = React.useState<Search>(NO_SEARCH);
  const [query, setQuery] = React.useState<LedgerDocumentQuery>({});
  React.useEffect(() => {
    const timer = setTimeout(() => setQuery(queryOf(search)), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);
  const reader = React.useCallback(
    (signal: AbortSignal) => searchDocuments(organisationId, query, signal),
    [organisationId, query],
  );
  const list = useLatestRead(reader, { reloadOn: props.changes });
  const change = (part: Partial<Search>) =>
    setSearch((current) => ({ ...current, ...part }));
  useSurfacePlace({
    page: "books",
    search: {
      words: search.counterparty,
      write: (counterparty) => change({ counterparty }),
    },
  });
  const searching = Object.keys(queryOf(search)).length > 0;
  const read = list.read;

  const cell = (
    row: DocumentRow,
    column: string,
    label: string,
    content: React.ReactNode,
    align: "start" | "end" = "start",
  ) =>
    readonlySheetCell(
      row.index,
      column,
      label,
      // Words that are longer than their cell end in an ellipsis.
      typeof content === "string" && content !== "" ? (
        <span className="books-cell-text">{content}</span>
      ) : (
        content
      ),
      align,
      `${row.document.documentId}:${column}`,
    );
  const columns: CrmColumn<DocumentRow>[] = [
    {
      id: "date",
      label: text.date,
      width: 116,
      kind: "display",
      render: (row) =>
        cell(
          row,
          "date",
          text.date,
          row.bookDate === null ? "" : dayWords(row.bookDate),
        ),
    },
    {
      id: "counterparty",
      label: text.counterparty,
      minWidth: 180,
      kind: "display",
      render: (row) =>
        cell(row, "counterparty", text.counterparty, row.counterparty ?? ""),
    },
    {
      id: "kind",
      label: text.kind,
      width: 140,
      kind: "display",
      render: (row) =>
        cell(row, "kind", text.kind, messages.band.kinds[row.document.kind]),
    },
    {
      id: "amount",
      label: text.amount,
      width: 120,
      kind: "display",
      render: (row) =>
        cell(
          row,
          "amount",
          text.amount,
          row.amount === null ? "" : money(view, row.amount),
          "end",
        ),
    },
    {
      id: "file",
      label: text.file,
      minWidth: 180,
      kind: "display",
      render: (row) =>
        cell(
          row,
          "file",
          text.file,
          <span className="books-cell-text books-muted">
            {row.document.fileName}
          </span>,
        ),
    },
    {
      id: "arrived",
      label: text.arrived,
      width: 170,
      kind: "display",
      render: (row) =>
        cell(
          row,
          "arrived",
          text.arrived,
          <span className="books-cell-text books-muted">
            {new Date(row.document.receivedAt).toLocaleString(portalLocale(), {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </span>,
        ),
    },
    {
      id: "entries",
      label: text.entries,
      width: 90,
      kind: "display",
      render: (row) =>
        cell(
          row,
          "entries",
          text.entries,
          String(row.document.entryIds.length),
          "end",
        ),
    },
  ];

  return (
    <div className="books-sheet">
      {props.band}
      <SheetTools>
        <div
          className="books-doc-search"
          role="search"
          aria-label={text.search}
        >
          <span className="books-pair">
            <DateField
              label={text.from}
              value={search.from}
              placeholder={text.from}
              onChange={(from) => change({ from })}
            />
            <span className="books-muted">{text.to}</span>
            <DateField
              label={text.toDate}
              value={search.to}
              placeholder={text.toDate}
              onChange={(to) => change({ to })}
            />
          </span>
          <span className="books-pair">
            <input
              className="books-field books-amount-input"
              inputMode="numeric"
              aria-label={text.minAmount}
              placeholder={text.minAmount}
              value={search.minAmount}
              onChange={(event) => change({ minAmount: event.target.value })}
            />
            <span className="books-muted">{text.to}</span>
            <input
              className="books-field books-amount-input"
              inputMode="numeric"
              aria-label={text.maxAmount}
              placeholder={text.maxAmount}
              value={search.maxAmount}
              onChange={(event) => change({ maxAmount: event.target.value })}
            />
          </span>
          <SearchField
            className="books-search"
            label={text.counterparty}
            placeholder={text.counterpartyHint}
            maxLength={120}
            value={search.counterparty}
            onChange={(event) => change({ counterparty: event.target.value })}
          />
          {searching ? (
            <Button variant="link" onClick={() => setSearch(NO_SEARCH)}>
              {text.clear}
            </Button>
          ) : null}
        </div>
      </SheetTools>
      <OfficeRuleNote
        view={view}
        showDocument={props.showDocument}
        openSettings={props.openSettings}
      />
      {read.kind === "loading" ? (
        <PageSkeleton label={text.loading} />
      ) : read.kind === "failed" ? (
        <RecoverableError
          message={failureText(read.error, messages)}
          action={
            <Button onClick={() => void list.retry()}>{messages.retry}</Button>
          }
        />
      ) : (
        <div className="books-grid-frame">
          <SheetGrid
            label={text.title}
            className="books-grid"
            rows={read.value.documents.map((each, index) => ({
              ...each,
              index,
            }))}
            rowId={(row) => row.document.documentId}
            rowLabel={(row) =>
              `${row.bookDate ?? ""} ${row.counterparty ?? row.document.fileName}`
            }
            columns={columns}
            hideCalculations
            isRowActive={(row) =>
              row.document.documentId === props.shownDocumentId
            }
            onRowClick={(row) => props.showDocument(row.document.documentId)}
            emptyTitle={searching ? text.noMatch : text.none}
            emptyDescription={searching ? text.noMatchDetail : text.noneDetail}
          />
          <p className="books-sheet-status">
            <span>{text.count(read.value.documents.length)}</span>
            {read.value.truncated ? <span>{text.truncated}</span> : null}
          </p>
        </div>
      )}
    </div>
  );
}
