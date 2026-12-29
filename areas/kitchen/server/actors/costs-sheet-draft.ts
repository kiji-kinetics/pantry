import {
  COSTS_SHEET_SCHEMA,
  CostsSheetDoc,
  SCENARIO_PRESET_CELL_KEY,
  costsSheetDocument,
  parseCostsSheetState,
  type CostsSheetCell,
  type CostsSheetCrdtError,
  type CostsSheetCellChange,
  type CostsSheetSelection,
  type CostsSheetStateVector,
  type CostsSheetUpdate,
} from "@kiji-kinetics/costs-sheet-crdt";
import {
  encodeCostsSheetServerMessage,
  FRAME_LIMIT,
  parseCostsSheetClientMessage,
  type CostsSheetFailureCode,
  type CostsSheetRoomMetadata,
} from "@kiji-kinetics/costs-sheet-crdt/protocol";
import type { CollaborationAgent } from "@kiji-kinetics/collaboration";
import { DEFAULT_COLLABORATION_AGENT_NAME } from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import {
  createDraftEditSchema,
  draftEditId,
  forgetDraftEdits,
  recordDraftEdit,
  repeatedDraftEdit,
  undoDraftEdit,
} from "@kiji-kinetics/collaboration/worker/draft-edits";
import { assertNever, canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import type { SessionTurnExecution } from "@kiji-kinetics/conversation/chat/turn-access";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError } from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  ControlSessionId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Result } from "@kiji-kinetics/kernel/result";
import { isOrganisationExecutionActive } from "@kiji-kinetics/actor-runtime/actors/actor-execution-quiescence";
import {
  CollaborationRoom,
  openRoomSockets,
  type CollaborationMutationOrigin,
  type CollaborationRoomBacking,
  type CollaborationRoomProtocol,
  type CollaborationRoomServerMessage,
} from "@kiji-kinetics/collaboration/worker/collaboration-room";
import { OrganisationRooms } from "@kiji-kinetics/collaboration/worker/organisation-rooms";
import {
  signalRoomPages,
  type RoomSignalEnv,
} from "@kiji-kinetics/collaboration/worker/room-signal";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";

const COSTS_SHEET_ID = "costs-sheet";
const COMPACT_STATE_BYTES = 48 * 1024;
const COMPACT_VECTOR_BYTES = 4 * 1024;
const CHANGED: string = encodeCostsSheetServerMessage({ kind: "changed" });

type SheetRoom = CollaborationRoom<
  CostsSheetUpdate,
  CostsSheetStateVector,
  CostsSheetSelection,
  CostsSheetRoomMetadata,
  CostsSheetFailureCode,
  CostsSheetDoc
>;

type StoredSheet = Readonly<{
  document: CostsSheetDoc;
  revision: number;
  generation: number;
}>;

type SheetResult<T> = Result<T, Readonly<{ code: CostsSheetFailureCode }>>;

export type CostsSheetDraftRead = Readonly<{
  documentId: typeof COSTS_SHEET_ID;
  revision: number;
  generation: number;
  cells: readonly CostsSheetCell[];
}>;

/**
 * Who changes the shared sheet: a person on the Costs & margins page, or the
 * agent of a chat turn, whose label the room shows on the first changed cell.
 */
export type CostsSheetChangeOrigin =
  | Readonly<{ kind: "control_session"; controlSessionId: ControlSessionId }>
  | Readonly<{
      kind: "session_turn";
      execution: SessionTurnExecution;
      agent: CollaborationAgent;
      operationId: string;
    }>;

/** An edit of draft cells: an agent's edit, or a pull from a linked Google Sheet. */
export type CostsSheetEdit = Readonly<{
  organisationId: OrganisationId;
  changes: readonly CostsSheetCellChange[];
  userId: UserId;
  deadlineAt: number;
  origin: CostsSheetChangeOrigin;
}>;

