import {
  isPlanRequestId,
  parseProductionPlanState,
  PRODUCTION_PLAN_SCHEMA,
  productionPlanDocument,
  ProductionPlanDoc,
  type ProductionPlanCrdtError,
  type ProductionPlanSelection,
  type ProductionPlanStateVector,
  type ProductionPlanUpdate,
} from "@kiji-kinetics/production-plan-crdt";
import {
  encodePlanServerMessage,
  FRAME_LIMIT,
  parsePlanClientMessage,
  type PlanClientMessage,
  type PlanFailureCode,
  type PlanRoomMetadata,
} from "@kiji-kinetics/production-plan-crdt/protocol";
import type { CollaborationAgent } from "@kiji-kinetics/collaboration";
import { DEFAULT_COLLABORATION_AGENT_NAME } from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import {
  createDraftEditSchema,
  draftEditId,
  forgetDraftEdits,
  markDraftEditUndone,
  readDraftEdit,
  recordDraftEdit,
  repeatedDraftEdit,
} from "@kiji-kinetics/collaboration/worker/draft-edits";
import { assertNever, canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError } from "@kiji-kinetics/control/worker/http";
import { resolveUser } from "@kiji-kinetics/tenancy/data/control-plane";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  ControlSessionId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Result } from "@kiji-kinetics/kernel/result";
import { isOrganisationExecutionActive } from "@kiji-kinetics/actor-runtime/actors/actor-execution-quiescence";
import {
  CollaborationRoom,
  openRoomSockets,
  type CollaborationRoomBacking,
  type CollaborationRoomProtocol,
  type CollaborationRoomServerMessage,
  type CollaborationSocketRoom,
} from "@kiji-kinetics/collaboration/worker/collaboration-room";

/**
 * Plan 40D: the shared production plan of each location. The plan holds draft
 * quantities only; the production requests stay in Commerce, and "Accept
 * plan" applies the quantities through the validated request commands.
 */
type PlanRoom = CollaborationRoom<
  ProductionPlanUpdate,
  ProductionPlanStateVector,
  ProductionPlanSelection,
  PlanRoomMetadata,
  PlanFailureCode,
  ProductionPlanDoc
>;
type StoredPlan = Readonly<{
  document: ProductionPlanDoc;
  revision: number;
  generation: number;
}>;
type PlanResult<T> = Result<T, Readonly<{ code: PlanFailureCode }>>;

type ProductionPlanRead = Readonly<{
  locationId: string;
  /** 0 before anyone opened or edited the plan. */
  revision: number;
  lines: readonly Readonly<{ requestId: string; quantity: string }>[];
}>;
/** One line of a change: the request and its new draft quantity. */
type ProductionPlanLine = Readonly<{ requestId: string; quantity: string }>;

/**
 * The changes of a plan by an operation (FND-12): the draft quantities of a
 * list of requests, which the room sets as one change, or the undo of one
 * such change.
 */
export type ProductionPlanChange = Readonly<{
  locationId: string;
  change:
    | Readonly<{ kind: "edit"; lines: readonly ProductionPlanLine[] }>
    | Readonly<{ kind: "undo"; editId: string }>;
  /** The key of the call: the same call names the same record. */
  key: string;
  userId: UserId;
  through: "page" | "voice" | "agent";
  /** The agent of the turn, as the room names it. Null: no turn runs. */
  agent: CollaborationAgent | null;
}>;

/** `editId` names the record that the undo takes. */
export type ProductionPlanChanged = Readonly<{
  editId: string;
  changed: boolean;
  revision: number;
}>;

type ProductionPlanChangeError = Readonly<{
  code: ProductionPlanCrdtError["code"] | PlanFailureCode | "edit_missing";
}>;

/** As long as an operation may take in the room. */
const OPERATION_EDIT_MS = 30_000;

/** A location's plans stay a small set; an unknown location id cannot fill storage. */
const PLAN_LOCATION_LIMIT = 64;
// A plan with no open socket is rewritten without its history past these sizes.
const COMPACT_STATE_BYTES = 32 * 1024;
const COMPACT_VECTOR_BYTES = 4 * 1024;

