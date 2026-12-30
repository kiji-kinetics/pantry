import type { Variant } from "@kiji-kinetics/type-utils";
import { readSessionTurnMemoryRecords } from "@kiji-kinetics/agent/actors/actor-journal/transactions";
import type { SessionTurnContextLookup } from "@kiji-kinetics/agent/actors/actor-journal";
import type { EmailCueOutcome } from "./email-harness-tools";
import {
  replySourceReference,
  verifyReplySources,
  type EmailReplySourceRecord,
  type EmailReplySources,
} from "../mail-inbox/reply-sources";

export async function verifyTransientReplySources(
  sql: SqlStorage,
  input: Readonly<{
    lookup: SessionTurnContextLookup;
    bundleDigest: string;
    outcome: Variant<EmailCueOutcome, "approval_required">;
    commerceReads: ReadonlyMap<string, EmailReplySourceRecord>;
  }>,
): Promise<EmailReplySources> {
  const reads = new Map(input.commerceReads);
  const records = await readSessionTurnMemoryRecords(sql, input.lookup);
  const attempt = records.ok
    ? records.value.find((record) => record.bundleDigest === input.bundleDigest)
    : undefined;
  for (const shown of attempt?.rendering.revisions ?? []) {
    const record: EmailReplySourceRecord = {
      kind: "memory",
      memoryId: shown.memoryId,
      revision: shown.revision,
    };
    reads.set(replySourceReference(record), record);
  }
  return verifyReplySources({
    body: input.outcome.body,
    citations: input.outcome.citations,
    malformed: input.outcome.malformedCitations,
    reads,
  });
}
