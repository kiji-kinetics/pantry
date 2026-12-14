// The month pack (Plan 110 phase 4): one ZIP file for one month of the books,
// for a shop that still has an accountant and for the archive download. The
// engine gives the journal, the trial balance and the list of documents;
// Books adds the waste list of Kitchen and the stock list that the stock of
// the month keeps (`stock-value.csv`), and streams the bytes of each
// document from the engine, one file at a time, so the memory holds one file
// and not the month. Each document's bytes are checked against its size and
// its SHA-256 before they go into the ZIP file: a pack never holds a file
// that is not the one that the books keep.
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  ledgerLocalDateTime,
  ledgerMonthStart,
  ledgerNextMonth,
  type LedgerMonthPack,
  type LedgerPackLanguage,
} from "@kiji-kinetics/ledger-contracts";
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import { sha256Hex } from "@kiji-kinetics/std";
import { csvText } from "@kiji-kinetics/std/csv";
import { zipStream, type ZipFile } from "@kiji-kinetics/std/zip";

import {
  boundLedger,
  failure,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { keptStockList } from "./month-stock";
import { PACK_LABELS } from "./pack-labels";
import { booksWasteList, type BooksWasteRow } from "./waste-list";

/** The ZIP file of a month, as the route sends it. */
export type BooksMonthPackFile = Readonly<{
  fileName: string;
  body: ReadableStream<Uint8Array>;
}>;

const WASTE_LABELS: Readonly<
  Record<
    LedgerPackLanguage,
    Readonly<{
      header: readonly string[];
      reason: Readonly<Record<BooksWasteRow["reason"], string>>;
    }>
  >
> = {
  ja: {
    header: [
      "日時",
      "品目",
      "数量",
      "単位",
      "理由",
      "原価",
      "原価の根拠",
      "備考",
    ],
    reason: { waste: "廃棄", damage: "破損" },
  },
  en: {
    header: [
      "Time",
      "Item",
      "Quantity",
      "Unit",
      "Reason",
      "Cost",
      "Cost basis",
      "Note",
    ],
    reason: { waste: "Waste", damage: "Damage" },
  },
};

/** `waste.csv`: each waste and damage movement of the month (section 2). */
function wasteCsv(
  pack: LedgerMonthPack,
  rows: readonly BooksWasteRow[],
): string {
  const labels = WASTE_LABELS[pack.language];
  const { unit, basis } = PACK_LABELS[pack.language];
  return csvText(
    labels.header,
    rows.map((row) => [
      ledgerLocalDateTime(row.occurredAt, pack.timeZone).replace("T", " "),
      row.itemName,
      row.quantity,
      unit[row.unit] ?? row.unit,
      labels.reason[row.reason],
      row.costMinor,
      row.costBasis === null ? "" : basis[row.costBasis],
      row.note,
    ]),
  );
}

/**
 * The pack of one month as a ZIP stream. The ledger part and the waste list
 * are read first, so a refusal answers before any byte goes out; the
 * documents follow, one at a time.
 */
export async function readBooksMonthPack(
  scope: BooksScope,
  input: Readonly<{ month: string; env: Env; now: number }>,
): Promise<BooksResult<BooksMonthPackFile>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const pack = await ledger.monthPack(booksId, input.month);
  if (!pack.ok) return { ok: false, error: failure(pack) };
  const waste = await booksWasteList.use()({
    env: input.env,
    db: scope.db,
    organisationId: scope.organisationId,
    from: ledgerMonthStart(input.month, pack.value.timeZone),
    to: ledgerMonthStart(ledgerNextMonth(input.month), pack.value.timeZone),
  });
  if (!waste.ok)
    return {
      ok: false,
      error: { code: "books_waste_unavailable", status: 503 },
    };
  const stock = await stockListOf(ledger, booksId, pack.value);
  if (!stock.ok) return stock;
  const built = ledgerLocalDateTime(
    new Date(input.now).toISOString(),
    pack.value.timeZone,
  );
  return {
    ok: true,
    value: {
      fileName: `books-${input.month}.zip`,
      body: zipStream(
        packFiles(ledger, booksId, pack.value, {
          waste: waste.value,
          stock: stock.value,
          built,
        }),
      ),
    },
  };
}

