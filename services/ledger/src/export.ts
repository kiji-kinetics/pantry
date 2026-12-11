// The export of a set of books (Plan 110): the whole books in pages, in the
// order of `seq`, for a backup, the archive download and a move to another
// engine. It writes nothing. Each page is one synchronous read, and the
// digest of its entries is computed after it. The digest is a chain over the
// canonical form of each entry, so it does not depend on the page size and
// the cursor carries it from page to page.
import type {
  LedgerExportEntry,
  LedgerExportPage,
} from "@kiji-kinetics/ledger-contracts";

import {
  entryFacts,
  periodState,
  refused,
  type LedgerBooksStore,
  type LedgerOutcome,
} from "./books.ts";
import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import { listDocuments } from "./documents.ts";
import {
  sqlActor,
  sqlNumber,
  sqlOptionalText,
  sqlRows,
  sqlText,
} from "./sql.ts";

const EXPORT_PAGE_SIZE = 500;
const CURSOR = /^([0-9]{1,15})\.([0-9a-f]{64})$/u;

export async function exportBooksPage(
  sql: SqlStorage,
  store: LedgerBooksStore,
  cursor: string | null,
): Promise<LedgerOutcome<LedgerExportPage>> {
  const books = store.books();
  if (books === undefined)
    return refused("books_not_set_up", "Set up the books first");
  const match = cursor === null ? null : CURSOR.exec(cursor);
  if (cursor !== null && match === null)
    return refused("request_invalid", "Not a cursor of the export");
  const afterSeq = match === null ? 0 : Number(match[1]);
  let chain = match === null ? await sha256Hex("ledger.export.v1") : match[2]!;
  // One synchronous read: no other request runs inside it.
  const rows = sqlRows(
    sql,
    "SELECT * FROM ledger_entry WHERE seq > ? ORDER BY seq LIMIT ?",
    afterSeq,
    EXPORT_PAGE_SIZE + 1,
  );
  const last = rows.length <= EXPORT_PAGE_SIZE;
  const entries = rows
    .slice(0, EXPORT_PAGE_SIZE)
    .map((row): LedgerExportEntry => {
      const facts = entryFacts(sql, row);
      return {
        seq: sqlNumber(row, "seq"),
        ...facts,
        requestKey: sqlOptionalText(row, "request_key"),
        requestDigest: sqlText(row, "request_digest"),
        links: sqlRows(
          sql,
          "SELECT document_id, linked_at, actor_kind, actor_id FROM ledger_entry_document WHERE entry_id = ? ORDER BY linked_at, document_id",
          facts.entryId,
        ).map((link) => ({
          documentId: sqlText(link, "document_id"),
          linkedAt: sqlText(link, "linked_at"),
          actor: sqlActor(link, "actor")!,
        })),
      };
    });
  const head =
    afterSeq === 0
      ? {
          books,
          accounts: store.accounts(),
          periods: sqlRows(
            sql,
            "SELECT * FROM ledger_period ORDER BY month",
          ).map((row) => ({
            month: sqlText(row, "month"),
            state: periodState(sqlText(row, "state")),
            closedAt: sqlOptionalText(row, "closed_at"),
            closedBy: sqlActor(row, "closed_by"),
          })),
          documents: listDocuments(sql, store.scannerRule()),
        }
      : null;
  const entryCount = last
    ? sqlNumber(
        sqlRows(sql, "SELECT COUNT(*) AS count FROM ledger_entry")[0]!,
        "count",
      )
    : 0;
  for (const entry of entries)
    chain = await sha256Hex(`${chain}\n${canonicalJson(entry)}`);
  const lastSeq = entries.at(-1)?.seq ?? afterSeq;
  return {
    ok: true,
    value: {
      head,
      entries,
      nextCursor: last ? null : `${lastSeq}.${chain}`,
      end: last ? { entryCount, digest: chain } : null,
    },
  };
}
