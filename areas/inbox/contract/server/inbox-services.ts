import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { CaseId, OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { EmailOperationalDirectoryError } from "./connection-parts";
import type { EmailReviewProjection } from "./email-review";
import type { CaseContextSelectionVerification } from "@kiji-kinetics/conversation/case-context-discovery/metadata";
import type { Conversation } from "@kiji-kinetics/conversation/chat/conversation";
import type { ConversationScope } from "@kiji-kinetics/conversation/chat/store";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

export type GmailPilotBudget = {
  readonly environment: string;
  readonly consumed: number;
  readonly operatingCap: number;
  readonly submissionTrigger: number;
  readonly remaining: number;
  readonly status: "healthy" | "submit_verification" | "exhausted";
};

/** The Organisation databases and the limits of one Gmail pilot budget. */
export type GmailPilotBudgetQuery = {
  readonly databases: readonly OrganisationDatabase[];
  readonly environment: string;
  readonly operatingCap: number;
  readonly submissionTrigger: number;
};

/** The email contact of a new supplier. */
export type SupplierEmailContactRegistration = Readonly<{
  readonly db: OrganisationDatabase;
  readonly organisationId: OrganisationId;
  readonly supplierId: string;
  readonly contactRevision: number;
  readonly address: string;
  readonly displayName: string;
  readonly now: number;
}>;

type ReadGmailPilotBudget = (
  input: GmailPilotBudgetQuery,
) => Promise<GmailPilotBudget>;

type RegisterSupplierOperationalEmailContact = (
  input: SupplierEmailContactRegistration,
) => Promise<Result<null, EmailOperationalDirectoryError>>;

type ReadLatestEmailReviewProjectionForCase = (
  input: Readonly<{
    readonly db: OrganisationDatabase;
    readonly organisationId: OrganisationId;
    readonly caseId: CaseId;
  }>,
) => Promise<EmailReviewProjection | null>;

type ReadConversationEmailReviews = (
  placement: OrganisationExecutionScope,
  scope: ConversationScope,
  conversation: Conversation,
) => Promise<
  | { readonly ok: true; readonly value: readonly Record<string, unknown>[] }
  | { readonly ok: false }
>;

/**
 * The Inbox records that other areas and the surfaces use: the Gmail pilot
 * budget that the operators route shows, the email contact of a new
 * supplier, the newest email review of a Case that the Slack surface
 * announces, the email reviews of the Case of a chat that the Portal chat
 * reader shows, and the check that the email behind a related Case is still
 * the verified one. The Inbox owns them, and the Worker registers the
 * implementation (`worker-ports.ts`).
 */
export type InboxServices = Readonly<{
  readGmailPilotBudget: ReadGmailPilotBudget;
  registerSupplierOperationalEmailContact: RegisterSupplierOperationalEmailContact;
  readLatestEmailReviewProjectionForCase: ReadLatestEmailReviewProjectionForCase;
  readConversationEmailReviews: ReadConversationEmailReviews;
  verifyCaseContextSelection: CaseContextSelectionVerification;
}>;

export const inboxServices = definePort<InboxServices>("inbox_services");
