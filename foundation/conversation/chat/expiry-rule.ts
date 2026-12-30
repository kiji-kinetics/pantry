import type { ChatRetention } from "@kiji-kinetics/tenancy/chat-retention";
import {
  isConversationId,
  isUserId,
  type ConversationId,
  type UserId,
} from "@kiji-kinetics/control-api";
import { isPositiveInteger } from "@kiji-kinetics/std";

export const DAY_MS = 24 * 60 * 60 * 1_000;

export function noChatDeletionSql(chat: string): string {
  return `NOT EXISTS (SELECT 1 FROM portal_chat_deletion receipt
    WHERE receipt.organisation_id = ${chat}.organisation_id
      AND receipt.conversation_id = ${chat}.conversation_id)`;
}

export const CHAT_AT_REST_SQL = `c.active_user_id IS NULL
  AND json_extract(c.state_json, '$.work.kind') IN ('ready', 'failed')
  AND json_array_length(json_extract(c.state_json, '$.pendingInputs')) = 0`;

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

export type DailyChatCandidate = Readonly<{
  conversationId: ConversationId;
  userId: UserId;
  revision: number;
  caseId: string;
}>;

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

export type ChatExpiryDates = Readonly<{ oldAt: number; deleteAt: number }>;

export function chatExpiryDates(
  lastActivityAt: number,
  retention: ChatRetention,
): ChatExpiryDates {
  const oldAt = lastActivityAt + retention.listDays * DAY_MS;
  return {
    oldAt,
    deleteAt: Math.max(
      oldAt + retention.oldDays * DAY_MS,
      retention.changedAt + retention.oldDays * DAY_MS,
    ),
  };
}

export function oldChatCutoff(retention: ChatRetention, now: number): number {
  return now - retention.listDays * DAY_MS;
}

export function expiredChatCutoff(
  retention: ChatRetention,
  now: number,
): number | null {
  if (now < retention.changedAt + retention.oldDays * DAY_MS) return null;
  return now - (retention.listDays + retention.oldDays) * DAY_MS;
}
