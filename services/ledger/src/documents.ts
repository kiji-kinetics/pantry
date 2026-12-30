import {
  type LedgerActor,
  type LedgerCopyReason,
  type LedgerDocument,
  type LedgerDocumentFound,
  type LedgerDocumentKind,
  type LedgerDocumentList,
  type LedgerDocumentQuery,
  type LedgerRefusal,
  ledgerLocalDate,
} from "@kiji-kinetics/ledger-contracts";

import type { LocalScannerRule } from "./packs/pack.ts";
import {
  sqlActor,
  sqlNumber,
  sqlOptionalText,
  sqlRows,
  sqlText,
  type SqlRow,
} from "./sql.ts";

const DOCUMENT_LIST_LIMIT = 500;

export type LedgerBucket = Readonly<{
  put(
    key: string,
    value: ArrayBuffer,
    options?: R2PutOptions,
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
  list(options: R2ListOptions): Promise<R2Objects>;
  delete(keys: string | string[]): Promise<void>;
}>;

export function documentPrefix(booksId: string): string {
  return `books/${booksId}/`;
}

export function readDocument(
  sql: SqlStorage,
  rule: LocalScannerRule | null,
  where: Readonly<{ documentId: string } | { sha256: string }>,
): LedgerDocument | undefined {
  const row =
    "documentId" in where
      ? sqlRows(
          sql,
          "SELECT * FROM ledger_document WHERE document_id = ?",
          where.documentId,
        )[0]
      : sqlRows(
          sql,
          "SELECT * FROM ledger_document WHERE sha256 = ?",
          where.sha256,
        )[0];
  return row === undefined ? undefined : documentOf(sql, rule, row);
}

export function insertDocument(
  sql: SqlStorage,
  row: Readonly<{
    documentId: string;
    kind: LedgerDocumentKind;
    sha256: string;
    r2Key: string;
    contentType: string;
    byteSize: number;
    fileName: string;
    receivedAt: string;
    actor: LedgerActor;
    pixelCount: number | null;
    replacesDocumentId: string | null;
  }>,
): void {
  sql.exec(
    "INSERT INTO ledger_document (document_id, kind, sha256, r2_key, content_type, byte_size, file_name, received_at, actor_kind, actor_id, pixel_count, replaces_document_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    row.documentId,
    row.kind,
    row.sha256,
    row.r2Key,
    row.contentType,
    row.byteSize,
    row.fileName,
    row.receivedAt,
    row.actor.kind,
    row.actor.id,
    row.pixelCount,
    row.replacesDocumentId,
  );
}

export function documentVersionRefusal(
  sql: SqlStorage,
  replacesDocumentId: string,
): LedgerRefusal | undefined {
  if (
    sqlRows(
      sql,
      "SELECT 1 AS present FROM ledger_document WHERE document_id = ?",
      replacesDocumentId,
    ).length === 0
  )
    return {
      code: "document_not_found",
      message: `No document ${replacesDocumentId}`,
    };
  const later = sqlRows(
    sql,
    "SELECT document_id FROM ledger_document WHERE replaces_document_id = ?",
    replacesDocumentId,
  )[0];
  return later === undefined
    ? undefined
    : {
        code: "document_already_replaced",
        message: `Document ${replacesDocumentId} is replaced by ${sqlText(later, "document_id")}`,
      };
}

const ERASE_PAGES_PER_ROUND = 20;

export async function eraseDocumentFiles(
  bucket: LedgerBucket,
  booksId: string,
): Promise<number> {
  let erased = 0;
  for (let page = 0; page < ERASE_PAGES_PER_ROUND; page += 1) {
    const listed = await bucket.list({ prefix: documentPrefix(booksId) });
    const keys = listed.objects.map((object) => object.key);
    if (keys.length > 0) await bucket.delete(keys);
    erased += keys.length;
    if (!listed.truncated) break;
  }
  return erased;
}

export function listDocumentsAfter(
  sql: SqlStorage,
  rule: LocalScannerRule | null,
  afterId: string,
  limit: number,
): LedgerDocument[] {
  return sqlRows(
    sql,
    "SELECT * FROM ledger_document WHERE document_id > ? ORDER BY document_id LIMIT ?",
    afterId,
    limit,
  ).map((row) => documentOf(sql, rule, row));
}

export function monthDocuments(
  sql: SqlStorage,
  rule: LocalScannerRule | null,
  month: string,
  timeZone: string,
): LedgerDocument[] {
  const linked = sqlRows(
    sql,
    "SELECT d.* FROM ledger_document d WHERE EXISTS (SELECT 1 FROM ledger_entry_document x JOIN ledger_entry e ON e.entry_id = x.entry_id WHERE x.document_id = d.document_id AND e.period = ?)",
    month,
  );
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  const from = new Date(Date.UTC(year, monthNumber - 1, 0)).toISOString();
  const to = new Date(Date.UTC(year, monthNumber, 2)).toISOString();
  const unlinked = sqlRows(
    sql,
    "SELECT d.* FROM ledger_document d WHERE d.received_at >= ? AND d.received_at < ? AND NOT EXISTS (SELECT 1 FROM ledger_entry_document x WHERE x.document_id = d.document_id)",
    from,
    to,
  ).filter((row) =>
    ledgerLocalDate(sqlText(row, "received_at"), timeZone).startsWith(month),
  );
  return [...linked, ...unlinked]
    .map((row) => documentOf(sql, rule, row))
    .sort(
      (left, right) =>
        left.receivedAt.localeCompare(right.receivedAt) ||
        left.documentId.localeCompare(right.documentId),
    );
}

export function searchDocuments(
  sql: SqlStorage,
  rule: LocalScannerRule | null,
  query: LedgerDocumentQuery,
): LedgerDocumentList {
  const where: string[] = [];
  const bindings: (string | number)[] = [];
  if (query.from !== undefined) {
    where.push("facts.book_date >= ?");
    bindings.push(query.from);
  }
  if (query.to !== undefined) {
    where.push("facts.book_date <= ?");
    bindings.push(query.to);
  }
  if (query.minAmount !== undefined) {
    where.push("facts.amount >= ?");
    bindings.push(query.minAmount);
  }
  if (query.maxAmount !== undefined) {
    where.push("facts.amount <= ?");
    bindings.push(query.maxAmount);
  }
  if (query.counterparty !== undefined) {
    where.push("instr(lower(facts.counterparty), lower(?)) > 0");
    bindings.push(query.counterparty);
  }
  const rows = sqlRows(
    sql,
    `WITH live AS (
      SELECT d.document_id,
        (SELECT e.entry_id FROM ledger_entry_document x
          JOIN ledger_entry e ON e.entry_id = x.entry_id
          WHERE x.document_id = d.document_id
            AND NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.entry_id)
          ORDER BY x.linked_at DESC, x.entry_id DESC LIMIT 1) AS entry_id
      FROM ledger_document d
    ), dated AS (
      SELECT live.document_id, e.book_date, e.counterparty,
        (SELECT SUM(l.amount) FROM ledger_line l WHERE l.entry_id = e.entry_id AND l.side = 'debit') AS amount
      FROM live LEFT JOIN ledger_entry e ON e.entry_id = live.entry_id
    )
    SELECT d.*, facts.book_date AS fact_date, facts.amount AS fact_amount, facts.counterparty AS fact_counterparty
    FROM ledger_document d JOIN dated facts ON facts.document_id = d.document_id
    ${where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`}
    ORDER BY COALESCE(facts.book_date, substr(d.received_at, 1, 10)) DESC, d.document_id
    LIMIT ?`,
    ...bindings,
    DOCUMENT_LIST_LIMIT + 1,
  );
  return {
    documents: rows
      .slice(0, DOCUMENT_LIST_LIMIT)
      .map((row): LedgerDocumentFound => {
        const amount = row["fact_amount"];
        return {
          document: documentOf(sql, rule, row),
          bookDate: sqlOptionalText(row, "fact_date"),
          amount: typeof amount === "number" ? amount : null,
          counterparty: sqlOptionalText(row, "fact_counterparty"),
        };
      }),
    truncated: rows.length > DOCUMENT_LIST_LIMIT,
  };
}

function documentOf(
  sql: SqlStorage,
  rule: LocalScannerRule | null,
  row: SqlRow,
): LedgerDocument {
  const documentId = sqlText(row, "document_id");
  const kind = sqlText(row, "kind") as LedgerDocumentKind;
  const receivedAt = sqlText(row, "received_at");
  const pixels = row["pixel_count"];
  const pixelCount = typeof pixels === "number" ? pixels : null;
  const links = sqlRows(
    sql,
    `SELECT x.entry_id, e.book_date,
      NOT EXISTS (SELECT 1 FROM ledger_entry r WHERE r.reverses_entry_id = e.entry_id) AS live
    FROM ledger_entry_document x JOIN ledger_entry e ON e.entry_id = x.entry_id
    WHERE x.document_id = ? ORDER BY x.linked_at, x.entry_id`,
    documentId,
  );
  const dated = links.findLast((link) => link["live"] === 1) ?? links[0];
  const bookDate = dated === undefined ? null : sqlText(dated, "book_date");
  const copyReasons =
    rule === null || kind !== "receipt_photo"
      ? []
      : scannerMisses(rule, pixelCount, receivedAt, bookDate);
  return {
    documentId,
    kind,
    sha256: sqlText(row, "sha256"),
    contentType: sqlText(row, "content_type"),
    byteSize: sqlNumber(row, "byte_size"),
    fileName: sqlText(row, "file_name"),
    receivedAt,
    actor: sqlActor(row, "actor")!,
    pixelCount,
    mark: copyReasons.length === 0 ? "original" : "copy",
    copyReasons,
    entryIds: links.map((link) => sqlText(link, "entry_id")),
    replacesDocumentId: sqlOptionalText(row, "replaces_document_id"),
  };
}

function scannerMisses(
  rule: LocalScannerRule,
  pixelCount: number | null,
  receivedAt: string,
  bookDate: string | null,
): LedgerCopyReason[] {
  const misses: LedgerCopyReason[] = [];
  if (pixelCount !== null && pixelCount < rule.minPixels) misses.push("pixels");
  if (
    bookDate !== null &&
    ledgerLocalDate(receivedAt, rule.timeZone) > inputDeadline(rule, bookDate)
  )
    misses.push("late");
  return misses;
}

function inputDeadline(rule: LocalScannerRule, bookDate: string): string {
  const months =
    rule.cycleFrom !== null && bookDate >= rule.cycleFrom
      ? rule.inputMonths
      : 0;
  const [year, month, day] = bookDate.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const monthEnd = new Date(
    Date.UTC(year, month - 1 + months + 1, 0),
  ).getUTCDate();
  const date = new Date(
    Date.UTC(year, month - 1 + months, Math.min(day, monthEnd)),
  );
  let left = rule.inputBusinessDays;
  while (left > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    const weekday = date.getUTCDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return date.toISOString().slice(0, 10);
}
