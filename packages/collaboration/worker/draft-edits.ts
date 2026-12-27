import { oldestAnsweringReceiptAt } from "./agent-edit-receipts";

/**
 * The records of the edits that an operation made in a shared draft (FND-10,
 * FND-12). A record holds what the undo of its edit needs: the document
 * before the edit and the update of the edit. An undo is an edit with a
 * record of its own, so the undo of an undo is the edit again.
 *
 * Only an edit writes a row, and that write deletes the records that no undo
 * may use any more. No alarm runs, so a draft that nobody edits writes
 * nothing.
 */

/** Each draft kind has one table. The name is never a value of a caller. */
type DraftEditTable = "menu_draft_edit";

/** `edit_` and 32 hex characters, from the key of the call. */
export const DRAFT_EDIT_ID_PATTERN = "^edit_[0-9a-f]{32}$";

/** A document keeps this many records, for as long as a receipt answers. */
const KEPT_DRAFT_EDITS = 20;

export function draftEditId(keyDigest: string): string {
  return `edit_${keyDigest.slice(0, 32)}`;
}

export function createDraftEditSchema(
  sql: SqlStorage,
  table: DraftEditTable,
): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS ${table} (
    document_key TEXT NOT NULL,
    edit_id TEXT NOT NULL,
    input_digest TEXT NOT NULL,
    state_before BLOB NOT NULL,
    edit_update BLOB NOT NULL,
    revision_after INTEGER NOT NULL CHECK (revision_after > 0),
    edited_by_app_user TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    undone_by TEXT,
    PRIMARY KEY (document_key, edit_id)
  )`);
}

type DraftEditRecord = Readonly<{
  documentKey: string;
  editId: string;
  /** The digest of what the caller asked for: the same ask has the same one. */
  inputDigest: string;
  before: Uint8Array;
  update: Uint8Array;
  revisionAfter: number;
  userId: string;
  now: number;
}>;

/** Stores the record of an edit and deletes the records that are too old. */
export function recordDraftEdit(
  sql: SqlStorage,
  table: DraftEditTable,
  record: DraftEditRecord,
): void {
  sql.exec(
    `INSERT OR REPLACE INTO ${table}
      (document_key, edit_id, input_digest, state_before, edit_update, revision_after, edited_by_app_user, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    record.documentKey,
    record.editId,
    record.inputDigest,
    record.before,
    record.update,
    record.revisionAfter,
    record.userId,
    record.now,
  );
  sql.exec(
    `DELETE FROM ${table}
     WHERE document_key = ?
       AND (created_at < ? OR edit_id NOT IN (
         SELECT edit_id FROM ${table}
         WHERE document_key = ?
         ORDER BY revision_after DESC
         LIMIT ?
       ))`,
    record.documentKey,
    oldestAnsweringReceiptAt(record.now),
    record.documentKey,
    KEPT_DRAFT_EDITS,
  );
}

/**
 * What the undo of an edit reads, or null when the draft has no such record.
 * `undoneBy` names the record of the undo that took the edit back: an edit is
 * taken back one time.
 */
export function readDraftEdit(
  sql: SqlStorage,
  table: DraftEditTable,
  input: Readonly<{ documentKey: string; editId: string; now: number }>,
): Readonly<{
  before: Uint8Array;
  update: Uint8Array;
  undoneBy: string | null;
}> | null {
  const row = sql
    .exec(
      `SELECT state_before, edit_update, undone_by FROM ${table}
       WHERE document_key = ? AND edit_id = ? AND created_at >= ?`,
      input.documentKey,
      input.editId,
      oldestAnsweringReceiptAt(input.now),
    )
    .toArray()[0];
  return row !== undefined &&
    row.state_before instanceof ArrayBuffer &&
    row.edit_update instanceof ArrayBuffer
    ? {
        before: new Uint8Array(row.state_before),
        update: new Uint8Array(row.edit_update),
        undoneBy: typeof row.undone_by === "string" ? row.undone_by : null,
      }
    : null;
}

/** Names the record of the undo on the record of the edit that it took back. */
export function markDraftEditUndone(
  sql: SqlStorage,
  table: DraftEditTable,
  input: Readonly<{ documentKey: string; editId: string; undoneBy: string }>,
): void {
  sql.exec(
    `UPDATE ${table} SET undone_by = ? WHERE document_key = ? AND edit_id = ?`,
    input.undoneBy,
    input.documentKey,
    input.editId,
  );
}

/**
 * The record of the same ask, when the draft did not change after it: a
 * repeated call then has the answer of the first one.
 */
export function repeatedDraftEdit(
  sql: SqlStorage,
  table: DraftEditTable,
  input: Readonly<{
    documentKey: string;
    inputDigest: string;
    revision: number;
  }>,
): string | null {
  const row = sql
    .exec(
      `SELECT edit_id FROM ${table}
       WHERE document_key = ? AND input_digest = ? AND revision_after = ?`,
      input.documentKey,
      input.inputDigest,
      input.revision,
    )
    .toArray()[0];
  return typeof row?.edit_id === "string" ? row.edit_id : null;
}