/**
 * A change of draft cells by an operation (FND-12): the cells of one request,
 * which the room sets as one change, or the undo of one such change.
 */
export type CostsSheetChange = Readonly<{
  change:
    | Readonly<{ kind: "edit"; changes: readonly CostsSheetCellChange[] }>
    | Readonly<{ kind: "undo"; editId: string }>;
  /** The key of the call: the same call names the same record. */
  key: string;
  userId: UserId;
  through: "page" | "voice" | "agent";
  /** The agent of the turn, as the room names it. Null: no turn runs. */
  agent: CollaborationAgent | null;
}>;

/** `editId` names the record that the undo takes. */
export type CostsSheetChanged = Readonly<{
  editId: string;
  changed: boolean;
  revision: number;
}>;

type CostsSheetChangeError = Readonly<{
  code: CostsSheetCrdtError["code"] | CostsSheetFailureCode | "edit_missing";
}>;

/** As long as an operation may take in the room. */
const OPERATION_EDIT_MS = 30_000;

/** The sheet, as the records of its changes name it. */
const SHEET_DOCUMENT = { kind: "costs_sheet", key: COSTS_SHEET_ID } as const;

/**
 * The Google Sheet that a person linked to Costs & margins (KIT-04). The
 * Organisation Actor keeps one row; times are epoch milliseconds.
 */
export type CostsGoogleSheetLinkRecord = Readonly<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  integrationAccountId: string;
  autoPushOnSave: boolean;
  lastPushedAt: number | null;
  lastPulledAt: number | null;
  lastSyncError: string | null;
  updatedByUserId: string;
  updatedAt: number;
}>;

export type CostsSheetSettleInput = Readonly<{
  organisationId: OrganisationId;
  cellKeys: readonly string[];
  clearPriceCells?: boolean;
  savedAtMs: number;
  userId: UserId;
  origin: CostsSheetChangeOrigin;
}>;

