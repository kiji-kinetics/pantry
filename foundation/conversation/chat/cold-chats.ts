import {
  CHAT_AT_REST_SQL,
  DAY_MS,
  dailyChatCandidate,
  noChatDeletionSql,
  type DailyChatCandidate,
} from "./expiry-rule";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  isConversationId,
  type ConversationId,
  type UserId,
} from "@kiji-kinetics/control-api";
import { canonicalJson, isPositiveInteger } from "@kiji-kinetics/std";
import {
  chatForkAttachments,
  chatForkHistoryDigest,
} from "@kiji-kinetics/agent/chat/fork-history";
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
import { conversationCaseId } from "./conversation-actor-identity";
import { materializeForkHistory, readInheritedChatHistory } from "./forks";
import { prepareColdChatCaseSwitch, readConversation } from "./store";

const COLD_CHAT_DAYS = 60;

const COLD_PASS_LIMIT = 100;

const COLD_RETRY_DAYS = 7;

const CHAT_IDLE_FOR_COLD_SQL = `c.access_kind <> 'workspace_canvas'
  AND ${CHAT_AT_REST_SQL}
  AND c.latest_sequence > 0
  AND COALESCE(json_extract(c.state_json, '$.lineage.kind'), 'original') <> 'side_case'
  AND ${noChatDeletionSql("c")}
  AND NOT EXISTS (SELECT 1 FROM side_case_proposal proposal
    WHERE proposal.organisation_id = c.organisation_id
      AND (proposal.source_case_id = c.case_id OR proposal.destination_case_id = c.case_id))
  AND NOT EXISTS (SELECT 1 FROM portal_chat_fork fork
    WHERE fork.organisation_id = c.organisation_id
      AND fork.source_conversation_id = c.conversation_id AND fork.status = 'preparing')`;

const CHAT_NOT_COLD_SQL = `NOT EXISTS (SELECT 1 FROM portal_chat_cold_history h
  WHERE h.organisation_id = c.organisation_id AND h.conversation_id = c.conversation_id
    AND (h.status IN ('preparing', 'erasing')
      OR (h.status = 'failed' AND h.created_at >= c.last_activity_at AND h.created_at >= ?)
      OR (h.status = 'cold' AND h.case_id = c.case_id AND h.created_at >= c.last_activity_at)))`;

export type ColdChatPass = Readonly<{
  moved: number;
  kept: number;
  failed: number;
}>;

export async function moveIdleChatsCold(
  env: Env,
  scope: OrganisationExecutionScope,
  now: number,
): Promise<ColdChatPass> {
  const cutoff = now - COLD_CHAT_DAYS * DAY_MS;
  const pass = { moved: 0, kept: 0, failed: 0 };
  for (const candidate of await listDailyChatCandidates(scope, cutoff, now)) {
    if (!(await scope.isActive())) return pass;
    const result = await moveChatCold(env, scope, candidate, cutoff, now);
    pass[result] += 1;
  }
  return pass;
}

async function listDailyChatCandidates(
  scope: OrganisationExecutionScope,
  cutoff: number,
  now: number,
): Promise<readonly DailyChatCandidate[]> {
  const rows = await scope.database
    .prepare(
      `SELECT c.conversation_id, c.user_id, c.revision, c.case_id, c.last_activity_at
       FROM portal_conversation c
       WHERE c.organisation_id = ? AND c.last_activity_at <= ? AND ${CHAT_IDLE_FOR_COLD_SQL} AND ${CHAT_NOT_COLD_SQL}
       UNION
       SELECT c.conversation_id, c.user_id, c.revision, c.case_id, c.last_activity_at
       FROM portal_chat_cold_history h JOIN portal_conversation c
         ON c.organisation_id = h.organisation_id AND c.conversation_id = h.conversation_id
       WHERE h.organisation_id = ? AND h.status IN ('preparing', 'erasing')
       ORDER BY 5, 1 LIMIT ?`,
    )
    .bind(
      scope.organisationId,
      cutoff,
      retryBefore(now),
      scope.organisationId,
      COLD_PASS_LIMIT,
    )
    .all<Record<string, unknown>>();
  return rows.results.map(dailyChatCandidate);
}

