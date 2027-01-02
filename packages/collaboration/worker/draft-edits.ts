import { oldestAnsweringReceiptAt } from "./agent-edit-receipts";
import type { CollaborationRoomKind } from "./room-sockets";

const KEPT_DRAFT_EDITS = 20;

type DraftDocument = Readonly<{ kind: CollaborationRoomKind; key: string }>;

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
  inputDigest: string;
  before: Uint8Array;
  update: Uint8Array;
  revisionAfter: number;
  userId: string;
  now: number;
}>;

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

type DraftEditUndone<Update> =
  | Readonly<{ kind: "unchanged"; editId: string }>
  | Readonly<{ kind: "undone"; update: Update }>;

export function undoDraftEdit<State, Update, Failure>(
  sql: SqlStorage,
  input: Readonly<{
    document: DraftDocument;
    editId: string;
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

type Encoded = Readonly<{ encode(): Uint8Array }>;

export type DraftChanged = Readonly<{
  editId: string;
  changed: boolean;
  revision: number;
}>;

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
    revision: number;
    change:
      | Readonly<{
          kind: "edit";
          apply: () => Checked<Update | null, Failure>;
        }>
      | Readonly<{ kind: "undo"; editId: string }>;
    editId: string;
    inputDigest: string;
    userId: string;
    parseState: (bytes: Uint8Array) => Checked<State, unknown>;
    parseUpdate: (bytes: Uint8Array) => Checked<Update, unknown>;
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

export function standingDraftEdit(
  sql: SqlStorage,
  input: Readonly<{
    document: DraftDocument;
    inputDigest: string;
    now: number;
  }>,
): string | null {
  const row = sql
    .exec(
      `SELECT edit_id FROM collaboration_draft_edit
       WHERE room_kind = ? AND document_key = ? AND input_digest = ?
         AND undone_by IS NULL AND created_at >= ?
       ORDER BY revision_after DESC
       LIMIT 1`,
      input.document.kind,
      input.document.key,
      input.inputDigest,
      oldestAnsweringReceiptAt(input.now),
    )
    .toArray()[0];
  return typeof row?.edit_id === "string" ? row.edit_id : null;
}
