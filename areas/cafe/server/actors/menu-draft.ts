import {
  MENU_DRAFT_SCHEMA,
  MenuDraftDoc,
  menuDraftDocument,
  parseMenuDraftState,
  type MenuDraftCrdtError,
  type MenuDraftCrdtResult,
  type MenuDraftSnapshot,
  type MenuOptionImport,
  type MenuOptionStockChange,
  type MenuDraftStateVector,
  type MenuDraftUpdate,
  type MenuPresenceSelection,
  type MenuTranslationWrite,
} from "@kiji-kinetics/menu-draft-crdt";
import {
  encodeMenuDraftServerMessage,
  FRAME_LIMIT,
  parseMenuDraftClientMessage,
  type MenuDraftClientMessage,
  type MenuDraftFailureCode,
  type MenuRoomMetadata,
} from "@kiji-kinetics/menu-draft-crdt/protocol";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import type { CollaborationAgent } from "@kiji-kinetics/collaboration";
import type { SessionTurnExecution } from "@kiji-kinetics/conversation/chat/turn-access";
import { controlError } from "@kiji-kinetics/control/worker/http";
import { resolveUser } from "@kiji-kinetics/tenancy/data/control-plane";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  CollaborationRoom,
  type CollaborationMutationAuthority,
  type CollaborationRoomBacking,
  type CollaborationRoomProtocol,
  type CollaborationRoomServerMessage,
  type CollaborationSocketRoom,
} from "@kiji-kinetics/collaboration/worker/collaboration-room";
import { DEFAULT_COLLABORATION_AGENT_NAME } from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import {
  createDraftEditSchema,
  draftEditId,
  ranDraftEdit,
  recordDraftEdit,
  repeatedDraftEdit,
  undoDraftEdit,
} from "@kiji-kinetics/collaboration/worker/draft-edits";
import { assertNever, canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { isOrganisationExecutionActive } from "@kiji-kinetics/actor-runtime/actors/actor-execution-quiescence";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { readLiveMenuOptions } from "../menu-option-import";

/** How long the import of the live options may take before an editor joins. */
const OPTION_IMPORT_MS = 15_000;

const MENU_DRAFT_ID = "cafe-menu";
/** The draft as the records of its changes name it. */
const MENU_DRAFT = { kind: "menu_draft", key: MENU_DRAFT_ID } as const;
type StoredMenuDraft = Readonly<{ document: MenuDraftDoc; revision: number }>;
type MenuRoom = CollaborationRoom<
  MenuDraftUpdate,
  MenuDraftStateVector,
  MenuPresenceSelection,
  MenuRoomMetadata,
  MenuDraftFailureCode,
  MenuDraftDoc
>;

export type MenuDraftRead = Readonly<{
  documentId: typeof MENU_DRAFT_ID;
  revision: number;
  observedAt: number;
  draft: MenuDraftSnapshot;
}>;

/** One change that an agent makes to the shared menu. */
export type MenuDraftEdit =
  | Readonly<{ kind: "rename_menu"; title: string }>
  | Readonly<{ kind: "add_section"; title: string }>
  | Readonly<{
      kind: "add_item";
      productId: string;
      displayName: string;
      description: string;
      sectionId: string;
    }>
  | Readonly<{ kind: "rename_item"; itemId: string; displayName: string }>
  | Readonly<{ kind: "describe_item"; itemId: string; description: string }>
  | Readonly<{
      kind: "move_item";
      itemId: string;
      sectionId: string;
      order: number;
    }>
  | Readonly<{ kind: "remove_item"; itemId: string }>
  /** Plan 103: translations that Sous Chef wrote; it never changes a source text. */
  | Readonly<{
      kind: "write_translations";
      translations: readonly MenuTranslationWrite[];
    }>
  | MenuOptionEdit;

/** Plan 108 D9: Sous Chef's changes of the option groups. */
export type MenuOptionEdit =
  | Readonly<{
      kind: "add_option_group";
      name: string;
      minimum: number;
      maximum: number;
    }>
  | Readonly<{
      kind: "edit_option_group";
      groupId: string;
      name: string | null;
      minimum: number | null;
      maximum: number | null;
    }>
  | Readonly<{ kind: "remove_option_group"; groupId: string }>
  | Readonly<{
      kind: "add_option";
      groupId: string;
      name: string;
      price: number;
    }>
  | Readonly<{
      kind: "edit_option";
      groupId: string;
      optionId: string;
      name: string | null;
      price: number | null;
    }>
  | Readonly<{ kind: "remove_option"; groupId: string; optionId: string }>
  | Readonly<{
      kind: "set_item_option_groups";
      itemId: string;
      groupIds: readonly string[];
    }>
  /** Phase 3: the whole stock effect of an option; [] means none. */
  | Readonly<{
      kind: "set_option_stock";
      groupId: string;
      optionId: string;
      stock: readonly MenuOptionStockChange[];
    }>;

export type MenuDraftAgentEdit = Readonly<{
  agent: CollaborationAgent;
  execution: SessionTurnExecution;
  edit: MenuDraftEdit;
  operationId: string;
  userId: UserId;
  deadlineAt: number;
}>;

/**
 * The changes of the menu by an operation (FND-12): a list of edits that the
 * room makes as one change, or the undo of one such change.
 */
export type MenuDraftChange = Readonly<{
  change:
    | Readonly<{ kind: "edit"; edits: readonly MenuDraftEdit[] }>
    | Readonly<{ kind: "undo"; editId: string }>;
  /** The key of the call: the same call names the same record. */
  key: string;
  userId: UserId;
  through: "page" | "voice" | "agent";
  /** The agent of the turn, as the room names it. Null: no turn runs. */
  agent: CollaborationAgent | null;
}>;

/** `editId` names the record that the undo takes. */
export type MenuDraftChanged = Readonly<{
  editId: string;
  changed: boolean;
  revision: number;
  /** The record that each edit of the list added, or null. An undo has none. */
  records: readonly (string | null)[];
}>;

type MenuDraftChangeCode = MenuDraftCrdtError["code"] | "edit_missing";

/** `index`: the edit of the list that the draft refused. */
export type MenuDraftChangeError = Readonly<{
  code: MenuDraftChangeCode;
  index?: number;
}>;

/**
 * What one edit of a list reads for its card: the edit with its real ids, and
 * the records that it names as they are before it.
 */
export type MenuDraftPlannedEdit = Readonly<{
  edit: MenuDraftEdit;
  before: MenuDraftSnapshot;
}>;

/**
 * In a list, an id can be `new:<n>`: the record that edit n of the list
 * adds, with n from 0 and before the edit that names it.
 */
const NEW_RECORD = /^new:(0|[1-9][0-9]?)$/u;

/** As long as an operation may take in the room. */
const OPERATION_EDIT_MS = 30_000;

export class MenuDraftRooms {
  readonly #rooms = new Map<OrganisationId, MenuRoom>();
  readonly #ctx: DurableObjectState;
  readonly #storage: DurableObjectStorage;
  readonly #env: Env;

  constructor(ctx: DurableObjectState, env: Env) {
    this.#ctx = ctx;
    this.#storage = ctx.storage;
    this.#env = env;
    ctx.storage.transactionSync(
      createMenuDraftSchema.bind(null, ctx.storage.sql),
    );
  }

  /** The room of a socket that the Actor accepted, after a wake. */
  socketRoom(
    organisationId: OrganisationId,
    key: string,
  ): CollaborationSocketRoom | null {
    return key === organisationId ? this.#room(organisationId) : null;
  }

  async open(
    authorized: AuthorizedOrganisationRequest,
    scope: OrganisationExecutionScope,
  ): Promise<Response> {
    const identity = await resolveUser({
      db: this.#env.DB,
      userId: authorized.authenticated.session.userId,
    });
    if (identity === null || identity.displayName.length > 256)
      return controlError("access_revoked", 403);
    // Plan 108 D4 and phase 3: an editor's draft gets the live options, or
    // the one-time stock fill, before its first options edit. A viewer
    // changes nothing.
    if (authorized.membership.role !== "viewer") {
      const created = this.#storage.transactionSync(
        initializeMenuDraft.bind(
          null,
          this.#storage.sql,
          authorized.authenticated.session.userId,
        ),
      );
      if (created.ok) {
        created.value.document.destroy();
        await this.#importLiveOptions(authorized.organisationId, {
          scope,
          origin: {
            kind: "control_session",
            controlSessionId: authorized.authenticated.session.controlSessionId,
          },
          userId: authorized.authenticated.session.userId,
          deadlineAt: Date.now() + OPTION_IMPORT_MS,
        });
      }
    }
    return this.#room(authorized.organisationId).open(
      authorized,
      identity.displayName,
      scope,
    );
  }

  snapshot(): Response {
    const result = this.read();
    return result.ok
      ? Response.json(result)
      : controlError(result.error.code, 503);
  }

  /** `not_started`: no person opened the Menu Designer, so no draft exists. */
  read(): Result<
    MenuDraftRead,
    Readonly<{ code: MenuDraftCrdtError["code"] | "not_started" }>
  > {
    return hasMenuDraft(this.#storage.sql)
      ? this.#storedDraft()
      : { ok: false, error: { code: "not_started" } };
  }

  #storedDraft(): MenuDraftCrdtResult<MenuDraftRead> {
    const stored = readMenuDraft(this.#storage.sql);
    if (!stored.ok) return stored;
    try {
      return { ok: true, value: menuRead(stored.value) };
    } finally {
      stored.value.document.destroy();
    }
  }

  /** The shop's menu draft, or an empty menu before anyone opened it. */
  currentDraft(): MenuDraftSnapshot {
    const read = this.read();
    return read.ok
      ? read.value.draft
      : { title: "Café menu", sections: [], items: [] };
  }

  /**
   * An agent's change of the menu, in the room that people edit. Open pages
   * show it at once. A repeated operation applies one time.
   */
  async edit(
    organisationId: OrganisationId,
    input: MenuDraftAgentEdit,
    scope: OrganisationExecutionScope,
  ): Promise<
    Result<
      MenuDraftRead,
      Readonly<{
        code:
          | MenuDraftCrdtError["code"]
          | "organisation_placement_conflict"
          | "access_revoked"
          | "room_full"
          | "stored_access_ended";
      }>
    >
  > {
    const created = this.#storage.transactionSync(
      initializeMenuDraft.bind(null, this.#storage.sql, input.userId),
    );
    if (!created.ok) return created;
    created.value.document.destroy();
    await this.#importLiveOptions(organisationId, {
      scope,
      origin: { kind: "session_turn", execution: input.execution },
      userId: input.userId,
      deadlineAt: input.deadlineAt,
    });
    const operationId = await sha256Hex(input.operationId);
    const edited = await this.#room(organisationId).mutate(
      {
        scope,
        origin: { kind: "session_turn", execution: input.execution },
        userId: input.userId,
        deadlineAt: input.deadlineAt,
      },
      applyMenuEdit.bind(null, this.#storage.sql, input, operationId),
      {
        agent: input.agent,
        operationId,
        target: menuEditTarget(input.edit),
      },
    );
    if (!edited.ok) return edited;
    return this.#storedDraft();
  }

  /**
   * What a list of edits reads in the draft of today, with no write: the card
   * of the operation shows it, and a list that the draft refuses gets no card.
   */
  async planChange(
    edits: readonly MenuDraftEdit[],
  ): Promise<Result<readonly MenuDraftPlannedEdit[], MenuDraftChangeError>> {
    const seeds = await editSeeds(edits);
    const stored = readMenuDraft(this.#storage.sql);
    // Before the first edit, the draft is the new menu with its one section.
    const document = stored.ok ? stored.value.document : newMenuDraft();
    if (document === null)
      return { ok: false, error: { code: "invalid_state" } };
    try {
      const planned = applyEdits(document, edits, seeds);
      return planned.ok ? { ok: true, value: planned.value.planned } : planned;
    } finally {
      document.destroy();
    }
  }

  /**
   * The change of an operation, in the room that people edit: each edit of
   * the list, or none. Open pages show it at once. Each change that writes
   * has a record, which its undo reads. A list that finds its values in the
   * draft writes nothing.
   */
  async change(
    organisationId: OrganisationId,
    input: MenuDraftChange,
    scope: OrganisationExecutionScope,
  ): Promise<
    Result<
      MenuDraftChanged,
      Readonly<{
        code:
          | MenuDraftChangeCode
          | "organisation_placement_conflict"
          | "access_revoked"
          | "room_full"
          | "stored_access_ended";
      }>
    >
  > {
    const authority: CollaborationMutationAuthority = {
      scope,
      origin: { kind: "operation", through: input.through },
      userId: input.userId,
      deadlineAt: Date.now() + OPERATION_EDIT_MS,
    };
    const created = this.#storage.transactionSync(
      initializeMenuDraft.bind(null, this.#storage.sql, input.userId),
    );
    if (!created.ok) return created;
    created.value.document.destroy();
    await this.#importLiveOptions(organisationId, authority);
    const { change } = input;
    const inputDigest = await sha256Hex(
      change.kind === "edit"
        ? canonicalJson(["edit", change.edits])
        : canonicalJson(["undo", change.editId]),
    );
    const seeds = change.kind === "edit" ? await editSeeds(change.edits) : [];
    const last = change.kind === "edit" ? change.edits.at(-1) : undefined;
    const editId = draftEditId(await sha256Hex(input.key));
    return this.#room(organisationId).mutate(
      authority,
      applyMenuChange.bind(null, this.#storage.sql, {
        change,
        editId,
        inputDigest,
        seeds,
        userId: input.userId,
      }),
      input.through === "agent"
        ? {
            agent: input.agent ?? {
              sessionId: `operation_${editId}`,
              displayName: DEFAULT_COLLABORATION_AGENT_NAME,
            },
            operationId: editId.slice(0, 64),
            // The room shows the agent at the last edit of the list.
            target: last === undefined ? "menu" : menuEditTarget(last),
          }
        : null,
    );
  }

  review(authorized: AuthorizedOrganisationRequest): Response {
    const stored = readMenuDraft(this.#storage.sql);
    if (!stored.ok) return controlError(stored.error.code, 503);
    try {
      const reviewedAt = Date.now();
      const reviewId = crypto.randomUUID();
      const draft = stored.value.document.read();
      this.#storage.sql.exec(
        `INSERT INTO menu_draft_review
          (review_id, document_revision, snapshot_json, reviewed_by_app_user, reviewed_at)
         VALUES (?, ?, ?, ?, ?)`,
        reviewId,
        stored.value.revision,
        JSON.stringify(draft),
        authorized.authenticated.session.userId,
        reviewedAt,
      );
      return Response.json({
        ok: true,
        value: {
          reviewId,
          documentId: MENU_DRAFT_ID,
          documentRevision: stored.value.revision,
          reviewedAt,
          draft,
        },
      });
    } finally {
      stored.value.document.destroy();
    }
  }

  /**
   * Plan 108: the live options of the shop into the draft, in one update
   * that open pages get: the import of D4 into a draft that holds no options
   * yet, or the one-time stock fill of a draft of phase 2 (each option's stock
   * effect from the latest Commerce revision). It reads Commerce only while
   * the draft waits for one of them, and the import writes nothing for a
   * shop with no live group. A failed read leaves the draft as it is: the
   * next editor tries again.
   */
  async #importLiveOptions(
    organisationId: OrganisationId,
    authority: CollaborationMutationAuthority,
  ): Promise<void> {
    const stored = readMenuDraft(this.#storage.sql);
    if (!stored.ok) return;
    const waits = stored.value.document.needsLiveOptions();
    stored.value.document.destroy();
    if (!waits) return;
    const live = await readLiveMenuOptions(this.#env, authority.scope);
    if (live === "unavailable") {
      traceWarn("menu_draft.option_import_unavailable", {
        requestId: newRequestId(),
        organisation_id: String(organisationId),
      });
      return;
    }
    const result = await this.#room(organisationId).mutate(
      authority,
      applyOptionImport.bind(null, this.#storage.sql, live, authority.userId),
    );
    if (!result.ok)
      traceWarn("menu_draft.option_import_failed", {
        requestId: newRequestId(),
        organisation_id: String(organisationId),
        code: result.error.code,
      });
  }

  #room(organisationId: OrganisationId): MenuRoom {
    const existing = this.#rooms.get(organisationId);
    if (existing !== undefined) return existing;
    const room = new CollaborationRoom({
      ctx: this.#ctx,
      env: this.#env,
      organisationId,
      protocol: MENU_ROOM_PROTOCOL,
      backing: new MenuDraftBacking(this.#storage),
      route: { kind: "menu_draft", key: organisationId },
      closeReason: "Menu draft disconnected",
      onEmpty: this.#remove.bind(this, organisationId),
    });
    this.#rooms.set(organisationId, room);
    return room;
  }

  #remove(organisationId: OrganisationId): void {
    this.#rooms.delete(organisationId);
  }
}