type ColdMoveFacts = Readonly<{
  conversationId: ConversationId;
  caseId: string;
  actorIdentity: string;
  sourceCaseId: string;
  expectedRevision: number;
}>;

type PreparingColdMove = ColdMoveFacts & Readonly<{ status: "preparing" }>;

type ErasingColdMove = ColdMoveFacts &
  Readonly<{
    status: "erasing";
    objectKey: string;
    cleanup: readonly SessionCleanup[];
  }>;

type ColdMove = PreparingColdMove | ErasingColdMove;

async function moveChatCold(
  env: Env,
  execution: OrganisationExecutionScope,
  candidate: DailyChatCandidate,
  cutoff: number,
  now: number,
): Promise<keyof ColdChatPass> {
  let started = await readUnfinishedColdMove(
    execution.database,
    execution.organisationId,
    candidate.conversationId,
  );
  if (started === null) {
    const waits = await chatCaseWaitsForApproval(
      env,
      execution,
      candidate.caseId,
    );
    if (!waits.ok || waits.value) return "kept";
    started = await admitColdMove(env, execution, candidate, cutoff, now);
    if (started === null) return "kept";
  }
  let move: ErasingColdMove;
  if (started.status === "preparing") {
    let prepared: ChatErasureStep<ErasingColdMove | null>;
    try {
      prepared = await prepareColdMove(
        env,
        execution,
        candidate.userId,
        started,
      );
    } catch {
      await failColdMove(execution, started);
      return "failed";
    }
    if (!prepared.ok || prepared.value === null) return "kept";
    move = prepared.value;
  } else move = started;
  try {
    const finished = await finishColdMove(env, execution, move);
    return finished.ok ? "moved" : "kept";
  } catch {
    return "failed";
  }
}

