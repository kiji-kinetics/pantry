import type {
  GlobalDatabase,
  OrganisationDatabase,
} from "@kiji-kinetics/kernel/database-handles";
import type {
  IntegrationAccountId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { Language } from "@kiji-kinetics/std/language";
import type { IntegrationAccountMutation } from "@kiji-kinetics/connections/data/integration-account";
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
  | { readonly code: "integration_account_in_use" }
  | { readonly code: "provider_attempt_in_progress" }
  | { readonly code: "configuration_version_conflict" }
  | { readonly code: "provider_connection_corrupt" };

export type RemoveIntegrationAccountResult = {
  readonly receiptId: string;
  readonly configurationVersion: number;
  readonly projectionRevision: number;
};

type RemoveIntegrationAccount = (input: {
  readonly db: OrganisationDatabase;
  // The global directory, which holds the Slack connection records.
  readonly directory: GlobalDatabase;
  readonly organisationId: OrganisationId;
  readonly integrationAccountId: IntegrationAccountId;
  readonly removedByUserId: UserId;
  readonly mutation: IntegrationAccountMutation;
  readonly now: number;
}) => Promise<
  Result<RemoveIntegrationAccountResult, RemoveIntegrationAccountError>
>;

type ReadOperatorDraft = (
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  draftId: string,
) => Promise<OperatorConfigurationDraft | null>;

/** The pending draft of a Case that a reply in its thread confirms. */
type ReadPendingOperatorDraft = (
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    caseId: string;
    now: number;
  }>,
) => Promise<OperatorConfigurationDraftIn<"pending" | "expired"> | null>;

/** The drafts of a Case that its Portal chat shows. */
type ListOperatorDraftsForCase = (
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    caseId: string;
    now: number;
  }>,
) => Promise<readonly OperatorConfigurationDraft[]>;

/** The newest decided draft of a Case, for a repeated confirmation. */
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

/** A finished run of the email watch reconciliation of the Inbox. */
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

/**
 * The language that a person chose for Kiji Pantry, English when they chose
 * none. One read of the global directory, no write.
 */
type ReadPersonLanguage = (
  db: GlobalDatabase,
  userId: UserId,
) => Promise<Language>;

/**
 * The Organisation records that other areas use: the removal of an
 * integration account, the configuration drafts that a Kitchen workflow
 * change waits on and that a Slack reply or a Portal chat card confirms,
 * the record of an email watch reconciliation run, and the language of a
 * person for Sous Chef's answers. The Organisation area owns them, and the
 * Worker registers the implementation (`worker-ports.ts`).
 */
export type OrganisationServices = Readonly<{
  removeIntegrationAccount: RemoveIntegrationAccount;
  readOperatorDraft: ReadOperatorDraft;
  listOperatorDraftsForCase: ListOperatorDraftsForCase;
  readPendingOperatorDraft: ReadPendingOperatorDraft;
  readLatestDecidedOperatorDraft: ReadLatestDecidedOperatorDraft;
  cancelOperatorConfigurationDraft: CancelOperatorConfigurationDraft;
  confirmOperatorConfigurationDraft: ConfirmOperatorConfigurationDraft;
  /** The short code that a person compares before a confirmation. */
  previewCode: (commandDigest: string) => string;
  prepareEmailWatchReconciliationRun: PrepareEmailWatchReconciliationRun;
  readPersonLanguage: ReadPersonLanguage;
}>;

export const organisationServices = definePort<OrganisationServices>(
  "organisation_services",
);
