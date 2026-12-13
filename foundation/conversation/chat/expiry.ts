import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { readOrganisationChatRetention } from "@kiji-kinetics/tenancy/chat-retention";
import { isConversationId, isUserId } from "@kiji-kinetics/control-api";
import { assertNever, isPositiveInteger } from "@kiji-kinetics/std";
import {
  CHAT_MAY_EXPIRE_SQL,
  expiredChatCutoff,
  hiddenChatCutoff,
} from "./expiry-rule";
import { ACTIVE_PLACEMENT, placementBindings } from "./chat-actor-erasure";
import { expireChat, type ExpiryCandidate } from "./deletion";

/** The most chats that one daily pass deletes. More wait for the next day. */
const EXPIRY_PASS_LIMIT = 100;

/** How long the receipt of a finished delete stays. */
const RECEIPT_RETENTION_MS = 90 * 24 * 60 * 60 * 1_000;

export type ChatExpiryPass = Readonly<{
  /** Chats that the rule hides from this pass on (phase 5). */
  hidden: number;
  /** Hidden chats that the rule shows again: the plan or its rule changed. */
  shown: number;
  deleted: number;
  /** Chats that changed after the read, and stay. */
  kept: number;
  /** Erases that did not finish. The next pass finishes them. */
  failed: number;
  receiptsRemoved: number;
}>;

/**
 * The daily step of the chat expiry (Plan 112). It shows each hidden chat
 * that the rule of the plan no longer hides, and hides each chat past its
 * old period when the rule has a hidden period (phase 5). It then deletes
 * the chats of one Organisation that are past their delete date, oldest
 * first, at most 100 in one pass, and finishes each erase that an earlier
 * pass started. With no rule for the plan, or in the notice period after a
 * change, it hides and deletes no chat. It also removes the receipts of
 * deletes older than 90 days. A pass that finds nothing writes nothing.
 */
export async function deleteExpiredChats(
  env: Env,
  scope: OrganisationExecutionScope,
  now: number,
): Promise<ChatExpiryPass> {
  const retention = await readOrganisationChatRetention(
    env.DB,
    scope.organisationId,
  );
  const cutoff =
    retention === null ? null : expiredChatCutoff(retention, now);
  const visibility = await updateHiddenChats(
    scope,
    retention === null ? null : hiddenChatCutoff(retention, now),
    now,
  );
  const pass = {
    ...visibility,
    deleted: 0,
    kept: 0,
    failed: 0,
    receiptsRemoved: 0,
  };
  for (const candidate of await listExpiryCandidates(scope, cutoff)) {
    if (!(await scope.isActive())) return pass;
    const result = await expireChat(env, scope, candidate, cutoff ?? -1, now);
    switch (result.kind) {
      case "deleted":
        pass.deleted += 1;
        break;
      case "rejected":
        pass.kept += 1;
        break;
      case "failed":
        pass.failed += 1;
        break;
      default:
        assertNever(result);
    }
  }
  const removed = await scope.database
    .prepare(
      `DELETE FROM portal_chat_deletion
       WHERE organisation_id = ? AND status = 'deleted' AND deleted_at < ?`,
    )
    .bind(scope.organisationId, now - RECEIPT_RETENTION_MS)
    .run();
  pass.receiptsRemoved = removed.meta.changes;
  return pass;
}

/**
 * Shows each hidden chat that is not past `hiddenCutoff` now, and hides
 * each chat that is. A null cutoff hides no chat and shows each one.
 */
async function updateHiddenChats(
  scope: OrganisationExecutionScope,
  hiddenCutoff: number | null,
  now: number,
): Promise<Readonly<{ hidden: number; shown: number }>> {
  const db = scope.database;
  const cutoff = hiddenCutoff ?? -1;
  const pastCutoff = `SELECT c.conversation_id FROM portal_conversation c
    WHERE c.organisation_id = ? AND c.last_activity_at <= ? AND ${CHAT_MAY_EXPIRE_SQL}`;
  const [shown, hidden] = await db.batch([
    db
      .prepare(
        `UPDATE portal_conversation SET hidden_at = NULL
         WHERE organisation_id = ? AND hidden_at IS NOT NULL
           AND conversation_id NOT IN (${pastCutoff}) AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(
        scope.organisationId,
        scope.organisationId,
        cutoff,
        ...placementBindings(scope),
      ),
    db
      .prepare(
        `UPDATE portal_conversation SET hidden_at = ?
         WHERE organisation_id = ? AND hidden_at IS NULL
           AND conversation_id IN (${pastCutoff}) AND ${ACTIVE_PLACEMENT}`,
      )
      .bind(
        now,
        scope.organisationId,
        scope.organisationId,
        cutoff,
        ...placementBindings(scope),
      ),
  ]);
  return {
    hidden: hidden?.meta.changes ?? 0,
    shown: shown?.meta.changes ?? 0,
  };
}

/**
 * The chats past `cutoff` that may expire, and the chats whose expiry an
 * earlier pass started, oldest first. A null cutoff reads only the second.
 */
async function listExpiryCandidates(
  scope: OrganisationExecutionScope,
  cutoff: number | null,
): Promise<readonly ExpiryCandidate[]> {
  const rows = await scope.database
    .prepare(
      `SELECT c.conversation_id, c.user_id, c.revision, c.last_activity_at
       FROM portal_conversation c
       WHERE c.organisation_id = ? AND c.last_activity_at <= ? AND ${CHAT_MAY_EXPIRE_SQL}
       UNION
       SELECT c.conversation_id, c.user_id, c.revision, c.last_activity_at
       FROM portal_chat_deletion d JOIN portal_conversation c
         ON c.organisation_id = d.organisation_id AND c.conversation_id = d.conversation_id
       WHERE d.organisation_id = ? AND d.operation_id LIKE 'expire\\_%' ESCAPE '\\'
         AND d.status IN ('cleaning', 'failed')
       ORDER BY 4, 1 LIMIT ?`,
    )
    .bind(
      scope.organisationId,
      cutoff ?? -1,
      scope.organisationId,
      EXPIRY_PASS_LIMIT,
    )
    .all<{
      conversation_id: unknown;
      user_id: unknown;
      revision: unknown;
    }>();
  return rows.results.map(function candidate(row) {
    if (
      !isConversationId(row.conversation_id) ||
      !isUserId(row.user_id) ||
      !isPositiveInteger(row.revision)
    )
      throw new Error("chat_storage_invalid");
    return {
      conversationId: row.conversation_id,
      userId: row.user_id,
      revision: row.revision,
    };
  });
}
