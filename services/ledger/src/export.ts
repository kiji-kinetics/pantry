// The export of a set of books (Plan 110): the whole books in pages, for a
// backup, the archive download and a move to another engine. It writes
// nothing. The first page has the head: the books, the chart, the months and
// the fixed entries.
// Then come the entries in the order of `seq`, then the document rows in the
// order of their id, at most 500 on a page. Each page is one synchronous
// read. Each entry carries its document links and the clearing links of its
// lines. The digest is a chain from the canonical form of the head over each
// entry and then each document, so it does not depend on the page size and
// the cursor carries it from page to page. The cursor also carries the
// revision of the books at the first page: a change between two pages
// refuses the next page (`export_stale`), so the pages are one state of the
// books.
import type {
  LedgerDocument,
  LedgerExportEntry,
  LedgerExportPage,
} from "@kiji-kinetics/ledger-contracts";

import {
  booksRevision,
  entryFacts,
  periodDetail,
  refused,
  type LedgerBooksStore,
  type LedgerOutcome,
} from "./books.ts";
import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import { entryClearings } from "./clearing.ts";
import { listDocumentsAfter } from "./documents.ts";
import { listFixedAssets } from "./fixed-assets.ts";
import { listFixedEntries } from "./fixed-entries.ts";
import { closedYears } from "./years.ts";
import {
  sqlActor,
  sqlNumber,
  sqlOptionalText,
  sqlRows,
  sqlText,
} from "./sql.ts";

const EXPORT_PAGE_SIZE = 500;
/**
 * The schema of the export, the first line of the digest chain. `v4` came
 * with step 6: each entry carries its clearing links and each document the
 * document that it replaces. `v5` came with step 7: the head carries the
 * fixed entries with their schedules. `v6` came with step 8: each month
 * carries the source kinds of its close and its proof. `v7` came with step
 * 9: the head carries the fixed assets and the closed business years.
 */
const LEDGER_EXPORT_SCHEMA = "ledger.export.v7";
/** `e` or `d` (entries or documents), the last seq or document id, the revision, the chain. */
const CURSOR = /^([ed])\.([0-9a-z_]{0,64})\.([0-9]{1,15})\.([0-9a-f]{64})$/u;

type ExportCursor = Readonly<{
  phase: "e" | "d";
  after: string;
  revision: number;
  chain: string;
}>;

export async function exportBooksPage(
  sql: SqlStorage,
  store: LedgerBooksStore,
  cursor: string | null,
): Promise<LedgerOutcome<LedgerExportPage>> {
  const books = store.books();
  if (books === undefined)
    return refused("books_not_set_up", "Set up the books first");
  const parsed = cursor === null ? null : parseCursor(cursor);
  if (cursor !== null && parsed === null)
    return refused("request_invalid", "Not a cursor of the export");
  // One synchronous read for the page: no other request runs inside it.
  const revision = booksRevision(sql);
  if (parsed !== null && parsed.revision !== revision)
    return refused(
      "export_stale",
      "The books changed since the first page; start the export again",
    );
  const head =
    parsed === null
      ? {
          books,
          accounts: store.accounts(),
          periods: sqlRows(
            sql,
            "SELECT * FROM ledger_period ORDER BY month",
          ).map(periodDetail),
          fixedEntries: listFixedEntries(sql),
          fixedAssets: listFixedAssets(sql),
          years: closedYears(sql, books),
        }
      : null;
  const phase = parsed?.phase ?? "e";
  const after = parsed?.after ?? "";
  const entries = phase === "e" ? readEntries(sql, Number(after || "0")) : [];
  const documents =
    phase === "d"
      ? listDocumentsAfter(
          sql,
          store.scannerRule(),
          after,
          EXPORT_PAGE_SIZE + 1,
        )
      : [];
  const more =
    phase === "e"
      ? entries.length > EXPORT_PAGE_SIZE
      : documents.length > EXPORT_PAGE_SIZE;
  const pageEntries = entries.slice(0, EXPORT_PAGE_SIZE);
  const pageDocuments = documents.slice(0, EXPORT_PAGE_SIZE);
  // The documents follow the entries; a books with no document ends there.
  const documentsFollow =
    phase === "e" &&
    !more &&
    sqlRows(sql, "SELECT 1 AS one FROM ledger_document LIMIT 1").length > 0;
  const count = (table: string) =>
    sqlNumber(
      sqlRows(sql, `SELECT COUNT(*) AS count FROM ${table}`)[0]!,
      "count",
    );
  const ends = !more && !documentsFollow;
  const end = ends
    ? {
        entryCount: count("ledger_entry"),
        documentCount: count("ledger_document"),
      }
    : null;

  let chain =
    parsed?.chain ??
    (await sha256Hex(`${LEDGER_EXPORT_SCHEMA}\n${canonicalJson(head)}`));
  for (const each of [...pageEntries, ...pageDocuments])
    chain = await sha256Hex(`${chain}\n${canonicalJson(each)}`);
  const next = (nextPhase: "e" | "d", nextAfter: string) =>
    `${nextPhase}.${nextAfter}.${revision}.${chain}`;
  return {
    ok: true,
    value: {
      head,
      entries: pageEntries,
      documents: pageDocuments,
      nextCursor: more
        ? phase === "e"
          ? next("e", String(pageEntries.at(-1)!.seq))
          : next("d", lastDocumentId(pageDocuments))
        : documentsFollow
          ? next("d", "")
          : null,
      end: end === null ? null : { ...end, digest: chain },
    },
  };
}

function parseCursor(cursor: string): ExportCursor | null {
  const match = CURSOR.exec(cursor);
  if (match === null) return null;
  const phase = match[1] as "e" | "d";
  const after = match[2]!;
  if (phase === "e" && !/^[0-9]{1,15}$/u.test(after)) return null;
  return {
    phase,
    after,
    revision: Number(match[3]),
    chain: match[4]!,
  };
}

function lastDocumentId(documents: readonly LedgerDocument[]): string {
  return documents.at(-1)!.documentId;
}

/** The entries after `afterSeq`, one more than a page, with their links. */
function readEntries(sql: SqlStorage, afterSeq: number): LedgerExportEntry[] {
  return sqlRows(
    sql,
    "SELECT * FROM ledger_entry WHERE seq > ? ORDER BY seq LIMIT ?",
    afterSeq,
    EXPORT_PAGE_SIZE + 1,
  ).map((row): LedgerExportEntry => {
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
      clearings: entryClearings(sql, facts.entryId),
    };
  });
}