export class CostsSheetRooms extends OrganisationRooms<SheetRoom> {
  readonly #storage: DurableObjectStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(
      { ctx, env, kind: "costs_sheet" },
      (organisationId, onEmpty) =>
        new CollaborationRoom({
          ctx,
          env,
          organisationId,
          protocol: COSTS_SHEET_ROOM_PROTOCOL,
          backing: new CostsSheetBacking(ctx, organisationId),
          route: { kind: "costs_sheet", key: organisationId },
          closeReason: "Costs sheet disconnected",
          onEmpty,
        }),
    );
    this.#storage = ctx.storage;
    ctx.storage.transactionSync(
      createCostsSheetSchema.bind(null, ctx.storage.sql),
    );
  }

  /**
   * Kitchen saved a cost that the page shows outside the sheet: each open
   * Costs page of the Organisation reads its costs again. With no page open,
   * this builds no room and sends nothing.
   */
  async changed(organisationId: OrganisationId): Promise<void> {
    await this.openRoom(organisationId)?.signal(CHANGED);
  }

  snapshot(): Response {
    const result = this.read();
    return result.ok
      ? Response.json(result)
      : controlError(result.error.code, 503);
  }

  read(): SheetResult<CostsSheetDraftRead> {
    const stored = readStoredSheetIfAny(this.#storage.sql);
    if (!stored.ok) {
      return stored;
    }
    if (stored.value === null) {
      return {
        ok: true,
        value: {
          documentId: COSTS_SHEET_ID,
          revision: 0,
          generation: 1,
          cells: [],
        },
      };
    }
    try {
      return {
        ok: true,
        value: {
          documentId: COSTS_SHEET_ID,
          revision: stored.value.revision,
          generation: stored.value.generation,
          cells: stored.value.document.read().cells,
        },
      };
    } finally {
      stored.value.document.destroy();
    }
  }

  async reset(
    authorized: AuthorizedOrganisationRequest,
    scope: OrganisationExecutionScope,
  ): Promise<Response> {
    const userId = authorized.authenticated.session.userId;
    const created = this.#storage.transactionSync(
      initializeCostsSheet.bind(null, this.#storage.sql, userId, false),
    );
    if (!created.ok) {
      return controlError(created.error.code, 503);
    }
    const cleared = await this.room(authorized.organisationId).mutate(
      {
        scope,
        origin: {
          kind: "control_session",
          controlSessionId: authorized.authenticated.session.controlSessionId,
        },
        userId,
        deadlineAt: Date.now() + 30_000,
      },
      clearAllSheetCells.bind(null, this.#storage.sql, userId),
    );
    if (!cleared.ok) {
      return controlError(
        cleared.error.code,
        cleared.error.code === "access_revoked" ||
          cleared.error.code === "stored_access_ended"
          ? 403
          : 409,
      );
    }
    return this.snapshot();
  }

  async edit(
    input: CostsSheetEdit,
    scope: OrganisationExecutionScope,
  ): Promise<
    Result<
      CostsSheetDraftRead,
      Readonly<{
        code:
          | CostsSheetFailureCode
          | "organisation_placement_conflict"
          | "access_revoked"
          | "room_full"
          | "stored_access_ended";
      }>
    >
  > {
    if (input.changes.length === 0) {
      return this.read();
    }
    const created = this.#storage.transactionSync(
      initializeCostsSheet.bind(null, this.#storage.sql, input.userId, false),
    );
    if (!created.ok) {
      return created;
    }
    const edited = await this.room(input.organisationId).mutate(
      {
        scope,
        origin: mutationOrigin(input.origin),
        userId: input.userId,
        deadlineAt: input.deadlineAt,
      },
      applySheetCellChanges.bind(
        null,
        this.#storage.sql,
        input.changes,
        input.userId,
      ),
      await agentLabel(
        input.origin,
        input.changes.map((change) => change.cellKey),
      ),
    );
    if (!edited.ok) {
      return edited;
    }
    return this.read();
  }

  /**
   * A change by an operation (FND-12): the room sets each cell of the list,
   * or none. Open pages show it at once, with the agent on the first cell
   * that a page labels. Each change that writes has a record, which its undo
   * reads. A list that finds its values in the sheet writes nothing.
   */
  async change(
    organisationId: OrganisationId,
    input: CostsSheetChange,
    scope: OrganisationExecutionScope,
  ): Promise<
    Result<
      CostsSheetChanged,
      Readonly<{
        code:
          | CostsSheetChangeError["code"]
          | "organisation_placement_conflict"
          | "access_revoked"
          | "room_full"
          | "stored_access_ended";
      }>
    >
  > {
    const { change } = input;
    // An undo makes no sheet: a shop with none has no change to take back.
    if (change.kind === "edit") {
      const created = this.#storage.transactionSync(
        initializeCostsSheet.bind(null, this.#storage.sql, input.userId, false),
      );
      if (!created.ok) return created;
    }
    const inputDigest = await sha256Hex(
      change.kind === "edit"
        ? canonicalJson(["edit", change.changes])
        : canonicalJson(["undo", change.editId]),
    );
    const editId = draftEditId(await sha256Hex(input.key));
    const target =
      change.kind === "edit"
        ? change.changes.map(({ cellKey }) => cellKey).find(isLabelledCell)
        : undefined;
    return this.room(organisationId).mutate(
      {
        scope,
        origin: { kind: "operation", through: input.through },
        userId: input.userId,
        deadlineAt: Date.now() + OPERATION_EDIT_MS,
      },
      applySheetChange.bind(null, this.#storage.sql, {
        change,
        editId,
        inputDigest,
        userId: input.userId,
      }),
      input.through === "agent" && target !== undefined
        ? {
            agent: input.agent ?? {
              sessionId: `operation_${editId}`,
              displayName: DEFAULT_COLLABORATION_AGENT_NAME,
            },
            operationId: editId.slice(0, 64),
            target,
          }
        : null,
    );
  }

  readGoogleSheetLink(): CostsGoogleSheetLinkRecord | null {
    const row = this.#storage.sql
      .exec(
        `SELECT spreadsheet_id, spreadsheet_url, title, integration_account_id,
                auto_push_on_save, last_pushed_at, last_pulled_at, last_sync_error,
                updated_by_app_user, updated_at
           FROM costs_google_sheet_link
          WHERE singleton_id = ?`,
        COSTS_SHEET_ID,
      )
      .toArray()[0];
    if (
      row === undefined ||
      typeof row.spreadsheet_id !== "string" ||
      typeof row.spreadsheet_url !== "string" ||
      typeof row.title !== "string" ||
      typeof row.integration_account_id !== "string"
    ) {
      return null;
    }
    return {
      spreadsheetId: row.spreadsheet_id,
      spreadsheetUrl: row.spreadsheet_url,
      title: row.title,
      integrationAccountId: row.integration_account_id,
      autoPushOnSave: Number(row.auto_push_on_save) !== 0,
      lastPushedAt:
        typeof row.last_pushed_at === "number" ? row.last_pushed_at : null,
      lastPulledAt:
        typeof row.last_pulled_at === "number" ? row.last_pulled_at : null,
      lastSyncError:
        typeof row.last_sync_error === "string" &&
        row.last_sync_error.length > 0
          ? row.last_sync_error
          : null,
      updatedByUserId: String(row.updated_by_app_user ?? ""),
      updatedAt: Number(row.updated_at ?? 0),
    };
  }

  /** Replaces the link, or removes it with null. */
  writeGoogleSheetLink(record: CostsGoogleSheetLinkRecord | null): void {
    if (record === null) {
      this.#storage.sql.exec(
        "DELETE FROM costs_google_sheet_link WHERE singleton_id = ?",
        COSTS_SHEET_ID,
      );
      return;
    }
    this.#storage.sql.exec(
      `INSERT INTO costs_google_sheet_link (
         singleton_id, spreadsheet_id, spreadsheet_url, title,
         integration_account_id, auto_push_on_save,
         last_pushed_at, last_pulled_at, last_sync_error,
         updated_by_app_user, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(singleton_id) DO UPDATE SET
         spreadsheet_id = excluded.spreadsheet_id,
         spreadsheet_url = excluded.spreadsheet_url,
         title = excluded.title,
         integration_account_id = excluded.integration_account_id,
         auto_push_on_save = excluded.auto_push_on_save,
         last_pushed_at = excluded.last_pushed_at,
         last_pulled_at = excluded.last_pulled_at,
         last_sync_error = excluded.last_sync_error,
         updated_by_app_user = excluded.updated_by_app_user,
         updated_at = excluded.updated_at`,
      COSTS_SHEET_ID,
      record.spreadsheetId,
      record.spreadsheetUrl,
      record.title,
      record.integrationAccountId,
      record.autoPushOnSave ? 1 : 0,
      record.lastPushedAt,
      record.lastPulledAt,
      record.lastSyncError,
      record.updatedByUserId,
      record.updatedAt,
    );
  }

  async settleSaved(
    scope: OrganisationExecutionScope,
    input: CostsSheetSettleInput,
  ) {
    const hasSockets = this.isOpen(input.organisationId);
    const stored = readStoredSheetIfAny(this.#storage.sql);
    if (!stored.ok) {
      return stored;
    }
    if (stored.value === null && !hasSockets) {
      return { ok: true as const, value: null };
    }
    stored.value?.document.destroy();
    const created = this.#storage.transactionSync(
      initializeCostsSheet.bind(null, this.#storage.sql, input.userId, false),
    );
    if (!created.ok) {
      return created;
    }
    return this.room(input.organisationId).mutate(
      {
        scope,
        origin: mutationOrigin(input.origin),
        userId: input.userId,
        deadlineAt: Date.now() + 30_000,
      },
      settleSavedSheetCells.bind(
        null,
        this.#storage.sql,
        input.cellKeys,
        input.savedAtMs,
        input.clearPriceCells === true,
        input.userId,
      ),
      await agentLabel(input.origin, input.cellKeys),
    );
  }
}

