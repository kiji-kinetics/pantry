import { oldestAnsweringReceiptAt } from "./agent-edit-receipts";
import type { CollaborationRoomKind } from "./room-sockets";

/**
 * The records of the changes that an operation made in a shared draft (FND-10,
 * FND-12). A record holds what the undo of its change needs: the document
 * before the change and the update of the change. An undo is a change with a
 * record of its own, so the undo of an undo is the change again.
 *
 * Only a change writes a row, and that write deletes the records that no undo
 * may use any more. No alarm runs, so a draft that nobody changes writes
 * nothing.
 */

/** A document keeps this many records, for as long as a receipt answers. */
const KEPT_DRAFT_EDITS = 20;

/** The document of a room: its kind and its key in that kind. */
type DraftDocument = Readonly<{ kind: CollaborationRoomKind; key: string }>;

/** The id of a record, from the digest of the key of its call. */
export function draftEditId(keyDigest: string): string {
  return `edit_${keyDigest.slice(0, 32)}`;
}

export function createDraftEditSchema(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS collaboration_draft_edit (
    room_kind TEXT NOT NULL,
    document_key TEXT NOT NULL,
    edit_id TEXT NOT NULL,
    input_digest TEXT NOT NULL,
    state_before BLOB NOT NULL,
    edit_update BLOB NOT NULL,
    revision_after INTEGER NOT NULL CHECK (revision_after > 0),
    edited_by_app_user TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    undone_by TEXT,
    PRIMARY KEY (room_kind, document_key, edit_id)
  )`);
}

type DraftEditRecord = Readonly<{
  document: DraftDocument;
  editId: string;
  /** The digest of what the caller asked for: the same ask has the same one. */
  inputDigest: string;
  before: Uint8Array;
  update: Uint8Array;
  revisionAfter: number;
  userId: string;
  now: number;
}>;

/** Stores the record of a change and deletes the records that are too old. */
export function recordDraftEdit(
  sql: SqlStorage,
  record: DraftEditRecord,
): void {
  const { kind, key } = record.document;
  sql.exec(
    `INSERT OR REPLACE INTO collaboration_draft_edit
      (room_kind, document_key, edit_id, input_digest, state_before, edit_update, revision_after, edited_by_app_user, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    kind,
    key,
    record.editId,
    record.inputDigest,
    record.before,
    record.update,
    record.revisionAfter,
    record.userId,
    record.now,
  );
  sql.exec(
    `DELETE FROM collaboration_draft_edit
     WHERE room_kind = ? AND document_key = ?
       AND (created_at < ? OR edit_id NOT IN (
         SELECT edit_id FROM collaboration_draft_edit
         WHERE room_kind = ? AND document_key = ?
         ORDER BY revision_after DESC
         LIMIT ?
       ))`,
    kind,
    key,
    oldestAnsweringReceiptAt(record.now),
    kind,
    key,
    KEPT_DRAFT_EDITS,
  );
}

/**
 * What the undo of a change reads, or null when the draft has no such record.
 * `undoneBy` names the record of the undo that took the change back: a change
 * is taken back one time.
 */
