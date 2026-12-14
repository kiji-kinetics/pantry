// The export of a set of books (Plan 110): the whole books in pages, for a
// backup, the archive download and a move to another engine. It writes
// nothing. The first page has the head: the books, the chart, the months,
// the fixed entries, the accounts with statements and their files. Then
// come the entries in the order of `seq`, then the document rows in the
// order of their id, then the statement lines in the order of `seq`, at
// most 500 on a page. Each page is one synchronous read. Each entry carries
// its document links and the clearing links of its lines; each statement
// line carries its matches. The digest is a chain from the canonical form
// of the head over each entry, then each document, then each statement
// line, so it does not depend on the page size and the cursor carries it
// from page to page. The cursor also carries the revision of the books at
// the first page: a change between two pages refuses the next page
// (`export_stale`), so the pages are one state of the books.
import type {
  LedgerDocument,
  LedgerExportEntry,
  LedgerExportPage,
} from "@kiji-kinetics/ledger-contracts";

import { refused, type LedgerBooksStore, type LedgerOutcome } from "./books.ts";
import { booksRevision, entryFacts, periodDetail } from "./books-rows.ts";
import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import { entryClearings } from "./clearing.ts";
import { listDocumentsAfter } from "./documents.ts";
import { listFixedAssets } from "./fixed-assets.ts";
import { listFixedEntries } from "./fixed-entries.ts";
import { closedYears } from "./years.ts";
import {
  exportStatementLines,
  listStatementAccounts,
  listStatementImports,
} from "./statements.ts";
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
 * 9: the head carries the accounts with statements and their files, and
 * the statement lines follow the documents with their matches. `v8` came
 * with step 10: the head carries the fixed assets and the closed business
 * years.
 */
const LEDGER_EXPORT_SCHEMA = "ledger.export.v8";
/**
 * `e`, `d` or `s` (entries, documents or statement lines), the last seq or
 * document id, the revision, the chain.
 */
const CURSOR = /^([eds])\.([0-9a-z_]{0,64})\.([0-9]{1,15})\.([0-9a-f]{64})$/u;

type ExportPhase = "e" | "d" | "s";

type ExportCursor = Readonly<{
  phase: ExportPhase;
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
          statementAccounts: listStatementAccounts(sql),
          statementImports: listStatementImports(sql),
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
  const statementLines =
    phase === "s"
      ? exportStatementLines(sql, Number(after || "0"), EXPORT_PAGE_SIZE + 1)
      : [];
  const more =
    Math.max(entries.length, documents.length, statementLines.length) >
    EXPORT_PAGE_SIZE;
  const pageEntries = entries.slice(0, EXPORT_PAGE_SIZE);
  const pageDocuments = documents.slice(0, EXPORT_PAGE_SIZE);
  const pageLines = statementLines.slice(0, EXPORT_PAGE_SIZE);
  // After its last page, a phase goes on to the next phase that has rows.
  const hasRows = (table: string) =>
    sqlRows(sql, `SELECT 1 AS one FROM ${table} LIMIT 1`).length > 0;
  const following = (): ExportPhase | null => {
    if (phase === "e" && hasRows("ledger_document")) return "d";
    if (phase !== "s" && hasRows("ledger_statement_line")) return "s";
    return null;
  };
  const nextPhase = more ? null : following();
  const count = (table: string) =>
    sqlNumber(
      sqlRows(sql, `SELECT COUNT(*) AS count FROM ${table}`)[0]!,
      "count",
    );
  const end =
    !more && nextPhase === null
      ? {
          entryCount: count("ledger_entry"),
          documentCount: count("ledger_document"),
          statementLineCount: count("ledger_statement_line"),
        }
      : null;

  let chain =
    parsed?.chain ??
    (await sha256Hex(`${LEDGER_EXPORT_SCHEMA}\n${canonicalJson(head)}`));
  for (const each of [...pageEntries, ...pageDocuments, ...pageLines])
    chain = await sha256Hex(`${chain}\n${canonicalJson(each)}`);
  const next = (to: ExportPhase, toAfter: string) =>
    `${to}.${toAfter}.${revision}.${chain}`;
  const lastOfPage = () =>
    phase === "e"
      ? String(pageEntries.at(-1)!.seq)
      : phase === "d"
        ? lastDocumentId(pageDocuments)
        : String(pageLines.at(-1)!.seq);
  return {
    ok: true,
    value: {
      head,
      entries: pageEntries,
      documents: pageDocuments,
      statementLines: pageLines,
      nextCursor: more
        ? next(phase, lastOfPage())
        : nextPhase === null
          ? null
          : next(nextPhase, ""),
      end: end === null ? null : { ...end, digest: chain },
    },
  };
}

function parseCursor(cursor: string): ExportCursor | null {
  const match = CURSOR.exec(cursor);
  if (match === null) return null;
  const phase = match[1] as ExportPhase;
  const after = match[2]!;
  if (phase !== "d" && after !== "" && !/^[0-9]{1,15}$/u.test(after))
    return null;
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
