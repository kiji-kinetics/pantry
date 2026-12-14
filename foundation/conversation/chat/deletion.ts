import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { VISIBLE_CONVERSATIONS_SQL } from "./conversation-access";
import { authorizeConversation } from "./conversation-access";
import {
  isConversationId,
  isUserId,
  type UserId,
} from "@kiji-kinetics/control-api";
import type { ConversationId } from "@kiji-kinetics/control-api";
import {
  assertNever,
  isNonNegativeInteger,
  sha256Hex,
} from "@kiji-kinetics/std";
import {
  CHAT_AT_REST_SQL,
  CHAT_MAY_EXPIRE_SQL,
  type DailyChatCandidate,
} from "./expiry-rule";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Env } from "@kiji-kinetics/kernel/env";
import { readConversation, type ConversationScope } from "./store";
import { prepareSourceSideCaseErasure } from "./side-cases";
import { parseConversationActorIdentity } from "./conversation-actor-identity";
import {
  ACTIVE_PLACEMENT,
  chatCaseWaitsForApproval,
  chatSessionInventory,
  eraseChatSession,
  parseCleanupInventory,
  placementBindings,
  prepareChatCaseProjectionErasure,
  releaseChatCase,
  type ChatErasureStep,
  type SessionCleanup,
} from "./chat-actor-erasure";
import { eraseColdChatHistories } from "./cold-chats";

export type ChatDeletionCommand = Readonly<{
  operationId: string;
  expectedRevision: number;
}>;
type ChatDeletionResult =
  | Readonly<{ kind: "deleted"; conversationId: ConversationId }>
  | Readonly<{
      kind: "rejected";
      code: "chat_delete_conflict" | "chat_not_found";
    }>
  | Readonly<{
      kind: "failed";
      conversationId: ConversationId;
      operationId: string;
      message: string;
    }>;
type DeletionCleanup =
  | Readonly<{ kind: "discovering"; sessions?: never }>
  | Readonly<{ kind: "ready"; sessions: readonly SessionCleanup[] }>;

