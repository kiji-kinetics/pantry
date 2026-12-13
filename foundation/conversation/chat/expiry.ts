import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { readOrganisationChatRetention } from "@kiji-kinetics/tenancy/chat-retention";
import { isConversationId, isUserId } from "@kiji-kinetics/control-api";
import { assertNever, isPositiveInteger } from "@kiji-kinetics/std";
import { CHAT_MAY_EXPIRE_SQL, expiredChatCutoff } from "./expiry-rule";
import { expireChat, type ExpiryCandidate } from "./deletion";

/** The most chats that one daily pass deletes. More wait for the next day. */
const EXPIRY_PASS_LIMIT = 100;

/** How long the receipt of a finished delete stays. */
const RECEIPT_RETENTION_MS = 90 * 24 * 60 * 60 * 1_000;

export type ChatExpiryPass = Readonly<{
  deleted: number;
  /** Chats that changed after the read, and stay. */
  kept: number;
  /** Erases that did not finish. The next pass finishes them. */
  failed: number;
  receiptsRemoved: number;
}>;

/**
 * The daily step of the chat expiry (Plan 112). It deletes the chats of one
 * Organisation that are past their delete date, oldest first, at most 100
 * in one pass, and finishes each erase that an earlier pass started. With
 * no rule for the plan, or in the notice period after a change, it deletes
 * no chat. It also removes the receipts of deletes older than 90 days. A
 * pass that finds nothing writes nothing.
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
  const pass = { deleted: 0, kept: 0, failed: 0, receiptsRemoved: 0 };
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
