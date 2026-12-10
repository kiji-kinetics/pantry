// The evidence files of the books (Plan 110). A file lives in R2 under
// `books/<booksId>/<sha256>`; its row never changes. The same bytes give the
// same document, so a second upload adds nothing.
import type {
  LedgerActor,
  LedgerDocument,
  LedgerDocumentKind,
} from "@kiji-kinetics/ledger-contracts";

import { sqlNumber, sqlRows, sqlText, type SqlRow } from "./sql.ts";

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

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function readDocument(
  sql: SqlStorage,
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
  return row === undefined ? undefined : documentOf(sql, row);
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
  }>,
): void {
  sql.exec(
    "INSERT INTO ledger_document (document_id, kind, sha256, r2_key, content_type, byte_size, file_name, received_at, actor_kind, actor_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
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
  );
}

/** Deletes every file of the books. Returns how many it deleted. */
export async function eraseDocumentFiles(
  bucket: LedgerBucket,
  booksId: string,
): Promise<number> {
  let erased = 0;
  let cursor: string | undefined;
  do {
    const page = await bucket.list({
      prefix: documentPrefix(booksId),
      ...(cursor === undefined ? {} : { cursor }),
    });
    const keys = page.objects.map((object) => object.key);
    if (keys.length > 0) await bucket.delete(keys);
    erased += keys.length;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor !== undefined);
  return erased;
}

function documentOf(sql: SqlStorage, row: SqlRow): LedgerDocument {
  const documentId = sqlText(row, "document_id");
  const actorKind = sqlText(row, "actor_kind");
  return {
    documentId,
    kind: sqlText(row, "kind") as LedgerDocumentKind,
    sha256: sqlText(row, "sha256"),
    contentType: sqlText(row, "content_type"),
    byteSize: sqlNumber(row, "byte_size"),
    fileName: sqlText(row, "file_name"),
    receivedAt: sqlText(row, "received_at"),
    actor: {
      kind:
        actorKind === "agent"
          ? "agent"
          : actorKind === "app"
            ? "app"
            : "person",
      id: sqlText(row, "actor_id"),
    },
    entryIds: sqlRows(
      sql,
      "SELECT entry_id FROM ledger_entry_document WHERE document_id = ? ORDER BY linked_at, entry_id",
      documentId,
    ).map((link) => sqlText(link, "entry_id")),
  };
}