const COSTS_SHEET_ROOM_PROTOCOL: CollaborationRoomProtocol<
  CostsSheetUpdate,
  CostsSheetStateVector,
  CostsSheetSelection,
  CostsSheetRoomMetadata,
  CostsSheetFailureCode
> = {
  frameLimit: FRAME_LIMIT,
  failureCodes: {
    invalidMessage: "invalid_message",
    accessRevoked: "access_revoked",
    storageUnavailable: "storage_unavailable",
    roomFull: "room_full",
  },
  parseClientMessage: (frame) => parseCostsSheetClientMessage(frame),
  encodeServerMessage: encodeRoomServerMessage,
};

class CostsSheetBacking implements CollaborationRoomBacking<
  CostsSheetDoc,
  CostsSheetRoomMetadata,
  CostsSheetFailureCode
> {
  readonly #ctx: DurableObjectState;
  readonly #organisationId: OrganisationId;

  constructor(ctx: DurableObjectState, organisationId: OrganisationId) {
    this.#ctx = ctx;
    this.#organisationId = organisationId;
  }

  async initialize(
    userId: UserId,
    scope: OrganisationExecutionScope,
  ): Promise<SheetResult<null>> {
    const sql = this.#ctx.storage.sql;
    if (!(await isOrganisationExecutionActive(sql, scope))) {
      return { ok: false, error: { code: "access_revoked" } };
    }
    const idle = !openRoomSockets(this.#ctx, "costs_sheet").some(
      (socket) => socket.key === this.#organisationId,
    );
    return this.#ctx.storage.transactionSync(
      initializeCostsSheet.bind(null, sql, userId, idle),
    );
  }

  readDocument(): SheetResult<CostsSheetDoc> {
    const stored = readSheet(this.#ctx.storage.sql);
    return stored.ok ? { ok: true, value: stored.value.document } : stored;
  }

  readForSync(): Promise<
    SheetResult<
      Readonly<{ document: CostsSheetDoc; metadata: CostsSheetRoomMetadata }>
    >
  > {
    const stored = readSheet(this.#ctx.storage.sql);
    return Promise.resolve(
      stored.ok
        ? {
            ok: true,
            value: {
              document: stored.value.document,
              metadata: {
                documentRevision: stored.value.revision,
                generation: stored.value.generation,
              },
            },
          }
        : stored,
    );
  }

  persist(state: Uint8Array, userId: UserId): void {
    persistSheet(this.#ctx.storage.sql, state, userId);
  }
}

function mutationOrigin(
  origin: CostsSheetChangeOrigin,
): CollaborationMutationOrigin {
  return origin.kind === "control_session"
    ? { kind: "control_session", controlSessionId: origin.controlSessionId }
    : { kind: "session_turn", execution: origin.execution };
}

/**
 * The agent's label on the first changed cell that the page shows. The preset
 * cell has no place on the page, so the label goes on the first real cell.
 */
async function agentLabel(
  origin: CostsSheetChangeOrigin,
  cellKeys: readonly string[],
) {
  const target = cellKeys.find(isLabelledCell);
  return origin.kind === "session_turn" && target !== undefined
    ? {
        agent: origin.agent,
        operationId: await sha256Hex(origin.operationId),
        target,
      }
    : null;
}

function encodeRoomServerMessage(
  message: CollaborationRoomServerMessage<
    CostsSheetUpdate,
    CostsSheetStateVector,
    CostsSheetSelection,
    CostsSheetRoomMetadata,
    CostsSheetFailureCode
  >,
): string {
  switch (message.kind) {
    case "sync_response":
      return encodeCostsSheetServerMessage({
        kind: "sync_response",
        serverStateVector: message.serverStateVector,
        missingUpdate: message.missingUpdate,
        documentRevision: message.metadata.documentRevision,
        generation: message.metadata.generation,
        access: message.access,
        sessionId: message.sessionId,
      });
    case "update_accepted":
    case "update_broadcast":
    case "presence_changed":
    case "failure":
      return encodeCostsSheetServerMessage(message);
    default:
      return assertNever(message);
  }
}

function createCostsSheetSchema(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS costs_sheet_draft (
    singleton_id TEXT PRIMARY KEY CHECK (singleton_id = 'costs-sheet'),
    schema_version TEXT NOT NULL CHECK (schema_version = 'costs_sheet_crdt.v1'),
    encoded_state BLOB NOT NULL CHECK (length(encoded_state) <= 262144),
    generation INTEGER NOT NULL CHECK (generation > 0),
    revision INTEGER NOT NULL CHECK (revision > 0),
    updated_by_app_user TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`);
  sql.exec(`CREATE TABLE IF NOT EXISTS costs_google_sheet_link (
    singleton_id TEXT PRIMARY KEY CHECK (singleton_id = 'costs-sheet'),
    spreadsheet_id TEXT NOT NULL,
    spreadsheet_url TEXT NOT NULL,
    title TEXT NOT NULL,
    integration_account_id TEXT NOT NULL,
    auto_push_on_save INTEGER NOT NULL DEFAULT 1,
    last_pushed_at INTEGER,
    last_pulled_at INTEGER,
    last_sync_error TEXT,
    updated_by_app_user TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`);
  createDraftEditSchema(sql);
}

function initializeCostsSheet(
  sql: SqlStorage,
  userId: UserId,
  idle: boolean,
): SheetResult<null> {
  const row = sql
    .exec(
      "SELECT length(encoded_state) AS bytes FROM costs_sheet_draft WHERE singleton_id = ?",
      COSTS_SHEET_ID,
    )
    .toArray()[0];
  if (row === undefined) {
    const document = CostsSheetDoc.create();
    try {
      const state = document.state();
      if (!state.ok) {
        return state;
      }
      const now = Date.now();
      sql.exec(
        `INSERT INTO costs_sheet_draft
          (singleton_id, schema_version, encoded_state, generation, revision, updated_by_app_user, created_at, updated_at)
         VALUES (?, ?, ?, 1, 1, ?, ?, ?)`,
        COSTS_SHEET_ID,
        COSTS_SHEET_SCHEMA,
        state.value.encode(),
        userId,
        now,
        now,
      );
      return { ok: true, value: null };
    } finally {
      document.destroy();
    }
  }
  return idle ? compactSheet(sql, userId) : { ok: true, value: null };
}

function compactSheet(sql: SqlStorage, userId: UserId): SheetResult<null> {
  const stored = readSheet(sql);
  if (!stored.ok) {
    return stored;
  }
  try {
    const state = stored.value.document.state();
    const vector = stored.value.document.stateVector();
    if (!state.ok) {
      return state;
    }
    if (!vector.ok) {
      return vector;
    }
    if (
      state.value.encode().byteLength <= COMPACT_STATE_BYTES &&
      vector.value.encode().byteLength <= COMPACT_VECTOR_BYTES
    ) {
      return { ok: true, value: null };
    }
    const compact = CostsSheetDoc.compact(stored.value.document.read());
    if (!compact.ok) {
      return compact;
    }
    try {
      const next = compact.value.state();
      if (!next.ok) {
        return next;
      }
      sql.exec(
        `UPDATE costs_sheet_draft
         SET encoded_state = ?, generation = generation + 1, revision = revision + 1,
             updated_by_app_user = ?, updated_at = ?
         WHERE singleton_id = ?`,
        next.value.encode(),
        userId,
        Date.now(),
        COSTS_SHEET_ID,
      );
      // An undo reads the history of its change, and that history is gone.
      forgetDraftEdits(sql, SHEET_DOCUMENT);
      return { ok: true, value: null };
    } finally {
      compact.value.destroy();
    }
  } finally {
    stored.value.document.destroy();
  }
}

function applySheetCellChanges(
  sql: SqlStorage,
  changes: readonly CostsSheetCellChange[],
  userId: UserId,
): Result<
  Readonly<{ value: null; update: CostsSheetUpdate | null }>,
  Readonly<{ code: CostsSheetFailureCode }>
> {
  const stored = readSheet(sql);
  if (!stored.ok) {
    return stored;
  }
  const document = stored.value.document;
  try {
    const applied = document.setCells(changes);
    if (!applied.ok) {
      return applied;
    }
    if (applied.value !== null) {
      const state = document.state();
      if (!state.ok) {
        return state;
      }
      persistSheet(sql, state.value.encode(), userId);
    }
    return { ok: true, value: { value: null, update: applied.value } };
  } finally {
    document.destroy();
  }
}

/**
 * One change of an operation, inside the room: the cells of a list as one
 * update, or the undo of the change that a record names.
 */
function applySheetChange(
  sql: SqlStorage,
  input: Readonly<{
    change: CostsSheetChange["change"];
    editId: string;
    inputDigest: string;
    userId: UserId;
  }>,
): Result<
  Readonly<{ value: CostsSheetChanged; update: CostsSheetUpdate | null }>,
  CostsSheetChangeError
> {
  const { change, editId, inputDigest } = input;
  const stored = readStoredSheetIfAny(sql);
  if (!stored.ok) return stored;
  if (stored.value === null)
    return { ok: false, error: { code: "edit_missing" } };
  const { document, revision } = stored.value;
  const now = Date.now();
  const unchanged = (recordId: string) =>
    ({
      ok: true,
      value: {
        value: { editId: recordId, changed: false, revision },
        update: null,
      },
    }) as const;
  try {
    const before = document.state();
    if (!before.ok) return before;
    let update: CostsSheetUpdate;
    if (change.kind === "edit") {
      const set = document.setCells(change.changes);
      if (!set.ok) return set;
      // The sheet has the values already: the answer of the call that wrote
      // them, or of this call when no call of the list wrote.
      if (set.value === null)
        return unchanged(
          repeatedDraftEdit(sql, {
            document: SHEET_DOCUMENT,
            inputDigest,
            revision,
          }) ?? editId,
        );
      update = set.value;
    } else {
      const undone = undoDraftEdit(sql, {
        document: SHEET_DOCUMENT,
        editId: change.editId,
        undoneBy: editId,
        now,
        parseState: parseCostsSheetState,
        parseUpdate: costsSheetDocument.parseUpdate,
        undo: document.undo.bind(document),
      });
      if (!undone.ok) return undone;
      if (undone.value.kind === "unchanged")
        return unchanged(undone.value.editId);
      update = undone.value.update;
    }
    const state = document.state();
    if (!state.ok) return state;
    persistSheet(sql, state.value.encode(), input.userId);
    recordDraftEdit(sql, {
      document: SHEET_DOCUMENT,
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
  } finally {
    document.destroy();
  }
}

function clearAllSheetCells(
  sql: SqlStorage,
  userId: UserId,
): Result<
  Readonly<{ value: null; update: CostsSheetUpdate | null }>,
  Readonly<{ code: CostsSheetFailureCode }>
> {
  const stored = readSheet(sql);
  if (!stored.ok) {
    return stored;
  }
  const document = stored.value.document;
  try {
    const cleared = document.clearAllDraftCells();
    if (!cleared.ok) {
      return cleared;
    }
    if (cleared.value !== null) {
      const state = document.state();
      if (!state.ok) {
        return state;
      }
      persistSheet(sql, state.value.encode(), userId);
    }
    return { ok: true, value: { value: null, update: cleared.value } };
  } finally {
    document.destroy();
  }
}

function settleSavedSheetCells(
  sql: SqlStorage,
  cellKeys: readonly string[],
  savedAtMs: number,
  clearPriceCells: boolean,
  userId: UserId,
): Result<
  Readonly<{ value: null; update: CostsSheetUpdate | null }>,
  Readonly<{ code: CostsSheetFailureCode }>
> {
  const stored = readSheet(sql);
  if (!stored.ok) {
    return stored;
  }
  const document = stored.value.document;
  try {
    const settled = document.settleSavedCells(
      cellKeys,
      savedAtMs,
      clearPriceCells,
    );
    if (!settled.ok) {
      return settled;
    }
    if (settled.value !== null) {
      const state = document.state();
      if (!state.ok) {
        return state;
      }
      persistSheet(sql, state.value.encode(), userId);
    }
    return { ok: true, value: { value: null, update: settled.value } };
  } finally {
    document.destroy();
  }
}

function persistSheet(
  sql: SqlStorage,
  state: Uint8Array,
  userId: UserId,
): void {
  sql.exec(
    `UPDATE costs_sheet_draft
     SET encoded_state = ?, revision = revision + 1, updated_by_app_user = ?, updated_at = ?
     WHERE singleton_id = ?`,
    state,
    userId,
    Date.now(),
    COSTS_SHEET_ID,
  );
}

function readStoredSheetIfAny(
  sql: SqlStorage,
): SheetResult<StoredSheet | null> {
  const exists =
    sql
      .exec(
        "SELECT singleton_id FROM costs_sheet_draft WHERE singleton_id = ?",
        COSTS_SHEET_ID,
      )
      .toArray().length > 0;
  return exists ? readSheet(sql) : { ok: true, value: null };
}

function readSheet(sql: SqlStorage): SheetResult<StoredSheet> {
  const row = sql
    .exec(
      "SELECT schema_version, encoded_state, generation, revision FROM costs_sheet_draft WHERE singleton_id = ?",
      COSTS_SHEET_ID,
    )
    .toArray()[0];
  if (
    row === undefined ||
    row.schema_version !== COSTS_SHEET_SCHEMA ||
    !(row.encoded_state instanceof ArrayBuffer) ||
    typeof row.revision !== "number" ||
    !Number.isSafeInteger(row.revision) ||
    row.revision < 1 ||
    typeof row.generation !== "number" ||
    !Number.isSafeInteger(row.generation) ||
    row.generation < 1
  ) {
    return { ok: false, error: { code: "invalid_state" } };
  }
  const state = parseCostsSheetState(new Uint8Array(row.encoded_state));
  if (!state.ok) {
    return state;
  }
  const document = CostsSheetDoc.restore(state.value);
  return document.ok
    ? {
        ok: true,
        value: {
          document: document.value,
          revision: row.revision,
          generation: row.generation,
        },
      }
    : document;
}

function isLabelledCell(cellKey: string): boolean {
  return cellKey !== SCENARIO_PRESET_CELL_KEY;
}

/** The Organisation actor as Kitchen tells it of a saved cost. */
type CostsSheetActor = PlacedActorRpc & {
  costsSheetChanged(
    input: Readonly<{ organisationId: OrganisationId }>,
  ): Promise<Result<null, never>>;
};

/**
 * Tells the open Costs pages of an Organisation that a request saved a value
 * that they show outside the sheet: the lot cost of a confirmed bill, a recipe
 * revision, or a price of Commerce (through the port `costsPagesChanged`).
 * Call it once after the writes of a request.
 */
export function costsSheetChanged(
  env: RoomSignalEnv,
  at: OrganisationExecutionScope | OrganisationId,
): Promise<void> {
  return signalRoomPages<CostsSheetActor>(
    env,
    at,
    "kitchen.costs_room_signal_failed",
    (actor, organisationId) => actor.costsSheetChanged({ organisationId }),
  );
}
