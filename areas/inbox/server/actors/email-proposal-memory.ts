import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { memoryService } from "@kiji-kinetics/area-brain-contract/server/memory/memory-service";
import { type ShownMemoryRevision } from "@kiji-kinetics/area-brain-contract/server/memory/turn-memory";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

export function createEmailProposalMemorySchema(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS email_proposal_memory (
    proposal_id TEXT NOT NULL,
    memory_id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision > 0),
    PRIMARY KEY (proposal_id, memory_id)
  )`);
}

export function recordEmailProposalMemory(
  sql: SqlStorage,
  proposalId: string,
  shown: readonly ShownMemoryRevision[],
): void {
  for (const revision of shown)
    sql.exec(
      `INSERT INTO email_proposal_memory (proposal_id, memory_id, revision)
       VALUES (?, ?, ?) ON CONFLICT (proposal_id, memory_id) DO NOTHING`,
      proposalId,
      revision.memoryId,
      revision.revision,
    );
}

export function readEmailProposalMemory(
  sql: SqlStorage,
  proposalId: string,
): readonly ShownMemoryRevision[] {
  return sql
    .exec<{ memory_id: string; revision: number }>(
      `SELECT memory_id, revision FROM email_proposal_memory
       WHERE proposal_id = ? ORDER BY memory_id`,
      proposalId,
    )
    .toArray()
    .map((row) => ({ memoryId: row.memory_id, revision: row.revision }));
}

export function clearEmailProposalMemory(
  sql: SqlStorage,
  proposalId: string,
): void {
  sql.exec(
    "DELETE FROM email_proposal_memory WHERE proposal_id = ?",
    proposalId,
  );
}

export async function emailProposalMemoryStanding(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    sql: SqlStorage;
    organisationId: OrganisationId;
    proposalId: string;
    now: number;
  }>,
): Promise<"in_force" | "changed" | "unavailable"> {
  const shown = readEmailProposalMemory(input.sql, input.proposalId);
  if (shown.length === 0) return "in_force";
  return memoryService.use().readShownMemoryStanding({
    env: input.env,
    execution: input.scope,
    organisationId: input.organisationId,
    revisions: shown,
    now: input.now,
  });
}
