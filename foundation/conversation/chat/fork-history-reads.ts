import type { ChatForkHistoryReads } from "@kiji-kinetics/agent/chat/fork-history";

export const CHAT_FORK_HISTORY_READS: ChatForkHistoryReads = {
  async listOpenChatForkHistories(db, organisationId) {
    const rows = await db
      .prepare(
        "SELECT history_json, digest FROM portal_chat_fork WHERE organisation_id = ? AND status IN ('prepared', 'ready')",
      )
      .bind(organisationId)
      .all<{ history_json: string; digest: string }>();
    return rows.results.map((row) => ({
      historyJson: row.history_json,
      digest: row.digest,
    }));
  },
  async listColdChatAttachmentKeys(db, organisationId) {
    const rows = await db
      .prepare(
        `SELECT DISTINCT key.value AS object_key FROM portal_chat_cold_history h, json_each(h.attachment_keys_json) key
         WHERE h.organisation_id = ?`,
      )
      .bind(organisationId)
      .all<{ object_key: unknown }>();
    return rows.results.map(function coldAttachmentKey(row) {
      if (typeof row.object_key !== "string")
        throw new Error("chat_cold_history_invalid");
      return row.object_key;
    });
  },
};