async function admitColdMove(
  env: Env,
  execution: OrganisationExecutionScope,
  candidate: DailyChatCandidate,
  cutoff: number,
  now: number,
): Promise<ColdMove | null> {
  const db = execution.database;
  const actorIdentity = `${execution.organisationId}:portal-chat:${candidate.userId}:${candidate.conversationId}:cold:${candidate.revision}`;
  const caseId = await conversationCaseId(actorIdentity);
  const failed = await db
    .prepare(
      "SELECT case_id, object_key FROM portal_chat_cold_history WHERE organisation_id = ? AND conversation_id = ? AND status = 'failed'",
    )
    .bind(execution.organisationId, candidate.conversationId)
    .all<{ case_id: unknown; object_key: unknown }>();
  for (const row of failed.results)
    if (typeof row.object_key === "string" && typeof row.case_id === "string")
      await deleteUnnamedObject(
        env,
        db,
        execution,
        row.object_key,
        row.case_id,
      );
  const [, admitted] = await db.batch([
    db
      .prepare(
        `DELETE FROM portal_chat_cold_history WHERE organisation_id = ? AND conversation_id = ?
         AND status = 'failed' AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(
        execution.organisationId,
        candidate.conversationId,
        ...placementBindings(execution),
      ),
    db
      .prepare(
        `INSERT OR IGNORE INTO portal_chat_cold_history
           (organisation_id, conversation_id, case_id, actor_identity, source_case_id, expected_revision, status, created_at)
         SELECT c.organisation_id, c.conversation_id, ?, ?, c.case_id, c.revision, 'preparing', ?
         FROM portal_conversation c
         WHERE c.organisation_id = ? AND c.conversation_id = ? AND c.revision = ? AND c.case_id = ?
           AND c.last_activity_at <= ? AND ${CHAT_IDLE_FOR_COLD_SQL} AND ${CHAT_NOT_COLD_SQL}
           AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(
        caseId,
        actorIdentity,
        now,
        execution.organisationId,
        candidate.conversationId,
        candidate.revision,
        candidate.caseId,
        cutoff,
        retryBefore(now),
        ...placementBindings(execution),
      ),
  ]);
  if (admitted?.meta.changes !== 1) return null;
  return readUnfinishedColdMove(
    db,
    execution.organisationId,
    candidate.conversationId,
  );
}

async function prepareColdMove(
  env: Env,
  execution: OrganisationExecutionScope,
  ownerId: UserId,
  move: PreparingColdMove,
): Promise<ChatErasureStep<ErasingColdMove | null>> {
  const db = execution.database;
  const organisationId = execution.organisationId;
  const scope = { organisationId, userId: ownerId };
  const stored = await readConversation(db, scope, move.conversationId);
  if (stored === null || stored.revision !== move.expectedRevision) {
    await abandonColdMove(env, execution, move, null);
    return { ok: true, value: null };
  }
  const inventory = await chatSessionInventory(
    env,
    execution,
    stored.actorIdentity,
    stored.conversation.timeline.length > 0,
  );
  if (!inventory.ok) return inventory;
  const inherited = await readInheritedChatHistory(
    env,
    execution,
    move.sourceCaseId,
  );
  const history =
    stored.conversation.historyBindings.length === 0
      ? inherited.history
      : await materializeForkHistory(
          env,
          scope,
          stored.conversation.historyBindings,
          inherited.history,
        );
  const digest = await chatForkHistoryDigest(history);
  const objectKey = `chat-history/${organisationId}/${move.conversationId}/${digest}.json`;
  const attachmentKeys = [
    ...new Set(chatForkAttachments(history).map(attachmentObjectKey)),
  ];
  const named = await db
    .prepare(
      `UPDATE portal_chat_cold_history SET object_key = ?, digest = ?, attachment_keys_json = ?, cleanup_json = ?
       WHERE organisation_id = ? AND case_id = ? AND status = 'preparing' AND ${ACTIVE_PLACEMENT}`,
    )
    .bind(
      objectKey,
      digest,
      JSON.stringify(attachmentKeys),
      JSON.stringify(inventory.value),
      organisationId,
      move.caseId,
      ...placementBindings(execution),
    )
    .run();
  if (named.meta.changes !== 1)
    return { ok: false, error: { code: "chat_delete_conflict" } };
  await env.ARCHIVE.put(objectKey, canonicalJson(history), {
    httpMetadata: { contentType: "application/json" },
  });
  const now = Date.now();
  const [, switched, ,] = await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO case_project (organisation_id, case_id, project_id, revision, updated_at, origin_kind)
         SELECT cp.organisation_id, ?, cp.project_id, 1, ?, cp.origin_kind FROM case_project cp
         WHERE cp.organisation_id = ? AND cp.case_id = ?
           AND EXISTS (SELECT 1 FROM portal_chat_cold_history h JOIN portal_conversation c
               ON c.organisation_id = h.organisation_id AND c.conversation_id = h.conversation_id
             WHERE h.organisation_id = cp.organisation_id AND h.case_id = ? AND h.status = 'preparing'
               AND c.case_id = h.source_case_id AND c.revision = h.expected_revision
               AND ${CHAT_IDLE_FOR_COLD_SQL})
           AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(
        move.caseId,
        now,
        organisationId,
        move.sourceCaseId,
        move.caseId,
        ...placementBindings(execution),
      ),
    db
      .prepare(
        `UPDATE portal_chat_cold_history SET status = 'erasing'
         WHERE organisation_id = ? AND case_id = ? AND status = 'preparing'
           AND EXISTS (SELECT 1 FROM portal_conversation c
             WHERE c.organisation_id = portal_chat_cold_history.organisation_id
               AND c.conversation_id = portal_chat_cold_history.conversation_id
               AND c.case_id = portal_chat_cold_history.source_case_id
               AND c.revision = portal_chat_cold_history.expected_revision
               AND ${CHAT_IDLE_FOR_COLD_SQL})
           AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(organisationId, move.caseId, ...placementBindings(execution)),
    prepareColdChatCaseSwitch(db, {
      organisationId,
      conversationId: move.conversationId,
      expectedRevision: move.expectedRevision,
      caseId: move.caseId,
      actorIdentity: move.actorIdentity,
    }),
    db
      .prepare(
        `DELETE FROM case_project WHERE organisation_id = ? AND case_id = ?
         AND EXISTS (SELECT 1 FROM portal_chat_cold_history h
           WHERE h.organisation_id = case_project.organisation_id AND h.case_id = ? AND h.status = 'erasing')
         AND NOT EXISTS (SELECT 1 FROM portal_conversation c
           WHERE c.organisation_id = case_project.organisation_id AND c.case_id = case_project.case_id)
         AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(
        organisationId,
        move.sourceCaseId,
        move.caseId,
        ...placementBindings(execution),
      ),
  ]);
  if (switched?.meta.changes !== 1) {
    await abandonColdMove(env, execution, move, objectKey);
    return { ok: true, value: null };
  }
  return {
    ok: true,
    value: {
      ...move,
      status: "erasing",
      objectKey,
      cleanup: inventory.value,
    },
  };
}