const MENU_ROOM_PROTOCOL: CollaborationRoomProtocol<
  MenuDraftUpdate,
  MenuDraftStateVector,
  MenuPresenceSelection,
  MenuRoomMetadata,
  MenuDraftFailureCode
> = {
  frameLimit: FRAME_LIMIT,
  failureCodes: {
    invalidMessage: "invalid_message",
    accessRevoked: "access_revoked",
    storageUnavailable: "storage_unavailable",
    roomFull: "room_full",
  },
  parseClientMessage: parseMenuRoomClientMessage,
  encodeServerMessage: encodeMenuRoomServerMessage,
};

class MenuDraftBacking implements CollaborationRoomBacking<
  MenuDraftDoc,
  MenuRoomMetadata,
  MenuDraftFailureCode
> {
  readonly #storage: DurableObjectStorage;

  constructor(storage: DurableObjectStorage) {
    this.#storage = storage;
  }

  async initialize(
    userId: UserId,
    scope: OrganisationExecutionScope,
  ): Promise<Result<null, Readonly<{ code: MenuDraftFailureCode }>>> {
    if (!(await isOrganisationExecutionActive(this.#storage.sql, scope)))
      return { ok: false, error: { code: "access_revoked" } };
    const initialized = this.#storage.transactionSync(
      initializeMenuDraft.bind(null, this.#storage.sql, userId),
    );
    if (initialized.ok) initialized.value.document.destroy();
    return initialized.ok ? { ok: true, value: null } : initialized;
  }

  readDocument(): MenuDraftCrdtResult<MenuDraftDoc> {
    const stored = readMenuDraft(this.#storage.sql);
    return stored.ok ? { ok: true, value: stored.value.document } : stored;
  }

  readForSync(): Promise<
    Result<
      Readonly<{
        document: MenuDraftDoc;
        metadata: MenuRoomMetadata;
      }>,
      Readonly<{ code: MenuDraftFailureCode }>
    >
  > {
    const stored = readMenuDraft(this.#storage.sql);
    return Promise.resolve(
      stored.ok
        ? {
            ok: true,
            value: {
              document: stored.value.document,
              metadata: { documentRevision: stored.value.revision },
            },
          }
        : stored,
    );
  }

  persist(state: Uint8Array, userId: UserId): void {
    writeMenuDraftState(this.#storage.sql, state, userId);
  }
}

function parseMenuRoomClientMessage(
  frame: unknown,
): Result<MenuDraftClientMessage, Readonly<{ code: MenuDraftFailureCode }>> {
  return parseMenuDraftClientMessage(frame);
}

function encodeMenuRoomServerMessage(
  message: CollaborationRoomServerMessage<
    MenuDraftUpdate,
    MenuDraftStateVector,
    MenuPresenceSelection,
    MenuRoomMetadata,
    MenuDraftFailureCode
  >,
): string {
  switch (message.kind) {
    case "sync_response":
      return encodeMenuDraftServerMessage({
        kind: "sync_response",
        serverStateVector: message.serverStateVector,
        missingUpdate: message.missingUpdate,
        documentRevision: message.metadata.documentRevision,
        access: message.access,
        sessionId: message.sessionId,
      });
    case "update_accepted":
    case "update_broadcast":
    case "presence_changed":
    case "failure":
      return encodeMenuDraftServerMessage(message);
    default:
      return assertNever(message);
  }
}

function menuEditTarget(edit: MenuDraftEdit): string {
  switch (edit.kind) {
    case "rename_menu":
    case "add_section":
    case "write_translations":
      return "menu";
    case "add_item":
      return edit.sectionId;
    case "rename_item":
    case "describe_item":
    case "move_item":
    case "remove_item":
    case "set_item_option_groups":
      return edit.itemId;
    case "add_option_group":
      return "menu";
    case "edit_option_group":
    case "remove_option_group":
    case "add_option":
    case "edit_option":
    case "remove_option":
    case "set_option_stock":
      return edit.groupId;
    default:
      return assertNever(edit);
  }
}

function applyMenuEdit(
  sql: SqlStorage,
  input: MenuDraftAgentEdit,
  operationId: string,
): MenuDraftCrdtResult<
  Readonly<{ value: null; update: MenuDraftUpdate | null }>
> {
  const stored = readMenuDraft(sql);
  if (!stored.ok) return stored;
  const document = stored.value.document;
  try {
    const update = menuEditUpdate(document, input.edit, operationId);
    if (!update.ok) return update;
    const persisted = persistMenuDraft(sql, document, input.userId);
    if (!persisted.ok) return persisted;
    return { ok: true, value: { value: null, update: update.value } };
  } finally {
    document.destroy();
  }
}

/**
 * The seed of each edit of a list: a new record takes its id from it. It
 * comes from the edits and their places, so the same list names the same
 * records, and two equal edits of one list name two records.
 */
function editSeeds(
  edits: readonly MenuDraftEdit[],
): Promise<readonly string[]> {
  return Promise.all(
    edits.map((edit, index) => sha256Hex(canonicalJson([index, edit]))),
  );
}

const NEW_RECORD_PREFIX = {
  add_section: "section",
  add_item: "item",
  add_option_group: "option_group",
  add_option: "option",
} as const;

/** The id of the record that an edit adds, or null for an edit that adds none. */
function newRecordId(edit: MenuDraftEdit, seed: string): string | null {
  return edit.kind in NEW_RECORD_PREFIX
    ? `${NEW_RECORD_PREFIX[edit.kind as keyof typeof NEW_RECORD_PREFIX]}_${seed.slice(0, 32)}`
    : null;
}

/**
 * The edit with each `new:<n>` id as the id of the record that edit n of the
 * list adds. Null: an id names no earlier edit that adds a record.
 */
function withNewRecords(
  edit: MenuDraftEdit,
  records: readonly (string | null)[],
): MenuDraftEdit | null {
  let missing = false;
  const real = (value: unknown): unknown => {
    if (typeof value !== "string") return value;
    const named = NEW_RECORD.exec(value);
    if (named === null) return value;
    const record = records[Number(named[1])] ?? null;
    if (record === null) missing = true;
    return record;
  };
  const resolved = Object.fromEntries(
    Object.entries(edit).map(([key, value]) => [
      key,
      key === "groupIds" && Array.isArray(value)
        ? value.map(real)
        : key.endsWith("Id")
          ? real(value)
          : value,
    ]),
  );
  return missing ? null : (resolved as MenuDraftEdit);
}

/** The records that an edit names, as the draft has them: what its card shows. */
function namedRecords(
  draft: MenuDraftSnapshot,
  edit: MenuDraftEdit,
): MenuDraftSnapshot {
  const ids = new Set<string>();
  for (const [key, value] of Object.entries(edit)) {
    if (key.endsWith("Id") && typeof value === "string") ids.add(value);
    if (key === "groupIds" && Array.isArray(value))
      for (const id of value) ids.add(String(id));
  }
  const items = draft.items.filter(({ id }) => ids.has(id));
  for (const item of items) {
    ids.add(item.placement.sectionId);
    for (const groupId of item.optionGroupIds ?? []) ids.add(groupId);
  }
  return {
    title: draft.title,
    sections: draft.sections.filter(({ id }) => ids.has(id)),
    items,
    ...(draft.optionGroups === undefined
      ? {}
      : { optionGroups: draft.optionGroups.filter(({ id }) => ids.has(id)) }),
  };
}

/** Makes each edit of a list in the document, in order, or stops at one. */
function applyEdits(
  document: MenuDraftDoc,
  edits: readonly MenuDraftEdit[],
  seeds: readonly string[],
): Result<
  Readonly<{
    planned: readonly MenuDraftPlannedEdit[];
    records: readonly (string | null)[];
  }>,
  MenuDraftChangeError
> {
  const planned: MenuDraftPlannedEdit[] = [];
  const records: (string | null)[] = [];
  for (const [index, asked] of edits.entries()) {
    const seed = seeds[index] ?? "";
    const edit = withNewRecords(asked, records);
    if (edit === null)
      return { ok: false, error: { code: "record_conflict", index } };
    planned.push({ edit, before: namedRecords(document.read(), edit) });
    const update = menuEditUpdate(document, edit, seed);
    if (!update.ok)
      return { ok: false, error: { code: update.error.code, index } };
    records.push(newRecordId(edit, seed));
  }
  return { ok: true, value: { planned, records } };
}

/** The menu that a draft starts as, for a plan before the first edit. */
function newMenuDraft(): MenuDraftDoc | null {
  const document = MenuDraftDoc.create();
  if (!document.ok) return null;
  const section = document.value.addSection({
    id: "section_main",
    title: "Menu",
    order: 0,
  });
  if (section.ok) return document.value;
  document.value.destroy();
  return null;
}

/**
 * The change of an operation, with its record: the edits of a list as one
 * update, or the undo of the change that a record names. A new section, item
 * or option takes its id from its edit and its place in the list, so the same
 * list makes one record.
 */
function applyMenuChange(
  sql: SqlStorage,
  input: Readonly<{
    change: MenuDraftChange["change"];
    editId: string;
    inputDigest: string;
    seeds: readonly string[];
    userId: UserId;
  }>,
): Result<
  Readonly<{ value: MenuDraftChanged; update: MenuDraftUpdate | null }>,
  MenuDraftChangeError
> {
  const stored = readMenuDraft(sql);
  if (!stored.ok) return stored;
  const { document, revision } = stored.value;
  const { change, editId, inputDigest } = input;
  const now = Date.now();
  /** The record of the same ask, if the draft is as that ask left it. */
  const first = repeatedDraftEdit(sql, {
    document: MENU_DRAFT,
    inputDigest,
    revision,
  });
  const unchanged = (
    recordId: string,
    records: readonly (string | null)[] = [],
  ) =>
    ({
      ok: true,
      value: {
        value: { editId: recordId, changed: false, revision, records },
        update: null,
      },
    }) as const;
  try {
    // The gate runs a step again with the key of its first run. That run
    // wrote this record: the second run has its answer and writes nothing.
    const ran = ranDraftEdit(sql, {
      document: MENU_DRAFT,
      editId,
      inputDigest,
    });
    if (ran !== null)
      return {
        ok: true,
        value: {
          value: {
            editId,
            changed: true,
            revision: ran,
            records:
              change.kind === "edit"
                ? change.edits.map((edit, index) =>
                    newRecordId(edit, input.seeds[index] ?? ""),
                  )
                : [],
          },
          update: null,
        },
      };
    const before = document.state();
    const vector = document.stateVector();
    if (!before.ok) return before;
    if (!vector.ok) return vector;
    let update: MenuDraftUpdate;
    let records: readonly (string | null)[] = [];
    if (change.kind === "edit") {
      const applied = applyEdits(document, change.edits, input.seeds);
      // The draft has the values already: the answer of the call that wrote.
      if (!applied.ok)
        return applied.error.code === "record_conflict" && first !== null
          ? unchanged(
              first,
              change.edits.map((edit, index) =>
                newRecordId(edit, input.seeds[index] ?? ""),
              ),
            )
          : applied;
      records = applied.value.records;
      const made = document.syncUpdate(vector.value);
      if (!made.ok) return made;
      update = made.value;
    } else {
      const undone = undoDraftEdit(sql, {
        document: MENU_DRAFT,
        editId: change.editId,
        undoneBy: editId,
        now,
        parseState: parseMenuDraftState,
        parseUpdate: menuDraftDocument.parseUpdate,
        undo: document.undo.bind(document),
      });
      if (!undone.ok) return undone;
      if (undone.value.kind === "unchanged")
        return unchanged(undone.value.editId);
      update = undone.value.update;
    }
    const persisted = persistMenuDraft(sql, document, input.userId);
    if (!persisted.ok) return persisted;
    recordDraftEdit(sql, {
      document: MENU_DRAFT,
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
        value: { editId, changed: true, revision: revision + 1, records },
        update,
      },
    };
  } finally {
    document.destroy();
  }
}

/** A new section or item takes its identity from the operation. */
function menuEditUpdate(
  document: MenuDraftDoc,
  edit: MenuDraftEdit,
  operationId: string,
): MenuDraftCrdtResult<MenuDraftUpdate> {
  const draft = document.read();
  switch (edit.kind) {
    case "rename_menu":
      return document.rename(edit.title);
    case "add_section":
      return document.addSection({
        id: newRecordId(edit, operationId) ?? "",
        title: edit.title,
        order: nextOrder(draft.sections.map(orderOf)),
      });
    case "add_item":
      return document.addItem({
        id: newRecordId(edit, operationId) ?? "",
        productId: edit.productId,
        displayName: edit.displayName,
        description: edit.description,
        placement: {
          sectionId: edit.sectionId,
          order: nextOrder(
            draft.items
              .filter((item) => item.placement.sectionId === edit.sectionId)
              .map((item) => item.placement.order),
          ),
        },
      });
    case "rename_item":
      return document.renameItem(edit.itemId, edit.displayName);
    case "describe_item":
      return document.describeItem(edit.itemId, edit.description);
    case "move_item":
      return document.moveItem(edit.itemId, {
        sectionId: edit.sectionId,
        order: edit.order,
      });
    case "remove_item":
      return document.deleteItem(edit.itemId);
    case "write_translations":
      return document.translate(edit.translations, "agent");
    case "add_option_group":
      return document.addOptionGroup({
        id: newRecordId(edit, operationId) ?? "",
        name: edit.name,
        order: nextOrder((draft.optionGroups ?? []).map(orderOf)),
        minimum: edit.minimum,
        maximum: edit.maximum,
      });
    case "edit_option_group":
      return document.editOptionGroup(edit.groupId, {
        ...(edit.name === null ? {} : { name: edit.name }),
        ...(edit.minimum === null ? {} : { minimum: edit.minimum }),
        ...(edit.maximum === null ? {} : { maximum: edit.maximum }),
      });
    case "remove_option_group":
      return document.deleteOptionGroup(edit.groupId);
    case "add_option":
      return document.addOption(edit.groupId, {
        id: newRecordId(edit, operationId) ?? "",
        name: edit.name,
        price: edit.price,
        order: nextOrder(
          (
            draft.optionGroups?.find((group) => group.id === edit.groupId)
              ?.options ?? []
          ).map(orderOf),
        ),
      });
    case "edit_option":
      return document.editOption(edit.groupId, edit.optionId, {
        ...(edit.name === null ? {} : { name: edit.name }),
        ...(edit.price === null ? {} : { price: edit.price }),
      });
    case "remove_option":
      return document.deleteOption(edit.groupId, edit.optionId);
    case "set_item_option_groups":
      return document.setItemOptionGroups(edit.itemId, edit.groupIds);
    case "set_option_stock":
      return document.setOptionStock(edit.groupId, edit.optionId, edit.stock);
    default:
      return assertNever(edit);
  }
}

/** Plan 108: one stored update with the live options or the stock fill, or no write. */
function applyOptionImport(
  sql: SqlStorage,
  live: MenuOptionImport,
  userId: UserId,
): MenuDraftCrdtResult<
  Readonly<{ value: null; update: MenuDraftUpdate | null }>
> {
  const stored = readMenuDraft(sql);
  if (!stored.ok) return stored;
  const document = stored.value.document;
  try {
    const update = document.takeLiveOptions(live);
    if (!update.ok) return update;
    if (update.value === null)
      return { ok: true, value: { value: null, update: null } };
    persistMenuDraft(sql, document, userId);
    return { ok: true, value: { value: null, update: update.value } };
  } finally {
    document.destroy();
  }
}

/** Stores the document as the next revision of the draft. */
function persistMenuDraft(
  sql: SqlStorage,
  document: MenuDraftDoc,
  userId: UserId,
): MenuDraftCrdtResult<null> {
  const state = document.state();
  if (!state.ok) return state;
  writeMenuDraftState(sql, state.value.encode(), userId);
  return { ok: true, value: null };
}

function writeMenuDraftState(
  sql: SqlStorage,
  state: Uint8Array,
  userId: UserId,
): void {
  sql.exec(
    `UPDATE menu_draft
     SET encoded_state = ?, revision = revision + 1, updated_by_app_user = ?, updated_at = ?
     WHERE singleton_id = ?`,
    state,
    userId,
    Date.now(),
    MENU_DRAFT_ID,
  );
}

function orderOf(section: Readonly<{ order: number }>): number {
  return section.order;
}

function nextOrder(orders: readonly number[]): number {
  return orders.reduce((highest, order) => Math.max(highest, order + 1), 0);
}

function createMenuDraftSchema(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS menu_draft (
    singleton_id TEXT PRIMARY KEY CHECK (singleton_id = 'cafe-menu'),
    schema_version TEXT NOT NULL CHECK (schema_version = 'menu_draft_crdt.v2'),
    encoded_state BLOB NOT NULL CHECK (length(encoded_state) <= 786432),
    revision INTEGER NOT NULL CHECK (revision > 0),
    updated_by_app_user TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`);
  createDraftEditSchema(sql);
  sql.exec(`CREATE TABLE IF NOT EXISTS menu_draft_review (
    review_id TEXT PRIMARY KEY,
    document_revision INTEGER NOT NULL,
    snapshot_json TEXT NOT NULL,
    reviewed_by_app_user TEXT NOT NULL,
    reviewed_at INTEGER NOT NULL
  )`);
}

function initializeMenuDraft(
  sql: SqlStorage,
  userId: UserId,
): MenuDraftCrdtResult<StoredMenuDraft> {
  if (hasMenuDraft(sql)) return readMenuDraft(sql);
  const document = MenuDraftDoc.create();
  if (!document.ok) return document;
  const section = document.value.addSection({
    id: "section_main",
    title: "Menu",
    order: 0,
  });
  if (!section.ok) {
    document.value.destroy();
    return section;
  }
  try {
    const state = document.value.state();
    if (!state.ok) return state;
    const now = Date.now();
    sql.exec(
      `INSERT INTO menu_draft
        (singleton_id, schema_version, encoded_state, revision, updated_by_app_user, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?, ?)`,
      MENU_DRAFT_ID,
      MENU_DRAFT_SCHEMA,
      state.value.encode(),
      userId,
      now,
      now,
    );
  } finally {
    document.value.destroy();
  }
  return readMenuDraft(sql);
}

function hasMenuDraft(sql: SqlStorage): boolean {
  return (
    sql
      .exec(
        "SELECT singleton_id FROM menu_draft WHERE singleton_id = ?",
        MENU_DRAFT_ID,
      )
      .toArray().length > 0
  );
}

function readMenuDraft(sql: SqlStorage): MenuDraftCrdtResult<StoredMenuDraft> {
  const row = sql
    .exec(
      "SELECT schema_version, encoded_state, revision FROM menu_draft WHERE singleton_id = ?",
      MENU_DRAFT_ID,
    )
    .toArray()[0];
  if (
    row === undefined ||
    row.schema_version !== MENU_DRAFT_SCHEMA ||
    !(row.encoded_state instanceof ArrayBuffer) ||
    typeof row.revision !== "number" ||
    !Number.isSafeInteger(row.revision) ||
    row.revision < 1
  ) {
    return { ok: false, error: { code: "invalid_state" } };
  }
  const state = parseMenuDraftState(new Uint8Array(row.encoded_state));
  if (!state.ok) return state;
  const document = MenuDraftDoc.restore(state.value);
  return document.ok
    ? { ok: true, value: { document: document.value, revision: row.revision } }
    : document;
}

function menuRead(stored: StoredMenuDraft): MenuDraftRead {
  return {
    documentId: MENU_DRAFT_ID,
    revision: stored.revision,
    observedAt: Date.now(),
    draft: stored.document.read(),
  };
}
