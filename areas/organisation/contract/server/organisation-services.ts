import type {
  GlobalDatabase,
  OrganisationDatabase,
} from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationQuerySource } from "@kiji-kinetics/tenancy/data/query-source";
import type {
  IntegrationAccountId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { Language } from "@kiji-kinetics/std/language";
import type {
  IntegrationAccount,
  IntegrationAccountMutation,
} from "@kiji-kinetics/connections/data/integration-account";
import type { AgentOperationsError } from "@kiji-kinetics/agent/data/agent-operations";
import { definePort } from "@kiji-kinetics/kernel/port";
import type {
  ConfirmOperatorDraftInput,
  OperatorConfigurationDraft,
  OperatorConfigurationDraftIn,
  OperatorDraftError,
  OperatorDraftReceipt,
} from "./operator-drafts";

export type RemoveIntegrationAccountError =
  | { readonly code: "integration_account_not_found" }
  | { readonly code: "integration_account_not_disabled" }
  | { readonly code: "integration_account_is_default_for_provider" }
  | { readonly code: "configuration_version_conflict" }
  | { readonly code: AccountRemovalBlocker };

export type AccountRemovalBlocker =
  "provider_attempt_in_progress" | "provider_connection_corrupt";

export type RemoveIntegrationAccountResult = {
  readonly receiptId: string;
  readonly configurationVersion: number;
  readonly projectionRevision: number;
};

type RemoveIntegrationAccount = (input: {
  readonly db: OrganisationDatabase;
  readonly directory: GlobalDatabase;
  readonly organisationId: OrganisationId;
  readonly integrationAccountId: IntegrationAccountId;
  readonly removedByUserId: UserId;
  readonly mutation: IntegrationAccountMutation;
  readonly now: number;
}) => Promise<
  Result<RemoveIntegrationAccountResult, RemoveIntegrationAccountError>
>;

type ReadAccountRemovalBlocker = (input: {
  readonly db: OrganisationQuerySource;
  readonly directory: GlobalDatabase;
  readonly account: IntegrationAccount;
}) => Promise<AccountRemovalBlocker | null>;

type ReadOperatorDraft = (
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  draftId: string,
) => Promise<OperatorConfigurationDraft | null>;

type ReadPendingOperatorDraft = (
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    caseId: string;
    now: number;
  }>,
) => Promise<OperatorConfigurationDraftIn<"pending" | "expired"> | null>;

type ListOperatorDraftsForCase = (
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    caseId: string;
    now: number;
  }>,
) => Promise<readonly OperatorConfigurationDraft[]>;

type ReadLatestDecidedOperatorDraft = (
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    caseId: string;
  }>,
) => Promise<OperatorConfigurationDraftIn<"confirmed" | "settled"> | null>;

type CancelOperatorConfigurationDraft = (
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    draftId: string;
    actorUserId: string;
    now: number;
  }>,
) => Promise<Result<true, OperatorDraftError>>;

type ConfirmOperatorConfigurationDraft = (
  input: ConfirmOperatorDraftInput,
) => Promise<
  Result<OperatorDraftReceipt, OperatorDraftError | AgentOperationsError>
>;

export type EmailWatchReconciliationRun = Readonly<{
  reconciliationRunId: string;
  organisationId: string;
  environment: string;
  lifecycle: "completed" | "failed";
  repairCount: number;
  reasonCode: string | null;
  now: number;
}>;

type PrepareEmailWatchReconciliationRun = (
  db: OrganisationDatabase,
  input: EmailWatchReconciliationRun,
) => D1PreparedStatement;

type ReadPersonLanguage = (
  db: GlobalDatabase,
  userId: UserId,
) => Promise<Language>;

export type OrganisationServices = Readonly<{
  removeIntegrationAccount: RemoveIntegrationAccount;
  readAccountRemovalBlocker: ReadAccountRemovalBlocker;
  readOperatorDraft: ReadOperatorDraft;
  listOperatorDraftsForCase: ListOperatorDraftsForCase;
  readPendingOperatorDraft: ReadPendingOperatorDraft;
  readLatestDecidedOperatorDraft: ReadLatestDecidedOperatorDraft;
  cancelOperatorConfigurationDraft: CancelOperatorConfigurationDraft;
  confirmOperatorConfigurationDraft: ConfirmOperatorConfigurationDraft;
  previewCode: (commandDigest: string) => string;
  prepareEmailWatchReconciliationRun: PrepareEmailWatchReconciliationRun;
  readPersonLanguage: ReadPersonLanguage;
}>;

export const organisationServices = definePort<OrganisationServices>(
  "organisation_services",
);