function readDraftEdit(
  sql: SqlStorage,
  input: Readonly<{ document: DraftDocument; editId: string; now: number }>,
): Readonly<{
  before: Uint8Array;
  update: Uint8Array;
  undoneBy: string | null;
}> | null {
  const row = sql
    .exec(
      `SELECT state_before, edit_update, undone_by FROM collaboration_draft_edit
       WHERE room_kind = ? AND document_key = ? AND edit_id = ? AND created_at >= ?`,
      input.document.kind,
      input.document.key,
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

/** Names the record of the undo on the record of the change that it took back. */
function markDraftEditUndone(
  sql: SqlStorage,
  input: Readonly<{
    document: DraftDocument;
    editId: string;
    undoneBy: string;
  }>,
): void {
  sql.exec(
    `UPDATE collaboration_draft_edit SET undone_by = ?
     WHERE room_kind = ? AND document_key = ? AND edit_id = ?`,
    input.undoneBy,
    input.document.kind,
    input.document.key,
    input.editId,
  );
}

type Checked<Value, Failure> =
  | Readonly<{ ok: true; value: Value }>
  | Readonly<{ ok: false; error: Failure }>;

/**
 * What the undo of a record did. `unchanged`: nothing was written, and the
 * answer names this record. `undone`: the update that takes the change back,
 * which the room stores and sends.
 */
type DraftEditUndone<Update> =
  | Readonly<{ kind: "unchanged"; editId: string }>
  | Readonly<{ kind: "undone"; update: Update }>;

/**
 * Takes the change of a record back on the document of today, for each kind
 * of draft. A change is taken back one time: its record then names the
 * record of the undo, and a second undo has the first answer. An undo that
 * finds each value changed by a person writes nothing. `edit_missing`: the
 * draft has no such record, or the record is too old.
 */
export function undoDraftEdit<State, Update, Failure>(
  sql: SqlStorage,
  input: Readonly<{
    document: DraftDocument;
    /** The record of the change that the undo takes. */
    editId: string;
    /** The record that the undo itself gets. */
    undoneBy: string;
    now: number;
    parseState: (bytes: Uint8Array) => Checked<State, unknown>;
    parseUpdate: (bytes: Uint8Array) => Checked<Update, unknown>;
    undo: (before: State, edit: Update) => Checked<Update | null, Failure>;
  }>,
): Checked<
  DraftEditUndone<Update>,
  Failure | Readonly<{ code: "edit_missing" }>
> {
  const { document, editId } = input;
  const record = readDraftEdit(sql, { document, editId, now: input.now });
  const state = record === null ? null : input.parseState(record.before);
  const edit = record === null ? null : input.parseUpdate(record.update);
  if (record === null || state?.ok !== true || edit?.ok !== true)
    return { ok: false, error: { code: "edit_missing" } };
  if (record.undoneBy !== null)
    return { ok: true, value: { kind: "unchanged", editId: record.undoneBy } };
  const undone = input.undo(state.value, edit.value);
  if (!undone.ok) return undone;
  if (undone.value === null)
    return { ok: true, value: { kind: "unchanged", editId } };
  markDraftEditUndone(sql, { document, editId, undoneBy: input.undoneBy });
  return { ok: true, value: { kind: "undone", update: undone.value } };
}

/**
 * The revision that the call of this record left, when the record is of the
 * same ask. The gate runs a step again with the key of its first run when
 * that run had no certain end (FND-12). The first run wrote this record, so
 * the second run writes nothing and has the answer of the first, also after a
 * person changed the draft in between.
 */
export function ranDraftEdit(
  sql: SqlStorage,
  input: Readonly<{
    document: DraftDocument;
    editId: string;
    inputDigest: string;
  }>,
): number | null {
  const row = sql
    .exec(
      `SELECT revision_after FROM collaboration_draft_edit
       WHERE room_kind = ? AND document_key = ? AND edit_id = ? AND input_digest = ?`,
      input.document.kind,
      input.document.key,
      input.editId,
      input.inputDigest,
    )
    .toArray()[0];
  return typeof row?.revision_after === "number" ? row.revision_after : null;
}

/** A document state or an update, as a room stores it. */
type Encoded = Readonly<{ encode(): Uint8Array }>;

/** `editId` names the record that the undo takes. */
export type DraftChanged = Readonly<{
  editId: string;
  changed: boolean;
  revision: number;
}>;

/**
 * One change of an operation, inside the room of a draft: the edit of a call
 * as one update, or the undo of the change that a record names. The room
 * gives the document of now, how the edit changes it, and how the new state
 * is stored. A change that writes gets its record. An edit that finds its
 * values in the draft writes nothing: the answer names the record of the call
 * that wrote them, or of this call when no call of the same input wrote.
 */
export function applyDraftChange<
  State extends Encoded,
  Update extends Encoded,
  Failure,
>(
  sql: SqlStorage,
  input: Readonly<{
    document: DraftDocument;
    draft: Readonly<{
      state(): Checked<State, Failure>;
      undo(before: State, edit: Update): Checked<Update | null, Failure>;
    }>;
    /** The revision of the stored document before the change. */
    revision: number;
    change:
      | Readonly<{
          kind: "edit";
          /** Null: the draft has each value already. */
          apply: () => Checked<Update | null, Failure>;
        }>
      | Readonly<{ kind: "undo"; editId: string }>;
    editId: string;
    inputDigest: string;
    userId: string;
    parseState: (bytes: Uint8Array) => Checked<State, unknown>;
    parseUpdate: (bytes: Uint8Array) => Checked<Update, unknown>;
    /** Stores the state after the change, with the next revision. */
    persist: (state: State) => void;
  }>,
): Checked<
  Readonly<{ value: DraftChanged; update: Update | null }>,
  Failure | Readonly<{ code: "edit_missing" }>
> {
  const { document, draft, revision, change, editId, inputDigest } = input;
  const ran = ranDraftEdit(sql, { document, editId, inputDigest });
  if (ran !== null)
    return {
      ok: true,
      value: {
        value: { editId, changed: true, revision: ran },
        update: null,
      },
    };
  const now = Date.now();
  const unchanged = (recordId: string) =>
    ({
      ok: true,
      value: {
        value: { editId: recordId, changed: false, revision },
        update: null,
      },
    }) as const;
  const before = draft.state();
  if (!before.ok) return before;
  let update: Update;
  if (change.kind === "edit") {
    const made = change.apply();
    if (!made.ok) return made;
    if (made.value === null)
      return unchanged(
        repeatedDraftEdit(sql, { document, inputDigest, revision }) ?? editId,
      );
    update = made.value;
  } else {
    const undone = undoDraftEdit(sql, {
      document,
      editId: change.editId,
      undoneBy: editId,
      now,
      parseState: input.parseState,
      parseUpdate: input.parseUpdate,
      undo: draft.undo.bind(draft),
    });
    if (!undone.ok) return undone;
    if (undone.value.kind === "unchanged")
      return unchanged(undone.value.editId);
    update = undone.value.update;
  }
  const state = draft.state();
  if (!state.ok) return state;
  input.persist(state.value);
  recordDraftEdit(sql, {
    document,
    editId,
    inputDigest,
    before: before.value.encode(),
    update: update.encode(),
    revisionAfter: revision + 1,
    userId: input.userId,
    now,
  });
  return {
    ok: true,
    value: {
      value: { editId, changed: true, revision: revision + 1 },
      update,
    },
  };
}

/**
 * Deletes each record of a document. A room calls it when it writes the
 * document again with no history: an undo needs the history of its change.
 */
export function forgetDraftEdits(
  sql: SqlStorage,
  document: DraftDocument,
): void {
  sql.exec(
    "DELETE FROM collaboration_draft_edit WHERE room_kind = ? AND document_key = ?",
    document.kind,
    document.key,
  );
}

/**
 * The record of the same ask, when the draft did not change after it: a
 * repeated call then has the answer of the first one.
 */
export function repeatedDraftEdit(
  sql: SqlStorage,
  input: Readonly<{
    document: DraftDocument;
    inputDigest: string;
    revision: number;
  }>,
): string | null {
  const row = sql
    .exec(
      `SELECT edit_id FROM collaboration_draft_edit
       WHERE room_kind = ? AND document_key = ? AND input_digest = ? AND revision_after = ?`,
      input.document.kind,
      input.document.key,
      input.inputDigest,
      input.revision,
    )
    .toArray()[0];
  return typeof row?.edit_id === "string" ? row.edit_id : null;
}
