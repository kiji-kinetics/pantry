// The month pack (Plan 110 phase 4): the ledger part of the pack that a shop
// gives its accountant, and the file of each month in the archive download.
// It writes nothing. It gives three CSV files and the list of the month's
// documents; the app adds its own files, such as the waste list, and builds
// the ZIP file with the bytes of each document from the document file route.
//
// - `journal.csv`: one row for each line of each entry of the month, in book
//   order. The rows of one entry share its number, so an entry of five lines
//   keeps its five rows together. A reversal and the entry that it reverses
//   are both in it, with their status, so the totals equal the trial balance.
// - `trial-balance.csv`: the trial balance at the end of the month, with a
//   total row.
// - `documents.csv`: each document of the month with its entries and its
//   SHA-256, and its path in the pack.
import {
  ledgerEntryStatus,
  ledgerLocalDate,
  ledgerLocalDateTime,
  type LedgerDocument,
  type LedgerEntry,
  type LedgerMonthPack,
} from "@kiji-kinetics/ledger-contracts";
import { csvText, type CsvCell } from "@kiji-kinetics/std/csv";

import { refused, type LedgerBooksStore, type LedgerOutcome } from "./books.ts";
import { periodState } from "./books-rows.ts";
import { monthDocuments } from "./documents.ts";
import { PACK_CSV_LABELS } from "./packs/csv-labels.ts";
import { ledgerPack } from "./packs/index.ts";
import { trialBalance } from "./reports.ts";
import { sqlOptionalText, sqlRows, sqlText } from "./sql.ts";

const FILE_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "text/csv": "csv",
  "text/plain": "txt",
};

type Named = Readonly<{ nameJa: string; nameEn: string }>;

/** The debit total of an entry: the amount of a receipt or a bill. */
function entryAmount(entry: LedgerEntry): number {
  return entry.lines
    .filter((line) => line.side === "debit")
    .reduce((sum, line) => sum + line.amount, 0);
}