export async function deleteArchivedChat(
  env: Env,
  execution: OrganisationExecutionScope,
  userId: UserId,
  conversationId: ConversationId,
  command: ChatDeletionCommand,
): Promise<ChatDeletionResult> {
  const db = execution.database;
  const scope: ConversationScope = {
    organisationId: execution.organisationId,
    userId,
  };
  if (!(await execution.isActive()))
    return { kind: "rejected", code: "chat_delete_conflict" };
  const existing = await readDeletionReceipt(db, scope, conversationId);
  if (
    existing !== null &&
    (existing.operationId !== command.operationId ||
      existing.expectedRevision !== command.expectedRevision)
  )
    return { kind: "rejected", code: "chat_delete_conflict" };
  if (existing?.kind === "deleted") return { kind: "deleted", conversationId };
  let cleanup: DeletionCleanup;
  if (existing === null) {
    const stored = await readConversation(db, scope, conversationId);
    if (stored === null) return { kind: "rejected", code: "chat_not_found" };
    const access = await authorizeConversation(db, scope, conversationId);
    if (access === null || access.role !== "owner")
      return { kind: "rejected", code: "chat_not_found" };
    if (
      stored.metadata.lifecycle !== "archived" ||
      stored.revision !== command.expectedRevision ||
      (stored.conversation.work.kind !== "ready" &&
        stored.conversation.work.kind !== "failed") ||
      stored.conversation.pendingInputs.length > 0
    )
      return { kind: "rejected", code: "chat_delete_conflict" };
    const inventory = await chatSessionInventory(
      env,
      execution,
      stored.actorIdentity,
      stored.conversation.timeline.length > 0,
    );
    if (!inventory.ok) return { kind: "rejected", code: inventory.error.code };
    cleanup = { kind: "ready", sessions: inventory.value };
    const admitted = await db
      .prepare(
        `${VISIBLE_CONVERSATIONS_SQL}
      INSERT OR IGNORE INTO portal_chat_deletion (organisation_id, user_id, conversation_id, operation_id, expected_revision, status, cleanup_json)
      SELECT c.organisation_id, ?, c.conversation_id, ?, ?, 'cleaning', ? FROM visible_conversation c
      WHERE c.conversation_id = ? AND c.lifecycle = 'archived' AND c.revision = ? AND ${CHAT_AT_REST_SQL}
        AND (c.access_kind = 'private' OR c.member_role = 'owner') AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(
        scope.organisationId,
        userId,
        userId,
        command.operationId,
        command.expectedRevision,
        JSON.stringify(cleanup.sessions),
        conversationId,
        command.expectedRevision,
        ...placementBindings(execution),
      )
      .run();
    if (admitted.meta.changes !== 1)
      return { kind: "rejected", code: "chat_delete_conflict" };
  } else cleanup = existing.cleanup;
  return eraseAdmittedChat(
    env,
    execution,
    { userId, conversationId, ...command },
    cleanup,
    Date.now(),
  );
}

/**
 * The expiry of one chat by the daily step (Plan 112). The admission repeats
 * the rule in one statement, so a chat that changed after the step read it
 * stays. A chat whose Case waits for an approval that a person can still
 * decide stays too, as for the cold move: the person decides it in the chat.
 * A repeated pass finds its own receipt and finishes the erase.
 */
export async function expireChat(
  env: Env,
  execution: OrganisationExecutionScope,
  candidate: DailyChatCandidate,
  cutoff: number,
  now: number,
): Promise<ChatDeletionResult> {
  const db = execution.database;
  const { conversationId, userId } = candidate;
  const operationId = `expire_${await sha256Hex(
    `${execution.organisationId}:${conversationId}:${candidate.revision}`,
  )}`;
  const scope = { organisationId: execution.organisationId, userId };
  const earlier = await readDeletionReceipt(db, scope, conversationId);
  if (earlier === null) {
    const waits = await chatCaseWaitsForApproval(
      env,
      execution,
      candidate.caseId,
    );
    if (!waits.ok || waits.value)
      return { kind: "rejected", code: "chat_delete_conflict" };
  }
  await db
    .prepare(
      `INSERT OR IGNORE INTO portal_chat_deletion (organisation_id, user_id, conversation_id, operation_id, expected_revision, status, cleanup_json)
      SELECT c.organisation_id, c.user_id, c.conversation_id, ?, c.revision, 'cleaning', 'null' FROM portal_conversation c
      WHERE c.organisation_id = ? AND c.conversation_id = ? AND c.user_id = ? AND c.revision = ?
        AND c.last_activity_at <= ? AND ${CHAT_MAY_EXPIRE_SQL} AND ${ACTIVE_PLACEMENT}`,
    )
    .bind(
      operationId,
      execution.organisationId,
      conversationId,
      userId,
      candidate.revision,
      cutoff,
      ...placementBindings(execution),
    )
    .run();
  const receipt = await readDeletionReceipt(db, scope, conversationId);
  if (receipt === null || receipt.operationId !== operationId)
    return { kind: "rejected", code: "chat_delete_conflict" };
  if (receipt.kind === "deleted") return { kind: "deleted", conversationId };
  return eraseAdmittedChat(
    env,
    execution,
    {
      userId,
      conversationId,
      operationId,
      expectedRevision: receipt.expectedRevision,
    },
    receipt.cleanup,
    now,
  );
}

/** The receipt of one admitted delete. */
type AdmittedDeletion = Readonly<{
  userId: UserId;
  conversationId: ConversationId;
  operationId: string;
  expectedRevision: number;
}>;

/**
 * The erase that the delete by a person and the expiry share. It erases
 * each fork of the chat and each Session with its files, empties the Case
 * unless a record cites it, retires those Actors and removes their
 * databases (Plan 112), removes the histories of a cold chat, and then
 * deletes the chat row. Each step repeats
 * safely, so a failed erase finishes on the next request or pass.
 */
async function eraseAdmittedChat(
  env: Env,
  execution: OrganisationExecutionScope,
  deletion: AdmittedDeletion,
  cleanup: DeletionCleanup,
  now: number,
): Promise<ChatDeletionResult> {
  const db = execution.database;
  const { userId, conversationId, operationId, expectedRevision } = deletion;
  const organisationId = execution.organisationId;
  await db
    .prepare(
      `UPDATE portal_chat_deletion SET status = 'cleaning'
    WHERE organisation_id = ? AND user_id = ? AND conversation_id = ? AND operation_id = ?
      AND status = 'failed' AND ${ACTIVE_PLACEMENT}`,
    )
    .bind(
      organisationId,
      userId,
      conversationId,
      operationId,
      ...placementBindings(execution),
    )
    .run();
  try {
    const erased = await eraseChatParts(
      env,
      execution,
      userId,
      conversationId,
      cleanup,
      now,
    );
    if (!erased.ok) return { kind: "rejected", code: erased.error.code };
    const [settlement, removed] = await db.batch([
      db
        .prepare(
          `UPDATE portal_chat_deletion SET status = 'deleted', cleanup_json = '[]', error = NULL, deleted_at = ?
        WHERE organisation_id = ? AND user_id = ? AND conversation_id = ? AND operation_id = ? AND status = 'cleaning'
          AND expected_revision = ? AND EXISTS (SELECT 1 FROM portal_conversation c
            WHERE c.organisation_id = portal_chat_deletion.organisation_id AND c.conversation_id = portal_chat_deletion.conversation_id
              AND c.revision = portal_chat_deletion.expected_revision) AND ${ACTIVE_PLACEMENT}`,
        )
        .bind(
          now,
          organisationId,
          userId,
          conversationId,
          operationId,
          expectedRevision,
          ...placementBindings(execution),
        ),
      db
        .prepare(
          `DELETE FROM portal_conversation WHERE organisation_id = ? AND conversation_id = ? AND revision = ? AND changes() = 1
          AND EXISTS (SELECT 1 FROM portal_chat_deletion d WHERE d.organisation_id = portal_conversation.organisation_id
            AND d.conversation_id = portal_conversation.conversation_id AND d.user_id = ? AND d.operation_id = ? AND d.status = 'deleted')
          AND ${ACTIVE_PLACEMENT}`,
        )
        .bind(
          organisationId,
          conversationId,
          expectedRevision,
          userId,
          operationId,
          ...placementBindings(execution),
        ),
      db
        .prepare(
          `UPDATE portal_chat_directory SET revision = revision + 1 WHERE organisation_id = ? AND changes() = 1 AND ${ACTIVE_PLACEMENT}`,
        )
        .bind(organisationId, ...placementBindings(execution)),
      ...prepareErasedChatRemains(execution, conversationId, erased.value),
    ]);
    // D1 includes cascading personal-state deletions in its change count.
    return settlement?.meta.changes === 1 && (removed?.meta.changes ?? 0) > 0
      ? { kind: "deleted", conversationId }
      : { kind: "rejected", code: "chat_delete_conflict" };
  } catch {
    if (!(await execution.isActive()))
      return { kind: "rejected", code: "chat_delete_conflict" };
    await db
      .prepare(
        `UPDATE portal_chat_deletion SET status = 'failed', error = 'Chat cleanup did not finish.'
      WHERE organisation_id = ? AND user_id = ? AND conversation_id = ? AND operation_id = ? AND status = 'cleaning' AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(
        organisationId,
        userId,
        conversationId,
        operationId,
        ...placementBindings(execution),
      )
      .run();
    return {
      kind: "failed",
      conversationId,
      operationId,
      message: "Chat cleanup did not finish. Retry deletion.",
    };
  }
}

async function eraseForkDescendants(
  env: Env,
  execution: OrganisationExecutionScope,
  sourceId: ConversationId,
  now: number,
): Promise<ChatErasureStep<void>> {
  if (!(await execution.isActive()))
    return { ok: false, error: { code: "chat_delete_conflict" } };
  const db = execution.database;
  const rows = await db
    .prepare(
      "SELECT destination_conversation_id, user_id FROM portal_chat_fork WHERE organisation_id = ? AND source_conversation_id = ?",
    )
    .bind(execution.organisationId, sourceId)
    .all<{ destination_conversation_id: unknown; user_id: unknown }>();
  for (const row of rows.results) {
    if (
      !isConversationId(row.destination_conversation_id) ||
      !isUserId(row.user_id)
    )
      throw new Error("chat_fork_storage_invalid");
    const erased = await eraseRetainedFork(
      env,
      execution,
      row.user_id,
      sourceId,
      row.destination_conversation_id,
      now,
    );
    if (!erased.ok) return erased;
  }
  await db
    .prepare(
      `UPDATE portal_chat_fork SET status = 'erased', history_json = NULL, conversation_json = NULL, digest = NULL, failure_code = NULL
    WHERE organisation_id = ? AND destination_conversation_id = ? AND ${ACTIVE_PLACEMENT}`,
    )
    .bind(execution.organisationId, sourceId, ...placementBindings(execution))
    .run();
  return { ok: true, value: undefined };
}

async function eraseRetainedFork(
  env: Env,
  execution: OrganisationExecutionScope,
  userId: UserId,
  sourceId: ConversationId,
  destinationId: ConversationId,
  now: number,
): Promise<ChatErasureStep<void>> {
  if (!(await execution.isActive()))
    return { ok: false, error: { code: "chat_delete_conflict" } };
  const db = execution.database;
  const organisationId = execution.organisationId;
  const operationId = `erase_fork_${await sha256Hex(`${organisationId}:${destinationId}`)}`;
  // An accepted ancestor deletion authorizes erasure of its retained copies across users.
  await db
    .prepare(
      `INSERT OR IGNORE INTO portal_chat_deletion (organisation_id, user_id, conversation_id, operation_id, expected_revision, status, cleanup_json)
    SELECT f.organisation_id, f.user_id, f.destination_conversation_id, ?, COALESCE(c.revision, 1), 'cleaning', 'null'
    FROM portal_chat_fork f JOIN portal_chat_deletion parent ON parent.organisation_id = f.organisation_id AND parent.conversation_id = f.source_conversation_id
    LEFT JOIN portal_conversation c ON c.organisation_id = f.organisation_id AND c.conversation_id = f.destination_conversation_id
    WHERE f.organisation_id = ? AND f.source_conversation_id = ? AND f.destination_conversation_id = ?
      AND parent.status IN ('cleaning', 'failed') AND ${ACTIVE_PLACEMENT}`,
    )
    .bind(
      operationId,
      organisationId,
      sourceId,
      destinationId,
      ...placementBindings(execution),
    )
    .run();
  if (!(await execution.isActive()))
    return { ok: false, error: { code: "chat_delete_conflict" } };
  const receipt = await readDeletionReceipt(
    db,
    { organisationId, userId },
    destinationId,
  );
  if (receipt === null) throw new Error("chat_fork_erasure_unauthorized");
  if (receipt.kind === "deleted") return { ok: true, value: undefined };
  const erased = await eraseChatParts(
    env,
    execution,
    userId,
    destinationId,
    receipt.cleanup,
    now,
  );
  if (!erased.ok) return erased;
  const [settlement] = await db.batch([
    db
      .prepare(
        `UPDATE portal_chat_deletion SET status = 'deleted', cleanup_json = '[]', error = NULL, deleted_at = ?
      WHERE organisation_id = ? AND user_id = ? AND conversation_id = ? AND operation_id = ? AND status IN ('cleaning', 'failed')
        AND (NOT EXISTS (SELECT 1 FROM portal_conversation c WHERE c.organisation_id = portal_chat_deletion.organisation_id
          AND c.conversation_id = portal_chat_deletion.conversation_id)
          OR EXISTS (SELECT 1 FROM portal_conversation c WHERE c.organisation_id = portal_chat_deletion.organisation_id
            AND c.conversation_id = portal_chat_deletion.conversation_id AND c.revision = portal_chat_deletion.expected_revision))
        AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(
        now,
        organisationId,
        userId,
        destinationId,
        receipt.operationId,
        ...placementBindings(execution),
      ),
    db
      .prepare(
        `UPDATE portal_chat_fork SET status = 'erased', history_json = NULL, conversation_json = NULL, digest = NULL, failure_code = NULL
      WHERE organisation_id = ? AND destination_conversation_id = ? AND changes() = 1 AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(organisationId, destinationId, ...placementBindings(execution)),
    db
      .prepare(
        `DELETE FROM portal_conversation WHERE organisation_id = ? AND conversation_id = ? AND changes() = 1 AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(organisationId, destinationId, ...placementBindings(execution)),
    db
      .prepare(
        `UPDATE portal_chat_directory SET revision = revision + 1 WHERE organisation_id = ? AND changes() = 1 AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(organisationId, ...placementBindings(execution)),
    ...prepareErasedChatRemains(execution, destinationId, erased.value),
  ]);
  return settlement?.meta.changes === 1
    ? { ok: true, value: undefined }
    : { ok: false, error: { code: "chat_delete_conflict" } };
}

/**
 * The steps that the erase of a chat and of each retained fork of it share
 * (Plan 112). The Case of the chat leaves the search of later turns first.
 * Then each fork of the chat goes, each Session with its files, the Case
 * unless a record cites it, and the histories of a cold chat. Each step
 * repeats safely. The value is the Case of the chat, or null when its row
 * is gone.
 */
async function eraseChatParts(
  env: Env,
  execution: OrganisationExecutionScope,
  userId: UserId,
  conversationId: ConversationId,
  cleanup: DeletionCleanup,
  now: number,
): Promise<ChatErasureStep<string | null>> {
  const inventory = await prepareDeletionCleanup(
    env,
    execution,
    userId,
    conversationId,
    cleanup,
  );
  if (!inventory.ok) return inventory;
  const caseId = await readConversationCaseId(
    execution.database,
    execution.organisationId,
    conversationId,
  );
  if (caseId !== null)
    await prepareChatCaseProjectionErasure(execution, caseId).run();
  const descendants = await eraseForkDescendants(
    env,
    execution,
    conversationId,
    now,
  );
  if (!descendants.ok) return descendants;
  for (const session of inventory.value) {
    const erased = await eraseChatSession(env, execution, session);
    if (!erased.ok) return erased;
  }
  const released = await releaseChatCase(env, execution, caseId);
  if (!released.ok) return released;
  const cold = await eraseColdChatHistories(env, execution, conversationId);
  if (!cold.ok) return cold;
  return { ok: true, value: caseId };
}

/**
 * The statements after the chat row goes, in the batch that deletes it:
 * the search rows of its Case again, for an entry that the projection queue
 * wrote during the erase, its Project row, and the proposals of side Cases
 * that never started. A started side Case stays, with its proposal as its
 * evidence (Plan 74).
 */
function prepareErasedChatRemains(
  execution: OrganisationExecutionScope,
  conversationId: ConversationId,
  caseId: string | null,
): D1PreparedStatement[] {
  return [
    ...(caseId === null
      ? []
      : [prepareChatCaseProjectionErasure(execution, caseId)]),
    prepareErasedCaseProject(execution, caseId),
    prepareSourceSideCaseErasure(execution, conversationId),
  ];
}

async function prepareDeletionCleanup(
  env: Env,
  execution: OrganisationExecutionScope,
  userId: UserId,
  conversationId: ConversationId,
  cleanup: DeletionCleanup,
): Promise<ChatErasureStep<readonly SessionCleanup[]>> {
  if (!(await execution.isActive()))
    return { ok: false, error: { code: "chat_delete_conflict" } };
  switch (cleanup.kind) {
    case "ready":
      return { ok: true, value: cleanup.sessions };
    case "discovering":
      break;
    default:
      return assertNever(cleanup);
  }
  const db = execution.database;
  const organisationId = execution.organisationId;
  const root = await db
    .prepare(
      "SELECT json_extract(state_json, '$.actorIdentity') AS actor_identity, latest_sequence FROM portal_conversation WHERE organisation_id = ? AND conversation_id = ?",
    )
    .bind(organisationId, conversationId)
    .first<{ actor_identity: unknown; latest_sequence: unknown }>();
  let sessions: readonly SessionCleanup[] = [];
  if (root !== null) {
    if (!isNonNegativeInteger(root.latest_sequence))
      throw new Error("chat_fork_storage_invalid");
    const inventory = await chatSessionInventory(
      env,
      execution,
      parseConversationActorIdentity(root.actor_identity, organisationId),
      root.latest_sequence > 0,
    );
    if (!inventory.ok) return inventory;
    sessions = inventory.value;
  }
  // Freeze the inventory before erasure; retries survive disposable Actor storage.
  const saved = await db
    .prepare(
      `UPDATE portal_chat_deletion SET cleanup_json = ? WHERE organisation_id = ? AND user_id = ? AND conversation_id = ?
      AND status IN ('cleaning', 'failed') AND json_type(cleanup_json) = 'null' AND ${ACTIVE_PLACEMENT}`,
    )
    .bind(
      JSON.stringify(sessions),
      organisationId,
      userId,
      conversationId,
      ...placementBindings(execution),
    )
    .run();
  if (saved.meta.changes === 1) return { ok: true, value: sessions };
  if (!(await execution.isActive()))
    return { ok: false, error: { code: "chat_delete_conflict" } };
  const current = await readDeletionReceipt(
    db,
    { organisationId, userId },
    conversationId,
  );
  if (current === null) throw new Error("chat_delete_inventory_missing");
  if (current.kind === "deleted") return { ok: true, value: [] };
  if (current.cleanup.kind !== "ready")
    throw new Error("chat_delete_inventory_missing");
  return { ok: true, value: current.cleanup.sessions };
}

type DeletionReceiptIdentity = Readonly<{
  operationId: string;
  expectedRevision: number;
}>;
type DeletionReceipt = DeletionReceiptIdentity &
  (
    | Readonly<{ kind: "pending"; cleanup: DeletionCleanup }>
    | Readonly<{ kind: "deleted"; cleanup?: never }>
  );

async function readDeletionReceipt(
  db: OrganisationDatabase,
  scope: ConversationScope,
  conversationId: ConversationId,
): Promise<DeletionReceipt | null> {
  const row = await db
    .prepare(
      "SELECT operation_id, expected_revision, status, cleanup_json FROM portal_chat_deletion WHERE organisation_id = ? AND user_id = ? AND conversation_id = ?",
    )
    .bind(scope.organisationId, scope.userId, conversationId)
    .first<{
      operation_id: unknown;
      expected_revision: unknown;
      status: unknown;
      cleanup_json: unknown;
    }>();
  if (row === null) return null;
  if (
    typeof row.operation_id !== "string" ||
    row.operation_id.length === 0 ||
    !isNonNegativeInteger(row.expected_revision) ||
    row.expected_revision === 0
  )
    throw new Error("chat_deletion_state_invalid");
  switch (row.status) {
    case "deleted":
      return {
        kind: "deleted",
        operationId: row.operation_id,
        expectedRevision: row.expected_revision,
      };
    case "cleaning":
    case "failed":
      if (typeof row.cleanup_json !== "string")
        throw new Error("chat_deletion_state_invalid");
      return {
        kind: "pending",
        operationId: row.operation_id,
        expectedRevision: row.expected_revision,
        cleanup: parseDeletionCleanup(JSON.parse(row.cleanup_json)),
      };
    default:
      throw new Error("chat_deletion_state_invalid");
  }
}

function parseDeletionCleanup(raw: unknown): DeletionCleanup {
  if (raw === null) return { kind: "discovering" };
  return { kind: "ready", sessions: parseCleanupInventory(raw) };
}

type PendingChatDeletion = Readonly<{
  conversationId: ConversationId;
  title: string;
  operationId: string;
  expectedRevision: number;
  kind: "cleaning" | "failed";
}>;
export async function listPendingChatDeletions(
  placement: OrganisationExecutionScope,
  scope: ConversationScope,
): Promise<readonly PendingChatDeletion[]> {
  const rows = await placement.database
    .prepare(
      "SELECT x.conversation_id, json_extract(c.state_json, '$.title') AS title, x.operation_id, x.expected_revision, x.status FROM portal_chat_deletion x JOIN portal_conversation c ON c.organisation_id = x.organisation_id AND c.conversation_id = x.conversation_id WHERE x.organisation_id = ? AND x.user_id = ? AND x.status IN ('cleaning', 'failed') ORDER BY x.conversation_id",
    )
    .bind(scope.organisationId, scope.userId)
    .all<{
      conversation_id: string;
      title: string;
      operation_id: string;
      expected_revision: number;
      status: string;
    }>();
  const pending: PendingChatDeletion[] = [];
  for (const row of rows.results) {
    if (
      !isConversationId(row.conversation_id) ||
      (row.status !== "cleaning" && row.status !== "failed")
    )
      throw new Error("chat_deletion_state_invalid");
    pending.push({
      conversationId: row.conversation_id,
      title: row.title,
      operationId: row.operation_id,
      expectedRevision: row.expected_revision,
      kind: row.status,
    });
  }
  return pending;
}

async function readConversationCaseId(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  conversationId: ConversationId,
): Promise<string | null> {
  const row = await db
    .prepare(
      "SELECT case_id FROM portal_conversation WHERE organisation_id = ? AND conversation_id = ?",
    )
    .bind(organisationId, conversationId)
    .first<{ case_id: unknown }>();
  if (row === null) return null;
  if (typeof row.case_id !== "string") throw new Error("chat_storage_invalid");
  return row.case_id;
}

// An erased chat's Case leaves its Project. Runs after the chat row is gone,
// and does nothing while the chat still exists.
function prepareErasedCaseProject(
  execution: OrganisationExecutionScope,
  caseId: string | null,
): D1PreparedStatement {
  return execution.database
    .prepare(
      `DELETE FROM case_project WHERE organisation_id = ? AND case_id = ?
        AND NOT EXISTS (SELECT 1 FROM portal_conversation c
          WHERE c.organisation_id = case_project.organisation_id AND c.case_id = case_project.case_id)
        AND ${ACTIVE_PLACEMENT}`,
    )
    .bind(execution.organisationId, caseId, ...placementBindings(execution));
}