/**
 * What the pack of a month holds, with no file: for the chat agent
 * (`books_month_export`). The file opens in the Portal only, so no amount
 * of the books leaves through a chat.
 */
export async function readBooksMonthPackSummary(
  scope: BooksScope,
  month: string,
): Promise<
  BooksResult<
    Readonly<{
      month: string;
      state: LedgerMonthPack["state"];
      closedAt: string | null;
      entryCount: number;
      lineCount: number;
      debitTotal: number;
      creditTotal: number;
      documentCount: number;
      files: readonly string[];
    }>
  >
> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const pack = await ledger.monthPack(booksId, month);
  if (!pack.ok) return { ok: false, error: failure(pack) };
  const value = pack.value;
  const stock = await stockListOf(ledger, booksId, value);
  if (!stock.ok) return stock;
  return {
    ok: true,
    value: {
      month: value.month,
      state: value.state,
      closedAt: value.closedAt,
      entryCount: value.entryCount,
      lineCount: value.lineCount,
      debitTotal: value.debitTotal,
      creditTotal: value.creditTotal,
      documentCount: value.documents.length,
      files: [
        ...value.files.map((file) => file.path),
        "waste.csv",
        ...(stock.value === null ? [] : ["stock-value.csv"]),
        "documents/",
      ],
    },
  };
}

/**
 * The kept stock list of the month (`stock-value.csv`), or null when the
 * month has no stock entry. Its entries name it, so the pack's documents
 * hold it with its size and SHA-256.
 */
async function stockListOf(
  ledger: LedgerClient,
  booksId: string,
  pack: LedgerMonthPack,
): Promise<BooksResult<LedgerMonthPack["documents"][number] | null>> {
  const kept = await keptStockList(ledger, booksId, pack.month);
  if (!kept.ok) return kept;
  const documentId = kept.value?.documentId;
  return {
    ok: true,
    value:
      pack.documents.find((each) => each.documentId === documentId) ?? null,
  };
}

async function* packFiles(
  ledger: LedgerClient,
  booksId: string,
  pack: LedgerMonthPack,
  added: Readonly<{
    waste: readonly BooksWasteRow[];
    stock: LedgerMonthPack["documents"][number] | null;
    built: string;
  }>,
): AsyncGenerator<ZipFile> {
  const encoder = new TextEncoder();
  const { built } = added;
  for (const file of pack.files)
    yield {
      path: file.path,
      bytes: encoder.encode(file.text),
      modified: built,
    };
  yield {
    path: "waste.csv",
    bytes: encoder.encode(wasteCsv(pack, added.waste)),
    modified: built,
  };
  if (added.stock !== null)
    yield {
      path: "stock-value.csv",
      bytes: await documentBytes(ledger, booksId, added.stock),
      modified: added.stock.receivedLocal,
    };
  for (const document of pack.documents)
    yield {
      path: document.path,
      bytes: await documentBytes(ledger, booksId, document),
      modified: document.receivedLocal,
    };
}

/** The bytes of a document, checked against its size and its SHA-256. */
async function documentBytes(
  ledger: LedgerClient,
  booksId: string,
  document: LedgerMonthPack["documents"][number],
): Promise<Uint8Array> {
  const file = await ledger.readDocumentFile(booksId, document.documentId);
  if (!file.ok) throw new Error("books_document_unreadable");
  const bytes = new Uint8Array(await file.value.arrayBuffer());
  const digest = await sha256Hex(bytes);
  if (bytes.length !== document.byteSize || digest !== document.sha256)
    throw new Error("books_document_changed");
  return bytes;
}