export function monthPack(
  sql: SqlStorage,
  store: LedgerBooksStore,
  month: string,
): LedgerOutcome<LedgerMonthPack> {
  const books = store.books();
  if (books === undefined)
    return refused("books_not_set_up", "Set up the books first");
  const pack = ledgerPack(books.pack);
  const labels = PACK_CSV_LABELS[pack.language];
  const name = (each: Named) =>
    pack.language === "ja" ? each.nameJa : each.nameEn;
  const accounts = store.accounts();
  const accountOf = new Map(accounts.map((each) => [each.code, each]));
  const taxName = new Map(
    pack.taxCategories.map((each) => [each.code, name(each)]),
  );
  const invoiceName = new Map(
    pack.invoiceStates.map((each) => [each.code, name(each)]),
  );

  const entries = store.monthEntries(month);
  const numbers = new Map([
    ...store.entryNumbers(
      entries.flatMap((each) =>
        [each.reversesEntryId, each.replacesEntryId].filter(
          (id): id is string => id !== null,
        ),
      ),
    ),
    ...entries.map((each) => [each.entryId, each.seq] as const),
  ]);
  const numberOf = (entryId: string | null) =>
    entryId === null ? null : (numbers.get(entryId) ?? null);
  let debitTotal = 0;
  let creditTotal = 0;
  const journalRows = entries.flatMap((entry) =>
    entry.lines.map((line): CsvCell[] => {
      if (line.side === "debit") debitTotal += line.amount;
      else creditTotal += line.amount;
      const account = accountOf.get(line.accountCode);
      const subAccount =
        line.subAccountCode === null
          ? undefined
          : account?.subAccounts.find(
              (each) => each.code === line.subAccountCode,
            );
      return [
        entry.seq,
        entry.bookDate,
        line.lineNo,
        line.accountCode,
        account === undefined ? line.accountCode : name(account),
        subAccount === undefined
          ? (line.subAccountCode ?? "")
          : name(subAccount),
        line.side === "debit" ? line.amount : null,
        line.side === "credit" ? line.amount : null,
        taxName.get(line.taxCategory) ?? line.taxCategory,
        line.taxAmount,
        line.invoiceState === null
          ? ""
          : (invoiceName.get(line.invoiceState) ?? line.invoiceState),
        entry.counterparty,
        entry.registrationNumber ?? "",
        line.memo === "" ? entry.memo : line.memo,
        labels.status[ledgerEntryStatus(entry)],
        numberOf(entry.reversesEntryId),
        numberOf(entry.replacesEntryId),
        `${entry.source.kind}:${entry.source.id}`,
        entry.entryId,
      ];
    }),
  );

  const balance = trialBalance(sql, books, accounts, month);
  const balanceRows: CsvCell[][] = [
    ...balance.rows.map((row): CsvCell[] => {
      const account = accountOf.get(row.accountCode);
      return [
        row.accountCode,
        account === undefined ? row.accountCode : name(account),
        account === undefined ? "" : labels.accountKind[account.kind],
        row.opening,
        row.debit,
        row.credit,
        row.closing,
      ];
    }),
    [
      null,
      labels.total,
      null,
      null,
      balance.debitTotal,
      balance.creditTotal,
      null,
    ],
  ];

  const entryOf = new Map(entries.map((each) => [each.entryId, each]));
  const documents = monthDocuments(
    sql,
    store.scannerRule(),
    month,
    pack.timeZone,
  ).map((document) => ({
    document,
    path: documentPath(document, pack.timeZone),
    entries: document.entryIds.flatMap((id) => {
      const entry = entryOf.get(id);
      return entry === undefined ? [] : [entry];
    }),
  }));
  const documentRows = documents.map(
    ({ document, path, entries: proved }): CsvCell[] => {
      // The facts of the live entry that the document proves (the last one
      // linked): after a correction, the first entry is the replaced one.
      const live = proved.findLast(
        (each) => ledgerEntryStatus(each) === "live",
      );
      return [
        live?.bookDate ?? ledgerLocalDate(document.receivedAt, pack.timeZone),
        live?.counterparty ?? "",
        live?.registrationNumber ?? "",
        live === undefined ? null : entryAmount(live),
        proved.map((each) => each.seq).join(" "),
        labels.documentKind[document.kind],
        path,
        document.fileName,
        document.sha256,
        document.byteSize,
        ledgerLocalDateTime(document.receivedAt, pack.timeZone).replace(
          "T",
          " ",
        ),
        labels.mark[document.mark],
      ];
    },
  );

  const period = sqlRows(
    sql,
    "SELECT state, closed_at FROM ledger_period WHERE month = ?",
    month,
  )[0];
  return {
    ok: true,
    value: {
      month,
      state:
        period === undefined ? "open" : periodState(sqlText(period, "state")),
      closedAt:
        period === undefined ? null : sqlOptionalText(period, "closed_at"),
      language: pack.language,
      timeZone: pack.timeZone,
      entryCount: entries.length,
      lineCount: journalRows.length,
      debitTotal,
      creditTotal,
      files: [
        { path: "journal.csv", text: csvText(labels.journal, journalRows) },
        {
          path: "trial-balance.csv",
          text: csvText(labels.trialBalance, balanceRows),
        },
        {
          path: "documents.csv",
          text: csvText(labels.documents, documentRows),
        },
      ],
      documents: documents.map(({ document, path }) => ({
        documentId: document.documentId,
        path,
        sha256: document.sha256,
        byteSize: document.byteSize,
        receivedLocal: ledgerLocalDateTime(document.receivedAt, pack.timeZone),
      })),
    },
  };
}

/** `documents/<date of arrival>-<first 16 of the SHA-256>.<ext>`. */
function documentPath(document: LedgerDocument, timeZone: string): string {
  const extension = FILE_EXTENSIONS[document.contentType] ?? "bin";
  return `documents/${ledgerLocalDate(document.receivedAt, timeZone)}-${document.sha256.slice(0, 16)}.${extension}`;
}
