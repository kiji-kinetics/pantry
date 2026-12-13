import type { ChatRetention } from "@kiji-kinetics/tenancy/chat-retention";

/**
 * The expiry rule of a Portal chat (Plan 112). A chat with no message for
 * `listDays` is old: it leaves the chat list and shows its delete date. It
 * is deleted `oldDays` later. The state is calculated from
 * `last_activity_at` and the clock; no job writes it.
 */

const DAY_MS = 24 * 60 * 60 * 1_000;

/**
 * The chat may expire: no member pinned it, it is not the chat of a
 * workspace canvas, no work runs or waits in it, no delete is under way, and
 * no fork of it still exists. A fork keeps its source until the fork itself
 * goes. Names the chat `c`.
 */
export const CHAT_MAY_EXPIRE_SQL = `c.access_kind <> 'workspace_canvas'
  AND c.active_user_id IS NULL
  AND json_extract(c.state_json, '$.work.kind') IN ('ready', 'failed')
  AND json_array_length(json_extract(c.state_json, '$.pendingInputs')) = 0
  AND NOT EXISTS (SELECT 1 FROM portal_conversation_user kept
    WHERE kept.organisation_id = c.organisation_id
      AND kept.conversation_id = c.conversation_id AND kept.pinned_at IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM portal_chat_deletion receipt
    WHERE receipt.organisation_id = c.organisation_id
      AND receipt.conversation_id = c.conversation_id)
  AND NOT EXISTS (SELECT 1 FROM portal_chat_fork fork
    JOIN portal_conversation copy ON copy.organisation_id = fork.organisation_id
      AND copy.conversation_id = fork.destination_conversation_id
    WHERE fork.organisation_id = c.organisation_id
      AND fork.source_conversation_id = c.conversation_id)`;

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
