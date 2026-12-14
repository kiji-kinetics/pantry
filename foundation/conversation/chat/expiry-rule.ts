import type { ChatRetention } from "@kiji-kinetics/tenancy/chat-retention";
import {
  isConversationId,
  isUserId,
  type ConversationId,
  type UserId,
} from "@kiji-kinetics/control-api";
import { isPositiveInteger } from "@kiji-kinetics/std";

/**
 * The expiry rule of a Portal chat (Plan 112). A chat with no message for
 * `listDays` is old: it leaves the chat list and shows its delete date. It
 * is deleted `oldDays` later. The state is calculated from
 * `last_activity_at` and the clock; no job writes it.
 */

export const DAY_MS = 24 * 60 * 60 * 1_000;

/**
 * No delete of the chat is under way or done: the chat has no receipt of a
 * delete. A writer that changes the revision of a chat checks it, so that
 * an admitted delete, which expects the revision, finishes.
 */
export function noChatDeletionSql(chat: string): string {
  return `NOT EXISTS (SELECT 1 FROM portal_chat_deletion receipt
    WHERE receipt.organisation_id = ${chat}.organisation_id
      AND receipt.conversation_id = ${chat}.conversation_id)`;
}

/**
 * No member writes in the chat, and no work runs or waits in it: its work
 * is `ready` or `failed` with no queued message. Names the chat `c`.
 */
export const CHAT_AT_REST_SQL = `c.active_user_id IS NULL
  AND json_extract(c.state_json, '$.work.kind') IN ('ready', 'failed')
  AND json_array_length(json_extract(c.state_json, '$.pendingInputs')) = 0`;

/**
 * The chat may expire: no member pinned it, it is not the chat of a
 * workspace canvas, it is at rest, no delete is under way, and no fork of it
 * still exists. A fork keeps its source until the fork itself goes. Names
 * the chat `c`.
 */
export const CHAT_MAY_EXPIRE_SQL = `c.access_kind <> 'workspace_canvas'
  AND ${CHAT_AT_REST_SQL}
  AND NOT EXISTS (SELECT 1 FROM portal_conversation_user kept
    WHERE kept.organisation_id = c.organisation_id
      AND kept.conversation_id = c.conversation_id AND kept.pinned_at IS NOT NULL)
  AND ${noChatDeletionSql("c")}
  AND NOT EXISTS (SELECT 1 FROM portal_chat_fork fork
    JOIN portal_conversation copy ON copy.organisation_id = fork.organisation_id
      AND copy.conversation_id = fork.destination_conversation_id
    WHERE fork.organisation_id = c.organisation_id
      AND fork.source_conversation_id = c.conversation_id)`;

/** A chat of a daily step (Plan 112), as its candidate read found it. */
export type DailyChatCandidate = Readonly<{
  conversationId: ConversationId;
  /** The owner of the chat. The receipt of a delete names them. */
  userId: UserId;
  revision: number;
  caseId: string;
}>;

/**
 * One row of a candidate read of a daily step: `conversation_id`,
 * `user_id`, `revision` and `case_id` of the chat.
 */
export function dailyChatCandidate(
  row: Readonly<Record<string, unknown>>,
): DailyChatCandidate {
  if (
    !isConversationId(row.conversation_id) ||
    !isUserId(row.user_id) ||
    !isPositiveInteger(row.revision) ||
    typeof row.case_id !== "string"
  )
    throw new Error("chat_storage_invalid");
  return {
    conversationId: row.conversation_id,
    userId: row.user_id,
    revision: row.revision,
    caseId: row.case_id,
  };
}

/** When a chat that may expire becomes old, and when it is deleted. */
export type ChatExpiryDates = Readonly<{ oldAt: number; deleteAt: number }>;

export function chatExpiryDates(
  lastActivityAt: number,
  retention: ChatRetention,
): ChatExpiryDates {
  const oldAt = lastActivityAt + retention.listDays * DAY_MS;
  return {
    oldAt,
    // A change of the rule gives each chat the whole old period as notice.
    deleteAt: Math.max(
      oldAt + retention.oldDays * DAY_MS,
      retention.changedAt + retention.oldDays * DAY_MS,
    ),
  };
}

/** The latest `last_activity_at` of a chat that is old at `now`. */
export function oldChatCutoff(retention: ChatRetention, now: number): number {
  return now - retention.listDays * DAY_MS;
}

/**
 * The latest `last_activity_at` of a chat that may go at `now`, or null in
 * the notice period after a change, when no chat goes.
 */
export function expiredChatCutoff(
  retention: ChatRetention,
  now: number,
): number | null {
  if (now < retention.changedAt + retention.oldDays * DAY_MS) return null;
  return now - (retention.listDays + retention.oldDays) * DAY_MS;
}
