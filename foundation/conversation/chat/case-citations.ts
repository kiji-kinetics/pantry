import type { Env } from "@kiji-kinetics/kernel/env";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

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