export function isProductionPlanLocationId(value: string): boolean {
  return isPlanRequestId(value);
}

export class ProductionPlanRooms {
  readonly #rooms = new Map<string, PlanRoom>();
  readonly #ctx: DurableObjectState;
  readonly #storage: DurableObjectStorage;
  readonly #env: Env;

  constructor(ctx: DurableObjectState, env: Env) {
    this.#ctx = ctx;
    this.#storage = ctx.storage;
    this.#env = env;
    ctx.storage.transactionSync(createPlanSchema.bind(null, ctx.storage.sql));
  }

  /** The room of a socket that the Actor accepted, after a wake. */
  socketRoom(
    organisationId: OrganisationId,
    key: string,
  ): CollaborationSocketRoom | null {
    return isProductionPlanLocationId(key)
      ? this.#room(organisationId, key)
      : null;
  }

  async open(
    authorized: AuthorizedOrganisationRequest,
    locationId: string,
    scope: OrganisationExecutionScope,
  ): Promise<Response> {
    const identity = await resolveUser({
      db: this.#env.DB,
      userId: authorized.authenticated.session.userId,
    });
    if (identity === null || identity.displayName.length > 256)
      return controlError("access_revoked", 403);
    return this.#room(authorized.organisationId, locationId).open(
      authorized,
      identity.displayName,
      scope,
    );
  }

  /**
   * Removes the lines of requests that left `requested`, such as accepted
   * ones. Open pages receive the change.
   */
  clear(
    scope: OrganisationExecutionScope,
    organisationId: OrganisationId,
    locationId: string,
    requestIds: readonly string[],
    person: Readonly<{ userId: UserId; controlSessionId: ControlSessionId }>,
  ) {
    return this.#room(organisationId, locationId).mutate(
      {
        scope,
        origin: {
          kind: "control_session",
          controlSessionId: person.controlSessionId,
        },
        userId: person.userId,
        deadlineAt: Date.now() + 30_000,
      },
      clearPlanLines.bind(
        null,
        this.#storage.sql,
        locationId,
        requestIds,
        person.userId,
      ),
    );
  }

  /** The plan's draft quantities, for an agent read. */
  read(locationId: string): PlanResult<ProductionPlanRead> {
    const stored = readStoredPlanIfAny(this.#storage.sql, locationId);
    if (!stored.ok) return stored;
    if (stored.value === null)
      return { ok: true, value: { locationId, revision: 0, lines: [] } };
    try {
      return {
        ok: true,
        value: {
          locationId,
          revision: stored.value.revision,
          lines: stored.value.document.read().lines,
        },
      };
    } finally {
      stored.value.document.destroy();
    }
  }

  /**
   * A change by an operation (FND-12): the room sets each quantity of the
   * list, or none. Open pages show it at once, with the agent on the last
   * line of the list. Each change that writes has a record, which its undo
   * reads. A list that finds its quantities in the plan writes nothing.
   */
  async change(
    organisationId: OrganisationId,
    input: ProductionPlanChange,
    scope: OrganisationExecutionScope,
  ): Promise<
    Result<
      ProductionPlanChanged,
      Readonly<{
        code:
          | ProductionPlanChangeError["code"]
          | "organisation_placement_conflict"
          | "access_revoked"
          | "room_full"
          | "stored_access_ended";
      }>
    >
  > {
    const { change, locationId } = input;
    // An undo makes no plan: a location with none has no change to take back.
    if (change.kind === "edit") {
      const created = this.#storage.transactionSync(
        initializePlan.bind(
          null,
          this.#storage.sql,
          locationId,
          input.userId,
          false,
        ),
      );
      if (!created.ok) return created;
    }
    const inputDigest = await sha256Hex(
      change.kind === "edit"
        ? canonicalJson(["edit", change.lines])
        : canonicalJson(["undo", change.editId]),
    );
    const editId = draftEditId(await sha256Hex(input.key));
    return this.#room(organisationId, locationId).mutate(
      {
        scope,
        origin: { kind: "operation", through: input.through },
        userId: input.userId,
        deadlineAt: Date.now() + OPERATION_EDIT_MS,
      },
      applyPlanChange.bind(null, this.#storage.sql, {
        locationId,
        change,
        editId,
        inputDigest,
        userId: input.userId,
      }),
      input.through === "agent" && change.kind === "edit"
        ? {
            agent: input.agent ?? {
              sessionId: `operation_${editId}`,
              displayName: DEFAULT_COLLABORATION_AGENT_NAME,
            },
            operationId: editId.slice(0, 64),
            target: change.lines.at(-1)?.requestId ?? locationId,
          }
        : null,
    );
  }

  #room(organisationId: OrganisationId, locationId: string): PlanRoom {
    const existing = this.#rooms.get(locationId);
    if (existing !== undefined) return existing;
    const room = new CollaborationRoom({
      ctx: this.#ctx,
      env: this.#env,
      organisationId,
      protocol: PLAN_ROOM_PROTOCOL,
      backing: new PlanBacking(this.#ctx, locationId),
      route: { kind: "production_plan", key: locationId },
      closeReason: "Production plan disconnected",
      onEmpty: this.#remove.bind(this, locationId),
    });
    this.#rooms.set(locationId, room);
    return room;
  }

  #remove(locationId: string): void {
    this.#rooms.delete(locationId);
  }
}

