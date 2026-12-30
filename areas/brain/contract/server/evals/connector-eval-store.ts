import type { SqlStorage } from "@cloudflare/workers-types";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

export type ConnectorEvalWork = Readonly<{
  runDueEvalWork(scope: OrganisationExecutionScope): Promise<void>;
}>;

export type ConnectorEvalStore = Readonly<{
  createSchema: (sql: SqlStorage) => void;
  nextWorkAt: (sql: SqlStorage) => number | null;
}>;

export const connectorEvalStore = definePort<ConnectorEvalStore>(
  "connector_eval_store",
);