async function finishColdMove(
  env: Env,
  execution: OrganisationExecutionScope,
  move: ErasingColdMove,
): Promise<ChatErasureStep<void>> {
  const erased = await eraseColdMoveSource(env, execution, move);
  if (!erased.ok) return erased;
  const db = execution.database;
  const replaced = await db
    .prepare(
      `SELECT case_id, object_key FROM portal_chat_cold_history
       WHERE organisation_id = ? AND conversation_id = ? AND case_id <> ? AND status IN ('cold', 'failed')`,
    )
    .bind(execution.organisationId, move.conversationId, move.caseId)
    .all<{ case_id: unknown; object_key: unknown }>();
  for (const row of replaced.results) {
    if (typeof row.object_key === "string" && row.object_key !== move.objectKey)
      await env.ARCHIVE.delete(row.object_key);
    await db
      .prepare(
        `DELETE FROM portal_chat_cold_history WHERE organisation_id = ? AND case_id = ? AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(
        execution.organisationId,
        row.case_id,
        ...placementBindings(execution),
      )
      .run();
  }
  const settled = await db
    .prepare(
      `UPDATE portal_chat_cold_history SET status = 'cold', cleanup_json = 'null'
       WHERE organisation_id = ? AND case_id = ? AND status = 'erasing' AND ${ACTIVE_PLACEMENT}`,
    )
    .bind(
      execution.organisationId,
      move.caseId,
      ...placementBindings(execution),
    )
    .run();
  return settled.meta.changes === 1
    ? { ok: true, value: undefined }
    : { ok: false, error: { code: "chat_delete_conflict" } };
}

async function eraseColdMoveSource(
  env: Env,
  execution: OrganisationExecutionScope,
  move: ErasingColdMove,
): Promise<ChatErasureStep<void>> {
  await prepareChatCaseProjectionErasure(execution, move.sourceCaseId).run();
  for (const session of move.cleanup) {
    const erased = await eraseChatSession(env, execution, session);
    if (!erased.ok) return erased;
  }
  return releaseChatCase(env, execution, move.sourceCaseId);
}

async function abandonColdMove(
  env: Env,
  execution: OrganisationExecutionScope,
  move: PreparingColdMove,
  objectKey: string | null,
): Promise<void> {
  const db = execution.database;
  const row = await db
    .prepare(
      "SELECT object_key, status FROM portal_chat_cold_history WHERE organisation_id = ? AND case_id = ?",
    )
    .bind(execution.organisationId, move.caseId)
    .first<{ object_key: unknown; status: unknown }>();
  if (row !== null && row.status !== "preparing") return;
  const key = row === null ? objectKey : row.object_key;
  if (typeof key === "string")
    await deleteUnnamedObject(env, db, execution, key, move.caseId);
  await db.batch([
    db
      .prepare(
        `DELETE FROM portal_chat_cold_history WHERE organisation_id = ? AND case_id = ? AND status = 'preparing' AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(
        execution.organisationId,
        move.caseId,
        ...placementBindings(execution),
      ),
    db
      .prepare(
        `DELETE FROM case_project WHERE organisation_id = ? AND case_id = ?
         AND NOT EXISTS (SELECT 1 FROM portal_conversation c
           WHERE c.organisation_id = case_project.organisation_id AND c.case_id = case_project.case_id)
         AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(
        execution.organisationId,
        move.caseId,
        ...placementBindings(execution),
      ),
  ]);
}

function retryBefore(now: number): number {
  return now - COLD_RETRY_DAYS * DAY_MS;
}

async function failColdMove(
  execution: OrganisationExecutionScope,
  move: PreparingColdMove,
): Promise<void> {
  await execution.database
    .prepare(
      `UPDATE portal_chat_cold_history SET status = 'failed', cleanup_json = 'null'
       WHERE organisation_id = ? AND case_id = ? AND status = 'preparing' AND ${ACTIVE_PLACEMENT}`,
    )
    .bind(
      execution.organisationId,
      move.caseId,
      ...placementBindings(execution),
    )
    .run();
}

export async function eraseColdChatHistories(
  env: Env,
  execution: OrganisationExecutionScope,
  conversationId: ConversationId,
): Promise<ChatErasureStep<void>> {
  const db = execution.database;
  const rows = await db
    .prepare(
      "SELECT * FROM portal_chat_cold_history WHERE organisation_id = ? AND conversation_id = ?",
    )
    .bind(execution.organisationId, conversationId)
    .all<Record<string, unknown>>();
  for (const raw of rows.results) {
    if (raw.status === "erasing") {
      const move = parseColdMove(raw);
      if (move.status === "erasing") {
        const erased = await eraseColdMoveSource(env, execution, move);
        if (!erased.ok) return erased;
      }
    }
    if (typeof raw.object_key === "string")
      await env.ARCHIVE.delete(raw.object_key);
  }
  return { ok: true, value: undefined };
}

async function readUnfinishedColdMove(
  db: OrganisationDatabase,
  organisationId: string,
  conversationId: ConversationId,
): Promise<ColdMove | null> {
  const raw = await db
    .prepare(
      `SELECT * FROM portal_chat_cold_history
       WHERE organisation_id = ? AND conversation_id = ? AND status IN ('preparing', 'erasing')`,
    )
    .bind(organisationId, conversationId)
    .first<Record<string, unknown>>();
  return raw === null ? null : parseColdMove(raw);
}

function parseColdMove(raw: Record<string, unknown>): ColdMove {
  if (
    !isConversationId(raw.conversation_id) ||
    typeof raw.case_id !== "string" ||
    typeof raw.actor_identity !== "string" ||
    typeof raw.source_case_id !== "string" ||
    !isPositiveInteger(raw.expected_revision)
  )
    throw new Error("chat_cold_history_invalid");
  const facts = {
    conversationId: raw.conversation_id,
    caseId: raw.case_id,
    actorIdentity: raw.actor_identity,
    sourceCaseId: raw.source_case_id,
    expectedRevision: raw.expected_revision,
  };
  switch (raw.status) {
    case "preparing":
      return { ...facts, status: raw.status };
    case "erasing":
      if (
        typeof raw.object_key !== "string" ||
        typeof raw.cleanup_json !== "string"
      )
        throw new Error("chat_cold_history_invalid");
      return {
        ...facts,
        status: raw.status,
        objectKey: raw.object_key,
        cleanup: parseCleanupInventory(JSON.parse(raw.cleanup_json)),
      };
    default:
      throw new Error("chat_cold_history_invalid");
  }
}

async function deleteUnnamedObject(
  env: Env,
  db: OrganisationDatabase,
  execution: OrganisationExecutionScope,
  objectKey: string,
  caseId: string,
): Promise<void> {
  const named = await db
    .prepare(
      "SELECT 1 FROM portal_chat_cold_history WHERE organisation_id = ? AND object_key = ? AND case_id <> ? LIMIT 1",
    )
    .bind(execution.organisationId, objectKey, caseId)
    .first();
  if (named === null) await env.ARCHIVE.delete(objectKey);
}

function attachmentObjectKey(
  attachment: Readonly<{ objectKey: string }>,
): string {
  return attachment.objectKey;
}
