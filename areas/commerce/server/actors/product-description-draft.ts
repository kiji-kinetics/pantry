import type { CollaborationAgent } from "@kiji-kinetics/collaboration";
import { DEFAULT_COLLABORATION_AGENT_NAME } from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import {
  applyDraftChange,
  createDraftEditSchema,
  draftEditId,
  repeatedDraftEdit,
  type DraftChanged,
} from "@kiji-kinetics/collaboration/worker/draft-edits";
import {
  ProductDescriptionDoc,
  PRODUCT_DESCRIPTION_SCHEMA,
  parseProductDescriptionState,
  parseProductDescriptionUpdate,
  type ProductDescriptionCrdtResult,
  type ProductDescriptionPresenceSelection,
  type ProductDescriptionStateVector,
  type ProductDescriptionUpdate,
} from "@kiji-kinetics/product-description-crdt";
import {
  encodeDraftServerMessage,
  parseDraftClientMessage,
  FRAME_LIMIT,
  type DraftClientMessage,
  type DraftFailureCode,
  type ProductDescriptionRoomMetadata,
} from "@kiji-kinetics/product-description-crdt/protocol";
import {
  listOrganisationMembers,
  resolveUser,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { resolveOrganisationCommerceSystemAuthority } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError } from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import { commerceCanonicalResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import {
  parseCaseId,
  parseIntegrationAccountId,
  type CaseId,
  type IntegrationAccountId,
} from "@kiji-kinetics/kernel/ids";
import { parseUserId } from "@kiji-kinetics/control-api/ids";
import { readJsonRecord } from "@kiji-kinetics/control/worker/http";
import {
  CollaborationRoom,
  type CollaborationRoomBacking,
  type CollaborationRoomProtocol,
  type CollaborationRoomServerMessage,
  type CollaborationSocketRoom,
} from "@kiji-kinetics/collaboration/worker/collaboration-room";
import { resolveCollaborationSlackThread } from "@kiji-kinetics/collaboration/worker/collaboration-slack-thread";
import { addMissingColumn } from "@kiji-kinetics/actor-runtime/actors/schema-migrations";
import {
  assertNever,
  canonicalJson,
  hasExactKeys,
  sha256Hex,
} from "@kiji-kinetics/std";
import {
  replaceDescriptionPassages,
  type DescriptionPassage,
} from "../description-draft-passages";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { isOrganisationExecutionActive } from "@kiji-kinetics/actor-runtime/actors/actor-execution-quiescence";

export type DraftSharedThread = Readonly<{
  caseId: CaseId;
  integrationAccountId: IntegrationAccountId;
  conversationId: string;
  threadUrl: string;
  approvedBy: UserId;
}>;

/**
 * The RPC method of the Organisation Actor that the description draft read
 * calls for the Slack threads shared with a draft. `OrganisationDO`, the
 * class of the Worker, implements them.
 */
export interface OrganisationDescriptionDraftThreadRpc {
  readConnectedProductDescriptionDrafts(
    input: Readonly<{ organisationId: OrganisationId; caseId: string }>,
  ): Promise<readonly string[] | null>;
}

/**
 * The RPC methods of the Organisation Actor that the operations of a
 * description draft call (FND-12). `OrganisationDO` implements them.
 */
export interface OrganisationDescriptionDraftRpc {
  readProductDescriptionDraft(
    input: Readonly<{
      organisationId: OrganisationId;
      request: DraftAgentReadRequest;
    }>,
  ): Promise<Result<DraftAgentSnapshot, Readonly<{ code: string }>>>;
  changeProductDescriptionDraft(
    input: ProductDescriptionChange &
      Readonly<{ organisationId: OrganisationId }>,
  ): Promise<Result<DraftChanged, Readonly<{ code: string; index?: number }>>>;
}

type DraftSource = Readonly<{
  productId: string;
  title: string;
  description: string;
  revision: number;
}>;
type ResolvedDraftSource = Readonly<{
  product: DraftSource;
  canonicalProductId: string;
}>;
export type DraftAgentReadRequest = Readonly<{ productId: string }>;
/**
 * The agent's read: a null product reads the draft connected to the turn's
 * Slack thread.
 */
export type DraftAgentReadArgs = Readonly<{ productId: string | null }>;
export type DraftAgentSnapshot = Readonly<{
  product: DraftSource;
  draft:
    | Readonly<{ kind: "not_started" }>
    | Readonly<{
        kind: "active";
        description: string;
        initializedFromProductRevision: number;
      }>;
}>;
/**
 * The changes of a draft by an operation (FND-12): a list of passages that
 * the room replaces as one change, or the undo of one such change.
 */
export type ProductDescriptionChange = Readonly<{
  productId: string;
  change:
    | Readonly<{ kind: "edit"; edits: readonly DescriptionPassage[] }>
    | Readonly<{ kind: "undo"; editId: string }>;
  /** The key of the call: the same call names the same record. */
  key: string;
  userId: UserId;
  through: "page" | "voice" | "agent";
  /** The agent of the turn, as the room names it. Null: no turn runs. */
  agent: CollaborationAgent | null;
}>;

/** `index`: the change of the list that the draft refused. */
type DescriptionChangeError = Readonly<{
  code: DraftFailureCode | "passage_conflict" | "edit_missing";
  index?: number;
}>;

/** As long as an operation may take in the room. */
const OPERATION_EDIT_MS = 30_000;

type DraftOperationError = Readonly<{
  code:
    DraftFailureCode | "product_not_found" | "organisation_placement_conflict";
}>;
type DraftAgentResult = Result<DraftAgentSnapshot, DraftOperationError>;
type DraftRoomResult<T> = Result<T, Readonly<{ code: DraftFailureCode }>>;
type DraftStoredState = Readonly<{
  document: ProductDescriptionDoc;
  initializedRevision: number;
  /** It rises by one with each stored change of the draft. */
  revision: number;
}>;
/** The stored form of the whole draft. */
type DescriptionState = Extract<
  ReturnType<ProductDescriptionDoc["state"]>,
  { ok: true }
>["value"];
type ProductDescriptionRoom = CollaborationRoom<
  ProductDescriptionUpdate,
  ProductDescriptionStateVector,
  ProductDescriptionPresenceSelection,
  ProductDescriptionRoomMetadata,
  DraftFailureCode,
  ProductDescriptionDoc
>;

export class ProductDescriptionDraftRooms {
  readonly #rooms = new Map<string, ProductDescriptionRoom>();
  readonly #ctx: DurableObjectState;
  readonly #storage: DurableObjectStorage;
  readonly #env: Env;

  constructor(ctx: DurableObjectState, env: Env) {
    this.#ctx = ctx;
    this.#storage = ctx.storage;
    this.#env = env;
    createProductDescriptionDraftSchema(ctx.storage.sql);
  }

  /** The room of a socket that the Actor accepted, after a wake. */
  socketRoom(
    organisationId: OrganisationId,
    productId: string,
  ): CollaborationSocketRoom {
    return this.#room(organisationId, productId);
  }

  async open(
    authorized: AuthorizedOrganisationRequest,
    productId: string,
    scope: OrganisationExecutionScope,
  ): Promise<Response> {
    const identity = await resolveUser({
      db: this.#env.DB,
      userId: authorized.authenticated.session.userId,
    });
    if (identity === null || identity.displayName.length > 256)
      return controlError("access_revoked", 403);
    return this.#room(authorized.organisationId, productId).open(
      authorized,
      identity.displayName,
      scope,
    );
  }

  async snapshot(
    scope: OrganisationExecutionScope,
    productId: string,
  ): Promise<Response> {
    const result = await this.#read(scope, productId);
    if (result.ok) return Response.json({ ok: true, ...result.value });
    // The shop answered and has no such product: that is not a failure to
    // try again.
    return controlError(
      result.error.code,
      result.error.code === "product_not_found" ? 404 : 503,
    );
  }

  /** The products whose drafts are connected to this Case's Slack thread. */
  connectedProducts(caseId: string): readonly string[] {
    return this.#storage.sql
      .exec(
        "SELECT product_id FROM product_description_draft_thread WHERE case_id = ? AND state = 'shared' ORDER BY product_id",
        caseId,
      )
      .toArray()
      .map((row) => String(row.product_id));
  }

  async sharedThread(
    scope: OrganisationExecutionScope,
    productId: string,
    caseId: string,
  ): Promise<DraftSharedThread | null> {
    const rows = this.#storage.sql
      .exec(
        "SELECT * FROM product_description_draft_thread WHERE product_id = ? AND case_id = ? AND state = 'shared'",
        productId,
        caseId,
      )
      .toArray();
    const row = rows[0];
    if (row === undefined) return null;
    const parsedCase = parseCaseId(String(row.case_id));
    const account = parseIntegrationAccountId(
      String(row.integration_account_id),
    );
    const approver = parseUserId(String(row.approved_by));
    if (
      !parsedCase.ok ||
      !account.ok ||
      !approver.ok ||
      typeof row.conversation_id !== "string" ||
      typeof row.thread_url !== "string"
    )
      return null;
    const members = await listOrganisationMembers({
      db: scope.database,
      organisationId: scope.organisationId,
    });
    if (!(await isOrganisationExecutionActive(this.#storage.sql, scope)))
      return null;
    for (const member of members) {
      if (
        member.userId === approver.value &&
        (member.role === "owner" || member.role === "admin")
      ) {
        return {
          caseId: parsedCase.value,
          integrationAccountId: account.value,
          conversationId: row.conversation_id,
          threadUrl: row.thread_url,
          approvedBy: approver.value,
        };
      }
    }
    return null;
  }

  async shareThread(
    request: Request,
    authorized: AuthorizedOrganisationRequest,
    productId: string,
    scope: OrganisationExecutionScope,
  ): Promise<Response> {
    if (request.method === "GET") {
      const rows = this.#storage.sql
        .exec(
          "SELECT case_id FROM product_description_draft_thread WHERE product_id = ? AND state = 'shared'",
          productId,
        )
        .toArray();
      const sharing =
        rows[0] === undefined
          ? null
          : await this.sharedThread(scope, productId, String(rows[0].case_id));
      return Response.json({ ok: true, threadUrl: sharing?.threadUrl ?? null });
    }
    if (request.method === "DELETE") {
      this.#storage.sql.exec(
        "UPDATE product_description_draft_thread SET state = 'revoked', changed_at = ?, approved_by = ? WHERE product_id = ?",
        Date.now(),
        authorized.authenticated.session.userId,
        productId,
      );
      return Response.json({ ok: true, threadUrl: null });
    }
    const body = await readJsonRecord(request);
    if (
      !body.ok ||
      !hasExactKeys(body.value, ["threadUrl"]) ||
      typeof body.value.threadUrl !== "string"
    )
      return controlError("draft_thread_link_invalid", 422);
    const target = await resolveCollaborationSlackThread(
      this.#env,
      scope,
      body.value.threadUrl,
    );
    if (!target.ok)
      return controlError(
        target.error.code,
        target.error.code === "draft_thread_link_invalid" ? 422 : 409,
      );
    const source = await readDraftSource(
      this.#storage.sql,
      this.#env,
      scope,
      productId,
    );
    if (!source.ok) return controlError(source.error.code, 409);
    if (!(await isOrganisationExecutionActive(this.#storage.sql, scope)))
      return controlError("organisation_placement_conflict", 409);
    this.#storage.sql.exec(
      `INSERT INTO product_description_draft_thread (product_id, case_id, integration_account_id, conversation_id, thread_url, approved_by, state, changed_at)
      VALUES (?, ?, ?, ?, ?, ?, 'shared', ?) ON CONFLICT(product_id) DO UPDATE SET
      case_id = excluded.case_id, integration_account_id = excluded.integration_account_id, conversation_id = excluded.conversation_id,
      thread_url = excluded.thread_url, approved_by = excluded.approved_by, state = 'shared', changed_at = excluded.changed_at`,
      productId,
      target.value.caseId,
      target.value.integrationAccountId,
      target.value.conversationId,
      target.value.threadUrl,
      authorized.authenticated.session.userId,
      Date.now(),
    );
    return Response.json({ ok: true, threadUrl: target.value.threadUrl });
  }

  async read(
    scope: OrganisationExecutionScope,
    productId: string,
  ): Promise<DraftAgentResult> {
    const result = await this.#read(scope, productId);
    return result.ok
      ? {
          ok: true,
          value: { product: result.value.product, draft: result.value.draft },
        }
      : result;
  }

  async #read(
    scope: OrganisationExecutionScope,
    productId: string,
  ): Promise<
    Result<
      DraftAgentSnapshot & Readonly<{ canonicalProductId: string }>,
      DraftOperationError
    >
  > {
    const source = await readDraftSource(
      this.#storage.sql,
      this.#env,
      scope,
      productId,
    );
    if (!source.ok) return source;
    if (!(await isOrganisationExecutionActive(this.#storage.sql, scope)))
      return draftPlacementConflict();
    const exists =
      this.#storage.sql
        .exec(
          "SELECT product_id FROM product_description_draft WHERE product_id = ?",
          productId,
        )
        .toArray().length > 0;
    if (!exists)
      return {
        ok: true,
        value: { ...source.value, draft: { kind: "not_started" } },
      };
    const stored = readDraft(this.#storage.sql, productId);
    if (!stored.ok) return stored;
    try {
      return {
        ok: true,
        value: {
          ...source.value,
          draft: {
            kind: "active",
            description: stored.value.document.read(),
            initializedFromProductRevision: stored.value.initializedRevision,
          },
        },
      };
    } finally {
      stored.value.document.destroy();
    }
  }

  /**
   * A change by an operation (FND-12): the room replaces each passage of the
   * list, or none. Open pages show it at once. Each change that writes has a
   * record, which its undo reads. The same list a second time, with nothing
   * changed after the first, writes nothing.
   */
  async change(
    organisationId: OrganisationId,
    input: ProductDescriptionChange,
    scope: OrganisationExecutionScope,
  ): Promise<
    Result<
      DraftChanged,
      Readonly<{
        code:
          | DescriptionChangeError["code"]
          | DraftOperationError["code"]
          | "stored_access_ended";
        index?: number;
      }>
    >
  > {
    const { change } = input;
    const source = await readDraftSource(
      this.#storage.sql,
      this.#env,
      scope,
      input.productId,
    );
    if (!source.ok) return source;
    const inputDigest = await sha256Hex(
      change.kind === "edit"
        ? canonicalJson(["edit", change.edits])
        : canonicalJson(["undo", change.editId]),
    );
    const editId = draftEditId(await sha256Hex(input.key));
    return this.#room(organisationId, input.productId).mutate(
      {
        scope,
        origin: { kind: "operation", through: input.through },
        userId: input.userId,
        deadlineAt: Date.now() + OPERATION_EDIT_MS,
      },
      applyDescriptionChange.bind(null, this.#storage.sql, {
        change,
        editId,
        inputDigest,
        userId: input.userId,
        source: source.value.product,
      }),
      input.through === "agent" && change.kind === "edit"
        ? {
            agent: input.agent ?? {
              sessionId: `operation_${editId}`,
              displayName: DEFAULT_COLLABORATION_AGENT_NAME,
            },
            operationId: editId.slice(0, 64),
            target: "description",
          }
        : null,
    );
  }

  #room(
    organisationId: OrganisationId,
    productId: string,
  ): ProductDescriptionRoom {
    const existing = this.#rooms.get(productId);
    if (existing !== undefined) return existing;
    const room = createProductDescriptionRoom({
      ctx: this.#ctx,
      env: this.#env,
      organisationId,
      productId,
      onEmpty: this.#remove.bind(this, productId),
    });
    this.#rooms.set(productId, room);
    return room;
  }

  #remove(productId: string): void {
    this.#rooms.delete(productId);
  }
}

const PRODUCT_DESCRIPTION_ROOM_PROTOCOL: CollaborationRoomProtocol<
  ProductDescriptionUpdate,
  ProductDescriptionStateVector,
  ProductDescriptionPresenceSelection,
  ProductDescriptionRoomMetadata,
  DraftFailureCode
> = {
  frameLimit: FRAME_LIMIT,
  failureCodes: {
    invalidMessage: "invalid_message",
    accessRevoked: "access_revoked",
    storageUnavailable: "storage_unavailable",
    roomFull: "room_full",
  },
  parseClientMessage: parseProductDescriptionRoomClientMessage,
  encodeServerMessage: encodeProductDescriptionRoomServerMessage,
};

class ProductDescriptionRoomBacking implements CollaborationRoomBacking<
  ProductDescriptionDoc,
  ProductDescriptionRoomMetadata,
  DraftFailureCode
> {
  readonly #storage: DurableObjectStorage;
  readonly #env: Env;
  readonly #productId: string;

  constructor(storage: DurableObjectStorage, env: Env, productId: string) {
    this.#storage = storage;
    this.#env = env;
    this.#productId = productId;
  }

  async initialize(
    userId: UserId,
    scope: OrganisationExecutionScope,
  ): Promise<DraftRoomResult<null>> {
    const source = await readDraftSource(
      this.#storage.sql,
      this.#env,
      scope,
      this.#productId,
    );
    if (!source.ok) return sourceUnavailable();
    if (!(await isOrganisationExecutionActive(this.#storage.sql, scope)))
      return { ok: false, error: { code: "access_revoked" } };
    const stored = this.#storage.transactionSync(
      initializeDraft.bind(
        null,
        this.#storage.sql,
        source.value.product,
        userId,
      ),
    );
    if (!stored.ok) return stored;
    stored.value.document.destroy();
    return { ok: true, value: null };
  }

  readDocument(): DraftRoomResult<ProductDescriptionDoc> {
    const stored = readDraft(this.#storage.sql, this.#productId);
    return stored.ok ? { ok: true, value: stored.value.document } : stored;
  }

  async readForSync(scope: OrganisationExecutionScope): Promise<
    DraftRoomResult<
      Readonly<{
        document: ProductDescriptionDoc;
        metadata: ProductDescriptionRoomMetadata;
      }>
    >
  > {
    const source = await readDraftSource(
      this.#storage.sql,
      this.#env,
      scope,
      this.#productId,
    );
    if (!source.ok) return sourceUnavailable();
    const stored = readDraft(this.#storage.sql, this.#productId);
    if (!stored.ok) return stored;
    return {
      ok: true,
      value: {
        document: stored.value.document,
        metadata: {
          initializedFromProductRevision: stored.value.initializedRevision,
          currentProductRevision: source.value.product.revision,
        },
      },
    };
  }

  persist(state: Uint8Array, userId: UserId): void {
    persistDraft(this.#storage.sql, this.#productId, state, userId);
  }
}

function createProductDescriptionRoom(
  input: Readonly<{
    ctx: DurableObjectState;
    env: Env;
    organisationId: OrganisationId;
    productId: string;
    onEmpty: () => void;
  }>,
): ProductDescriptionRoom {
  return new CollaborationRoom({
    ctx: input.ctx,
    env: input.env,
    organisationId: input.organisationId,
    protocol: PRODUCT_DESCRIPTION_ROOM_PROTOCOL,
    backing: new ProductDescriptionRoomBacking(
      input.ctx.storage,
      input.env,
      input.productId,
    ),
    route: { kind: "product_description", key: input.productId },
    closeReason: "Description draft disconnected",
    onEmpty: input.onEmpty,
  });
}

function parseProductDescriptionRoomClientMessage(
  frame: unknown,
): Result<DraftClientMessage, Readonly<{ code: DraftFailureCode }>> {
  return parseDraftClientMessage(frame);
}

function encodeProductDescriptionRoomServerMessage(
  message: CollaborationRoomServerMessage<
    ProductDescriptionUpdate,
    ProductDescriptionStateVector,
    ProductDescriptionPresenceSelection,
    ProductDescriptionRoomMetadata,
    DraftFailureCode
  >,
): string {
  switch (message.kind) {
    case "sync_response":
      return encodeDraftServerMessage({
        kind: "sync_response",
        serverStateVector: message.serverStateVector,
        missingUpdate: message.missingUpdate,
        initializedFromProductRevision:
          message.metadata.initializedFromProductRevision,
        currentProductRevision: message.metadata.currentProductRevision,
        access: message.access,
        sessionId: message.sessionId,
      });
    case "update_accepted":
      return encodeDraftServerMessage({
        kind: "update_accepted",
        updateId: message.updateId,
      });
    case "update_broadcast":
      return encodeDraftServerMessage({
        kind: "update_broadcast",
        update: message.update,
      });
    case "presence_changed":
      return encodeDraftServerMessage({
        kind: "presence_changed",
        participants: message.participants,
        agents: message.agents,
      });
    case "failure":
      return encodeDraftServerMessage({ kind: "failure", code: message.code });
    default:
      return assertNever(message);
  }
}

async function readDraftSource(
  sql: SqlStorage,
  env: Env,
  scope: OrganisationExecutionScope,
  productId: string,
): Promise<
  Result<
    ResolvedDraftSource,
    { code: "source_unavailable" | "product_not_found" }
  >
> {
  const organisationId = scope.organisationId;
  if (!(await isOrganisationExecutionActive(sql, scope)))
    return sourceUnavailable();
  const authority = await resolveOrganisationCommerceSystemAuthority({
    db: scope.database,
    organisationId,
  });
  if (!(await isOrganisationExecutionActive(sql, scope)))
    return sourceUnavailable();
  if (
    !authority.ok ||
    authority.value.provider !== "commerce" ||
    authority.value.commerceSystem.kind !== "builtin_commerce"
  )
    return sourceUnavailable();
  const merchantId = authority.value.commerceSystem.merchantId;
  const canonicalProductId = commerceCanonicalResourceId(merchantId, productId);
  const client = createCommerceClient(
    env,
    fetchDraftSource.bind(null, sql, env, scope),
    {
      kind: "organisation",
      organisationId: String(organisationId),
    },
  );
  if (client === null) return sourceUnavailable();
  // The catalog is the product as the shop has it now: the engine is the
  // one source of the product (Refactor 19 step 4).
  const catalog = await client.readMerchantCatalog(merchantId);
  if (!(await isOrganisationExecutionActive(sql, scope)))
    return sourceUnavailable();
  if (!catalog.ok || catalog.value.merchantId !== merchantId)
    return sourceUnavailable();
  for (const product of catalog.value.resources.products) {
    if (product.id === productId)
      return {
        ok: true,
        value: {
          canonicalProductId,
          product: {
            productId,
            title: product.title,
            description: product.description,
            revision: product.revision,
          },
        },
      };
  }
  // The shop answered and has no product with this id.
  return { ok: false, error: { code: "product_not_found" } };
}

function sourceUnavailable(): Result<never, { code: "source_unavailable" }> {
  return { ok: false, error: { code: "source_unavailable" } };
}

async function fetchDraftSource(
  sql: SqlStorage,
  env: Env,
  scope: OrganisationExecutionScope,
  request: Parameters<typeof fetch>[0],
  init: Parameters<typeof fetch>[1],
): Promise<Response> {
  if (!(await isOrganisationExecutionActive(sql, scope)))
    throw new Error("organisation_placement_conflict");
  return env.COMMERCE.fetch(request, init);
}

function draftPlacementConflict(): Result<
  never,
  Readonly<{ code: "organisation_placement_conflict" }>
> {
  return { ok: false, error: { code: "organisation_placement_conflict" } };
}

function createProductDescriptionDraftSchema(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS product_description_draft_thread (
    product_id TEXT PRIMARY KEY, case_id TEXT NOT NULL, integration_account_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL, thread_url TEXT NOT NULL, approved_by TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('shared', 'revoked')), changed_at INTEGER NOT NULL
  )`);
  sql.exec(`CREATE TABLE IF NOT EXISTS product_description_draft (
    product_id TEXT PRIMARY KEY,
    schema_version TEXT NOT NULL CHECK (schema_version = 'product_description_crdt.v1'),
    encoded_state BLOB NOT NULL CHECK (length(encoded_state) <= 262144),
    initialized_from_product_revision INTEGER NOT NULL CHECK (initialized_from_product_revision > 0),
    updated_by_app_user TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    revision INTEGER
  )`);
  // An Actor from before the changes of an operation has no revision.
  addMissingColumn(sql, "product_description_draft", "revision", "INTEGER");
  createDraftEditSchema(sql);
}

/**
 * One change of an operation on the stored draft: the edit of a list, or the
 * undo of the change that a record names. An edit starts the draft from the
 * description of the product. An undo starts none: a product with no draft
 * has no change to take back.
 */
function applyDescriptionChange(
  sql: SqlStorage,
  input: Readonly<{
    change: ProductDescriptionChange["change"];
    editId: string;
    inputDigest: string;
    userId: UserId;
    source: DraftSource;
  }>,
): Result<
  Readonly<{ value: DraftChanged; update: ProductDescriptionUpdate | null }>,
  DescriptionChangeError
> {
  const { change, editId, inputDigest, source } = input;
  const room = { kind: "product_description", key: source.productId } as const;
  const exists =
    sql
      .exec(
        "SELECT product_id FROM product_description_draft WHERE product_id = ?",
        source.productId,
      )
      .toArray().length > 0;
  if (change.kind === "undo" && !exists)
    return { ok: false, error: { code: "edit_missing" } };
  const stored = initializeDraft(sql, source, input.userId);
  if (!stored.ok) return stored;
  const { document, revision } = stored.value;
  try {
    return applyDraftChange<
      DescriptionState,
      ProductDescriptionUpdate,
      DescriptionChangeError
    >(sql, {
      document: room,
      draft: document,
      revision,
      change:
        change.kind === "edit"
          ? {
              kind: "edit",
              apply: (): Result<
                ProductDescriptionUpdate | null,
                DescriptionChangeError
              > => {
                // The same list, and nobody changed the draft after it: the
                // call wrote already. A passage that its new text holds
                // would be replaced a second time.
                const repeated = repeatedDraftEdit(sql, {
                  document: room,
                  inputDigest,
                  revision,
                });
                if (repeated !== null) return { ok: true, value: null };
                const vector = document.stateVector();
                if (!vector.ok) return vector;
                const replaced = replaceDescriptionPassages(
                  document,
                  change.edits,
                );
                return replaced.ok
                  ? document.syncUpdate(vector.value)
                  : replaced;
              },
            }
          : change,
      editId,
      inputDigest,
      userId: input.userId,
      parseState: parseProductDescriptionState,
      parseUpdate: parseProductDescriptionUpdate,
      persist: (state) => {
        persistDraft(sql, source.productId, state.encode(), input.userId);
      },
    });
  } finally {
    document.destroy();
  }
}

function initializeDraft(
  sql: SqlStorage,
  source: DraftSource,
  identity: UserId,
): ProductDescriptionCrdtResult<DraftStoredState> {
  const exists =
    sql
      .exec(
        "SELECT product_id FROM product_description_draft WHERE product_id = ?",
        source.productId,
      )
      .toArray().length > 0;
  if (exists) return readDraft(sql, source.productId);
  const document = ProductDescriptionDoc.create(source.description);
  if (!document.ok) return document;
  try {
    const state = document.value.state();
    if (!state.ok) return state;
    const now = Date.now();
    sql.exec(
      `INSERT INTO product_description_draft
      (product_id, schema_version, encoded_state, initialized_from_product_revision, updated_by_app_user, created_at, updated_at, revision)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      source.productId,
      PRODUCT_DESCRIPTION_SCHEMA,
      state.value.encode(),
      source.revision,
      identity,
      now,
      now,
    );
  } finally {
    document.value.destroy();
  }
  return readDraft(sql, source.productId);
}

function readDraft(
  sql: SqlStorage,
  productId: string,
): ProductDescriptionCrdtResult<DraftStoredState> {
  const row = sql
    .exec(
      "SELECT schema_version, encoded_state, initialized_from_product_revision, revision FROM product_description_draft WHERE product_id = ?",
      productId,
    )
    .toArray()[0];
  if (
    row === undefined ||
    row.schema_version !== PRODUCT_DESCRIPTION_SCHEMA ||
    !(row.encoded_state instanceof ArrayBuffer) ||
    typeof row.initialized_from_product_revision !== "number" ||
    !Number.isSafeInteger(row.initialized_from_product_revision) ||
    row.initialized_from_product_revision < 1
  ) {
    return { ok: false, error: { code: "invalid_state" } };
  }
  const state = parseProductDescriptionState(new Uint8Array(row.encoded_state));
  if (!state.ok) return state;
  const doc = ProductDescriptionDoc.restore(state.value);
  return doc.ok
    ? {
        ok: true,
        value: {
          document: doc.value,
          initializedRevision: row.initialized_from_product_revision,
          // A draft from before the changes of an operation has none.
          revision: typeof row.revision === "number" ? row.revision : 1,
        },
      }
    : doc;
}

function persistDraft(
  sql: SqlStorage,
  productId: string,
  state: Uint8Array,
  identity: UserId,
): void {
  sql.exec(
    "UPDATE product_description_draft SET encoded_state = ?, revision = COALESCE(revision, 1) + 1, updated_by_app_user = ?, updated_at = ? WHERE product_id = ?",
    state,
    identity,
    Date.now(),
    productId,
  );
}
