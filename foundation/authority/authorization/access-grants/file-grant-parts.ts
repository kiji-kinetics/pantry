import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  IntegrationAccountId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { FileResourceAccessGrantTarget } from "./types";

type StatementDatabase = Pick<OrganisationDatabase, "prepare">;

type FileGrantSyncInput = Readonly<{
  organisationId: string;
  grantId: string;
  integrationAccountId: string;
  now: number;
}>;

export type FileGrantValidationError = Readonly<{
  readonly code:
    "provider_resource_not_accessible" | "provider_resource_identity_mismatch";
}>;

export type FileGrantParts = Readonly<{
  prepareNewFileGrantSync(
    db: StatementDatabase,
    input: FileGrantSyncInput,
  ): D1PreparedStatement;
  prepareChangedFileGrantSync(
    db: StatementDatabase,
    input: FileGrantSyncInput,
  ): D1PreparedStatement;
  prepareRevokedFileGrantRows(
    db: StatementDatabase,
    input: Readonly<{ organisationId: string; grantId: string }>,
  ): D1PreparedStatement[];
  prepareRevokedFileGrantCleanup(
    input: Readonly<{
      scope: OrganisationExecutionScope;
      receiptId: string;
      grantId: string;
      integrationAccountId: IntegrationAccountId;
      now: number;
    }>,
  ): D1PreparedStatement[];
  supersedeUnadmittedFileProjectionsStatement(
    input: Readonly<{
      db: StatementDatabase;
      organisationId: OrganisationId;
      integrationAccountId: IntegrationAccountId;
      reason: "provider_resource_unavailable" | "grant_revoked";
      now: number;
    }>,
  ): D1PreparedStatement;
  validateFileGrantTarget(
    input: Readonly<{
      env: Env;
      scope: OrganisationExecutionScope;
      target: FileResourceAccessGrantTarget;
      now: number;
    }>,
  ): Promise<Result<FileResourceAccessGrantTarget, FileGrantValidationError>>;
}>;

export const fileGrantParts = definePort<FileGrantParts>("file_grant_parts");
