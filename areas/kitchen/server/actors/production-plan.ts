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
  applyDraftChange,
  createDraftEditSchema,
  draftEditId,
  forgetDraftEdits,
  standingDraftEdit,
  type DraftChanged,
} from "@kiji-kinetics/collaboration/worker/draft-edits";
import { assertNever, canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError } from "@kiji-kinetics/control/worker/http";
import { resolveUser } from "@kiji-kinetics/tenancy/data/control-plane";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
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

type ProductionPlanLine = Readonly<{ requestId: string; quantity: string }>;
type ProductionPlanEditLine = ProductionPlanLine &
  Readonly<{ requested: string }>;

export type ProductionPlanReadInput = Readonly<{
  locationId: string;
  edit?: readonly ProductionPlanLine[];
}>;
type ProductionPlanRead = Readonly<{
  locationId: string;
  revision: number;
  lines: readonly ProductionPlanLine[];
  madeBy: string | null;
}>;

export type ProductionPlanChange = Readonly<{
  locationId: string;
  change:
    | Readonly<{ kind: "edit"; lines: readonly ProductionPlanEditLine[] }>
    | Readonly<{ kind: "undo"; editId: string }>;
  key: string;
  userId: UserId;
  through: "page" | "voice" | "agent";
  agent: CollaborationAgent | null;
}>;

export type ProductionPlanChanged = DraftChanged;

type ProductionPlanChangeError = Readonly<{
  code: ProductionPlanCrdtError["code"] | PlanFailureCode | "edit_missing";
}>;

const OPERATION_EDIT_MS = 30_000;

const PLAN_LOCATION_LIMIT = 64;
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

  clear(
    scope: OrganisationExecutionScope,
    organisationId: OrganisationId,
    locationId: string,
    requestIds: readonly string[],
    person: Readonly<{ userId: UserId; through: "page" | "voice" | "agent" }>,
  ) {
    return this.#room(organisationId, locationId).mutate(
      {
        scope,
        origin: { kind: "operation", through: person.through },
        userId: person.userId,
        deadlineAt: Date.now() + OPERATION_EDIT_MS,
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

  async read({
    locationId,
    edit,
  }: ProductionPlanReadInput): Promise<PlanResult<ProductionPlanRead>> {
    const inputDigest = edit === undefined ? null : await editDigest(edit);
    const stored = readStoredPlanIfAny(this.#storage.sql, locationId);
    if (!stored.ok) return stored;
    if (stored.value === null)
      return {
        ok: true,
        value: { locationId, revision: 0, lines: [], madeBy: null },
      };
    try {
      return {
        ok: true,
        value: {
          locationId,
          revision: stored.value.revision,
          lines: stored.value.document.read().lines,
          madeBy:
            inputDigest === null
              ? null
              : standingDraftEdit(this.#storage.sql, {
                  document: planDocument(locationId),
                  inputDigest,
                  now: Date.now(),
                }),
        },
      };
    } finally {
      stored.value.document.destroy();
    }
  }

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
    const inputDigest =
      change.kind === "edit"
        ? await editDigest(change.lines)
        : await sha256Hex(canonicalJson(["undo", change.editId]));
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

function editDigest(lines: readonly ProductionPlanLine[]): Promise<string> {
  return sha256Hex(
    canonicalJson([
      "edit",
      lines.map(({ requestId, quantity }) => ({ requestId, quantity })),
    ]),
  );
}

function planDocument(locationId: string) {
  return { kind: "production_plan", key: locationId } as const;
}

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
  try {
    return applyDraftChange(sql, {
      document: planDocument(locationId),
      draft: document,
      revision,
      change:
        change.kind === "edit"
          ? { kind: "edit", apply: () => setPlanLines(document, change.lines) }
          : change,
      editId,
      inputDigest,
      userId: input.userId,
      parseState: parseProductionPlanState,
      parseUpdate: productionPlanDocument.parseUpdate,
      persist: (state) => {
        persistPlan(sql, locationId, state.encode(), input.userId);
      },
    });
  } finally {
    document.destroy();
  }
}

function setPlanLines(
  document: ProductionPlanDoc,
  lines: readonly ProductionPlanEditLine[],
): ReturnType<ProductionPlanDoc["setQuantities"]> | { ok: true; value: null } {
  const planned = new Set(
    document.read().lines.map(({ requestId }) => requestId),
  );
  const changes = lines.filter(
    ({ requestId, quantity, requested }) =>
      planned.has(requestId) || quantity !== requested,
  );
  if (changes.length === 0) return { ok: true, value: null };
  const set = document.setQuantities(
    changes.map(({ requestId, quantity }) => ({ requestId, quantity })),
  );
  return !set.ok && set.error.code === "record_conflict"
    ? { ok: true, value: null }
    : set;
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