const PLAN_ROOM_PROTOCOL: CollaborationRoomProtocol<
  ProductionPlanUpdate,
  ProductionPlanStateVector,
  ProductionPlanSelection,
  PlanRoomMetadata,
  PlanFailureCode
> = {
  frameLimit: FRAME_LIMIT,
  failureCodes: {
    invalidMessage: "invalid_message",
    accessRevoked: "access_revoked",
    storageUnavailable: "storage_unavailable",
    roomFull: "room_full",
  },
  parseClientMessage: parsePlanRoomClientMessage,
  encodeServerMessage: encodePlanRoomServerMessage,
};

class PlanBacking implements CollaborationRoomBacking<
  ProductionPlanDoc,
  PlanRoomMetadata,
  PlanFailureCode
> {
  readonly #ctx: DurableObjectState;
  readonly #locationId: string;

  constructor(ctx: DurableObjectState, locationId: string) {
    this.#ctx = ctx;
    this.#locationId = locationId;
  }

  async initialize(
    userId: UserId,
    scope: OrganisationExecutionScope,
  ): Promise<PlanResult<null>> {
    const sql = this.#ctx.storage.sql;
    if (!(await isOrganisationExecutionActive(sql, scope)))
      return { ok: false, error: { code: "access_revoked" } };
    // The room serializes opens and edits, so no other socket joins meanwhile.
    const idle = !openRoomSockets(this.#ctx, "production_plan").some(
      socketOfLocation.bind(null, this.#locationId),
    );
    return this.#ctx.storage.transactionSync(
      initializePlan.bind(null, sql, this.#locationId, userId, idle),
    );
  }

  readDocument(): PlanResult<ProductionPlanDoc> {
    const stored = readPlan(this.#ctx.storage.sql, this.#locationId);
    return stored.ok ? { ok: true, value: stored.value.document } : stored;
  }

  readForSync(): Promise<
    PlanResult<
      Readonly<{ document: ProductionPlanDoc; metadata: PlanRoomMetadata }>
    >
  > {
    const stored = readPlan(this.#ctx.storage.sql, this.#locationId);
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
    persistPlan(this.#ctx.storage.sql, this.#locationId, state, userId);
  }
}

function socketOfLocation(
  locationId: string,
  socket: Readonly<{ key: string }>,
): boolean {
  return socket.key === locationId;
}

function parsePlanRoomClientMessage(
  frame: unknown,
): Result<PlanClientMessage, Readonly<{ code: PlanFailureCode }>> {
  return parsePlanClientMessage(frame);
}

function encodePlanRoomServerMessage(
  message: CollaborationRoomServerMessage<
    ProductionPlanUpdate,
    ProductionPlanStateVector,
    ProductionPlanSelection,
    PlanRoomMetadata,
    PlanFailureCode
  >,
): string {
  switch (message.kind) {
    case "sync_response":
      return encodePlanServerMessage({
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
      return encodePlanServerMessage(message);
    default:
      return assertNever(message);
  }
}

function createPlanSchema(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS production_plan (
    location_id TEXT PRIMARY KEY,
    schema_version TEXT NOT NULL CHECK (schema_version = 'production_plan_crdt.v1'),
    encoded_state BLOB NOT NULL CHECK (length(encoded_state) <= 131072),
    generation INTEGER NOT NULL CHECK (generation > 0),
    revision INTEGER NOT NULL CHECK (revision > 0),
    updated_by_app_user TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`);
  createDraftEditSchema(sql);
}

function initializePlan(
  sql: SqlStorage,
  locationId: string,
  userId: UserId,
  idle: boolean,
): PlanResult<null> {
  const row = sql
    .exec(
      "SELECT length(encoded_state) AS bytes FROM production_plan WHERE location_id = ?",
      locationId,
    )
    .toArray()[0];
  if (row === undefined) {
    const count = sql
      .exec("SELECT COUNT(*) AS plans FROM production_plan")
      .one().plans;
    if (typeof count !== "number" || count >= PLAN_LOCATION_LIMIT)
      return { ok: false, error: { code: "collection_limit" } };
    const document = ProductionPlanDoc.create();
    try {
      const state = document.state();
      if (!state.ok) return state;
      const now = Date.now();
      sql.exec(
        `INSERT INTO production_plan
          (location_id, schema_version, encoded_state, generation, revision, updated_by_app_user, created_at, updated_at)
         VALUES (?, ?, ?, 1, 1, ?, ?, ?)`,
        locationId,
        PRODUCTION_PLAN_SCHEMA,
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
  return idle
    ? compactPlan(sql, locationId, userId)
    : { ok: true, value: null };
}

/**
 * Each editing session adds a replica to the document's history. When no
 * page has the plan open and the history grew, the room writes the same
 * lines into a new document of the next generation.
 */
function compactPlan(
  sql: SqlStorage,
  locationId: string,
  userId: UserId,
): PlanResult<null> {
  const stored = readPlan(sql, locationId);
  if (!stored.ok) return stored;
  try {
    const state = stored.value.document.state();
    const vector = stored.value.document.stateVector();
    if (!state.ok) return state;
    if (!vector.ok) return vector;
    if (
      state.value.encode().byteLength <= COMPACT_STATE_BYTES &&
      vector.value.encode().byteLength <= COMPACT_VECTOR_BYTES
    )
      return { ok: true, value: null };
    const compact = ProductionPlanDoc.compact(stored.value.document.read());
    if (!compact.ok) return compact;
    try {
      const next = compact.value.state();
      if (!next.ok) return next;
      sql.exec(
        `UPDATE production_plan
         SET encoded_state = ?, generation = generation + 1, revision = revision + 1,
             updated_by_app_user = ?, updated_at = ?
         WHERE location_id = ?`,
        next.value.encode(),
        userId,
        Date.now(),
        locationId,
      );
      // An undo reads the history of its change, and that history is gone.
      forgetDraftEdits(sql, planDocument(locationId));
      return { ok: true, value: null };
    } finally {
      compact.value.destroy();
    }
  } finally {
    stored.value.document.destroy();
  }
}

function clearPlanLines(
  sql: SqlStorage,
  locationId: string,
  requestIds: readonly string[],
  userId: UserId,
): Result<
  Readonly<{ value: null; update: ProductionPlanUpdate | null }>,
  Readonly<{ code: PlanFailureCode }>
> {
  const stored = readStoredPlanIfAny(sql, locationId);
  if (!stored.ok) return stored;
  if (stored.value === null)
    return { ok: true, value: { value: null, update: null } };
  const document = stored.value.document;
  try {
    const cleared = document.clear(requestIds);
    if (!cleared.ok)
      return cleared.error.code === "record_conflict"
        ? { ok: true, value: { value: null, update: null } }
        : cleared;
    const state = document.state();
    if (!state.ok) return state;
    persistPlan(sql, locationId, state.value.encode(), userId);
    return { ok: true, value: { value: null, update: cleared.value } };
  } finally {
    document.destroy();
  }
}

/** The plan of a location, as the records of its changes name it. */
function planDocument(locationId: string) {
  return { kind: "production_plan", key: locationId } as const;
}

/**
 * One change of an operation, inside the room: the quantities of a list as
 * one update, or the undo of the change that a record names.
 */
function applyPlanChange(
  sql: SqlStorage,
  input: Readonly<{
    locationId: string;
    change: ProductionPlanChange["change"];
    editId: string;
    inputDigest: string;
    userId: UserId;
  }>,
): Result<
  Readonly<{
    value: ProductionPlanChanged;
    update: ProductionPlanUpdate | null;
  }>,
  ProductionPlanChangeError
> {
  const { change, editId, inputDigest, locationId } = input;
  const stored = readStoredPlanIfAny(sql, locationId);
  if (!stored.ok) return stored;
  if (stored.value === null)
    return { ok: false, error: { code: "edit_missing" } };
  const { document, revision } = stored.value;
  const plan = planDocument(locationId);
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
    let update: ProductionPlanUpdate;
    if (change.kind === "edit") {
      const set = document.setQuantities(change.lines);
      if (!set.ok) {
        if (set.error.code !== "record_conflict") return set;
        // The plan has the quantities already: the answer of the call that
        // wrote them, or of this call when no call of the list wrote.
        return unchanged(
          repeatedDraftEdit(sql, { document: plan, inputDigest, revision }) ??
            editId,
        );
      }
      update = set.value;
    } else {
      const record = readDraftEdit(sql, {
        document: plan,
        editId: change.editId,
        now,
      });
      const state =
        record === null ? null : parseProductionPlanState(record.before);
      const edit =
        record === null
          ? null
          : productionPlanDocument.parseUpdate(record.update);
      if (record === null || state?.ok !== true || edit?.ok !== true)
        return { ok: false, error: { code: "edit_missing" } };
      // A change is taken back one time: a second undo has the first answer.
      if (record.undoneBy !== null) return unchanged(record.undoneBy);
      const undone = document.undo(state.value, edit.value);
      if (!undone.ok) return undone;
      // Nothing of the change is left: people changed each line after it.
      if (undone.value === null) return unchanged(change.editId);
      update = undone.value;
      markDraftEditUndone(sql, {
        document: plan,
        editId: change.editId,
        undoneBy: editId,
      });
    }
    const state = document.state();
    if (!state.ok) return state;
    persistPlan(sql, locationId, state.value.encode(), input.userId);
    recordDraftEdit(sql, {
      document: plan,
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

function persistPlan(
  sql: SqlStorage,
  locationId: string,
  state: Uint8Array,
  userId: UserId,
): void {
  sql.exec(
    `UPDATE production_plan
     SET encoded_state = ?, revision = revision + 1, updated_by_app_user = ?, updated_at = ?
     WHERE location_id = ?`,
    state,
    userId,
    Date.now(),
    locationId,
  );
}

function readStoredPlanIfAny(
  sql: SqlStorage,
  locationId: string,
): PlanResult<StoredPlan | null> {
  const exists =
    sql
      .exec(
        "SELECT location_id FROM production_plan WHERE location_id = ?",
        locationId,
      )
      .toArray().length > 0;
  return exists ? readPlan(sql, locationId) : { ok: true, value: null };
}

function readPlan(sql: SqlStorage, locationId: string): PlanResult<StoredPlan> {
  const row = sql
    .exec(
      "SELECT schema_version, encoded_state, generation, revision FROM production_plan WHERE location_id = ?",
      locationId,
    )
    .toArray()[0];
  if (
    row === undefined ||
    row.schema_version !== PRODUCTION_PLAN_SCHEMA ||
    !(row.encoded_state instanceof ArrayBuffer) ||
    typeof row.revision !== "number" ||
    !Number.isSafeInteger(row.revision) ||
    row.revision < 1 ||
    typeof row.generation !== "number" ||
    !Number.isSafeInteger(row.generation) ||
    row.generation < 1
  )
    return { ok: false, error: { code: "invalid_state" } };
  const state = parseProductionPlanState(new Uint8Array(row.encoded_state));
  if (!state.ok) return state;
  const document = ProductionPlanDoc.restore(state.value);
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
