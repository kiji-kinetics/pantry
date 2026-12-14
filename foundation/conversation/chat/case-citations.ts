import type { Env } from "@kiji-kinetics/kernel/env";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

/**
 * The Cases of erased chats that a record still cites (Plan 112). The erase
 * of a chat keeps such a Case Actor and its journal, so that the record
 * still opens what it cites; the erase empties each other Case. Brain gives
 * the citations of each revision of the Memories and the Evals, and the
 * Worker registers it
 * (`worker-ports.ts`).
 */
export type ChatCaseCitations = Readonly<{
  citedCases(
    env: Env,
    execution: OrganisationExecutionScope,
    caseIds: readonly string[],
  ): Promise<ReadonlySet<string>>;
}>;

export const chatCaseCitations = definePort<ChatCaseCitations>(
  "chat_case_citations",
);
