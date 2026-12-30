import type { MenuBoardVersionSummary } from "@kiji-kinetics/control-api";

import type { UserId } from "@kiji-kinetics/control-api/ids";

type MenuBoardVersionKind =
  | "created"
  | "named"
  | "published"
  | "before_restore"
  | "auto";

const MENU_BOARD_VERSION_LIMIT = 40;
const MENU_BOARD_AUTO_VERSION_MS = 10 * 60_000;
export const MENU_BOARD_VERSION_LABEL_LIMIT = 80;

export function createMenuBoardVersionSchema(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS menu_board_version (
    board_id TEXT NOT NULL REFERENCES menu_board (board_id),
    version_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('created', 'named', 'published', 'before_restore', 'auto')),
    label TEXT NOT NULL CHECK (length(label) <= 80),
    document_revision INTEGER NOT NULL CHECK (document_revision > 0),
    encoded_state BLOB NOT NULL CHECK (length(encoded_state) <= 262144),
    created_by_user TEXT NOT NULL,
    created_by_name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (board_id, version_id)
  )`);
  sql.exec(
    "CREATE INDEX IF NOT EXISTS menu_board_version_time ON menu_board_version (board_id, created_at)",
  );
}

type MenuBoardVersionInput = Readonly<{
  boardId: string;
  versionId: string;
  kind: MenuBoardVersionKind;
  label: string;
  documentRevision: number;
  state: Uint8Array;
  userId: UserId;
  name: string;
  now: number;
}>;

export function saveMenuBoardVersion(
  sql: SqlStorage,
  input: MenuBoardVersionInput,
): void {
  sql.exec(
    `INSERT OR IGNORE INTO menu_board_version
      (board_id, version_id, kind, label, document_revision, encoded_state,
       created_by_user, created_by_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.boardId,
    input.versionId,
    input.kind,
    input.label.slice(0, MENU_BOARD_VERSION_LABEL_LIMIT),
    input.documentRevision,
    input.state,
    input.userId,
    input.name.slice(0, 256),
    input.now,
  );
  pruneMenuBoardVersions(sql, input.boardId);
}

export function saveMenuBoardVersionBeforeEdit(
  sql: SqlStorage,
  boardId: string,
  userId: UserId,
  now: number,
): void {
  const newest = sql
    .exec<{ created_at: number }>(
      "SELECT max(created_at) AS created_at FROM menu_board_version WHERE board_id = ?",
      boardId,
    )
    .one().created_at;
  if (newest !== null && now - newest < MENU_BOARD_AUTO_VERSION_MS) return;
  const row = sql
    .exec<{ encoded_state: ArrayBuffer; revision: number }>(
      "SELECT encoded_state, revision FROM menu_board WHERE board_id = ?",
      boardId,
    )
    .toArray()[0];
  if (row === undefined) return;
  saveMenuBoardVersion(sql, {
    boardId,
    versionId: `version_auto_${row.revision}`,
    kind: "auto",
    label: "",
    documentRevision: row.revision,
    state: new Uint8Array(row.encoded_state),
    userId,
    name: "",
    now,
  });
}

export function listMenuBoardVersions(
  sql: SqlStorage,
  boardId: string,
): MenuBoardVersionSummary[] {
  return sql
    .exec<{
      version_id: string;
      kind: MenuBoardVersionKind;
      label: string;
      document_revision: number;
      created_by_name: string;
      created_at: number;
    }>(
      `SELECT version_id, kind, label, document_revision, created_by_name, created_at
       FROM menu_board_version WHERE board_id = ?
       ORDER BY created_at DESC, document_revision DESC, version_id DESC`,
      boardId,
    )
    .toArray()
    .map((row) => ({
      versionId: row.version_id,
      kind: row.kind,
      label: row.label,
      documentRevision: row.document_revision,
      createdBy: row.created_by_name.length > 0 ? row.created_by_name : null,
      createdAt: row.created_at,
    }));
}

export function readMenuBoardVersionState(
  sql: SqlStorage,
  boardId: string,
  versionId: string,
): Uint8Array | null {
  const row = sql
    .exec<{ encoded_state: ArrayBuffer }>(
      "SELECT encoded_state FROM menu_board_version WHERE board_id = ? AND version_id = ?",
      boardId,
      versionId,
    )
    .toArray()[0];
  return row === undefined ? null : new Uint8Array(row.encoded_state);
}

function pruneMenuBoardVersions(sql: SqlStorage, boardId: string): void {
  for (;;) {
    const count = sql
      .exec<{ count: number }>(
        "SELECT count(*) AS count FROM menu_board_version WHERE board_id = ?",
        boardId,
      )
      .one().count;
    if (count <= MENU_BOARD_VERSION_LIMIT) return;
    const oldest =
      sql
        .exec<{ version_id: string }>(
          `SELECT version_id FROM menu_board_version WHERE board_id = ? AND kind = 'auto'
           ORDER BY created_at, version_id LIMIT 1`,
          boardId,
        )
        .toArray()[0] ??
      sql
        .exec<{ version_id: string }>(
          `SELECT version_id FROM menu_board_version WHERE board_id = ?
             AND version_id NOT IN (
               SELECT version_id FROM menu_board_version
               WHERE board_id = ? AND kind = 'named'
               ORDER BY created_at DESC LIMIT 1)
           ORDER BY created_at, version_id LIMIT 1`,
          boardId,
          boardId,
        )
        .toArray()[0];
    if (oldest === undefined) return;
    sql.exec(
      "DELETE FROM menu_board_version WHERE board_id = ? AND version_id = ?",
      boardId,
      oldest.version_id,
    );
  }
}
